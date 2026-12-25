import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { calcMgrResult, kpiInputError, type MetricType } from "@/lib/metric-calc";
import { parseWorkplanDateForDb } from "@/lib/workplan-excel-parse";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase URL and service role key required");
  }
  return createClient(url, key);
}

type RouteContext = { params: Promise<{ id: string }> };

const sameNumber = (a: unknown, b: unknown) => a != null && b != null && Number(a) === Number(b);
const sameDate = (a: unknown, b: unknown) => a != null && b != null && String(a).slice(0, 10) === String(b).slice(0, 10);

/**
 * PATCH /api/workplan-items/[id]/manager
 * Body: { mgr_actual_raw?: number, mgr_completion_date?: string } or { accept: true }.
 * The supervisor's result is official (docs/scoring-specification.md section 4). `accept` copies the employee's
 * stored figure or date on the server. Each assessment records whether the supervisor accepted the employee's
 * figure (ACCEPTED) or entered a different one (OVERRIDDEN). Employee columns are never written.
 */
export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: itemId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const accept = body.accept === true;
    const mgrActualRaw = body.mgr_actual_raw !== undefined ? (body.mgr_actual_raw === null || body.mgr_actual_raw === "" ? null : Number(body.mgr_actual_raw)) : undefined;
    const mgrCompletionDate =
      body.mgr_completion_date !== undefined
        ? body.mgr_completion_date === null || body.mgr_completion_date === ""
          ? null
          : parseWorkplanDateForDb(body.mgr_completion_date)
        : undefined;

    const supabase = getSupabaseAdmin();

    const { data: item, error: itemErr } = await supabase
      .from("workplan_items")
      .select("id, workplan_id, metric_type, metric_target, metric_deadline, metric_actual_raw, metric_completion_date, actual_result, mgr_actual_raw, mgr_completion_date")
      .eq("id", itemId)
      .single();

    if (itemErr || !item) {
      return NextResponse.json({ error: "Workplan item not found" }, { status: 404 });
    }

    const { data: workplan, error: wpErr } = await supabase
      .from("workplans")
      .select("id, appraisal_id")
      .eq("id", item.workplan_id)
      .single();

    if (wpErr || !workplan) {
      return NextResponse.json({ error: "Workplan not found" }, { status: 404 });
    }

    const loaded = await loadAppraisalForAction(supabase, user, workplan.appraisal_id, "edit_manager_inputs");
    if (!loaded.ok) return loaded.response;
    if ((mgrActualRaw != null && Number.isNaN(mgrActualRaw)) || (body.mgr_completion_date && mgrCompletionDate == null)) {
      return NextResponse.json({ error: "Enter a valid result.", code: "VALIDATION_FAILED" }, { status: 422 });
    }

    const type = ((item.metric_type as MetricType | null) ?? "PERCENT") as MetricType;
    const employeeRaw = item.metric_actual_raw ?? (type === "PERCENT" ? item.actual_result : null);
    const employeeDate = item.metric_completion_date ?? null;
    if (accept && (type === "DATE" ? employeeDate == null : employeeRaw == null)) {
      return NextResponse.json(
        { error: "The employee has not entered a result for this objective, so there is nothing to accept.", code: "NOTHING_TO_ACCEPT" },
        { status: 422 }
      );
    }

    const nextMgrActualRaw = accept ? (type === "DATE" ? null : Number(employeeRaw)) : mgrActualRaw !== undefined ? mgrActualRaw : item.mgr_actual_raw;
    const nextMgrCompletionDate = accept ? (type === "DATE" ? employeeDate : null) : mgrCompletionDate !== undefined ? mgrCompletionDate : item.mgr_completion_date;

    const invalid = kpiInputError({
      type,
      target: item.metric_target,
      deadline: item.metric_deadline,
      raw: nextMgrActualRaw,
      completionDate: nextMgrCompletionDate,
    });
    if (invalid) return NextResponse.json({ error: invalid, code: "VALIDATION_FAILED" }, { status: 422 });

    const mgrResult = calcMgrResult({
      metric_type: type,
      metric_target: item.metric_target,
      metric_deadline: item.metric_deadline,
      mgr_actual_raw: nextMgrActualRaw,
      mgr_completion_date: nextMgrCompletionDate,
    });

    const assessed = type === "DATE" ? nextMgrCompletionDate != null : nextMgrActualRaw != null;
    const matchesEmployee = type === "DATE" ? sameDate(nextMgrCompletionDate, employeeDate) : sameNumber(nextMgrActualRaw, employeeRaw);
    const assessment = !assessed ? null : accept || matchesEmployee ? "ACCEPTED" : "OVERRIDDEN";

    const payload: Record<string, unknown> = {
      mgr_actual_raw: nextMgrActualRaw,
      mgr_completion_date: nextMgrCompletionDate,
      mgr_result: mgrResult,
      mgr_assessment: assessment,
      mgr_assessed_at: assessment ? new Date().toISOString() : null,
      mgr_assessed_by: assessment ? user.id : null,
    };

    const { error: updateErr } = await supabase
      .from("workplan_items")
      .update(payload)
      .eq("id", itemId);

    if (updateErr) {
      return NextResponse.json({ error: "Could not save the result. Please try again." }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      mgr_result: mgrResult,
      mgr_actual_raw: nextMgrActualRaw,
      mgr_completion_date: nextMgrCompletionDate,
      mgr_assessment: assessment,
    });
  } catch (err) {
    console.error("PATCH workplan-items manager error:", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
