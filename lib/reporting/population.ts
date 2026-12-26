import type { SupabaseClient } from "@supabase/supabase-js";
import { isOpenCycle, type ReportingCycle } from "@/lib/reporting/cycles";
import { FORMAL_REVIEW_MODES } from "@/lib/appraisal-reminder-planner";

/**
 * Who a cycle's figures count. Every report uses buildPopulation so the denominators agree.
 */
export const POPULATION_RULES = [
  {
    key: "counted",
    text: "Figures count the cycle's annual appraisals that are not cancelled. Each appraisal belongs to exactly one cycle.",
  },
  {
    key: "cancelled",
    text: "Cancelled appraisals are excluded from every denominator and shown as a separate count.",
  },
  {
    key: "leavers",
    text:
      "Employees no longer active in HRMIS stay in the figures until HR decides what happens to the appraisal; nothing is cancelled automatically. They are shown as a separate count.",
  },
  {
    key: "not_created",
    text:
      "Employees active in HRMIS with no appraisal in the cycle are listed as 'not created' for the open cycle only, and are not in the denominator. For a closed cycle today's HRMIS record cannot say who was employed then, so no count is shown.",
  },
  {
    key: "joiners",
    text: "Joiners appear as 'not created' until HR creates their appraisal from the Create missing appraisals page.",
  },
] as const;

export interface ReportAppraisal {
  id: string;
  employee_id: string;
  manager_employee_id: string | null;
  division_id: string | null;
  status: string;
  updated_at: string | null;
}

export interface ReportEmployee {
  employee_id: string;
  full_name: string | null;
  is_active: boolean | null;
  division_id: string | null;
  department_id: string | null;
}

export interface CyclePopulation {
  cycle: ReportingCycle;
  /** Every annual appraisal in the cycle, including cancelled ones. */
  all: ReportAppraisal[];
  /** The denominator: not cancelled. */
  counted: ReportAppraisal[];
  cancelled: ReportAppraisal[];
  /** Counted appraisals whose employee is inactive or missing in the synchronised employee list. */
  leavers: ReportAppraisal[];
  /** Open cycle only (null otherwise): active employees with no appraisal in the cycle, cancelled ones included. */
  notCreated: ReportEmployee[] | null;
  employees: Map<string, ReportEmployee>;
}

export function buildPopulation(cycle: ReportingCycle, appraisals: ReportAppraisal[], employees: ReportEmployee[]): CyclePopulation {
  const all = appraisals.map((a) => ({ ...a, status: String(a.status ?? "").toUpperCase() }));
  const byId = new Map(employees.map((e) => [e.employee_id, e]));
  const counted = all.filter((a) => a.status !== "CANCELLED");
  const cancelled = all.filter((a) => a.status === "CANCELLED");
  const leavers = counted.filter((a) => byId.get(a.employee_id)?.is_active !== true);
  let notCreated: ReportEmployee[] | null = null;
  if (isOpenCycle(cycle)) {
    const withAppraisal = new Set(all.map((a) => a.employee_id));
    notCreated = employees
      .filter((e) => e.is_active === true && !withAppraisal.has(e.employee_id))
      .sort((x, y) => (x.full_name ?? "").localeCompare(y.full_name ?? ""));
  }
  return { cycle, all, counted, cancelled, leavers, notCreated, employees: byId };
}

const PAGE = 1000;

/** Every row of a query, paged so PostgREST's row limit never truncates a report. */
export async function selectAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

export async function loadCycleAppraisals(supabase: SupabaseClient, cycleId: string): Promise<ReportAppraisal[]> {
  return selectAllRows<ReportAppraisal>((from, to) =>
    supabase
      .from("appraisals")
      .select("id, employee_id, manager_employee_id, division_id, status, updated_at")
      .eq("cycle_id", cycleId)
      .eq("review_type", "annual")
      .order("id")
      .range(from, to)
  ).catch(() => {
    throw new Error("Could not load the cycle's appraisals");
  });
}

export async function loadReportEmployees(supabase: SupabaseClient): Promise<ReportEmployee[]> {
  return selectAllRows<ReportEmployee>((from, to) =>
    supabase
      .from("employees")
      .select("employee_id, full_name, is_active, division_id, department_id")
      .order("employee_id")
      .range(from, to)
  ).catch(() => {
    throw new Error("Could not load the employee list");
  });
}

export async function loadCyclePopulation(
  supabase: SupabaseClient,
  cycle: ReportingCycle,
  employees?: ReportEmployee[]
): Promise<CyclePopulation> {
  const appraisals = await loadCycleAppraisals(supabase, cycle.id);
  return buildPopulation(cycle, appraisals, employees ?? (await loadReportEmployees(supabase)));
}

/** Formal Mid-Year check-ins (the ones the reminder rules read) for the given appraisals. */
export async function loadFormalCheckIns(
  supabase: SupabaseClient,
  appraisalIds: string[]
): Promise<{ id: string; appraisal_id: string; status: string; review_mode: string }[]> {
  const out: { id: string; appraisal_id: string; status: string; review_mode: string }[] = [];
  for (let i = 0; i < appraisalIds.length; i += 200) {
    const { data, error } = await supabase
      .from("check_ins")
      .select("id, appraisal_id, status, review_mode")
      .in("appraisal_id", appraisalIds.slice(i, i + 200))
      .in("review_mode", FORMAL_REVIEW_MODES);
    if (error) throw new Error("Could not load Mid-Year Reviews");
    out.push(...((data ?? []) as typeof out));
  }
  return out;
}

export function employeeName(pop: Pick<CyclePopulation, "employees">, employeeId: string | null | undefined): string {
  if (!employeeId) return "—";
  return pop.employees.get(employeeId)?.full_name?.trim() || employeeId;
}
