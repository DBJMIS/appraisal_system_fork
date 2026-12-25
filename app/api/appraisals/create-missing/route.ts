import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { appraisalRow, resolveAppraisalTargets } from "@/lib/appraisal-generator";

function hasHrRole(roles: string[] | undefined): boolean {
  if (!Array.isArray(roles)) return false;
  return roles.some((r) => String(r).toLowerCase() === "hr" || String(r).toLowerCase() === "admin");
}

/**
 * POST /api/appraisals/create-missing — HR. Body: { employee_ids }.
 * Creates the current cycle's appraisal for joiners with the same eligibility, supervisor and division
 * resolution as cycle generation (lib/appraisal-generator.ts). Each employee is reported separately:
 * created, created without a supervisor (HR must assign one), already had an appraisal, not eligible, or failed.
 * Only resolved employees are removed from the sync log's new-employee list.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasHrRole(user.roles)) {
    return NextResponse.json({ error: "Only HR can create appraisals for new employees.", code: "FORBIDDEN" }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { employee_ids?: unknown };
  const employeeIds = Array.isArray(body.employee_ids)
    ? [...new Set(body.employee_ids.map((v) => String(v).trim()).filter(Boolean))]
    : [];
  if (employeeIds.length === 0) {
    return NextResponse.json({ error: "employee_ids is required" }, { status: 400 });
  }

  const supabase = createClient();
  const { data: activeCycle } = await supabase
    .from("appraisal_cycles")
    .select("id")
    .in("status", ["active", "open"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!activeCycle?.id) {
    return NextResponse.json({ error: "No active cycle" }, { status: 400 });
  }

  let resolved: Awaited<ReturnType<typeof resolveAppraisalTargets>>;
  try {
    resolved = await resolveAppraisalTargets(supabase, { onlyEmployeeIds: employeeIds });
  } catch (err) {
    console.error("[create-missing] HRMIS lookup failed", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "HRMIS could not be read, so no appraisals were created. Try again later.", code: "HRMIS_UNAVAILABLE" },
      { status: 503 }
    );
  }

  const created: string[] = [];
  const createdWithoutSupervisor: string[] = [];
  const alreadyExisted: string[] = [];
  const failed: string[] = [];

  for (const target of resolved.targets) {
    const { data: existing, error: existingErr } = await supabase
      .from("appraisals")
      .select("id")
      .eq("employee_id", target.employee_id)
      .eq("cycle_id", activeCycle.id)
      .eq("review_type", "annual")
      .limit(1);
    if (existingErr) {
      failed.push(target.employee_id);
      continue;
    }
    if ((existing ?? []).length > 0) {
      alreadyExisted.push(target.employee_id);
      continue;
    }

    const { error } = await supabase.from("appraisals").insert(appraisalRow(activeCycle.id, target));
    if (error) {
      // A concurrent run may have created it first
      if (error.code === "23505") alreadyExisted.push(target.employee_id);
      else failed.push(target.employee_id);
      continue;
    }
    created.push(target.employee_id);
    if (!target.manager_employee_id) createdWithoutSupervisor.push(target.employee_id);
  }

  const handled = new Set([...created, ...alreadyExisted]);
  let syncLogUpdated = false;
  const { data: latestCompleted } = await supabase
    .from("employee_sync_log")
    .select("id, new_employee_ids")
    .eq("status", "completed")
    .order("triggered_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestCompleted?.id && handled.size > 0) {
    const current = Array.isArray(latestCompleted.new_employee_ids) ? (latestCompleted.new_employee_ids as string[]) : [];
    const remaining = current.filter((id) => !handled.has(String(id)));
    const { error: logErr } = await supabase
      .from("employee_sync_log")
      .update({ new_employee_ids: remaining })
      .eq("id", latestCompleted.id);
    syncLogUpdated = !logErr;
  }

  if (created.length > 0 || createdWithoutSupervisor.length > 0 || failed.length > 0) {
    console.info("[create-missing]", {
      created: created.length,
      withoutSupervisor: createdWithoutSupervisor.length,
      alreadyExisted: alreadyExisted.length,
      notEligible: resolved.notEligible.length,
      failed: failed.length,
    });
  }

  return NextResponse.json({
    created: created.length,
    skipped: alreadyExisted.length + resolved.notEligible.length + failed.length,
    createdIds: created,
    createdWithoutSupervisor,
    alreadyExisted,
    notEligible: resolved.notEligible,
    failed,
    syncLogUpdated,
  });
}
