/**
 * Appraisal workflow: transition rules and the single status writer.
 * The authoritative specification is docs/workflow-control-matrix.md.
 */

import type { AppraisalStatus } from "@/types/appraisal";
import type { SupabaseClient } from "@supabase/supabase-js";
import { statusConfig } from "@/lib/appraisal-status-display";

const label = (status: string | null | undefined) => statusConfig[String(status ?? "")]?.label ?? String(status ?? "");

/** Must equal public.appraisal_transition_allowed() in migration 0082 (tests/static/workflow-guards.test.ts). */
export const VALID_TRANSITIONS: Record<AppraisalStatus, AppraisalStatus[]> = {
  DRAFT: ["PENDING_APPROVAL", "CANCELLED"],
  PENDING_APPROVAL: ["IN_PROGRESS", "DRAFT", "CANCELLED"],
  IN_PROGRESS: ["SELF_ASSESSMENT", "DRAFT", "CANCELLED"],
  SELF_ASSESSMENT: ["MANAGER_REVIEW", "CANCELLED"],
  SUBMITTED: ["MANAGER_REVIEW"],
  MANAGER_REVIEW: ["SELF_ASSESSMENT", "PENDING_SIGNOFF", "CANCELLED"],
  PENDING_SIGNOFF: ["HR_REVIEW", "MANAGER_REVIEW"],
  // legacy records only: nothing moves an appraisal into HOD_REVIEW
  HOD_REVIEW: ["HR_REVIEW"],
  // MANAGER_REVIEW: only through open_appraisal_correction (lib/appraisal-corrections.ts), behind a switch
  HR_REVIEW: ["COMPLETE", "MANAGER_REVIEW"],
  COMPLETE: [],
  CANCELLED: [],
};

/** Off until the business confirms when an appraisal may be cancelled (docs/workflow-control-matrix.md, policy 2). */
export function isAppraisalCancellationEnabled(): boolean {
  return process.env.APPRAISAL_CANCELLATION_ENABLED === "true";
}

export class InvalidAppraisalTransitionError extends Error {
  readonly code = "INVALID_APPRAISAL_TRANSITION";
  constructor(
    public readonly current: AppraisalStatus,
    public readonly next: AppraisalStatus
  ) {
    super(
      `Invalid appraisal status transition: ${current} → ${next}. Allowed: ${(VALID_TRANSITIONS[current] ?? []).join(", ") || "none"}.`
    );
    this.name = "InvalidAppraisalTransitionError";
  }
}

export function isValidTransition(current: AppraisalStatus | string, next: AppraisalStatus | string): boolean {
  return (VALID_TRANSITIONS[current as AppraisalStatus] ?? []).includes(next as AppraisalStatus);
}

export function assertTransition(current: AppraisalStatus, next: AppraisalStatus): void {
  if (!isValidTransition(current, next)) throw new InvalidAppraisalTransitionError(current, next);
}

export interface TransitionOptions {
  /**
   * The status the caller validated against. The database refuses the change if the appraisal has moved since,
   * so a stale page or a repeated request can never apply a transition twice.
   */
  expectedFrom: AppraisalStatus;
  /** Extra context stored in appraisal_audit.detail. */
  detail?: Record<string, unknown>;
  /** Only on entering IN_PROGRESS: the management track to freeze for the rest of the cycle. */
  managementTrack?: boolean;
}

export type TransitionErrorCode =
  | "NOT_FOUND"
  | "STATUS_MISMATCH"
  | "CONFLICT"
  | "INVALID_TRANSITION"
  | "WORKFLOW_UNAVAILABLE"
  | "DB_ERROR";

export type TransitionResult = { error: string | null; code?: TransitionErrorCode; current?: string | null };

/** HTTP status for a refused transition. */
export function transitionHttpStatus(code: TransitionErrorCode | undefined): number {
  switch (code) {
    case "NOT_FOUND":
      return 404;
    case "WORKFLOW_UNAVAILABLE":
      return 503;
    case "DB_ERROR":
      return 500;
    default:
      return 409;
  }
}

const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

/**
 * The only code that changes appraisals.status. Runs public.transition_appraisal_status (migration 0082), which
 * changes the status and writes the timeline and audit rows in one transaction.
 *
 * `actor` is a user/employee id, or a non-UUID system actor such as "system:e-signature" (kept in detail.actor).
 * Authorisation is the caller's job; this function only enforces that the move is legal and current.
 */
export async function transitionStatus(
  supabase: SupabaseClient,
  appraisalId: string,
  toStatus: AppraisalStatus,
  actor: string,
  note: string | undefined,
  options: TransitionOptions
): Promise<TransitionResult> {
  const { expectedFrom } = options;
  if (!isValidTransition(expectedFrom, toStatus)) {
    return {
      error: `An appraisal cannot move from ${label(expectedFrom)} to ${label(toStatus)}.`,
      code: "INVALID_TRANSITION",
      current: expectedFrom,
    };
  }

  const { data, error } = await supabase.rpc("transition_appraisal_status", {
    p_appraisal_id: appraisalId,
    p_expected_from: expectedFrom,
    p_to_status: toStatus,
    p_actor: actor,
    p_note: note?.trim() ? note.trim() : null,
    p_detail: options.detail ?? null,
    p_management_track: options.managementTrack ?? null,
  });

  if (error) {
    if (MISSING_FUNCTION_CODES.has(String(error.code ?? ""))) {
      console.error("[appraisal-workflow] transition_appraisal_status is missing; apply migration 0082");
      return {
        error: "Workflow changes are unavailable until the database update (migration 0082) is applied. Contact the system administrator.",
        code: "WORKFLOW_UNAVAILABLE",
      };
    }
    console.error("[appraisal-workflow] status transition failed", { appraisalId, toStatus, code: error.code });
    return { error: "Could not update the appraisal status. Please try again.", code: "DB_ERROR" };
  }

  const result = (data ?? {}) as { ok?: boolean; code?: string; current?: string | null };
  if (result.ok) return { error: null };
  switch (result.code) {
    case "NOT_FOUND":
      return { error: "Appraisal not found", code: "NOT_FOUND" };
    case "INVALID_TRANSITION":
      return {
        error: `An appraisal cannot move from ${label(result.current ?? expectedFrom)} to ${label(toStatus)}.`,
        code: "INVALID_TRANSITION",
        current: result.current,
      };
    default:
      return {
        error: `This appraisal was updated by someone else${result.current ? ` and is now in ${label(result.current)}` : ""}. Refresh the page and try again.`,
        code: "STATUS_MISMATCH",
        current: result.current ?? null,
      };
  }
}

export type WorkflowRole = "EMPLOYEE" | "MANAGER" | "HOD" | "HR";

export type EditableField =
  | "workplan_structure"
  | "actual_ytd"
  | "self_rating"
  | "self_comments"
  | "manager_rating"
  | "manager_comments";

/** Client-side mirror of the field locks in lib/appraisal-access.ts, used only to enable controls. */
export function canEditField(
  field: EditableField,
  status: AppraisalStatus,
  userRole: WorkflowRole
): boolean {
  const draftBoth = status === "DRAFT" && (userRole === "EMPLOYEE" || userRole === "MANAGER");
  const rules: Record<EditableField, boolean> = {
    workplan_structure: draftBoth,
    actual_ytd: status === "SELF_ASSESSMENT" && userRole === "EMPLOYEE",
    self_rating: status === "SELF_ASSESSMENT" && userRole === "EMPLOYEE",
    self_comments: status === "SELF_ASSESSMENT" && userRole === "EMPLOYEE",
    manager_rating: status === "MANAGER_REVIEW" && userRole === "MANAGER",
    manager_comments: status === "MANAGER_REVIEW" && userRole === "MANAGER",
  };
  return rules[field] ?? false;
}
