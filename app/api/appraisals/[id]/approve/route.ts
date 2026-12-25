import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { recordWorkplanApproval, type ApprovalRole } from "@/lib/workplan-approval";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

const ROLE = ["EMPLOYEE", "MANAGER"] as const;

function isApprovalRole(s: string): s is ApprovalRole {
  return ROLE.includes(s as ApprovalRole);
}

/**
 * POST /api/appraisals/[id]/approve — one party approves the workplan. Each approval records a fingerprint of the
 * plan; the appraisal moves to IN_PROGRESS only when both approvals are for the same, current plan.
 * The management track is frozen at that moment (docs/workflow-control-matrix.md sections 6 and 10).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const role = body?.role as string | undefined;
    const comment = typeof body?.comment === "string" ? body.comment.trim().slice(0, 2000) : null;

    if (role == null || !isApprovalRole(role)) {
      return NextResponse.json({ error: "role must be EMPLOYEE or MANAGER" }, { status: 400 });
    }

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(
      supabase,
      user,
      appraisalId,
      role === "EMPLOYEE" ? "approve_plan_employee" : "approve_plan_manager"
    );
    if (!loaded.ok) return loaded.response;

    const outcome = await recordWorkplanApproval(supabase, {
      appraisal: loaded.appraisal,
      role,
      userId: user.id,
      actorEmployeeId: user.employee_id ?? null,
      comment,
      source: "approve",
    });
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error, ...(outcome.code ? { code: outcome.code } : {}) }, { status: outcome.httpStatus });
    }
    return NextResponse.json({ success: true, status: outcome.status, bothApproved: outcome.bothApproved });
  } catch (err) {
    console.error("[approve]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not record the approval. Please try again." }, { status: 500 });
  }
}
