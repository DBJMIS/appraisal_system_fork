import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { computePlanFingerprint } from "@/lib/workplan-plan-fields";
import { ManagementTrackError, resolveAppraisalManagementTrack } from "@/lib/management-track";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

const ROLE = ["EMPLOYEE", "MANAGER"] as const;
type ApprovalRole = (typeof ROLE)[number];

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
    const { appraisal } = loaded;

    let fingerprint: string;
    try {
      fingerprint = await computePlanFingerprint(supabase, appraisalId);
    } catch (err) {
      console.error("[approve] fingerprint failed", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "Could not read the workplan. Please try again." }, { status: 500 });
    }

    const { data: existing, error: exErr } = await supabase
      .from("appraisal_approvals")
      .select("role, workplan_fingerprint")
      .eq("appraisal_id", appraisalId);
    if (exErr) {
      if (exErr.code === "42703") {
        return NextResponse.json(
          { error: "Approvals are unavailable until the database update (migration 0082) is applied.", code: "WORKFLOW_UNAVAILABLE" },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: "Could not read approvals. Please try again." }, { status: 500 });
    }
    const approvals = (existing ?? []) as { role: string; workplan_fingerprint: string | null }[];
    if (approvals.some((a) => a.role === role)) {
      return NextResponse.json({ error: "You have already approved this workplan.", code: "ALREADY_APPROVED" }, { status: 409 });
    }
    const other = approvals.find((a) => a.role !== role);
    if (other && other.workplan_fingerprint !== fingerprint) {
      return NextResponse.json(
        {
          error:
            "The workplan has changed since the other party approved it. Return the workplan for changes so that both parties approve the same version.",
          code: "STALE_APPROVAL",
        },
        { status: 409 }
      );
    }

    const { error: insErr } = await supabase.from("appraisal_approvals").insert({
      appraisal_id: appraisalId,
      approved_by: user.id,
      role,
      comment,
      workplan_fingerprint: fingerprint,
    });

    if (insErr) {
      if (insErr.code === "23505") {
        return NextResponse.json({ error: "This workplan has already been approved in this role.", code: "ALREADY_APPROVED" }, { status: 409 });
      }
      console.error("[approve] insert failed", insErr.code);
      return NextResponse.json({ error: "Could not record the approval. Please try again." }, { status: 500 });
    }

    await supabase.from("appraisal_audit").insert({
      appraisal_id: appraisalId,
      action_type: "approval",
      actor_id: user.id,
      summary: role === "EMPLOYEE" ? "Employee approved workplan" : "Manager approved workplan",
      detail: { role, workplan_fingerprint: fingerprint, actor_employee_id: user.employee_id ?? null },
    });

    // Re-read after recording: when both parties approve at the same moment, neither saw the other beforehand, and
    // whichever request finishes second must still move the appraisal on (the database applies it only once)
    const withdrawOwn = () => supabase.from("appraisal_approvals").delete().eq("appraisal_id", appraisalId).eq("role", role);
    const { data: recorded, error: recErr } = await supabase
      .from("appraisal_approvals")
      .select("role, workplan_fingerprint")
      .eq("appraisal_id", appraisalId);
    if (recErr) {
      return NextResponse.json({ error: "Your approval was recorded. Refresh the page to see the workplan status." }, { status: 500 });
    }
    const counterpart = ((recorded ?? []) as { role: string; workplan_fingerprint: string | null }[]).find((a) => a.role !== role);
    if (!counterpart) {
      return NextResponse.json({ success: true, status: "PENDING_APPROVAL", bothApproved: false });
    }
    if (counterpart.workplan_fingerprint !== fingerprint) {
      await withdrawOwn();
      return NextResponse.json(
        {
          error:
            "The workplan has changed since the other party approved it. Return the workplan for changes so that both parties approve the same version.",
          code: "STALE_APPROVAL",
        },
        { status: 409 }
      );
    }

    let managementTrack: boolean;
    try {
      managementTrack = await resolveAppraisalManagementTrack(
        appraisal as { employee_id: string; is_management?: boolean | null; management_track?: boolean | null }
      );
    } catch (err) {
      // Leave no half-approved state: the approval just recorded is withdrawn
      await withdrawOwn();
      if (err instanceof ManagementTrackError) {
        return NextResponse.json(
          { error: "The employee's management track could not be confirmed from HR. Try again later.", code: "TRACK_UNAVAILABLE" },
          { status: 503 }
        );
      }
      throw err;
    }

    const transition = await transitionStatus(supabase, appraisalId, "IN_PROGRESS", user.id, "Both parties approved workplan", {
      expectedFrom: "PENDING_APPROVAL",
      managementTrack,
      detail: { workplan_fingerprint: fingerprint, management_track: managementTrack },
    });
    if (transition.error) {
      if (transition.code === "STATUS_MISMATCH" && transition.current === "IN_PROGRESS") {
        // the other party's simultaneous request already moved the appraisal on
        return NextResponse.json({ success: true, status: "IN_PROGRESS", bothApproved: true });
      }
      await withdrawOwn();
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    await notifyAppraisalParties(appraisal, {
      type: "appraisal.workplan_approved",
      title: "Work plan approved",
      body: "Both parties approved the work plan. The appraisal is now in progress.",
    });

    return NextResponse.json({ success: true, status: "IN_PROGRESS", bothApproved: true });
  } catch (err) {
    console.error("[approve]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not record the approval. Please try again." }, { status: 500 });
  }
}
