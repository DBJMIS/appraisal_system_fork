import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cycleReadiness,
  validateCompetencyTemplate,
  type CompetencyCategoryRow,
  type CompetencyFactorRow,
  type CycleReadiness,
} from "@/lib/cycle-lifecycle";
import { selectAllRows } from "@/lib/reporting/population";

type SyncWarning = { code?: string; employee_id?: string; full_name?: string | null };

const MISSING_SUPERVISOR_CODES = new Set(["MISSING_SUPERVISOR", "SUPERVISOR_NOT_ACTIVE"]);

/**
 * Employees with no usable supervisor. Prefer the latest successful employee sync, which records the
 * HRMIS supervisor. If no successful sync is stored, use primary reporting lines. A failed read throws
 * so a cycle is never opened on a partial check.
 */
async function employeesWithoutSupervisor(
  supabase: SupabaseClient
): Promise<{ count: number; names: string[] }> {
  const { data: syncRows, error: syncErr } = await supabase
    .from("employee_sync_log")
    .select("status, warnings, triggered_at")
    .in("status", ["completed", "completed_with_warnings"])
    .order("triggered_at", { ascending: false })
    .limit(1);
  if (syncErr) throw new Error(syncErr.message);
  const latest = (syncRows ?? [])[0] as { warnings?: unknown } | undefined;
  if (latest && Array.isArray(latest.warnings)) {
    const missing = (latest.warnings as SyncWarning[]).filter((w) => MISSING_SUPERVISOR_CODES.has(String(w.code ?? "")));
    const names = missing
      .map((w) => String(w.full_name ?? "").trim() || String(w.employee_id ?? "").trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    return { count: missing.length, names };
  }

  const employees = await selectAllRows<{ employee_id: string; full_name: string | null }>((from, to) =>
    supabase.from("employees").select("employee_id, full_name").eq("is_active", true).order("employee_id").range(from, to)
  );
  const lines = await selectAllRows<{ employee_id: string; manager_employee_id: string | null }>((from, to) =>
    supabase
      .from("reporting_lines")
      .select("employee_id, manager_employee_id")
      .eq("is_primary", true)
      .order("employee_id")
      .range(from, to)
  );
  const supervised = new Set(
    lines.filter((line) => line.manager_employee_id).map((line) => String(line.employee_id))
  );
  const missing = employees.filter((employee) => !supervised.has(String(employee.employee_id)));
  const names = missing
    .map((employee) => String(employee.full_name ?? "").trim() || String(employee.employee_id))
    .sort((a, b) => a.localeCompare(b));
  return { count: missing.length, names };
}

/** Loads what cycleReadiness needs. Throws if a required table cannot be read, so a cycle is never opened on a partial check. */
export async function loadCycleReadiness(supabase: SupabaseClient, cycleId: string): Promise<CycleReadiness | null> {
  const { data: cycle, error } = await supabase
    .from("appraisal_cycles")
    .select("id, status, start_date, end_date, midyear_review_enabled, midyear_window_start, midyear_due_date")
    .eq("id", cycleId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!cycle) return null;

  const [open, categories, factors, employees, supervisors] = await Promise.all([
    supabase.from("appraisal_cycles").select("id, name").eq("status", "open"),
    supabase.from("evaluation_categories").select("id, name, active"),
    supabase.from("evaluation_factors").select("id, category_id, name, active, weight"),
    supabase.from("employees").select("employee_id", { count: "exact", head: true }).eq("is_active", true),
    employeesWithoutSupervisor(supabase),
  ]);
  for (const r of [open, categories, factors, employees]) if (r.error) throw new Error(r.error.message);

  const c = cycle as {
    status: string | null;
    start_date: string | null;
    end_date: string | null;
    midyear_review_enabled: boolean | null;
    midyear_window_start: string | null;
    midyear_due_date: string | null;
  };
  return cycleReadiness({
    ...c,
    otherOpenCycleNames: ((open.data ?? []) as { id: string; name: string }[]).filter((o) => o.id !== cycleId).map((o) => o.name),
    activeEmployees: employees.count ?? 0,
    employeesWithoutSupervisor: supervisors.count,
    employeesWithoutSupervisorNames: supervisors.names,
    template: validateCompetencyTemplate((categories.data ?? []) as CompetencyCategoryRow[], (factors.data ?? []) as CompetencyFactorRow[]),
  });
}
