import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { recordAgreementAudit, withdrawCurrentAgreement } from "@/lib/signoff-agreements";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const comment = String(body?.comment ?? body?.reason ?? "").trim().slice(0, 2000);

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "dispute");
    if (!loaded.ok) return loaded.response;

    // The disputed agreement must not remain signable: withdraw it before returning to the manager.
    const withdrawal = await withdrawCurrentAgreement(supabase, appraisalId, {
      reason: "Disputed by the employee",
      actorId: user.id,
      kind: "disputed",
    });
    if (!withdrawal.ok) return NextResponse.json({ error: withdrawal.error }, { status: withdrawal.status });
    if (!withdrawal.withdrawn && withdrawal.current?.status === "SIGNED") {
      return NextResponse.json(
        { error: "All signatures have already been completed. Refresh the page.", code: "ALREADY_SIGNED" },
        { status: 409 }
      );
    }

    const note = comment ? `Dispute: ${comment}` : "Returned to manager";
    const transition = await transitionStatus(supabase, appraisalId, "MANAGER_REVIEW", user.id, note, {
      expectedFrom: "PENDING_SIGNOFF",
      detail: { kind: "dispute" },
    });

    if (transition.error) {
      if (transition.code !== "STATUS_MISMATCH" || transition.current !== "MANAGER_REVIEW") {
        return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
      }
      // The provider cancellation already returned the appraisal; keep the employee's dispute on record.
      await recordAgreementAudit(supabase, {
        appraisalId,
        actor: user.id,
        summary: note,
        detail: { kind: "dispute" },
      });
    }

    await notifyAppraisalParties(
      loaded.appraisal,
      {
        event: "DISPUTED",
        title: "Appraisal disputed",
        body: comment
          ? `The employee disputed the appraisal and it has returned to supervisor review: ${comment}`
          : "The employee disputed the appraisal and it has returned to supervisor review.",
        to: ["manager"],
      },
      supabase
    );

    return NextResponse.json({ success: true, status: "MANAGER_REVIEW" });
  } catch (err) {
    console.error("[dispute] failed", { error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "The dispute could not be recorded. Please try again." }, { status: 500 });
  }
}
