import { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isHrOrAdmin } from "@/lib/route-guards";
import { getDirectReportsForEmployee, getReportingStructureFromDynamics } from "@/lib/reporting-structure";
import { loadOrgChartChildren } from "@/lib/org-chart-data";
import { withoutAppraisalDetails } from "@/lib/org-chart-access";

function sameId(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) => String(v ?? "").replace(/^\{|\}$/g, "").trim().toLowerCase();
  return !!norm(a) && norm(a) === norm(b);
}

/**
 * GET /api/reporting/direct-reports?employeeId=xxx
 * Returns direct reports for the given xrm1_employeeid (for expandable "People reporting to you").
 * Callers may look up themselves or one of their own direct reports; HR/admin may look up anyone.
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.id) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const employeeId = request.nextUrl.searchParams.get("employeeId")?.trim();
  if (!employeeId) {
    return Response.json({ error: "employeeId required" }, { status: 400 });
  }

  try {
    if (!isHrOrAdmin(user)) {
      const own = await getReportingStructureFromDynamics(user.employee_id ?? null, user.email ?? null);
      const inScope =
        sameId(own.employee_id, employeeId) || own.directReports.some((r) => sameId(r.employee_id, employeeId));
      if (!inScope) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    if (request.nextUrl.searchParams.get("chart") === "1") {
      const own = await getReportingStructureFromDynamics(user.employee_id ?? null, user.email ?? null);
      const ownScope =
        sameId(own.employee_id, employeeId) || own.directReports.some((report) => sameId(report.employee_id, employeeId));
      const oversight = !sameId(own.employee_id, employeeId);
      const children = await loadOrgChartChildren(user, employeeId, oversight);
      // A lookup outside the caller's own profile keeps the previous name-only result.
      return Response.json(ownScope ? children : withoutAppraisalDetails(children));
    }

    const reports = await getDirectReportsForEmployee(employeeId);
    return Response.json(reports);
  } catch (err) {
    console.error("[api/reporting/direct-reports]", err);
    return Response.json({ error: "Failed to load direct reports" }, { status: 500 });
  }
}
