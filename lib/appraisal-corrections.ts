import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * HR corrections on an appraisal in HR Review (migration 0084, docs/hr-correction-workflow.md).
 * Recording a correction holds the appraisal in HR Review until HR resolves it. Returning it to the supervisor is a
 * separate, switched-off step: it re-opens a signed appraisal, which needs an HR policy decision first.
 */

export const CORRECTION_ISSUE_TYPES = ["ADMINISTRATIVE", "ASSESSMENT", "SIGNATURE_AGREEMENT", "DATA_INTEGRITY"] as const;
export type CorrectionIssueType = (typeof CORRECTION_ISSUE_TYPES)[number];
export type CorrectionNextRole = "HR" | "SUPERVISOR" | "SYSTEM_OWNER";

export const CORRECTION_ISSUE_INFO: Record<
  CorrectionIssueType,
  { label: string; description: string; nextRole: CorrectionNextRole; mayReturn: boolean }
> = {
  ADMINISTRATIVE: {
    label: "Administrative",
    description: "Details HR can put right without changing the assessment, such as a missing HR recommendation or a wrong record outside the scores.",
    nextRole: "HR",
    mayReturn: false,
  },
  ASSESSMENT: {
    label: "Assessment",
    description: "A result, rating or comment in the assessment is wrong and the supervisor has to change it. The appraisal will need to be signed again.",
    nextRole: "SUPERVISOR",
    mayReturn: true,
  },
  SIGNATURE_AGREEMENT: {
    label: "Signature or agreement",
    description: "The signed document or its signers do not match the appraisal. The appraisal will need to be signed again.",
    nextRole: "SUPERVISOR",
    mayReturn: true,
  },
  DATA_INTEGRITY: {
    label: "Data integrity (MIS)",
    description: "Stored data is inconsistent and the system owner (MIS) has to investigate before HR can continue.",
    nextRole: "SYSTEM_OWNER",
    mayReturn: false,
  },
};

export const CORRECTION_NEXT_ROLE_LABELS: Record<CorrectionNextRole, string> = {
  HR: "HR",
  SUPERVISOR: "Supervisor",
  SYSTEM_OWNER: "System owner (MIS)",
};

/** Off until HR approves re-opening a signed appraisal (docs/hr-decisions.md, B6-3). */
export function isHrReturnForCorrectionEnabled(): boolean {
  return process.env.HR_RETURN_FOR_CORRECTION_ENABLED === "true";
}

export function isCorrectionIssueType(value: unknown): value is CorrectionIssueType {
  return typeof value === "string" && (CORRECTION_ISSUE_TYPES as readonly string[]).includes(value);
}

export const CORRECTION_REASON_MIN = 10;

export interface AppraisalCorrection {
  id: string;
  appraisal_id: string;
  issue_type: CorrectionIssueType;
  reason: string;
  finalisation_blocker: string | null;
  original_status: string;
  returned_to_status: string | null;
  next_responsible_role: CorrectionNextRole;
  next_responsible_employee_id: string | null;
  agreement_id: string | null;
  score_snapshot_id: string | null;
  status: "OPEN" | "RESOLVED";
  raised_by: string;
  raised_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
}

export type CorrectionResult =
  | { ok: true; id: string; returned?: boolean }
  | { ok: false; status: number; code: string; error: string };

const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

const OPEN_REFUSALS: Record<string, { status: number; error: string }> = {
  NOT_FOUND: { status: 404, error: "Appraisal not found." },
  STATUS_MISMATCH: { status: 409, error: "The appraisal is no longer in HR Review. Refresh the page to see its current stage." },
  RETURN_NOT_ALLOWED: { status: 400, error: "Only assessment or signature issues can be returned to the supervisor." },
  CORRECTION_ALREADY_OPEN: { status: 409, error: "A correction is already open on this appraisal. Resolve it before raising another." },
};

const RESOLVE_REFUSALS: Record<string, { status: number; error: string }> = {
  NOT_FOUND: { status: 404, error: "Correction not found." },
  NOTE_REQUIRED: { status: 400, error: `Describe how the issue was resolved (at least ${CORRECTION_REASON_MIN} characters).` },
  ALREADY_RESOLVED: { status: 409, error: "This correction has already been resolved." },
  NOT_BACK_IN_HR_REVIEW: {
    status: 409,
    error: "The appraisal has not come back to HR Review yet. It can be resolved once the corrected appraisal has been signed again.",
  },
};

function unavailable(): CorrectionResult {
  return {
    ok: false,
    status: 503,
    code: "CORRECTIONS_UNAVAILABLE",
    error: "HR corrections are unavailable until the database update (migration 0084) is applied. Contact the system administrator.",
  };
}

export async function openCorrection(
  supabase: SupabaseClient,
  input: {
    appraisalId: string;
    issueType: CorrectionIssueType;
    reason: string;
    blocker: string | null;
    nextEmployeeId: string | null;
    returnToSupervisor: boolean;
    actor: string;
  }
): Promise<CorrectionResult> {
  const info = CORRECTION_ISSUE_INFO[input.issueType];
  const { data, error } = await supabase.rpc("open_appraisal_correction", {
    p_appraisal_id: input.appraisalId,
    p_issue_type: input.issueType,
    p_reason: input.reason,
    p_blocker: input.blocker,
    p_next_role: info.nextRole,
    p_next_employee: info.nextRole === "SUPERVISOR" ? input.nextEmployeeId : null,
    p_return_to_supervisor: input.returnToSupervisor,
    p_actor: input.actor,
  });
  if (error) {
    if (MISSING_FUNCTION_CODES.has(String(error.code ?? ""))) return unavailable();
    if (String(error.code ?? "") === "23505") return { ok: false, code: "CORRECTION_ALREADY_OPEN", ...OPEN_REFUSALS.CORRECTION_ALREADY_OPEN };
    console.error("[appraisal-corrections] open failed", { appraisalId: input.appraisalId, code: error.code });
    return { ok: false, status: 500, code: "DB_ERROR", error: "The correction could not be recorded. Nothing was changed. Please try again." };
  }
  const result = (data ?? {}) as { ok?: boolean; code?: string; id?: string; returned?: boolean };
  if (!result.ok) {
    const code = result.code ?? "DB_ERROR";
    const refusal = OPEN_REFUSALS[code] ?? { status: 409, error: "The correction could not be recorded." };
    return { ok: false, code, ...refusal };
  }
  return { ok: true, id: String(result.id), returned: result.returned === true };
}

export async function resolveCorrection(
  supabase: SupabaseClient,
  input: { correctionId: string; note: string; actor: string }
): Promise<CorrectionResult> {
  const { data, error } = await supabase.rpc("resolve_appraisal_correction", {
    p_correction_id: input.correctionId,
    p_note: input.note,
    p_actor: input.actor,
  });
  if (error) {
    if (MISSING_FUNCTION_CODES.has(String(error.code ?? ""))) return unavailable();
    console.error("[appraisal-corrections] resolve failed", { correctionId: input.correctionId, code: error.code });
    return { ok: false, status: 500, code: "DB_ERROR", error: "The correction could not be resolved. Nothing was changed. Please try again." };
  }
  const result = (data ?? {}) as { ok?: boolean; code?: string; id?: string };
  if (!result.ok) {
    const code = result.code ?? "DB_ERROR";
    const refusal = RESOLVE_REFUSALS[code] ?? { status: 409, error: "The correction could not be resolved." };
    return { ok: false, code, ...refusal };
  }
  return { ok: true, id: String(result.id) };
}

export async function loadCorrections(supabase: SupabaseClient, appraisalId: string): Promise<AppraisalCorrection[]> {
  const { data, error } = await supabase
    .from("appraisal_corrections")
    .select("*")
    .eq("appraisal_id", appraisalId)
    .order("raised_at", { ascending: false });
  if (error) {
    // Before migration 0084 the table does not exist; there is nothing to show.
    if (String(error.code ?? "") === "42P01" || String(error.code ?? "") === "PGRST205") return [];
    throw new Error(error.message);
  }
  return (data ?? []) as AppraisalCorrection[];
}
