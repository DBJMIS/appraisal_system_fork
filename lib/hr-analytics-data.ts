/**
 * HR performance analytics for one cycle, plus a per-cycle trend. Every figure comes from the Batch 5 score
 * standings through lib/reporting/analytics.ts; see that file for the rules (official vs provisional, missing
 * scores, no rankings).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveDivisionNames } from "@/lib/dynamics-divisions";
import { loadScoreStandings } from "@/lib/official-scores";
import { buildAnalyticsSummary, trendPoint, type AnalyticsSummary, type DivisionRow, type TrendPoint } from "@/lib/reporting/analytics";
import type { ReportingCycle } from "@/lib/reporting/cycles";
import { loadCyclePopulation, loadReportEmployees } from "@/lib/reporting/population";

/** Cycles shown in the trend, ending with the selected one. */
export const TREND_CYCLES = 5;

export interface NamedDivisionRow extends DivisionRow {
  name: string;
}

export interface HRAnalyticsReport {
  summary: AnalyticsSummary;
  divisions: NamedDivisionRow[];
  trend: TrendPoint[];
}

export async function getHRAnalyticsReport(
  supabase: SupabaseClient,
  cycles: ReportingCycle[],
  cycle: ReportingCycle
): Promise<HRAnalyticsReport> {
  const employees = await loadReportEmployees(supabase);
  const ordered = [...cycles].sort((a, b) => String(a.end_date ?? "").localeCompare(String(b.end_date ?? "")));
  const upTo = ordered.slice(0, ordered.findIndex((c) => c.id === cycle.id) + 1).slice(-TREND_CYCLES);

  let summary: AnalyticsSummary | null = null;
  const trend: TrendPoint[] = [];
  for (const c of upTo) {
    const pop = await loadCyclePopulation(supabase, c, employees);
    const standings = await loadScoreStandings(supabase, pop.counted.map((a) => a.id));
    const s = buildAnalyticsSummary(pop, standings);
    trend.push(trendPoint(s, c));
    if (c.id === cycle.id) summary = s;
  }
  if (!summary) throw new Error("Selected cycle not found");

  const ids = summary.divisions.map((d) => d.divisionId).filter((x): x is string => !!x);
  let names = new Map<string, string>();
  try {
    names = await resolveDivisionNames(ids);
  } catch (err) {
    console.error("[hr-analytics] division names unavailable", err instanceof Error ? err.message : err);
  }
  const divisions = summary.divisions
    .map((d) => ({ ...d, name: d.divisionId ? names.get(d.divisionId) ?? "Unknown division" : "Unassigned" }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { summary, divisions, trend };
}
