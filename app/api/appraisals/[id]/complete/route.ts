import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { getCurrentAgreement, signedChainBlocker } from "@/lib/signoff-agreements";
import { loadCurrentFinalScore } from "@/lib/appraisal-score-snapshot";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * Whether the signatures needed to close an appraisal exist: the current agreement is SIGNED by the signers it was
 * sent to, and was generated from the current FINAL score revision; or, for a legacy appraisal that went through
 * HOD_REVIEW, the head of department's portal sign-off is recorded.
 */
async function finalisationBlocker(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  appraisal: { id: string; employee_id: string }
): Promise<{ code: string; message: string } | null> {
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
    // Agreements sent before migration 0083 carry no score link; their score is reported as unverified.
    if (agreement.score_snapshot_id) {
      const finalScore = await loadCurrentFinalScore(supabase, appraisalId);
      if (!finalScore || finalScore.id !== agreement.score_snapshot_id) {
        return {
          code: "SCORE_SNAPSHOT_MISMATCH",
          message: "The signed document does not match the appraisal's current final score record. Ask the system owner to investigate.",
        };
      }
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
async function approvalBlocker(supabase: ReturnType<typeof getSupabaseAdmin>, appraisalId: string): Promise<string | null> {
  const { data: approvals, error } = await supabase.from("appraisal_approvals").select("role").eq("appraisal_id", appraisalId);
  if (error) throw new Error(error.message);
  const roles = new Set((approvals ?? []).map((a: { role?: string | null }) => String(a.role ?? "").toUpperCase()));
  if (roles.has("EMPLOYEE") && roles.has("MANAGER")) return null;
  const { data: workplan, error: wpErr } = await supabase.from("workplans").select("status").eq("appraisal_id", appraisalId).maybeSingle();
  if (wpErr) throw new Error(wpErr.message);
  return String(workplan?.status ?? "").toLowerCase() === "approved"
    ? null
    : "The workplan approvals by the employee and the supervisor are not on record, so the appraisal cannot be completed. Ask the system owner to investigate.";
}

/** POST /api/appraisals/[id]/complete — HR closes a signed appraisal (HR_REVIEW → COMPLETE), never their own. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();
    const body = await req.json().catch(() => ({}));
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : "";

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "finalize");
    if (!loaded.ok) return loaded.response;

    let missingApprovals: string | null;
    let blocker: { code: string; message: string } | null;
    try {
      missingApprovals = await approvalBlocker(supabase, appraisalId);
      blocker = await finalisationBlocker(supabase, { id: appraisalId, employee_id: String(loaded.appraisal.employee_id) });
    } catch (err) {
      console.error("[complete] approval or signature check failed", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "Could not confirm the approvals and signatures. Please try again." }, { status: 500 });
    }
    if (missingApprovals) {
      return NextResponse.json({ error: missingApprovals, code: "APPROVALS_MISSING" }, { status: 409 });
    }
    if (blocker) {
      return NextResponse.json({ error: blocker.message, code: blocker.code }, { status: 409 });
    }

    const transition = await transitionStatus(supabase, appraisalId, "COMPLETE", user.id, note ? `Appraisal closed: ${note}` : "Appraisal closed", {
      expectedFrom: "HR_REVIEW",
    });
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    await notifyAppraisalParties(loaded.appraisal, {
      type: "appraisal.completed",
      title: "Appraisal complete",
      body: "HR has completed the appraisal. It is now read-only.",
    });

    return NextResponse.json({ success: true, status: "COMPLETE" });
  } catch (err) {
    console.error("[complete]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not complete the appraisal. Please try again." }, { status: 500 });
  }
}
