import { createClient } from "@supabase/supabase-js";
import { resolveDivisionNames } from "@/lib/dynamics-divisions";
import { loadScoreStandings } from "@/lib/official-scores";
import { loadReportingCycles, pickReportingCycle } from "@/lib/reporting/cycles";
import { loadCyclePopulation, type CyclePopulation } from "@/lib/reporting/population";
import { buildAnalyticsSummary, GRADE_LETTERS } from "@/lib/reporting/analytics";
import { GRADE_BANDS, GRADE_THRESHOLDS, roundHalfUp, type GradeLetter } from "@/lib/summary-calc";

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and key required");
  return createClient(url, key);
}

export interface ScoreDistributionBucket {
  label: string;
  grade: GradeLetter;
  min: number;
  max: number;
  count: number;
  barColor?: string;
  anomaly?: boolean;
}

export interface DivisionBreakdownRow {
  /** Stable id for React keys (division GUID or internal sentinel); not shown in UI. */
  rowKey: string;
  division: string;
  employees: number;
  avgScore: number | null;
  completed: number;
  inProgress: number;
}

export interface RecentActivityItem {
  employeeName: string;
  initials: string;
  toStatus: string;
  cycleName: string;
  at: string;
}

export interface HrDashboardStats {
  /** Every figure below is for this one cycle (the open cycle, else the most recent). */
  cycle_id: string | null;
  cycle_name: string | null;
  total_employees: number;
  /** Subtitle for the total employees stat (e.g. enrolled-in-cycle copy). */
  total_employees_subtitle: string;
  appraisals_by_stage: Record<string, number>;
  /** Official (completed) appraisals per grade. */
  score_distribution: ScoreDistributionBucket[];
  /** Appraisals awaiting finalisation, reported apart from official figures. */
  provisional_count: number;
  /** Completed appraisals with no stored score. */
  missing_score_count: number;
  mean_score: number | null;
  std_deviation: number;
  division_breakdown: DivisionBreakdownRow[];
  recent_activity: RecentActivityItem[];
  active_360_cycles: number;
  appraisals_complete: number;
  pending_manager_reviews: number;
  in_progress_appraisals: number;
}

const STAGE_FILTERS = [
  "DRAFT",
  "PENDING_APPROVAL",
  "IN_PROGRESS",
  "SELF_ASSESSMENT",
  "MANAGER_REVIEW",
  "PENDING_SIGNOFF",
  "HR_PIPELINE",
  "COMPLETE",
] as const;

function stdDev(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const v = values.reduce((s, x) => s + (x - mean) ** 2, 0) / values.length;
  return Math.sqrt(v);
}

/** One bar colour. Grade letters and the legend name each bar, so the chart does not rely on hue. */
export const GRADE_BAR_COLORS: Record<GradeLetter, string> = {
  A: "#0d0e10",
  B: "#0d0e10",
  C: "#0d0e10",
  D: "#0d0e10",
  E: "#0d0e10",
};

const UNASSIGNED_DIV = "__unassigned__";

export function gradeBuckets(counts: Record<GradeLetter, number>): ScoreDistributionBucket[] {
  return GRADE_LETTERS.map((grade) => {
    const i = GRADE_THRESHOLDS.findIndex((t) => t.grade === grade);
    const min = GRADE_THRESHOLDS[i].min;
    const max = i === 0 ? 100 : GRADE_THRESHOLDS[i - 1].min;
    return { label: `${grade} · ${GRADE_BANDS[grade].short}`, grade, min, max, count: counts[grade], barColor: GRADE_BAR_COLORS[grade] };
  });
}

async function divisionBreakdown(
  pop: CyclePopulation,
  scoreByAppraisal: Map<string, number>
): Promise<DivisionBreakdownRow[]> {
  type DivAgg = { divisionKey: string; appraisalIds: string[]; statuses: string[] };
  const divisionMap = new Map<string, DivAgg>();
  for (const a of pop.counted) {
    const divisionKey = a.division_id?.trim() || pop.employees.get(a.employee_id)?.division_id?.trim() || UNASSIGNED_DIV;
    const agg = divisionMap.get(divisionKey) ?? { divisionKey, appraisalIds: [], statuses: [] };
    agg.appraisalIds.push(a.id);
    agg.statuses.push(a.status || "DRAFT");
    divisionMap.set(divisionKey, agg);
  }

  const guidKeys = [...divisionMap.keys()].filter((k) => k !== UNASSIGNED_DIV);
  let nameByGuid = new Map<string, string>();
  try {
    nameByGuid = await resolveDivisionNames(guidKeys);
  } catch (e) {
    console.error("[dashboard-hr-stats] Dynamics division names failed:", e);
  }

  const rows: DivisionBreakdownRow[] = [];
  for (const agg of divisionMap.values()) {
    let completed = 0;
    let inProg = 0;
    for (const st of agg.statuses) {
      if (st === "COMPLETE") completed++;
      else if (st !== "DRAFT") inProg++;
    }
    const scores = agg.appraisalIds.map((id) => scoreByAppraisal.get(id)).filter((s): s is number => s != null && Number.isFinite(s));
    rows.push({
      rowKey: agg.divisionKey,
      division: agg.divisionKey === UNASSIGNED_DIV ? "Unassigned" : nameByGuid.get(agg.divisionKey) ?? "Unknown division",
      employees: agg.appraisalIds.length,
      avgScore: scores.length > 0 ? roundHalfUp(scores.reduce((s, x) => s + x, 0) / scores.length, 1) : null,
      completed,
      inProgress: inProg,
    });
  }
  return rows.sort((a, b) => b.employees - a.employees || a.division.localeCompare(b.division));
}

export async function fetchHrDashboardStats(): Promise<HrDashboardStats> {
  const supabase = getSupabase();

  const { cycle } = pickReportingCycle(await loadReportingCycles(supabase), null);
  const pop = cycle ? await loadCyclePopulation(supabase, cycle) : null;
  const counted = pop?.counted ?? [];

  const byStage: Record<string, number> = Object.fromEntries(STAGE_FILTERS.map((s) => [s, 0]));
  for (const a of counted) {
    const st = a.status || "DRAFT";
    if (st === "HOD_REVIEW" || st === "HR_REVIEW") byStage.HR_PIPELINE++;
    else if (st === "SUBMITTED") byStage.MANAGER_REVIEW++;
    else if (Object.prototype.hasOwnProperty.call(byStage, st)) byStage[st]++;
  }

  const { count: active360 } = await supabase
    .from("feedback_cycle")
    .select("id", { count: "exact", head: true })
    .eq("status", "Active");

  const standings = await loadScoreStandings(supabase, counted.map((a) => a.id));
  const analytics = pop ? buildAnalyticsSummary(pop, standings) : null;
  const scoreByAppraisal = new Map<string, number>();
  for (const [id, s] of standings) if (s.standing === "OFFICIAL" && s.total != null) scoreByAppraisal.set(id, s.total);
  const scores = [...scoreByAppraisal.values()];
  const meanScore = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;

  const division_breakdown = pop ? await divisionBreakdown(pop, scoreByAppraisal) : [];

  const { data: timeline } = await supabase
    .from("appraisal_timeline")
    .select("appraisal_id, to_status, changed_at, changed_by")
    .order("changed_at", { ascending: false })
    .limit(10);

  const recent_activity: RecentActivityItem[] = [];
  const tidAppraisalIds = [...new Set((timeline ?? []).map((t) => t.appraisal_id))];
  if (tidAppraisalIds.length > 0) {
    const { data: tApps } = await supabase
      .from("appraisals")
      .select("id, employee_id, cycle_id")
      .in("id", tidAppraisalIds);
    const { data: tEmps } = await supabase
      .from("employees")
      .select("employee_id, full_name")
      .in(
        "employee_id",
        (tApps ?? []).map((a) => a.employee_id)
      );
    const { data: tCycles } = await supabase
      .from("appraisal_cycles")
      .select("id, name")
      .in("id", [...new Set((tApps ?? []).map((a) => a.cycle_id).filter(Boolean))]);

    const nameByEmp = new Map((tEmps ?? []).map((e) => [e.employee_id, e.full_name as string]));
    const cycleName = new Map((tCycles ?? []).map((c) => [c.id, c.name as string]));
    const appById = new Map((tApps ?? []).map((a) => [a.id, a]));

    for (const row of timeline ?? []) {
      const ap = appById.get(row.appraisal_id);
      if (!ap) continue;
      const nm = nameByEmp.get(ap.employee_id) ?? ap.employee_id;
      const parts = nm.split(/\s+/).filter(Boolean);
      const initials =
        parts.length >= 2
          ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
          : nm.slice(0, 2).toUpperCase();
      recent_activity.push({
        employeeName: nm,
        initials,
        toStatus: row.to_status as string,
        cycleName: cycleName.get(ap.cycle_id) ?? "—",
        at: row.changed_at as string,
      });
    }
  }

  const cycleName = cycle?.name?.trim() || null;
  return {
    cycle_id: cycle?.id ?? null,
    cycle_name: cycleName,
    total_employees: new Set(counted.map((a) => a.employee_id)).size,
    total_employees_subtitle: cycleName ? `Enrolled in ${cycleName}` : "No appraisal cycle yet",
    appraisals_by_stage: byStage,
    score_distribution: gradeBuckets(analytics?.official.counts ?? { A: 0, B: 0, C: 0, D: 0, E: 0 }),
    provisional_count: analytics?.awaitingFinalisation ?? 0,
    missing_score_count: analytics?.missingScore ?? 0,
    mean_score: meanScore != null ? roundHalfUp(meanScore, 1) : null,
    std_deviation: roundHalfUp(stdDev(scores), 2),
    division_breakdown,
    recent_activity,
    active_360_cycles: active360 ?? 0,
    appraisals_complete: byStage.COMPLETE,
    pending_manager_reviews: byStage.MANAGER_REVIEW,
    in_progress_appraisals: counted.filter((a) => a.status !== "DRAFT" && a.status !== "COMPLETE").length,
  };
}

export { STAGE_FILTERS };
