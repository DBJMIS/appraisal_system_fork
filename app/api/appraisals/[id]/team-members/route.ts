import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { getAllEmployees, getEmployeeBySystemUserId } from "@/lib/dynamics-org-service";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { isManagerDelegationEnabled } from "@/lib/manager-delegation";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Only used to pick a delegate
    if (!isManagerDelegationEnabled()) {
      return NextResponse.json({ error: "Manager delegation is not available.", code: "DELEGATION_DISABLED" }, { status: 410 });
    }
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "grant_delegation");
    if (!loaded.ok) return loaded.response;
    const appraisal = loaded.appraisal;
    if (!user?.employee_id) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const current = await getEmployeeBySystemUserId(user.employee_id);
    if (!current?.xrm1_employeeid) {
      return NextResponse.json({ members: [] });
    }
    const managerDepartmentId = current._xrm1_employee_department_id_value ?? null;
    if (!managerDepartmentId) {
      return NextResponse.json({ members: [] });
    }

    const employees = await getAllEmployees();
    const members = employees
      .filter(
        (r) =>
          !!r._xrm1_employee_user_id_value &&
          r._xrm1_employee_department_id_value === managerDepartmentId &&
          r._xrm1_employee_user_id_value !== user.employee_id &&
          r._xrm1_employee_user_id_value !== appraisal.employee_id
      )
      .map((r) => ({
        id: String(r._xrm1_employee_user_id_value),
        name: r.xrm1_fullname ?? ([r.xrm1_first_name, r.xrm1_last_name].filter(Boolean).join(" ") || "Unknown"),
        jobTitle: r.xrm1_job_title ?? "",
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({ members });
  } catch (err) {
    console.error("[team-members]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
