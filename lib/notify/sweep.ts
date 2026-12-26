/**
 * Rebuilds workflow notifications that a request did not finish sending (for example the server stopped between the
 * status change and the notification). Reads recent appraisal_timeline entries and dispatches the matching event with
 * the same reference the route uses, so anything already sent is a no-op. Runs inside the reminder job.
 *
 * Only transitions whose recipients follow from the appraisal alone are rebuilt (TRANSITION_EVENTS); events that
 * depend on who acted or on Adobe Sign data are dispatched by their routes and their emails are retried by the ledger.
 * Requires migration 0085 (notification_outbox_state and the dedupe keys); before it the sweep does nothing.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { dispatchWorkflowEvent } from "@/lib/notify/dispatch";
import { TRANSITION_EVENTS, type WorkflowEvent } from "@/lib/notify/matrix";

/** Leave the request that made the change time to notify before treating the notification as missed. */
export const SWEEP_GRACE_MINUTES = 5;
/** Older transitions are not notified late. */
export const SWEEP_WINDOW_HOURS = 48;
const SWEEP_LIMIT = 500;

const MESSAGES: Record<string, { title: string; body: string; to: ("employee" | "manager")[]; email?: ("employee" | "manager")[]; hr?: boolean }> = {
  SELF_ASSESSMENT_STARTED: { title: "Self-assessment started", body: "The employee has started their self-assessment.", to: ["manager"] },
  SELF_ASSESSMENT_SUBMITTED: {
    title: "Appraisal submitted",
    body: "The employee has submitted their self-assessment for review.",
    to: ["manager"],
    email: ["manager"],
  },
  SELF_ASSESSMENT_RECALLED: {
    title: "Self-assessment recalled",
    body: "The employee recalled their self-assessment to make changes. You will be notified when it is resubmitted.",
    to: ["manager"],
  },
  WORKPLAN_APPROVED: {
    title: "Work plan approved",
    body: "Both parties approved the work plan. The appraisal is now in progress.",
    to: ["employee", "manager"],
  },
  COMPLETED: { title: "Appraisal complete", body: "HR has completed the appraisal. It is now read-only.", to: ["employee", "manager"] },
  READY_FOR_HR: { title: "Appraisal ready for HR review", body: "An appraisal is fully signed and waiting in the HR Review queue.", to: [], hr: true },
};

export interface SweepSummary {
  checked: number;
  dispatched: number;
  skipped: "not_installed" | null;
}

export async function sweepMissedNotifications(supabase: SupabaseClient, now: Date = new Date()): Promise<SweepSummary> {
  const summary: SweepSummary = { checked: 0, dispatched: 0, skipped: null };
  const { data: state, error: stateErr } = await supabase
    .from("notification_outbox_state")
    .select("sweep_from")
    .eq("id", true)
    .maybeSingle();
  if (stateErr || !state) return { ...summary, skipped: "not_installed" };

  const windowStart = new Date(now.getTime() - SWEEP_WINDOW_HOURS * 3_600_000);
  const sweepFrom = new Date(String((state as { sweep_from: string }).sweep_from));
  const lower = (sweepFrom > windowStart ? sweepFrom : windowStart).toISOString();
  const upper = new Date(now.getTime() - SWEEP_GRACE_MINUTES * 60_000).toISOString();

  const { data: rows, error } = await supabase
    .from("appraisal_timeline")
    .select("id, appraisal_id, from_status, to_status, changed_at")
    .gt("changed_at", lower)
    .lte("changed_at", upper)
    .order("changed_at")
    .limit(SWEEP_LIMIT);
  if (error) throw new Error(error.message);

  const relevant = ((rows ?? []) as { id: string; appraisal_id: string; from_status: string | null; to_status: string }[])
    .map((r) => ({ ...r, event: TRANSITION_EVENTS[`${r.from_status ?? ""}>${r.to_status}`] as WorkflowEvent | undefined }))
    .filter((r): r is typeof r & { event: WorkflowEvent } => !!r.event && !!MESSAGES[r.event]);
  summary.checked = relevant.length;
  if (relevant.length === 0) return summary;

  const { data: appraisals, error: appErr } = await supabase
    .from("appraisals")
    .select("id, employee_id, manager_employee_id, cycle_id")
    .in("id", [...new Set(relevant.map((r) => r.appraisal_id))]);
  if (appErr) throw new Error(appErr.message);
  const byId = new Map(((appraisals ?? []) as { id: string; employee_id: string; manager_employee_id: string | null; cycle_id: string | null }[]).map((a) => [a.id, a]));

  for (const row of relevant) {
    const appraisal = byId.get(row.appraisal_id);
    if (!appraisal) continue;
    const m = MESSAGES[row.event];
    const party = (r: "employee" | "manager") => (r === "employee" ? appraisal.employee_id : appraisal.manager_employee_id);
    await dispatchWorkflowEvent(
      supabase,
      row.event,
      {
        appraisal,
        inApp: m.to.map(party),
        hr: m.hr,
        email: (m.email ?? []).map((r) => ({ employeeId: party(r), role: r })),
        ref: `T:${row.id}`,
        title: m.title,
        body: m.body,
        metadata: { rebuilt: true },
      },
      now
    );
    summary.dispatched++;
  }
  await supabase.from("notification_outbox_state").update({ last_swept_at: now.toISOString() }).eq("id", true);
  return summary;
}
