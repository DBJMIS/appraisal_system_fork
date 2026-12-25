/**
 * Read-only Mid-Year context for the annual Final Review: the completed formal Mid-Year Review's
 * result per workplan item and its current MIDYEAR score, exactly as stored. Nothing is recalculated
 * and nothing here feeds annual results, completion or scoring. Server-only: callers pass a
 * service-role client.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadScoreSnapshotSummaries } from "@/lib/appraisal-score-snapshot";
import type { CompletenessResponse } from "@/lib/midyear-lifecycle";
import { midyearWorkplanItem } from "@/lib/midyear-summary-input";

export interface MidyearFinalReviewScore {
  total: number;
  grade: string | null;
  gradeLabel: string | null;
  revision: number;
}

export interface MidyearFinalReviewContext {
  /** True when the cycle has Mid-Year Review enabled and a formal Mid-Year Review is complete. */
  available: boolean;
  /** Effective Mid-Year result keyed by workplan_item_id: the value Mid-Year scoring used. */
  results: Record<string, number | null>;
  /** The current (not superseded) MIDYEAR snapshot of that review, or null. */
  score: MidyearFinalReviewScore | null;
}

export const NO_MIDYEAR_FINAL_REVIEW_CONTEXT: MidyearFinalReviewContext = { available: false, results: {}, score: null };

type ResponseRow = CompletenessResponse & { workplan_item_id: string };

/** The completed formal Mid-Year Review the Final Review refers to (the one the current MIDYEAR snapshot scored), or null. */
async function findCompletedMidyearReview(supabase: SupabaseClient, appraisalId: string) {
  // A reopened review is back in EMPLOYEE_SUBMITTED, so its in-progress revision is never read here.
  const { data: reviews, error } = await supabase
    .from("check_ins")
    .select("id, updated_at")
    .eq("appraisal_id", appraisalId)
    .eq("check_in_type", "MIDYEAR")
    .in("review_mode", ["FORMAL", "FORMAL_SCORED"])
    .eq("status", "COMPLETE")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(`Mid-Year Review lookup failed: ${error.message}`);
  const completed = (reviews ?? []) as { id: string; updated_at: string | null }[];
  if (completed.length === 0) return null;

  const snapshot = (await loadScoreSnapshotSummaries(supabase, appraisalId)).MIDYEAR;
  const review = completed.find((r) => r.id === snapshot?.check_in_id) ?? completed[0];
  return { review, snapshot };
}

export async function loadMidyearFinalReviewContext(
  supabase: SupabaseClient,
  appraisalId: string,
  midyearEnabled: boolean
): Promise<MidyearFinalReviewContext> {
  if (!midyearEnabled) return NO_MIDYEAR_FINAL_REVIEW_CONTEXT;

  const found = await findCompletedMidyearReview(supabase, appraisalId);
  if (!found) return NO_MIDYEAR_FINAL_REVIEW_CONTEXT;
  const { review, snapshot } = found;

  const { data: responses, error: rErr } = await supabase
    .from("check_in_responses")
    .select("workplan_item_id, weight_snapshot, employee_result, mgr_result")
    .eq("check_in_id", review.id);
  if (rErr) throw new Error(`Mid-Year results lookup failed: ${rErr.message}`);

  const results: Record<string, number | null> = {};
  for (const row of (responses ?? []) as ResponseRow[]) {
    if (row.workplan_item_id) results[row.workplan_item_id] = midyearWorkplanItem(row).actual_result ?? null;
  }

  return {
    available: true,
    results,
    score:
      snapshot && snapshot.check_in_id === review.id
        ? { total: snapshot.total_points, grade: snapshot.overall_grade, gradeLabel: snapshot.grade_label, revision: snapshot.revision }
        : null,
  };
}

/**
 * The employee's own inputs from the completed Mid-Year Review, offered for an explicit copy into blank
 * Final Review fields. Only the employee's figures, dates and ratings: never the supervisor's, and never
 * presented as verified annual results.
 */
export interface MidyearCarryForward {
  available: boolean;
  /** When the Mid-Year Review was last completed (its source date). */
  completedAt: string | null;
  workplan: Record<string, { actual_raw: number | null; completion_date: string | null }>;
  /** Employee rating code keyed by evaluation factor id or technical competency id. */
  ratings: Record<string, string>;
}

export const NO_MIDYEAR_CARRY_FORWARD: MidyearCarryForward = { available: false, completedAt: null, workplan: {}, ratings: {} };

export async function loadMidyearCarryForward(
  supabase: SupabaseClient,
  appraisalId: string,
  midyearEnabled: boolean
): Promise<MidyearCarryForward> {
  if (!midyearEnabled) return NO_MIDYEAR_CARRY_FORWARD;
  const found = await findCompletedMidyearReview(supabase, appraisalId);
  if (!found) return NO_MIDYEAR_CARRY_FORWARD;

  const [{ data: responses, error: rErr }, { data: competencies, error: cErr }] = await Promise.all([
    supabase.from("check_in_responses").select("workplan_item_id, employee_actual_raw, employee_completion_date").eq("check_in_id", found.review.id),
    supabase.from("check_in_competency_ratings").select("factor_id, technical_competency_id, employee_rating_code").eq("check_in_id", found.review.id),
  ]);
  if (rErr) throw new Error(`Mid-Year results lookup failed: ${rErr.message}`);
  if (cErr) throw new Error(`Mid-Year ratings lookup failed: ${cErr.message}`);

  const workplan: MidyearCarryForward["workplan"] = {};
  for (const r of (responses ?? []) as { workplan_item_id: string | null; employee_actual_raw: number | null; employee_completion_date: string | null }[]) {
    if (!r.workplan_item_id || (r.employee_actual_raw == null && r.employee_completion_date == null)) continue;
    workplan[r.workplan_item_id] = {
      actual_raw: r.employee_actual_raw == null ? null : Number(r.employee_actual_raw),
      completion_date: r.employee_completion_date ? String(r.employee_completion_date).slice(0, 10) : null,
    };
  }
  const ratings: Record<string, string> = {};
  for (const c of (competencies ?? []) as { factor_id: string | null; technical_competency_id: string | null; employee_rating_code: string | null }[]) {
    const key = c.factor_id ?? c.technical_competency_id;
    if (key && c.employee_rating_code) ratings[key] = c.employee_rating_code;
  }
  return { available: true, completedAt: found.review.updated_at ?? null, workplan, ratings };
}
