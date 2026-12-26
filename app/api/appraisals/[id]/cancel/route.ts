import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { isAppraisalCancellationEnabled, transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";
import type { AppraisalStatus } from "@/types/appraisal";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

const MIN_REASON = 10;

/**
 * POST /api/appraisals/[id]/cancel — HR only, up to Supervisor Review. Body: { reason }.
 * Cancelling changes only the status; every record is kept. Refused while an e-signature request is open.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isAppraisalCancellationEnabled()) {
    return NextResponse.json(
      { error: "Appraisal cancellation is not available yet.", code: "CANCELLATION_DISABLED" },
      { status: 410 }
    );
  }
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "cancel_appraisal");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const body = await req.json().catch(() => ({}));
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (reason.length < MIN_REASON) {
      return NextResponse.json(
        { error: `Give a reason for cancelling (at least ${MIN_REASON} characters).`, code: "VALIDATION_FAILED" },
        { status: 422 }
      );
    }

    const { data: open, error: openErr } = await supabase
      .from("appraisal_agreements")
      .select("id")
      .eq("appraisal_id", appraisalId)
      .eq("status", "OUT_FOR_SIGNATURE")
      .limit(1);
    if (openErr) return NextResponse.json({ error: "Could not check the e-signature status" }, { status: 500 });
    if ((open ?? []).length > 0) {
      return NextResponse.json(
        { error: "An e-signature request is still open. Cancel it before cancelling the appraisal.", code: "AGREEMENT_OPEN" },
        { status: 409 }
      );
    }

    const from = String(appraisal.status ?? "").toUpperCase() as AppraisalStatus;
    const result = await transitionStatus(supabase, appraisalId, "CANCELLED", user!.id, reason, {
      expectedFrom: from,
      detail: { reason, action: "cancel_appraisal" },
    });
    if (result.error) {
      return NextResponse.json({ error: result.error, code: result.code }, { status: transitionHttpStatus(result.code) });
    }

    await notifyAppraisalParties(
      appraisal,
      { event: "CANCELLED", title: "Appraisal cancelled", body: `HR cancelled this appraisal. Reason: ${reason}` },
      supabase
    );
    return NextResponse.json({ success: true, status: "CANCELLED" });
  } catch (err) {
    console.error("[cancel]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not cancel the appraisal." }, { status: 500 });
  }
}
