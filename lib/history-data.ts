import { createClient } from "@supabase/supabase-js";
import { loadCurrentFinalScore } from "@/lib/appraisal-score-snapshot";
import { loadScoreStandings } from "@/lib/official-scores";

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and key required");
  return createClient(url, key);
}

export interface PerformanceHistoryItem {
  appraisal_id: string;
  cycle_id: string;
  cycle_name: string;
  cycle_type: string;
  fiscal_year: string;
  end_date: string;
  status: string;
  total_score: number | null;
  final_rating: string | null;
  manager_recommendation: string | null;
  manager_justification: string | null;
  hr_final_decision: string | null;
  competency_score: number | null;
  productivity_score: number | null;
  leadership_score: number | null;
  workplan_score: number | null;
}

export async function getPerformanceHistory(
  employeeId: string | null | undefined
): Promise<PerformanceHistoryItem[]> {
  if (!employeeId) return [];

  const supabase = getSupabase();

  const { data: appraisals } = await supabase
    .from("appraisals")
    .select("id, cycle_id, status")
    .eq("employee_id", employeeId)
    .eq("status", "COMPLETE")
    .order("created_at", { ascending: false });

  if (!appraisals?.length) return [];

  const cycleIds = [...new Set(appraisals.map((a) => a.cycle_id).filter(Boolean))];
  const { data: cycles } = await supabase
    .from("appraisal_cycles")
    .select("id, name, cycle_type, fiscal_year, end_date")
    .in("id", cycleIds);
  const cycleMap = new Map(
    (cycles ?? []).map((c) => [c.id, c as { id: string; name: string; cycle_type: string; fiscal_year: string; end_date: string }])
  );

  const appraisalIds = appraisals.map((a) => a.id);
  const { data: scores } = await supabase
    .from("appraisal_section_scores")
    .select(
      "appraisal_id, total_score, final_rating, competency_score, productivity_score, leadership_score, workplan_score"
    )
    .in("appraisal_id", appraisalIds);
  const scoreMap = new Map(
    (scores ?? []).map((s) => [s.appraisal_id, s])
  );

  // The official score: the signed FINAL snapshot, or the historical score for appraisals completed before snapshots
  const standings = await loadScoreStandings(supabase, appraisalIds);
  const finalSections = new Map<string, Record<string, number | null>>();
  for (const [id, standing] of standings) {
    if (standing.source !== "FINAL_SNAPSHOT") continue;
    const stored = await loadCurrentFinalScore(supabase, id);
    if (stored) finalSections.set(id, Object.fromEntries(stored.components.map((c) => [c.key, c.points])));
  }

  const { data: recs } = await supabase
    .from("appraisal_recommendations")
    .select(
      "appraisal_id, manager_recommendation, manager_justification, hr_final_decision"
    )
    .in("appraisal_id", appraisalIds);
  const recMap = new Map(
    (recs ?? []).map((r) => [r.appraisal_id, r])
  );

  const result: PerformanceHistoryItem[] = appraisals.map((a) => {
    const cycle = cycleMap.get(a.cycle_id);
    const rec = recMap.get(a.id);
    const standing = standings.get(a.id);
    const sections = finalSections.get(a.id);
    const legacy = standing?.source === "LEGACY_SECTION_SCORES" ? scoreMap.get(a.id) : undefined;
    const legacyNumber = (v: unknown) => (v != null ? Number(v) : null);
    return {
      appraisal_id: a.id,
      cycle_id: a.cycle_id,
      cycle_name: cycle?.name ?? "—",
      cycle_type: cycle?.cycle_type ?? "—",
      fiscal_year: cycle?.fiscal_year ?? "—",
      end_date: cycle?.end_date ?? "",
      status: a.status ?? "",
      total_score: standing?.total ?? null,
      final_rating: standing?.grade ?? null,
      manager_recommendation: rec?.manager_recommendation ?? null,
      manager_justification: rec?.manager_justification ?? null,
      hr_final_decision: rec?.hr_final_decision ?? null,
      competency_score: sections ? sections.cc ?? null : legacyNumber(legacy?.competency_score),
      productivity_score: sections ? sections.prod ?? null : legacyNumber(legacy?.productivity_score),
      leadership_score: sections ? sections.leadership ?? null : legacyNumber(legacy?.leadership_score),
      workplan_score: sections ? sections.workplan ?? null : legacyNumber(legacy?.workplan_score),
    };
  });

  return result;
}
