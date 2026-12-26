import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, isPlaceholderUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { statusLabel } from "@/lib/appraisal-access";
import { reminderToday } from "@/lib/appraisal-reminder-policy";
import { resolveAppraisalTargets } from "@/lib/appraisal-generator";
import { contextRows, csvFileName, toCsv } from "@/lib/csv-export";
import {
  EXCEPTION_CATEGORIES,
  EXCEPTION_KINDS,
  filterExceptions,
  HR_LABELS,
  loadOperationalExceptions,
  MIS_LABELS,
  parseExceptionFilters,
} from "@/lib/operational-exceptions";
import { canViewAppraisalReports } from "@/lib/reporting/access";
import { isOpenCycle, loadReportingCycles, pickReportingCycle } from "@/lib/reporting/cycles";
import { employeeName, loadCyclePopulation, loadFormalCheckIns } from "@/lib/reporting/population";
import { drillTitle, parseDrillKey, recordsFor } from "@/lib/reporting/operations";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * HR report exports (CSV). Same authorisation, data and filters as the page the link is on; the cycle and filters
 * are written above the columns. No email addresses, scores or comments are exported. Every export writes an
 * audit_log row first; if that fails, nothing is exported.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || isPlaceholderUser(user)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewAppraisalReports(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  const report = sp.get("report");
  if (report !== "exceptions" && report !== "operations") {
    return NextResponse.json({ error: "Unknown report" }, { status: 400 });
  }
  const requestedCycle = sp.get("cycle");
  if (!requestedCycle || !UUID_RE.test(requestedCycle)) return NextResponse.json({ error: "A cycle is required" }, { status: 400 });

  const supabase = createClient();
  const cycles = await loadReportingCycles(supabase);
  const choice = pickReportingCycle(cycles, requestedCycle);
  if (!choice.cycle || choice.requestedNotFound) return NextResponse.json({ error: "Cycle not found" }, { status: 404 });
  const cycle = choice.cycle;

  let title: string;
  let filterText: string;
  let header: string[];
  let body: string[][];
  try {
    if (report === "exceptions") {
      const filters = parseExceptionFilters(Object.fromEntries(sp.entries()));
      let hrmisSupervisor: Map<string, string | null> | null = null;
      if (isOpenCycle(cycle)) {
        try {
          const { targets } = await resolveAppraisalTargets(supabase);
          hrmisSupervisor = new Map(targets.map((t) => [t.employee_id, t.manager_employee_id]));
        } catch {
          hrmisSupervisor = null;
        }
      }
      const { data: cycleRow } = await supabase.from("appraisal_cycles").select("midyear_scoring_enabled").eq("id", cycle.id).maybeSingle();
      const { rows } = await loadOperationalExceptions(
        supabase,
        { ...cycle, midyear_scoring_enabled: (cycleRow as { midyear_scoring_enabled?: boolean | null } | null)?.midyear_scoring_enabled ?? null },
        { hrmisSupervisor, now: new Date(), today: reminderToday(new Date()) }
      );
      const ids = [...new Set(rows.map((r) => r.employeeId).filter((x): x is string => !!x))];
      const names = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase.from("employees").select("employee_id, full_name").in("employee_id", ids.slice(i, i + 200));
        for (const e of data ?? []) names.set(e.employee_id, e.full_name ?? e.employee_id);
      }
      const shown = filterExceptions(rows, filters, names);
      title = "Workflow exceptions";
      filterText = [
        filters.category ? `Category: ${EXCEPTION_CATEGORIES[filters.category]}` : "",
        filters.hr ? `HR can resolve: ${HR_LABELS[filters.hr]}` : "",
        filters.mis ? `MIS needed: ${MIS_LABELS[filters.mis]}` : "",
        filters.q ? `Search: ${filters.q}` : "",
        hrmisSupervisor === null && isOpenCycle(cycle) ? "HRMIS not compared" : "",
      ]
        .filter(Boolean)
        .join("; ");
      header = ["Employee", "Appraisal status", "Category", "Problem", "Detail", "Who resolves it", "What to do", "HR can resolve", "MIS needed", "Appraisal id"];
      body = shown.map((r) => {
        const info = EXCEPTION_KINDS[r.kind];
        return [
          r.employeeId ? names.get(r.employeeId) ?? r.employeeId : "Employee synchronisation",
          r.status ? statusLabel(r.status) : "",
          EXCEPTION_CATEGORIES[info.category],
          info.label,
          r.detail ?? "",
          info.owner,
          info.action,
          HR_LABELS[info.hr],
          MIS_LABELS[info.mis],
          r.appraisalId ?? "",
        ];
      });
    } else {
      const drill = parseDrillKey(sp.get("drill"));
      if (!drill) return NextResponse.json({ error: "Unknown figure" }, { status: 400 });
      const pop = await loadCyclePopulation(supabase, cycle);
      const today = reminderToday(new Date());
      const formalCheckIns = await loadFormalCheckIns(supabase, pop.counted.map((a) => a.id));
      const records = recordsFor(drill, pop, { today, formalCheckIns });
      title = "HR operations";
      filterText = drillTitle(drill, drill.startsWith("supervisor:") ? employeeName(pop, drill.slice(11)) : undefined);
      header = ["Employee", "Status", "Supervisor", "Note", "Appraisal id"];
      body = records.map((r) => [employeeName(pop, r.employeeId), r.status ? statusLabel(r.status) : "", employeeName(pop, r.managerId), r.note ?? "", r.appraisalId ?? ""]);
    }
  } catch (err) {
    console.error("[reports/export] build failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The report could not be built. Nothing was exported." }, { status: 500 });
  }

  const generatedAt = new Date().toISOString();
  const { error: auditError } = await supabase.from("audit_log").insert({
    user_id: UUID_RE.test(user.id) ? user.id : null,
    entity_type: "report_export",
    entity_id: cycle.id,
    action: "EXPORT_CSV",
    new_data: { report, filters: filterText, rows: body.length, actor_employee_id: user.employee_id ?? null, generated_at: generatedAt },
  });
  if (auditError) {
    console.error("[reports/export] audit failed", auditError.message);
    return NextResponse.json({ error: "The export could not be recorded, so nothing was exported." }, { status: 503 });
  }

  const csv = toCsv([
    ...contextRows({ report: title, cycle: cycle.name, filters: filterText, generatedAt, generatedBy: user.name ?? user.email ?? "HR", rows: body.length }),
    header,
    ...body,
  ]);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFileName([title, cycle.name, generatedAt.slice(0, 10)])}"`,
      "Cache-Control": "no-store",
    },
  });
}
