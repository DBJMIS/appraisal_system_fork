import type { SupabaseClient } from "@supabase/supabase-js";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { computePlanFingerprint } from "@/lib/workplan-plan-fields";
import { ManagementTrackError, resolveAppraisalManagementTrack } from "@/lib/management-track";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";
import type { AppraisalRow } from "@/lib/appraisal-access";

export type ApprovalRole = "EMPLOYEE" | "MANAGER";

/**
 * Off until HR approves it (docs/hr-decisions.md, B6-1): the party submitting the workplan may confirm, at submission,
 * that they agree with it, which records their approval so only the other party still has to approve.
 */
export function isWorkplanSubmitApprovalEnabled(): boolean {
  return process.env.WORKPLAN_SUBMIT_APPROVAL_ENABLED === "true";
}

export type ApprovalOutcome =
  | { ok: true; status: "PENDING_APPROVAL" | "IN_PROGRESS"; bothApproved: boolean }
  | { ok: false; httpStatus: number; error: string; code?: string };

const STALE = {
  ok: false as const,
  httpStatus: 409,
  code: "STALE_APPROVAL",
  error:
    "The workplan has changed since the other party approved it. Return the workplan for changes so that both parties approve the same version.",
};

/**
 * Records one party's approval of the workplan as it stands now. Each approval carries a fingerprint of the plan; the
 * appraisal moves to IN_PROGRESS only when both approvals are for the same plan, and the management track is frozen
 * at that moment (docs/workflow-control-matrix.md sections 6 and 10). The caller has already checked that the user
 * may approve in this role and that the appraisal is in PENDING_APPROVAL.
 */
export async function recordWorkplanApproval(
  supabase: SupabaseClient,
  input: {
    appraisal: AppraisalRow;
    role: ApprovalRole;
    userId: string;
    actorEmployeeId: string | null;
    comment: string | null;
    source: "approve" | "submit";
  }
): Promise<ApprovalOutcome> {
  const { appraisal, role, userId } = input;
  const appraisalId = appraisal.id;

  let fingerprint: string;
  try {
    fingerprint = await computePlanFingerprint(supabase, appraisalId);
  } catch (err) {
    console.error("[workplan-approval] fingerprint failed", err instanceof Error ? err.message : err);
    return { ok: false, httpStatus: 500, error: "Could not read the workplan. Please try again." };
  }

  const { data: existing, error: exErr } = await supabase
    .from("appraisal_approvals")
    .select("role, workplan_fingerprint")
    .eq("appraisal_id", appraisalId);
  if (exErr) {
    if (exErr.code === "42703") {
      return {
        ok: false,
        httpStatus: 503,
        code: "WORKFLOW_UNAVAILABLE",
        error: "Approvals are unavailable until the database update (migration 0082) is applied.",
      };
    }
    return { ok: false, httpStatus: 500, error: "Could not read approvals. Please try again." };
  }
  const approvals = (existing ?? []) as { role: string; workplan_fingerprint: string | null }[];
  if (approvals.some((a) => a.role === role)) {
    return { ok: false, httpStatus: 409, code: "ALREADY_APPROVED", error: "You have already approved this workplan." };
  }
  const other = approvals.find((a) => a.role !== role);
  if (other && other.workplan_fingerprint !== fingerprint) return STALE;

  const { error: insErr } = await supabase.from("appraisal_approvals").insert({
    appraisal_id: appraisalId,
    approved_by: userId,
    role,
    comment: input.comment,
    workplan_fingerprint: fingerprint,
  });
  if (insErr) {
    if (insErr.code === "23505") {
      return { ok: false, httpStatus: 409, code: "ALREADY_APPROVED", error: "This workplan has already been approved in this role." };
    }
    console.error("[workplan-approval] insert failed", insErr.code);
    return { ok: false, httpStatus: 500, error: "Could not record the approval. Please try again." };
  }

  const who = role === "EMPLOYEE" ? "Employee" : "Manager";
  await supabase.from("appraisal_audit").insert({
    appraisal_id: appraisalId,
    action_type: "approval",
    actor_id: userId,
    summary: input.source === "submit" ? `${who} approved workplan when submitting it` : `${who} approved workplan`,
    detail: { role, workplan_fingerprint: fingerprint, actor_employee_id: input.actorEmployeeId, source: input.source },
  });

  // Re-read after recording: when both parties approve at the same moment, neither saw the other beforehand, and
  // whichever request finishes second must still move the appraisal on (the database applies it only once)
  const withdrawOwn = () => supabase.from("appraisal_approvals").delete().eq("appraisal_id", appraisalId).eq("role", role);
  const { data: recorded, error: recErr } = await supabase
    .from("appraisal_approvals")
    .select("role, workplan_fingerprint")
    .eq("appraisal_id", appraisalId);
  if (recErr) {
    return { ok: false, httpStatus: 500, error: "Your approval was recorded. Refresh the page to see the workplan status." };
  }
  const counterpart = ((recorded ?? []) as { role: string; workplan_fingerprint: string | null }[]).find((a) => a.role !== role);
  if (!counterpart) return { ok: true, status: "PENDING_APPROVAL", bothApproved: false };
  if (counterpart.workplan_fingerprint !== fingerprint) {
    await withdrawOwn();
    return STALE;
  }

  let managementTrack: boolean;
  try {
    managementTrack = await resolveAppraisalManagementTrack(
      appraisal as { employee_id: string; is_management?: boolean | null; management_track?: boolean | null }
    );
  } catch (err) {
    // Leave no half-approved state: the approval just recorded is withdrawn
    await withdrawOwn();
    if (err instanceof ManagementTrackError) {
      return {
        ok: false,
        httpStatus: 503,
        code: "TRACK_UNAVAILABLE",
        error: "The employee's management track could not be confirmed from HR. Try again later.",
      };
    }
    throw err;
  }

  const transition = await transitionStatus(supabase, appraisalId, "IN_PROGRESS", userId, "Both parties approved workplan", {
    expectedFrom: "PENDING_APPROVAL",
    managementTrack,
    detail: { workplan_fingerprint: fingerprint, management_track: managementTrack },
  });
  if (transition.error) {
    if (transition.code === "STATUS_MISMATCH" && transition.current === "IN_PROGRESS") {
      // the other party's simultaneous request already moved the appraisal on
      return { ok: true, status: "IN_PROGRESS", bothApproved: true };
    }
    await withdrawOwn();
    return { ok: false, httpStatus: transitionHttpStatus(transition.code), error: transition.error, code: transition.code };
  }

  await notifyAppraisalParties(
    appraisal,
    { event: "WORKPLAN_APPROVED", title: "Work plan approved", body: "Both parties approved the work plan. The appraisal is now in progress." },
    supabase
  );
  return { ok: true, status: "IN_PROGRESS", bothApproved: true };
}
