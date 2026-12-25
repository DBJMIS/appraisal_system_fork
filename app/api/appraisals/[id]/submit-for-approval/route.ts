import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { fetchCompletionReport } from "@/lib/appraisal-completion-report";
import { ManagementTrackError } from "@/lib/management-track";
import { notifyEmployee, notifyManager } from "@/lib/notifications";
import { decideAppraisalAction, loadAppraisalForAction } from "@/lib/appraisal-access";
import { isWorkplanSubmitApprovalEnabled, recordWorkplanApproval, type ApprovalRole } from "@/lib/workplan-approval";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/submit-for-approval — DRAFT → PENDING_APPROVAL once the plan is complete.
 * Body (optional): { agreeToPlan: true } — with WORKPLAN_SUBMIT_APPROVAL_ENABLED, the submitter's explicit agreement is
 * recorded as their approval of the plan exactly as submitted, so only the other party still has to approve. Without
 * the switch, or for someone who could not approve in their own right (a delegate), it is ignored.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();
    const body = await req.json().catch(() => ({}));

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "submit_plan");
    if (!loaded.ok) return loaded.response;
    const { appraisal, relation } = loaded;
    const isEmployee = relation.isEmployee;
    const isManager = relation.isPrimaryManager || relation.isDelegate;
    const approvalRole: ApprovalRole | null = isEmployee ? "EMPLOYEE" : relation.isPrimaryManager ? "MANAGER" : null;
    const agree =
      body?.agreeToPlan === true &&
      isWorkplanSubmitApprovalEnabled() &&
      approvalRole !== null &&
      decideAppraisalAction(approvalRole === "EMPLOYEE" ? "approve_plan_employee" : "approve_plan_manager", relation, "PENDING_APPROVAL").allowed;

    let report;
    try {
      report = await fetchCompletionReport(supabase, appraisalId);
    } catch (err) {
      if (err instanceof ManagementTrackError) {
        return NextResponse.json(
          { error: "The employee's management track could not be confirmed from HR. Try again later.", code: "TRACK_UNAVAILABLE" },
          { status: 503 }
        );
      }
      throw err;
    }
    if (!report?.canSubmit) {
      return NextResponse.json(
        {
          error: "Cannot submit for approval — not all sections are complete.",
          code: "VALIDATION_FAILED",
          blockers: report?.blockers ?? [],
        },
        { status: 422 }
      );
    }

    const { data: workplan } = await supabase
      .from("workplans")
      .select("id")
      .eq("appraisal_id", appraisalId)
      .maybeSingle();

    if (!workplan) {
      return NextResponse.json({ error: "Workplan not found" }, { status: 404 });
    }

    const { data: items } = await supabase
      .from("workplan_items")
      .select("weight")
      .eq("workplan_id", workplan.id);

    const totalWeight = (items ?? []).reduce((s, i) => s + (Number(i.weight) || 0), 0);
    if ((items?.length ?? 0) === 0 || Math.abs(totalWeight - 100) >= 0.01) {
      return NextResponse.json(
        { error: "Workplan must have at least one objective and total weight must equal 100%", code: "VALIDATION_FAILED" },
        { status: 422 }
      );
    }

    const transition = await transitionStatus(supabase, appraisalId, "PENDING_APPROVAL", user.id, "Submitted for approval", {
      expectedFrom: "DRAFT",
      detail: { submitted_by_role: isEmployee ? "employee" : "supervisor", submitter_agreed: agree },
    });
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    // The plan cannot change in PENDING_APPROVAL, so the approval is for exactly the plan just submitted.
    let approvalRecorded = false;
    let approvalError: string | null = null;
    if (agree && approvalRole) {
      const outcome = await recordWorkplanApproval(supabase, {
        appraisal: { ...appraisal, status: "PENDING_APPROVAL" },
        role: approvalRole,
        userId: user.id,
        actorEmployeeId: user.employee_id ?? null,
        comment: "Agreed when submitting the workplan",
        source: "submit",
      });
      if (outcome.ok) approvalRecorded = true;
      else approvalError = `The workplan was submitted, but your approval could not be recorded (${outcome.error}) Approve it from the approval panel.`;
    }

    try {
      const { data: cycle } = await supabase
        .from("appraisal_cycles")
        .select("name, end_date")
        .eq("id", appraisal.cycle_id)
        .maybeSingle();
      const { data: emp } = await supabase
        .from("employees")
        .select("email, full_name")
        .eq("employee_id", appraisal.employee_id)
        .maybeSingle();
      const { data: mgr } = await supabase
        .from("employees")
        .select("email, full_name")
        .eq("employee_id", appraisal.manager_employee_id)
        .maybeSingle();
      const cycleName = (cycle?.name as string) ?? "Appraisal";
      const dueDate = (cycle?.end_date as string | null) ?? null;
      const employeeName = emp?.full_name ?? "Employee";
      const managerName = mgr?.full_name ?? null;
      const payload = {
        cycleName,
        employeeName,
        managerName,
        appraisalId,
        dueDate,
      };
      if (isEmployee && mgr?.email?.trim()) {
        await notifyManager(
          { email: mgr.email.trim(), name: mgr.full_name ?? undefined },
          "workplan_pending_approval",
          payload
        );
      } else if (isManager && emp?.email?.trim()) {
        await notifyEmployee(
          { email: emp.email.trim(), name: emp.full_name ?? undefined },
          "workplan_pending_approval",
          payload
        );
      }

      const { createNotificationForEmployeeId } = await import("@/lib/notifications/create");
      if (isEmployee) {
        await createNotificationForEmployeeId(appraisal.manager_employee_id, {
          type: "appraisal.workplan_pending",
          title: "Work plan pending your approval",
          body: `${employeeName}'s work plan for "${cycleName}" was submitted. Please review and approve.`,
          link: `/appraisals/${appraisalId}`,
          metadata: { appraisal_id: appraisalId, cycle_id: appraisal.cycle_id },
        });
      } else if (isManager) {
        await createNotificationForEmployeeId(appraisal.employee_id, {
          type: "appraisal.workplan_pending",
          title: "Work plan pending your approval",
          body: managerName
            ? `${managerName} submitted the work plan for "${cycleName}". Please review and approve.`
            : `Your manager submitted the work plan for "${cycleName}". Please review and approve.`,
          link: `/appraisals/${appraisalId}`,
          metadata: { appraisal_id: appraisalId, cycle_id: appraisal.cycle_id },
        });
      }
    } catch {
      /* non-blocking */
    }

    return NextResponse.json({ success: true, status: "PENDING_APPROVAL", approvalRecorded, ...(approvalError ? { approvalError } : {}) });
  } catch (err) {
    console.error("[submit-for-approval]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not submit the workplan. Please try again." }, { status: 500 });
  }
}
