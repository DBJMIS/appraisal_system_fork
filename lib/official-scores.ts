/**
 * Official appraisal scores for dashboards and reports (docs/scoring-specification.md section 9).
 *
 * - OFFICIAL: the appraisal is COMPLETE. The score is its current FINAL snapshot (the revision that was signed),
 *   or, for appraisals completed before snapshots existed, the historical appraisal_section_scores.total_score.
 * - AWAITING_FINALISATION: the appraisal is in sign-off or HR review with a current FINAL snapshot. That is the
 *   score sent for signature; it is not official until HR completes the appraisal.
 * - IN_PROGRESS: anything else. There is no stored score; the live (provisional) figure is only available per
 *   appraisal through GET /api/appraisals/[id]/summary.
 *
 * Superseded and withdrawn FINAL revisions are never returned, and MIDYEAR snapshots are never read here.
 * Exactly one entry per appraisal.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { listScoreSnapshotsByType, type ScoreSnapshotSummary } from "@/lib/appraisal-score-snapshot";

export type OfficialScoreSource = "FINAL_SNAPSHOT" | "LEGACY_SECTION_SCORES";
export type ScoreStandingCategory = "OFFICIAL" | "AWAITING_FINALISATION" | "IN_PROGRESS";

export interface OfficialScore {
  appraisalId: string;
  total: number;
  source: OfficialScoreSource;
}

export interface AppraisalScoreStanding {
  appraisalId: string;
  status: string;
  standing: ScoreStandingCategory;
  /** Null for IN_PROGRESS, and for completed appraisals with no stored score at all. */
  total: number | null;
  grade: string | null;
  source: OfficialScoreSource | null;
  /** FINAL snapshot revision; null for legacy scores. */
  revision: number | null;
}

const ID_CHUNK = 200;
const AWAITING_STATUSES = new Set(["PENDING_SIGNOFF", "HOD_REVIEW", "HR_REVIEW"]);

async function loadStatuses(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await supabase.from("appraisals").select("id, status").in("id", ids.slice(i, i + ID_CHUNK));
    if (error) throw new Error(`Appraisal status lookup failed: ${error.message}`);
    for (const row of (data ?? []) as { id: string; status: string | null }[]) {
      out.set(row.id, String(row.status ?? "").toUpperCase());
    }
  }
  return out;
}

/** Score standing for each appraisal: the interface reporting (Batch 7) builds on. */
export async function loadScoreStandings(
  supabase: SupabaseClient,
  appraisalIds: string[]
): Promise<Map<string, AppraisalScoreStanding>> {
  const ids = [...new Set(appraisalIds.filter(Boolean))];
  const out = new Map<string, AppraisalScoreStanding>();
  if (ids.length === 0) return out;

  const statuses = await loadStatuses(supabase, ids);
  const scored = ids.filter((id) => {
    const status = statuses.get(id);
    return status === "COMPLETE" || (status != null && AWAITING_STATUSES.has(status));
  });

  let finals = new Map<string, ScoreSnapshotSummary>();
  try {
    finals = await listScoreSnapshotsByType(supabase, "FINAL", scored);
  } catch (err) {
    // Before the snapshot table exists, completed appraisals fall back to the legacy score, as before.
    console.warn("[official-scores] FINAL snapshots unavailable; using legacy scores:", err instanceof Error ? err.message : err);
  }

  for (const id of ids) {
    const status = statuses.get(id);
    if (status == null) continue;
    const final = finals.get(id);
    const hasFinal = final != null && Number.isFinite(final.total_points);
    if (status === "COMPLETE" || (AWAITING_STATUSES.has(status) && hasFinal)) {
      out.set(id, {
        appraisalId: id,
        status,
        standing: status === "COMPLETE" ? "OFFICIAL" : "AWAITING_FINALISATION",
        total: hasFinal ? final!.total_points : null,
        grade: hasFinal ? final!.overall_grade : null,
        source: hasFinal ? "FINAL_SNAPSHOT" : null,
        revision: hasFinal ? final!.revision : null,
      });
    } else {
      out.set(id, { appraisalId: id, status, standing: "IN_PROGRESS", total: null, grade: null, source: null, revision: null });
    }
  }

  const legacy = ids.filter((id) => out.get(id)?.standing === "OFFICIAL" && out.get(id)?.total == null);
  for (let i = 0; i < legacy.length; i += ID_CHUNK) {
    const { data } = await supabase
      .from("appraisal_section_scores")
      .select("appraisal_id, total_score, final_rating")
      .in("appraisal_id", legacy.slice(i, i + ID_CHUNK));
    for (const row of (data ?? []) as { appraisal_id: string; total_score: number | string | null; final_rating?: string | null }[]) {
      const entry = out.get(row.appraisal_id);
      if (!entry || entry.total != null || row.total_score == null) continue;
      const total = Number(row.total_score);
      if (!Number.isFinite(total)) continue;
      Object.assign(entry, { total, grade: row.final_rating ?? null, source: "LEGACY_SECTION_SCORES" as const });
    }
  }
  return out;
}

/** Official scores only: completed appraisals with a stored score. */
export async function loadOfficialScores(supabase: SupabaseClient, appraisalIds: string[]): Promise<Map<string, OfficialScore>> {
  const standings = await loadScoreStandings(supabase, appraisalIds);
  const out = new Map<string, OfficialScore>();
  for (const [id, s] of standings) {
    if (s.standing === "OFFICIAL" && s.total != null && s.source) out.set(id, { appraisalId: id, total: s.total, source: s.source });
  }
  return out;
}

/** appraisal id → official total, the shape the reports already use. */
export async function loadOfficialScoreTotals(supabase: SupabaseClient, appraisalIds: string[]): Promise<Map<string, number>> {
  const scores = await loadOfficialScores(supabase, appraisalIds);
  return new Map([...scores].map(([id, s]) => [id, s.total]));
}
