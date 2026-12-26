/**
 * Formal Mid-Year Review notifications (in-app + email). Informal check-ins keep their existing
 * notifications in the check-in routes. Server-only.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { dispatchWorkflowEvent } from "@/lib/notify/dispatch";
import type { WorkflowEvent } from "@/lib/notify/matrix";
import { LOCKED_CYCLE_STATUSES, fiscalYearLabel, formatMidyearDate } from "@/lib/midyear-config";
import { midyearMessages, type MidyearMessage } from "@/lib/midyear-messages";

export { midyearMessages };
export type { MidyearMessage, MidyearNoticeKind } from "@/lib/midyear-messages";

interface AppraisalParties {
  employee_id: string;
  manager_employee_id: string | null;
  cycle_id?: string | null;
}

interface Party {
  employeeId: string;
  name: string;
  email: string | null;
}

interface NoticeContext {
  fiscalYear: string | null;
  dueDate: string | null;
  employee: Party;
  manager: Party | null;
}

async function loadContext(supabase: SupabaseClient, appraisal: AppraisalParties): Promise<NoticeContext> {
  const ids = [appraisal.employee_id, appraisal.manager_employee_id].filter(Boolean) as string[];
  const [{ data: people }, { data: cycle }] = await Promise.all([
    supabase.from("employees").select("employee_id, full_name, email").in("employee_id", ids),
    appraisal.cycle_id
      ? supabase.from("appraisal_cycles").select("fiscal_year, midyear_due_date").eq("id", appraisal.cycle_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const byId = new Map(
    ((people ?? []) as { employee_id: string; full_name?: string | null; email?: string | null }[]).map((p) => [p.employee_id, p])
  );
  const party = async (employeeId: string, fallbackName: string): Promise<Party> => {
    const row = byId.get(employeeId);
    let email = row?.email ?? null;
    if (!email) {
      const { data: appUser } = await supabase.from("app_users").select("email").eq("employee_id", employeeId).limit(1).maybeSingle();
      email = (appUser as { email?: string | null } | null)?.email ?? null;
    }
    return { employeeId, name: row?.full_name ?? fallbackName, email };
  };
  const c = cycle as { fiscal_year?: string | null; midyear_due_date?: string | null } | null;
  return {
    fiscalYear: fiscalYearLabel(c?.fiscal_year),
    dueDate: formatMidyearDate(c?.midyear_due_date ?? null),
    employee: await party(appraisal.employee_id, "Employee"),
    manager: appraisal.manager_employee_id ? await party(appraisal.manager_employee_id, "Manager") : null,
  };
}

const MIDYEAR_EVENTS: Record<MidyearMessage["kind"], WorkflowEvent> = {
  midyear_window_open: "MIDYEAR_WINDOW_OPEN",
  midyear_ready: "MIDYEAR_READY",
  midyear_submitted: "MIDYEAR_SUBMITTED",
  midyear_completed: "MIDYEAR_COMPLETED",
  midyear_reopened: "MIDYEAR_REOPENED",
  midyear_revision_completed: "MIDYEAR_REVISION_COMPLETED",
};

/**
 * In-app + email to one party through the workflow dispatcher: one notification per party per event reference, the
 * email recorded in the delivery ledger and retried if it fails. Never throws.
 */
async function deliver(
  supabase: SupabaseClient,
  appraisal: AppraisalParties & { id: string },
  to: Party,
  role: "employee" | "manager",
  message: MidyearMessage,
  meta: { checkInId?: string | null; ref: string }
): Promise<void> {
  await dispatchWorkflowEvent(supabase, MIDYEAR_EVENTS[message.kind], {
    appraisal,
    inApp: [to.employeeId],
    email: [{ employeeId: to.employeeId, role }],
    ref: meta.ref,
    title: message.title,
    body: message.body,
    type:
      message.kind === "midyear_submitted"
        ? "checkin.completed"
        : message.kind === "midyear_completed" || message.kind === "midyear_revision_completed"
          ? "system.announcement"
          : "checkin.requested",
    metadata: { check_in_id: meta.checkInId ?? null, kind: message.kind },
  });
}

/** Reopening and revision can repeat for one check-in; each occurrence is its own event. */
const occurrence = () => new Date().toISOString().slice(0, 19);

type NotifyParams = { appraisalId: string; checkInId: string; appraisal: AppraisalParties };

const target = (p: NotifyParams) => ({ ...p.appraisal, id: p.appraisalId });

/** Manager initiated the formal review → employee. */
export async function notifyMidyearReady(supabase: SupabaseClient, p: NotifyParams): Promise<void> {
  try {
    const ctx = await loadContext(supabase, p.appraisal);
    await deliver(supabase, target(p), ctx.employee, "employee", midyearMessages.ready({ fiscalYear: ctx.fiscalYear }), {
      checkInId: p.checkInId,
      ref: `M:${p.checkInId}:ready`,
    });
  } catch (err) {
    console.error("[midyear-notifications] ready notice failed:", err);
  }
}

/** Employee submitted → manager. */
export async function notifyMidyearSubmitted(supabase: SupabaseClient, p: NotifyParams): Promise<void> {
  try {
    const ctx = await loadContext(supabase, p.appraisal);
    if (!ctx.manager) return;
    await deliver(
      supabase,
      target(p),
      ctx.manager,
      "manager",
      midyearMessages.submitted({ fiscalYear: ctx.fiscalYear, employeeName: ctx.employee.name }),
      { checkInId: p.checkInId, ref: `M:${p.checkInId}:submitted` }
    );
  } catch (err) {
    console.error("[midyear-notifications] submitted notice failed:", err);
  }
}

/** Review completed → employee. */
export async function notifyMidyearCompleted(supabase: SupabaseClient, p: NotifyParams): Promise<void> {
  try {
    const ctx = await loadContext(supabase, p.appraisal);
    await deliver(supabase, target(p), ctx.employee, "employee", midyearMessages.completed({ fiscalYear: ctx.fiscalYear }), {
      checkInId: p.checkInId,
      ref: `M:${p.checkInId}:completed`,
    });
  } catch (err) {
    console.error("[midyear-notifications] completed notice failed:", err);
  }
}

/** Completed review reopened for revision → manager and employee. The reason is shown in-app only. */
export async function notifyMidyearReopened(supabase: SupabaseClient, p: NotifyParams & { reason: string }): Promise<void> {
  try {
    const ctx = await loadContext(supabase, p.appraisal);
    const base = { fiscalYear: ctx.fiscalYear, reason: p.reason, employeeName: ctx.employee.name };
    const meta = { checkInId: p.checkInId, ref: `M:${p.checkInId}:reopened:${occurrence()}` };
    if (ctx.manager) await deliver(supabase, target(p), ctx.manager, "manager", midyearMessages.reopened({ ...base, audience: "manager" }), meta);
    await deliver(supabase, target(p), ctx.employee, "employee", midyearMessages.reopened({ ...base, audience: "employee" }), meta);
  } catch (err) {
    console.error("[midyear-notifications] reopened notice failed:", err);
  }
}

/** Revised review completed → employee. */
export async function notifyMidyearRevisionCompleted(supabase: SupabaseClient, p: NotifyParams): Promise<void> {
  try {
    const ctx = await loadContext(supabase, p.appraisal);
    await deliver(supabase, target(p), ctx.employee, "employee", midyearMessages.revisionCompleted({ fiscalYear: ctx.fiscalYear }), {
      checkInId: p.checkInId,
      ref: `M:${p.checkInId}:revised:${occurrence()}`,
    });
  } catch (err) {
    console.error("[midyear-notifications] revision completed notice failed:", err);
  }
}

// ── Window-open notices ──────────────────────────────────────────────────────

export interface WindowNoticeSummary {
  openCycles: number;
  eligible: number;
  sent: number;
  alreadyNotified: number;
  failed: number;
}

const isDuplicate = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "23505" || /duplicate key|unique/i.test(e.message ?? ""));

/**
 * Tells each manager, once per appraisal, that the Mid-Year Review window is open. Eligible appraisals
 * are IN_PROGRESS in a cycle whose window has opened and not passed its due date, with no formal review
 * yet. The midyear_window_notices ledger (unique per appraisal and recipient) is claimed before sending,
 * so repeated or concurrent runs never notify twice.
 */
export async function sendMidyearWindowNotices(
  supabase: SupabaseClient,
  opts: { today: string; cycleId?: string | null }
): Promise<WindowNoticeSummary> {
  const summary: WindowNoticeSummary = { openCycles: 0, eligible: 0, sent: 0, alreadyNotified: 0, failed: 0 };

  let cycleQuery = supabase
    .from("appraisal_cycles")
    .select("id, status, midyear_review_enabled, midyear_window_start, midyear_due_date")
    .eq("midyear_review_enabled", true);
  if (opts.cycleId) cycleQuery = cycleQuery.eq("id", opts.cycleId);
  const { data: cycles, error: cycleErr } = await cycleQuery;
  if (cycleErr) throw new Error(cycleErr.message);

  const openCycleIds = ((cycles ?? []) as {
    id: string;
    status?: string | null;
    midyear_window_start?: string | null;
    midyear_due_date?: string | null;
  }[])
    .filter(
      (c) =>
        !LOCKED_CYCLE_STATUSES.includes(String(c.status ?? "").toLowerCase()) &&
        !!c.midyear_window_start &&
        c.midyear_window_start <= opts.today &&
        (!c.midyear_due_date || opts.today <= c.midyear_due_date)
    )
    .map((c) => c.id);
  summary.openCycles = openCycleIds.length;
  if (openCycleIds.length === 0) return summary;

  const { data: appraisals, error: appErr } = await supabase
    .from("appraisals")
    .select("id, employee_id, manager_employee_id, cycle_id, status")
    .in("cycle_id", openCycleIds)
    .eq("status", "IN_PROGRESS");
  if (appErr) throw new Error(appErr.message);
  const candidates = ((appraisals ?? []) as (AppraisalParties & { id: string })[]).filter((a) => !!a.manager_employee_id);
  if (candidates.length === 0) return summary;
  const ids = candidates.map((a) => a.id);

  const [{ data: formal, error: formalErr }, { data: ledger, error: ledgerErr }] = await Promise.all([
    supabase.from("check_ins").select("appraisal_id, status").in("appraisal_id", ids).in("review_mode", ["FORMAL", "FORMAL_SCORED"]),
    supabase.from("midyear_window_notices").select("appraisal_id, recipient_employee_id").in("appraisal_id", ids),
  ]);
  if (formalErr) throw new Error(formalErr.message);
  if (ledgerErr) throw new Error(ledgerErr.message);
  const started = new Set(
    ((formal ?? []) as { appraisal_id: string; status: string }[]).filter((f) => f.status !== "CANCELLED").map((f) => f.appraisal_id)
  );
  const notified = new Set(
    ((ledger ?? []) as { appraisal_id: string; recipient_employee_id: string }[]).map((l) => `${l.appraisal_id}|${l.recipient_employee_id}`)
  );

  for (const a of candidates) {
    if (started.has(a.id)) continue;
    summary.eligible++;
    const recipient = a.manager_employee_id as string;
    if (notified.has(`${a.id}|${recipient}`)) {
      summary.alreadyNotified++;
      continue;
    }
    const { error: claimErr } = await supabase
      .from("midyear_window_notices")
      .insert({ appraisal_id: a.id, cycle_id: a.cycle_id ?? null, recipient_employee_id: recipient });
    if (claimErr) {
      if (isDuplicate(claimErr)) summary.alreadyNotified++;
      else summary.failed++;
      continue;
    }
    try {
      const ctx = await loadContext(supabase, a);
      if (ctx.manager) {
        await deliver(
          supabase,
          a,
          ctx.manager,
          "manager",
          midyearMessages.windowOpen({ fiscalYear: ctx.fiscalYear, employeeName: ctx.employee.name, dueDate: ctx.dueDate }),
          { ref: `W:${a.id}:${recipient}` }
        );
      }
      summary.sent++;
    } catch (err) {
      console.error("[midyear-notifications] window notice failed:", err);
      summary.failed++;
    }
  }
  return summary;
}
