import { createClient } from "@supabase/supabase-js";
import { countSupersededFinalRevisions, loadCurrentFinalScore } from "@/lib/appraisal-score-snapshot";
import { loadScoreStandings, type OfficialScoreSource } from "@/lib/official-scores";
import { gradeOfStanding } from "@/lib/reporting/analytics";

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and key required");
  return createClient(url, key);
}

/**
 * Why a completed record cannot be fully reconciled. The record is shown as stored and never changed.
 * NO_STORED_SCORE: completed with neither a signed FINAL revision nor a historical score.
 * NO_SIGNOFF_RECORD: completed with neither a signed e-signature agreement nor a recorded sign-off.
 * GRADE_MISMATCH: the stored grade does not match the stored total under the official thresholds.
 */
export type HistoryIssue = "NO_STORED_SCORE" | "NO_SIGNOFF_RECORD" | "GRADE_MISMATCH";

export const HISTORY_ISSUE_LABELS: Record<HistoryIssue, string> = {
  NO_STORED_SCORE: "No stored score",
  NO_SIGNOFF_RECORD: "No sign-off record",
  GRADE_MISMATCH: "Stored grade does not match the stored total",
};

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
  /** FINAL_SNAPSHOT: the signed revision. LEGACY_SECTION_SCORES: completed before score snapshots existed. */
  score_source: OfficialScoreSource | null;
  revision: number | null;
  /** Earlier FINAL revisions, superseded and kept. */
  superseded_revisions: number;
  /** Latest signed agreement with a stored PDF; downloaded through the authorised download route. */
  signed_agreement_id: string | null;
  issues: HistoryIssue[];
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

  let superseded = new Map<string, number>();
  try {
    superseded = await countSupersededFinalRevisions(supabase, appraisalIds);
  } catch (err) {
    console.warn("[history] superseded revisions unavailable:", err instanceof Error ? err.message : err);
  }

  const { data: agreements } = await supabase
    .from("appraisal_agreements")
    .select("id, appraisal_id, signed_pdf_path, created_at")
    .in("appraisal_id", appraisalIds)
    .eq("status", "SIGNED")
    .order("created_at", { ascending: false });
  const signedAgreement = new Map<string, string | null>();
  for (const g of (agreements ?? []) as { id: string; appraisal_id: string; signed_pdf_path: string | null }[]) {
    if (!signedAgreement.has(g.appraisal_id)) signedAgreement.set(g.appraisal_id, g.signed_pdf_path ? g.id : null);
  }
  const { data: signoffs } = await supabase.from("appraisal_signoffs").select("appraisal_id").in("appraisal_id", appraisalIds);
  const legacySignoff = new Set((signoffs ?? []).map((s) => s.appraisal_id as string));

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
    const issues: HistoryIssue[] = [];
    if (standing?.total == null) issues.push("NO_STORED_SCORE");
    if (!signedAgreement.has(a.id) && !legacySignoff.has(a.id)) issues.push("NO_SIGNOFF_RECORD");
    if (standing && gradeOfStanding(standing)?.mismatch) issues.push("GRADE_MISMATCH");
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
      score_source: standing?.source ?? null,
      revision: standing?.revision ?? null,
      superseded_revisions: superseded.get(a.id) ?? 0,
      signed_agreement_id: signedAgreement.get(a.id) ?? null,
      issues,
    };
  });

  return result;
}
