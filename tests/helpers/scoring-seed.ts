import type { SummaryCalcProps } from "@/lib/summary-calc";

type Row = Record<string, unknown>;

/**
 * Annual assessment rows (workplan, factor ratings, technical competencies) that lib/appraisal-summary-input.ts
 * reads back as exactly `input`. Each item's supervisor value goes in the supervisor column and the employee value
 * in the employee column, as the application stores them.
 */
export function scoringTables(appraisalId: string, input: SummaryCalcProps): Record<string, Row[]> {
  const workplanId = `wp-${appraisalId}`;
  const factorSections: Array<["core" | "productivity" | "leadership", SummaryCalcProps["competencies"]]> = [
    ["core", input.competencies],
    ["productivity", input.productivity],
    ["leadership", input.isManagementTrack ? input.leadership ?? [] : []],
  ];
  const factors: Row[] = [];
  const ratings: Row[] = [];
  for (const [category, items] of factorSections) {
    items.forEach((item, i) => {
      const factorId = `f-${category}-${i}`;
      factors.push({ id: factorId, category_id: `cat-${category}`, weight: item.weight, active: true, name: `${category} ${i}`, display_order: i });
      ratings.push({
        appraisal_id: appraisalId,
        factor_id: factorId,
        weight: item.weight,
        manager_rating_code: item.manager_rating ?? null,
        self_rating_code: item.self_rating ?? null,
      });
    });
  }
  return {
    workplans: [{ id: workplanId, appraisal_id: appraisalId, status: "approved" }],
    workplan_items: input.workplanItems.map((w, i) => ({
      id: `wi-${appraisalId}-${i}`,
      workplan_id: workplanId,
      weight: w.weight,
      mgr_result: w.actual_result ?? null,
      actual_result: w.employee_result ?? null,
      created_at: i,
    })),
    evaluation_categories: [
      { id: "cat-core", category_type: "core", active: true },
      { id: "cat-productivity", category_type: "productivity", active: true },
      { id: "cat-leadership", category_type: "leadership", active: true },
    ],
    evaluation_factors: factors,
    appraisal_factor_ratings: ratings,
    appraisal_technical_competencies: input.technical.map((t, i) => ({
      appraisal_id: appraisalId,
      name: `Technical ${i}`,
      weight: t.weight,
      manager_rating: t.manager_rating ?? null,
      self_rating: t.self_rating ?? null,
      display_order: i,
    })),
  };
}

/** Replace the assessment tables of `tables` with rows for `input`. */
export function seedScoringTables(tables: Record<string, Row[]>, appraisalId: string, input: SummaryCalcProps): void {
  Object.assign(tables, scoringTables(appraisalId, input));
}
