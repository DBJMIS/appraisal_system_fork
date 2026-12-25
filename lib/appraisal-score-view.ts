/**
 * What an appraisal's score is, for display (Summary tab, sign-off status). Server-only.
 *
 * - From sign-off onward (PENDING_SIGNOFF, HOD_REVIEW, HR_REVIEW, COMPLETE) the current FINAL snapshot is read
 *   as stored: the figures printed on the PDF the parties sign. Nothing is recalculated.
 * - Before sign-off the score is calculated live from the canonical engine and is PROVISIONAL.
 * - A record past sign-off without a FINAL snapshot (sent before snapshots existed) is recalculated with current
 *   rules and marked UNVERIFIED: it is not the signed record.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSummaryInput } from "@/lib/appraisal-summary-input";
import { loadCurrentFinalScore, type StoredFinalScore } from "@/lib/appraisal-score-snapshot";
import { resolveAppraisalManagementTrack } from "@/lib/management-track";
import { calcSummary, GRADE_BANDS, type GradeLetter, type SummaryResult } from "@/lib/summary-calc";

export type ScoreStanding = "OFFICIAL" | "SIGNOFF" | "PROVISIONAL" | "UNVERIFIED";

export interface AppraisalScoreView {
  standing: ScoreStanding;
  source: "FINAL_SNAPSHOT" | "LIVE";
  /** Supervisor perspective: the official score (or its provisional calculation). */
  result: SummaryResult;
  /** The employee's self-assessed score, kept separate; null when not available. */
  employee: SummaryResult | null;
  snapshot: { id: string; revision: number; calculatedAt: string; engineVersion: string; inputsSha256: string | null } | null;
}

const SNAPSHOT_STAGES = new Set(["PENDING_SIGNOFF", "HOD_REVIEW", "HR_REVIEW", "COMPLETE"]);

export function storedFinalAsResult(stored: StoredFinalScore): SummaryResult {
  const grade = (stored.overallGrade as GradeLetter | null) ?? null;
  return {
    components: stored.components,
    totalWeight: 100,
    totalPoints: stored.totalPoints,
    overallPct: stored.totalPoints,
    overallGrade: grade,
    gradeBand: stored.gradeLabel ?? (grade ? GRADE_BANDS[grade]?.label ?? null : null),
    isManagementTrack: stored.isManagementTrack,
    perspective: "supervisor",
    complete: true,
    missing: [],
    warnings: [],
  };
}

export async function loadAppraisalScoreView(
  supabase: SupabaseClient,
  appraisal: { id: string; status?: string | null; employee_id: string; is_management?: boolean | null; management_track?: boolean | null }
): Promise<AppraisalScoreView> {
  const status = String(appraisal.status ?? "").toUpperCase();

  if (SNAPSHOT_STAGES.has(status)) {
    const stored = await loadCurrentFinalScore(supabase, appraisal.id);
    if (stored) {
      return {
        standing: status === "COMPLETE" ? "OFFICIAL" : "SIGNOFF",
        source: "FINAL_SNAPSHOT",
        result: storedFinalAsResult(stored),
        employee: stored.inputs ? calcSummary(stored.inputs, { perspective: "employee" }) : null,
        snapshot: {
          id: stored.id,
          revision: stored.revision,
          calculatedAt: stored.calculatedAt,
          engineVersion: stored.engineVersion,
          inputsSha256: stored.inputsSha256,
        },
      };
    }
  }

  const showLeadership = await resolveAppraisalManagementTrack(appraisal);
  const input = await buildSummaryInput(appraisal.id, supabase, { showLeadership });
  return {
    standing: SNAPSHOT_STAGES.has(status) ? "UNVERIFIED" : "PROVISIONAL",
    source: "LIVE",
    result: calcSummary(input),
    employee: calcSummary(input, { perspective: "employee" }),
    snapshot: null,
  };
}
