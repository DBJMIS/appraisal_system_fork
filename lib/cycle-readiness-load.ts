import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cycleReadiness,
  validateCompetencyTemplate,
  type CompetencyCategoryRow,
  type CompetencyFactorRow,
  type CycleReadiness,
} from "@/lib/cycle-lifecycle";

/** Loads what cycleReadiness needs. Throws if a required table cannot be read, so a cycle is never opened on a partial check. */
export async function loadCycleReadiness(supabase: SupabaseClient, cycleId: string): Promise<CycleReadiness | null> {
  const { data: cycle, error } = await supabase
    .from("appraisal_cycles")
    .select("id, status, start_date, end_date, midyear_review_enabled, midyear_window_start, midyear_due_date")
    .eq("id", cycleId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!cycle) return null;

  const [open, categories, factors, employees] = await Promise.all([
    supabase.from("appraisal_cycles").select("id, name").eq("status", "open"),
    supabase.from("evaluation_categories").select("id, name, active"),
    supabase.from("evaluation_factors").select("id, category_id, name, active, weight"),
    supabase.from("employees").select("employee_id", { count: "exact", head: true }).eq("is_active", true),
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
    employeesWithoutSupervisor: 0,
    template: validateCompetencyTemplate((categories.data ?? []) as CompetencyCategoryRow[], (factors.data ?? []) as CompetencyFactorRow[]),
  });
}
