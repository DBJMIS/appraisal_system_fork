/**
 * Builds the calcSummary() input for an annual appraisal from the live assessment tables, so the Summary tab,
 * sign-off status, sign-off submission and the PDF all score the same data.
 * Workplan: the supervisor-verified result (mgr_result) is the official figure; the employee's own result is
 * carried separately for the employee perspective. Neither is substituted for the other.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { SummaryCalcProps, WeightedRatingItem, WorkplanItemSummary } from "@/lib/summary-calc";

export interface BuildSummaryInputResult extends SummaryCalcProps {
  /** Same as isManagementTrack; exposed for callers that need it. */
  isManagementTrack: boolean;
}

const toNumber = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** One workplan row as the engine sees it. The employee result is the submitted self-assessment when frozen. */
export function annualWorkplanItem(i: {
  weight?: unknown;
  actual_result?: unknown;
  mgr_result?: unknown;
  employee_actual_result?: unknown;
}): WorkplanItemSummary {
  return {
    weight: toNumber(i.weight) ?? 0,
    actual_result: toNumber(i.mgr_result),
    employee_result: toNumber(i.employee_actual_result) ?? toNumber(i.actual_result),
  };
}

/**
 * Load the appraisal's scoring input. `showLeadership` is the appraisee's resolved track
 * (lib/management-track.ts resolveAppraisalManagementTrack); it is never inferred here.
 */
export async function buildSummaryInput(
  appraisalId: string,
  supabase: SupabaseClient,
  options: { showLeadership: boolean }
): Promise<BuildSummaryInputResult> {
  const { data: appraisal, error: appErr } = await supabase
    .from("appraisals")
    .select("id, employee_id")
    .eq("id", appraisalId)
    .single();

  if (appErr || !appraisal) {
    throw new Error("Appraisal not found");
  }

  const isManagementTrack = options.showLeadership === true;

  const { data: workplan } = await supabase.from("workplans").select("id").eq("appraisal_id", appraisalId).maybeSingle();
  let workplanItems: WorkplanItemSummary[] = [];
  if (workplan?.id) {
    const { data: items, error: itemsErr } = await supabase
      .from("workplan_items")
      .select("weight, actual_result, mgr_result, employee_actual_result")
      .eq("workplan_id", workplan.id);
    if (itemsErr) throw new Error(`Workplan could not be loaded: ${itemsErr.message}`);
    workplanItems = (items ?? []).map(annualWorkplanItem);
  }

  // Factor ratings + category mapping (same as factor-ratings API)
  const { data: categories } = await supabase
    .from("evaluation_categories")
    .select("id, category_type")
    .in("category_type", ["core", "productivity", "leadership"])
    .eq("active", true);

  const catIds = (categories ?? []).map((c: { id: string }) => c.id);
  let factorRows: { id: string; category_id: string; weight: number | null }[] = [];
  if (catIds.length > 0) {
    const { data: factors } = await supabase
      .from("evaluation_factors")
      .select("id, category_id, weight")
      .in("category_id", catIds)
      .eq("active", true);
    factorRows = (factors ?? []) as { id: string; category_id: string; weight: number | null }[];
  }

  const factorMeta: Record<string, { category_id: string; weight: number | null }> = Object.fromEntries(
    factorRows.map((f) => [f.id, { category_id: f.category_id, weight: f.weight }])
  );
  const categoryTypes: Record<string, string> = Object.fromEntries(
    (categories ?? []).map((c: { id: string; category_type: string }) => [c.id, c.category_type])
  );

  const { data: ratingRows, error: ratingErr } = await supabase
    .from("appraisal_factor_ratings")
    .select("factor_id, manager_rating_code, self_rating_code, weight")
    .eq("appraisal_id", appraisalId);
  if (ratingErr) throw new Error(`Ratings could not be loaded: ${ratingErr.message}`);

  const competencies: WeightedRatingItem[] = [];
  const productivity: WeightedRatingItem[] = [];
  const leadership: WeightedRatingItem[] = [];

  for (const r of (ratingRows ?? []) as { factor_id: string; manager_rating_code?: string | null; self_rating_code?: string | null; weight?: number | null }[]) {
    const meta = factorMeta[r.factor_id];
    if (!meta) continue;
    const catType = categoryTypes[meta.category_id];
    const item: WeightedRatingItem = {
      manager_rating: r.manager_rating_code ?? null,
      self_rating: r.self_rating_code ?? null,
      weight: r.weight != null ? Number(r.weight) : meta.weight != null ? Number(meta.weight) : 0,
    };
    if (catType === "core") competencies.push(item);
    else if (catType === "productivity") productivity.push(item);
    else if (catType === "leadership" && isManagementTrack) leadership.push(item);
  }

  const { data: techRows, error: techErr } = await supabase
    .from("appraisal_technical_competencies")
    .select("manager_rating, self_rating, weight")
    .eq("appraisal_id", appraisalId)
    .order("display_order");
  if (techErr) throw new Error(`Technical competencies could not be loaded: ${techErr.message}`);

  const technical: WeightedRatingItem[] = (techRows ?? []).map(
    (t: { manager_rating?: string | null; self_rating?: string | null; weight?: number | null }) => ({
      manager_rating: t.manager_rating ?? null,
      self_rating: t.self_rating ?? null,
      weight: t.weight != null ? Number(t.weight) : 0,
    })
  );

  return {
    workplanItems,
    competencies,
    technical,
    productivity,
    leadership,
    isManagementTrack,
  };
}
