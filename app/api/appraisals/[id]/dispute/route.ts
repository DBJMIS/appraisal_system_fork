import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionStatus } from "@/lib/appraisal-workflow";
import { isAppraisalStatus } from "@/types/appraisal";
import { recordAgreementAudit, withdrawCurrentAgreement } from "@/lib/signoff-agreements";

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

    const { data: appraisal, error: appErr } = await supabase
      .from("appraisals")
      .select("id, status, employee_id")
      .eq("id", appraisalId)
      .single();

    if (appErr || !appraisal) {
      return NextResponse.json({ error: "Appraisal not found" }, { status: 404 });
    }

    const status = appraisal.status as string;
    if (!isAppraisalStatus(status) || status !== "PENDING_SIGNOFF") {
      return NextResponse.json(
        { error: "Appraisal must be in PENDING_SIGNOFF to raise dispute" },
        { status: 400 }
      );
    }

    if (appraisal.employee_id !== user.employee_id) {
      return NextResponse.json({ error: "Only the employee can raise a dispute" }, { status: 403 });
    }

    // The disputed agreement must not remain signable: withdraw it before returning to the manager.
    const withdrawal = await withdrawCurrentAgreement(supabase, appraisalId, {
      reason: "Disputed by the employee",
      actorId: user.id,
      kind: "disputed",
    });
    if (!withdrawal.ok) return NextResponse.json({ error: withdrawal.error }, { status: withdrawal.status });
    if (!withdrawal.withdrawn && withdrawal.current?.status === "SIGNED") {
      return NextResponse.json(
        { error: "All signatures have already been completed. Refresh the page." },
        { status: 409 }
      );
    }

    const note = comment ? `Dispute: ${comment}` : "Returned to manager";
    const { error: transErr, code } = await transitionStatus(supabase, appraisalId, "MANAGER_REVIEW", user.id, note, {
      expectedFrom: "PENDING_SIGNOFF",
    });

    if (transErr) {
      if (code !== "STATUS_MISMATCH") return NextResponse.json({ error: transErr }, { status: 400 });
      // The provider cancellation already returned the appraisal; keep the employee's dispute on record.
      await recordAgreementAudit(supabase, {
        appraisalId,
        actor: user.id,
        summary: note,
        detail: { kind: "dispute" },
      });
    }

    return NextResponse.json({ success: true, status: "MANAGER_REVIEW" });
  } catch (err) {
    console.error("[dispute] failed", { error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "The dispute could not be recorded. Please try again." }, { status: 500 });
  }
}
