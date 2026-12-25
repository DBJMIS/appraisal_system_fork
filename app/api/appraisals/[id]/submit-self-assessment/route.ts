import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { fetchCompletionReport } from "@/lib/appraisal-completion-report";
import { ManagementTrackError } from "@/lib/management-track";
import { notifyManager } from "@/lib/notifications";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "submit_self_assessment");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    let report;
    try {
      report = await fetchCompletionReport(supabase, appraisalId);
    } catch (err) {
      if (err instanceof ManagementTrackError) {
        return NextResponse.json(
          { error: "Your management track could not be confirmed from HR. Try again later.", code: "TRACK_UNAVAILABLE" },
          { status: 503 }
        );
      }
      throw err;
    }
    if (!report?.canSubmit) {
      const message = report?.blockers?.length
        ? `Complete all required fields: ${report.blockers.join("; ")}`
        : "Complete all required fields before submitting.";
      return NextResponse.json({ error: message, code: "VALIDATION_FAILED", blockers: report?.blockers }, { status: 422 });
    }

    // Keep the employee's own figures beside the supervisor's. Written before the transition so a submitted
    // appraisal always has them; repeated after a recall, when the employee may have changed them.
    const { data: workplan } = await supabase
      .from("workplans")
      .select("id")
      .eq("appraisal_id", appraisalId)
      .maybeSingle();
    if (workplan?.id) {
      const { data: items } = await supabase
        .from("workplan_items")
        .select("id, actual_result, points")
        .eq("workplan_id", workplan.id);
      for (const item of items ?? []) {
        const { error: snapErr } = await supabase
          .from("workplan_items")
          .update({ employee_actual_result: item.actual_result, employee_points: item.points })
          .eq("id", item.id);
        if (snapErr) {
          return NextResponse.json({ error: "Could not record your results. Please try again." }, { status: 500 });
        }
      }
    }

    const transition = await transitionStatus(supabase, appraisalId, "MANAGER_REVIEW", user.id, "Self-assessment submitted", {
      expectedFrom: "SELF_ASSESSMENT",
    });
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    // Snapshot development profile at submission time for manager/HOD/HR to see as-of submission
    const { data: devProfile } = await supabase
      .from("employee_development_profiles")
      .select("*")
      .eq("employee_id", appraisal.employee_id)
      .maybeSingle();
    if (devProfile) {
      await supabase.from("development_profile_snapshots").upsert(
        {
          appraisal_id: appraisalId,
          employee_id: appraisal.employee_id,
          snapshot_data: devProfile as Record<string, unknown>,
          snapshotted_at: new Date().toISOString(),
        },
        { onConflict: "appraisal_id" }
      );
    }

    const { data: empRow } = await supabase
      .from("employees")
      .select("full_name")
      .eq("employee_id", appraisal.employee_id)
      .maybeSingle();
    const { data: cycleRow } = await supabase
      .from("appraisal_cycles")
      .select("name, end_date")
      .eq("id", appraisal.cycle_id)
      .maybeSingle();
    const { data: mgrEmp } = await supabase
      .from("employees")
      .select("email, full_name")
      .eq("employee_id", appraisal.manager_employee_id)
      .maybeSingle();
    const employeeName = empRow?.full_name ?? "An employee";

    try {
      const { createNotificationForEmployeeId } = await import("@/lib/notifications/create");
      await createNotificationForEmployeeId(appraisal.manager_employee_id, {
        type: "appraisal.submitted",
        title: "Appraisal submitted",
        body: `${employeeName} has submitted their self-assessment for review.`,
        link: `/appraisals/${appraisalId}`,
        metadata: { appraisal_id: appraisalId },
      });
    } catch {
      /* non-blocking */
    }

    try {
      if (mgrEmp?.email?.trim()) {
        await notifyManager(
          { email: mgrEmp.email.trim(), name: mgrEmp.full_name ?? undefined },
          "manager_review_due",
          {
            cycleName: (cycleRow?.name as string) ?? "Appraisal",
            employeeName,
            managerName: mgrEmp.full_name ?? null,
            dueDate: (cycleRow?.end_date as string | null) ?? null,
            appraisalId,
          }
        );
      }
    } catch {
      /* non-blocking */
    }

    return NextResponse.json({ success: true, status: "MANAGER_REVIEW" });
  } catch (err) {
    console.error("[submit-self-assessment]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not submit the self-assessment. Please try again." }, { status: 500 });
  }
}
