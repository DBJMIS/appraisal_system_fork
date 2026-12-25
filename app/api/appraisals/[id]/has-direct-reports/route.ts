import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { getReportingStructureFromDynamics } from "@/lib/reporting-structure";
import { resolveManagerAccessForAppraisal } from "@/lib/appraisal-manager-access";
import { isGmForDivision, isHrOrAdmin } from "@/lib/route-guards";

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * GET /api/appraisals/[id]/has-direct-reports
 * Returns whether the appraisal's employee has direct reports in HRMIS (same logic as profile).
 * Appraisal participants only: the employee, their manager, HR/admin, or the division GM.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: appraisalId } = await params;
    const supabase = getSupabase();

    const { data: appraisal, error } = await supabase
      .from("appraisals")
      .select("employee_id, manager_employee_id, division_id")
      .eq("id", appraisalId)
      .single();

    if (error || !appraisal?.employee_id) {
      return NextResponse.json({ error: "Appraisal not found" }, { status: 404 });
    }

    const isOwn = !!user.employee_id && appraisal.employee_id === user.employee_id;
    let allowed = isOwn || isHrOrAdmin(user) || isGmForDivision(user, appraisal.division_id);
    if (!allowed) {
      const { hasManagerAccess } = await resolveManagerAccessForAppraisal({
        supabase,
        appraisalId,
        appraisalEmployeeId: appraisal.employee_id,
        appraisalManagerEmployeeId: appraisal.manager_employee_id ?? null,
        currentEmployeeId: user.employee_id ?? null,
      });
      allowed = hasManagerAccess;
    }
    if (!allowed) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const structure = await getReportingStructureFromDynamics(
      appraisal.employee_id,
      null
    );
    const hasDirectReports = (structure.directReports?.length ?? 0) > 0;

    return NextResponse.json({ hasDirectReports });
  } catch (err) {
    console.error("[has-direct-reports]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Failed to check direct reports" }, { status: 500 });
  }
}
