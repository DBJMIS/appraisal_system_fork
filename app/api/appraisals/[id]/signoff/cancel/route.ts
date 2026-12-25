import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { sendNotification, type SupabaseLike } from "@/lib/notifications";
import { transitionStatus } from "@/lib/appraisal-workflow";
import { resolveManagerAccessForAppraisal } from "@/lib/appraisal-manager-access";
import { withdrawCurrentAgreement } from "@/lib/signoff-agreements";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/signoff/cancel
 * Manager or HR withdraws the current Adobe Sign agreement and returns the appraisal to Manager Review.
 * Also recovers an appraisal left in PENDING_SIGNOFF without an open agreement.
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

    const { data: appraisal } = await supabase
      .from("appraisals")
      .select("id, status, employee_id, manager_employee_id")
      .eq("id", appraisalId)
      .maybeSingle();
    if (!appraisal) return NextResponse.json({ error: "Appraisal not found" }, { status: 404 });

    const isHR = currentUser.roles?.some((r) => r === "hr" || r === "admin");
    if (!isHR) {
      const managerAccess = await resolveManagerAccessForAppraisal({
        supabase,
        appraisalId,
        appraisalEmployeeId: appraisal.employee_id,
        appraisalManagerEmployeeId: appraisal.manager_employee_id,
        currentEmployeeId: currentUser.employee_id ?? null,
      });
      if (!managerAccess.hasManagerAccess) {
        return NextResponse.json({ error: "Only the manager or HR may cancel sign-off" }, { status: 403 });
      }
    }

    const withdrawal = await withdrawCurrentAgreement(supabase, appraisalId, {
      reason,
      actorId: currentUser.id,
      kind: "cancelled",
    });
    if (!withdrawal.ok) return NextResponse.json({ error: withdrawal.error }, { status: withdrawal.status });

    if (!withdrawal.withdrawn) {
      const recoverable = appraisal.status === "PENDING_SIGNOFF" && withdrawal.current?.status !== "SIGNED";
      if (!recoverable) return NextResponse.json({ error: "No active agreement found" }, { status: 404 });
    }

    if (appraisal.status === "PENDING_SIGNOFF") {
      const result = await transitionStatus(
        supabase,
        appraisalId,
        "MANAGER_REVIEW",
        currentUser.id,
        `Sign-off cancelled: ${reason}`,
        { expectedFrom: "PENDING_SIGNOFF" }
      );
      if (result.error && result.code !== "STATUS_MISMATCH") {
        return NextResponse.json({ error: result.error }, { status: result.code === "CONFLICT" ? 409 : 500 });
      }
    }

    await sendNotification(
      {
        recipientEmployeeId: appraisal.employee_id,
        type: "SIGNOFF_CANCELLED",
        message: "Sign-off for your FY 2026 appraisal has been cancelled and returned to Manager Review.",
        appraisalId,
      },
      supabase as unknown as SupabaseLike
    ).catch((err) => console.error("[signoff/cancel] notification failed", err));

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[signoff/cancel] failed", { error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "Sign-off could not be cancelled. Please try again." }, { status: 500 });
  }
}
