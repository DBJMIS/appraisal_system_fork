import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { sendNotification, type SupabaseLike } from "@/lib/notifications";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { withdrawCurrentAgreement } from "@/lib/signoff-agreements";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { appraisalCycleLabel } from "@/lib/appraisal-cycle-label";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/signoff/cancel
 * Supervisor of record or HR withdraws the current Adobe Sign agreement and returns the appraisal to Manager Review.
 * Also recovers an appraisal left in PENDING_SIGNOFF without an open agreement, and withdraws an agreement left
 * open after the appraisal already returned to Manager Review.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 500) : "Cancelled by reviewer";

    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, currentUser, appraisalId, "cancel_signoff");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const withdrawal = await withdrawCurrentAgreement(supabase, appraisalId, {
      reason,
      actorId: currentUser.id,
      kind: "cancelled",
    });
    if (!withdrawal.ok) return NextResponse.json({ error: withdrawal.error }, { status: withdrawal.status });

    if (!withdrawal.withdrawn) {
      const recoverable = appraisal.status === "PENDING_SIGNOFF" && withdrawal.current?.status !== "SIGNED";
      if (!recoverable) return NextResponse.json({ error: "No active agreement found", code: "NO_OPEN_AGREEMENT" }, { status: 404 });
    }

    if (appraisal.status === "PENDING_SIGNOFF") {
      const result = await transitionStatus(
        supabase,
        appraisalId,
        "MANAGER_REVIEW",
        currentUser.id,
        `Sign-off cancelled: ${reason}`,
        { expectedFrom: "PENDING_SIGNOFF", detail: { kind: "signoff_cancelled" } }
      );
      if (result.error && !(result.code === "STATUS_MISMATCH" && result.current === "MANAGER_REVIEW")) {
        return NextResponse.json({ error: result.error, code: result.code }, { status: transitionHttpStatus(result.code) });
      }
    }

    const cycleLabel = await appraisalCycleLabel(supabase, appraisal.cycle_id as string | null | undefined);
    await sendNotification(
      {
        recipientEmployeeId: appraisal.employee_id,
        type: "SIGNOFF_CANCELLED",
        message: `Sign-off for your ${cycleLabel} appraisal has been cancelled and returned to Manager Review.`,
        appraisalId,
        ref: withdrawal.withdrawn ? `A:${withdrawal.withdrawn.id}` : undefined,
      },
      supabase as unknown as SupabaseLike
    ).catch((err) => console.error("[signoff/cancel] notification failed", err));

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[signoff/cancel] failed", { error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "Sign-off could not be cancelled. Please try again." }, { status: 500 });
  }
}
