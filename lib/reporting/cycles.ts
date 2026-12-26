import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Reports are always for one cycle: no figure mixes cycles in a denominator. Without a valid request the open
 * cycle (most recent if several) is used, else the most recent cycle by end date; the page says which.
 */

export interface ReportingCycle {
  id: string;
  name: string;
  status: string | null;
  cycle_type: string | null;
  fiscal_year: string | null;
  start_date: string | null;
  end_date: string | null;
  midyear_review_enabled: boolean | null;
  midyear_window_start: string | null;
  midyear_due_date: string | null;
}

export const REPORTING_CYCLE_COLUMNS =
  "id, name, status, cycle_type, fiscal_year, start_date, end_date, midyear_review_enabled, midyear_window_start, midyear_due_date";

export async function loadReportingCycles(supabase: SupabaseClient): Promise<ReportingCycle[]> {
  const { data, error } = await supabase
    .from("appraisal_cycles")
    .select(REPORTING_CYCLE_COLUMNS)
    .order("end_date", { ascending: false });
  if (error) throw new Error("Could not load appraisal cycles");
  return (data ?? []) as ReportingCycle[];
}

export interface CycleChoice {
  cycle: ReportingCycle | null;
  /** True when the page chose the cycle (no request, or the requested cycle does not exist). */
  defaulted: boolean;
  requestedNotFound: boolean;
}

export function pickReportingCycle(cycles: ReportingCycle[], requested: string | null | undefined): CycleChoice {
  const wanted = requested?.trim() || null;
  if (wanted) {
    const match = cycles.find((c) => c.id === wanted);
    if (match) return { cycle: match, defaulted: false, requestedNotFound: false };
  }
  const open = cycles.find((c) => String(c.status ?? "").toLowerCase() === "open");
  return { cycle: open ?? cycles[0] ?? null, defaulted: true, requestedNotFound: wanted !== null };
}

export function isOpenCycle(cycle: Pick<ReportingCycle, "status"> | null | undefined): boolean {
  return String(cycle?.status ?? "").toLowerCase() === "open";
}
