import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentAgreement, signedChainBlocker } from "@/lib/signoff-agreements";
import { loadCurrentFinalScore } from "@/lib/appraisal-score-snapshot";

export type FinalisationBlocker = { code: string; message: string };

/**
 * Whether the signatures needed to close an appraisal exist: the current agreement is SIGNED by the signers it was
 * sent to, and was generated from the current FINAL score revision; or, for a legacy appraisal that went through
 * HOD_REVIEW, the head of department's portal sign-off is recorded.
 */
export async function signatureBlocker(
  supabase: SupabaseClient,
  appraisal: { id: string; employee_id: string }
): Promise<FinalisationBlocker | null> {
  const appraisalId = appraisal.id;
  const agreement = await getCurrentAgreement(supabase, appraisalId);
  if (agreement) {
    if (agreement.status !== "SIGNED") {
      return {
        code: "SIGNATURES_INCOMPLETE",
        message: "The current e-signature agreement is not fully signed. Refresh the sign-off status, or ask the supervisor to resend it.",
      };
    }
    const chainProblem = signedChainBlocker(agreement, appraisal);
    if (chainProblem) return { code: "SIGNER_CHAIN_INVALID", message: `${chainProblem} Ask the system owner to investigate.` };
    // Every agreement created by this release is linked to the FINAL snapshot written before it was sent.
    // Production currently has no agreements, so a missing link is refused rather than treated as a historical exception.
    if (!agreement.score_snapshot_id) {
      return {
        code: "SCORE_SNAPSHOT_MISMATCH",
        message: "The signed document is not linked to the appraisal's official score record. Ask the system owner to investigate.",
      };
    }
    const finalScore = await loadCurrentFinalScore(supabase, appraisalId);
    if (!finalScore || finalScore.id !== agreement.score_snapshot_id) {
      return {
        code: "SCORE_SNAPSHOT_MISMATCH",
        message: "The signed document does not match the appraisal's current final score record. Ask the system owner to investigate.",
      };
    }
    return null;
  }
  const { data, error } = await supabase
    .from("appraisal_signoffs")
    .select("id")
    .eq("appraisal_id", appraisalId)
    .eq("stage", "HOD_REVIEW")
    .eq("role", "HOD")
    .limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0
    ? null
    : { code: "SIGNATURES_INCOMPLETE", message: "No signed sign-off agreement exists for this appraisal, so it cannot be completed." };
}

/**
 * Whether both workplan approvals are on record. Workplans approved through the retired approve_workplan database
 * function have no approval rows; for those the workplan's own "approved" status is the record.
 */
export async function approvalBlocker(supabase: SupabaseClient, appraisalId: string): Promise<FinalisationBlocker | null> {
  const { data: approvals, error } = await supabase.from("appraisal_approvals").select("role").eq("appraisal_id", appraisalId);
  if (error) throw new Error(error.message);
  const roles = new Set((approvals ?? []).map((a: { role?: string | null }) => String(a.role ?? "").toUpperCase()));
  if (roles.has("EMPLOYEE") && roles.has("MANAGER")) return null;
  const { data: workplan, error: wpErr } = await supabase.from("workplans").select("status").eq("appraisal_id", appraisalId).maybeSingle();
  if (wpErr) throw new Error(wpErr.message);
  return String(workplan?.status ?? "").toLowerCase() === "approved"
    ? null
    : {
        code: "APPROVALS_MISSING",
        message:
          "The workplan approvals by the employee and the supervisor are not on record, so the appraisal cannot be completed. Ask the system owner to investigate.",
      };
}

/** An open HR correction (lib/appraisal-corrections.ts) holds the appraisal in HR Review until HR resolves it. */
export async function openCorrectionBlocker(supabase: SupabaseClient, appraisalId: string): Promise<FinalisationBlocker | null> {
  const { data, error } = await supabase
    .from("appraisal_corrections")
    .select("id")
    .eq("appraisal_id", appraisalId)
    .eq("status", "OPEN")
    .limit(1);
  if (error) {
    // Before migration 0084 the table does not exist, so no correction can be open.
    if (String(error.code ?? "") === "42P01" || String(error.code ?? "") === "PGRST205") return null;
    throw new Error(error.message);
  }
  return (data ?? []).length > 0
    ? { code: "CORRECTION_OPEN", message: "An HR correction is open on this appraisal. Resolve it before completing the appraisal." }
    : null;
}

/** Everything that stops HR completing the appraisal now, in the order HR should deal with it. */
export async function finalisationBlockers(
  supabase: SupabaseClient,
  appraisal: { id: string; employee_id: string }
): Promise<FinalisationBlocker[]> {
  const found = await Promise.all([
    openCorrectionBlocker(supabase, appraisal.id),
    approvalBlocker(supabase, appraisal.id),
    signatureBlocker(supabase, appraisal),
  ]);
  return found.filter((b): b is FinalisationBlocker => b !== null);
}
