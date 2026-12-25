/**
 * Fetches all data required to render the DBJ appraisal PDF.
 * Used by lib/appraisal-pdf.ts only; does not affect UI or other APIs.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSummaryInput } from "@/lib/appraisal-summary-input";
import { resolveAppraisalManagementTrack } from "@/lib/management-track";
import { getReportingStructure, getReportingStructureFromDynamics } from "@/lib/reporting-structure";
import { scoreInputsFingerprint } from "@/lib/appraisal-score-snapshot";
import {
  calcSummary,
  formatScore,
  GRADE_BANDS,
  roundHalfUp,
  SUMMARY_ENGINE_VERSION,
  type ComponentScore,
  type SummaryCalcProps,
  type SummaryResult,
} from "@/lib/summary-calc";

export interface WorkplanItemRow {
  corporate_objective: string;
  division_objective: string;
  individual_objective: string;
  major_task: string;
  key_output: string;
  performance_standard: string;
  weight: number;
  metric_target: string | null;
  /** The employee's self-assessed result (%), as submitted. */
  employee_actual_result: string | null;
  /** The supervisor-verified result (%): the official figure. */
  actual_result: string | null;
}

export interface FactorRatingRow {
  factor_name: string;
  description: string | null;
  weight: number | null;
  self_rating_code: string | null;
  manager_rating_code: string | null;
  self_comments: string | null;
  manager_comments: string | null;
}

export interface AppraisalPDFData {
  appraisal: { id: string; is_management: boolean; showLeadership: boolean };
  employee: { full_name: string | null; job_title: string | null; division_name: string | null; department_name?: string | null };
  manager: { full_name: string | null; job_title: string | null } | null;
  hrOfficer: { full_name: string | null } | null;
  cycle: { name: string; start_date: string | null; end_date: string | null; fiscal_year: string | null } | null;
  workplanItems: WorkplanItemRow[];
  coreRatings: FactorRatingRow[];
  technicalRatings: FactorRatingRow[];
  productivityRatings: FactorRatingRow[];
  leadershipRatings: FactorRatingRow[];
  /** Display strings, all produced by calcSummary (supervisor result official; employee result shown beside it). */
  scores: {
    workplan: string;
    competency: string;
    overall: string;
    ratingLabel: string;
    coreSelfScore: string;
    coreMgrScore: string;
    technicalSelfScore: string;
    technicalMgrScore: string;
    productivitySelfScore: string;
    productivityMgrScore: string;
    leadershipSelfScore: string;
    leadershipMgrScore: string;
    workplanTotal: string;
    selfWorkplanTotal: string;
    /** Engine version and input fingerprint, matching the stored score snapshot. */
    reference: string;
  };
  /** Summary components (key, name, weight, points) for Section F table; order matches calcSummary. */
  summaryComponents: { key: string; name: string; weight: number; points: string }[];
  hrRecommendation: { recommendation: string; comments: string };
  /** The exact calcSummary input and result behind the printed scores; null when the calculation failed. Not rendered. */
  scoreSource: PDFScoreSource | null;
}

export interface PDFScoreSource {
  isManagementTrack: boolean;
  input: SummaryCalcProps;
  result: SummaryResult;
}

function sectionPct(result: SummaryResult | null, key: string): string {
  const c = result?.components.find((x) => x.key === key);
  return c?.actual == null ? "—" : `${c.actual}%`;
}

/** Sum of the competency sections' points, or null while any of them is unassessed. */
function competencyPoints(result: SummaryResult | null): number | null {
  if (!result) return null;
  const parts = result.components.filter((c) => c.key !== "workplan");
  if (parts.some((c) => c.points == null)) return null;
  return roundHalfUp(parts.reduce((sum, c: ComponentScore) => sum + (c.points ?? 0), 0), 1);
}

export async function fetchAppraisalPDFData(
  appraisalId: string,
  supabase: SupabaseClient
): Promise<AppraisalPDFData> {
  const { data: appraisal, error: appErr } = await supabase
    .from("appraisals")
    // "*" so the PDF still works before migration 0082 adds management_track
    .select("*")
    .eq("id", appraisalId)
    .single();

  if (appErr || !appraisal) throw new Error("Appraisal not found");

  let structure;
  try {
    structure = await getReportingStructureFromDynamics(appraisal.employee_id, null);
  } catch {
    structure = await getReportingStructure(appraisal.employee_id);
  }
  const showLeadership = await resolveAppraisalManagementTrack({
    employee_id: appraisal.employee_id,
    is_management: appraisal.is_management,
    management_track: appraisal.management_track,
  });

  const [empRes, mgrRes, cycleRes, hrRes] = await Promise.all([
    supabase.from("employees").select("full_name, job_title, division_name, department_name").eq("employee_id", appraisal.employee_id).single(),
    appraisal.manager_employee_id
      ? supabase.from("employees").select("full_name, job_title").eq("employee_id", appraisal.manager_employee_id).single()
      : Promise.resolve({ data: null }),
    supabase.from("appraisal_cycles").select("name, start_date, end_date, fiscal_year").eq("id", appraisal.cycle_id).single(),
    supabase.from("app_users").select("employee_id, display_name").in("role", ["hr", "admin"]).eq("is_active", true).limit(1).maybeSingle(),
  ]);

  const empFromDb = empRes.data ?? { full_name: "—", job_title: null, division_name: null, department_name: null };
  const profile = structure.currentUserProfile;
  const employee = {
    ...empFromDb,
    job_title: empFromDb.job_title ?? profile?.job_title ?? null,
    division_name: empFromDb.division_name ?? profile?.division_name ?? null,
    department_name: (empFromDb as { department_name?: string | null }).department_name ?? profile?.department_name ?? null,
  };
  const manager = mgrRes.data ?? null;
  const cycle = cycleRes.data ?? null;

  let hrOfficer: { full_name: string | null } | null = null;
  if (hrRes.data) {
    if (hrRes.data.employee_id) {
      const { data: hrEmp } = await supabase.from("employees").select("full_name").eq("employee_id", hrRes.data.employee_id).single();
      hrOfficer = { full_name: hrEmp?.full_name ?? hrRes.data.display_name ?? "HR Officer" };
    } else {
      hrOfficer = { full_name: hrRes.data.display_name ?? "HR Officer" };
    }
  }

  const { data: workplan } = await supabase.from("workplans").select("id").eq("appraisal_id", appraisalId).single();
  let workplanItems: WorkplanItemRow[] = [];
  if (workplan?.id) {
    const { data: items } = await supabase
      .from("workplan_items")
      .select("corporate_objective, division_objective, individual_objective, major_task, key_output, performance_standard, weight, metric_target, actual_result, mgr_result, employee_actual_result")
      .eq("workplan_id", workplan.id)
      .order("created_at", { ascending: true });

    workplanItems = (items ?? []).map((i: Record<string, unknown>) => {
      const supervisorResult = i.mgr_result != null && i.mgr_result !== "" ? Number(i.mgr_result) : null;
      const selfRaw = i.employee_actual_result ?? i.actual_result;
      const selfResult = selfRaw != null && selfRaw !== "" ? Number(selfRaw) : null;
      return {
        corporate_objective: String(i.corporate_objective ?? ""),
        division_objective: String(i.division_objective ?? ""),
        individual_objective: String(i.individual_objective ?? ""),
        major_task: String((i.major_task ?? i.task) ?? ""),
        key_output: String((i.key_output ?? i.output) ?? ""),
        performance_standard: String(i.performance_standard ?? ""),
        weight: Number(i.weight ?? 0),
        metric_target: i.metric_target != null ? String(i.metric_target) : null,
        employee_actual_result: selfResult != null ? `${selfResult}%` : null,
        actual_result: supervisorResult != null ? `${supervisorResult}%` : null,
      };
    });
  }

  const { data: categories } = await supabase
    .from("evaluation_categories")
    .select("id, category_type")
    .in("category_type", ["core", "productivity", "leadership"])
    .eq("active", true);

  const catIds = (categories ?? []).map((c: { id: string }) => c.id);
  let factorRows: { id: string; category_id: string; name: string; description: string | null; weight: number | null; display_order: number }[] = [];
  if (catIds.length > 0) {
    const { data: factors } = await supabase
      .from("evaluation_factors")
      .select("id, category_id, name, description, weight, display_order")
      .in("category_id", catIds)
      .eq("active", true);
    factorRows = (factors ?? []) as { id: string; category_id: string; name: string; description: string | null; weight: number | null; display_order: number }[];
  }

  const categoryTypes: Record<string, string> = Object.fromEntries(
    (categories ?? []).map((c: { id: string; category_type: string }) => [c.id, c.category_type])
  );
  const factorMeta = Object.fromEntries(factorRows.map((f) => [f.id, { category_id: f.category_id, name: f.name, description: f.description, weight: f.weight, display_order: f.display_order ?? 0 }]));

  const { data: ratingRows } = await supabase
    .from("appraisal_factor_ratings")
    .select("factor_id, self_rating_code, manager_rating_code, self_comments, manager_comments, weight")
    .eq("appraisal_id", appraisalId);

  const toRating = (r: { factor_id: string; self_rating_code: string | null; manager_rating_code: string | null; self_comments: string | null; manager_comments: string | null; weight?: number | null }) => {
    const meta = factorMeta[r.factor_id];
    return {
      factor_name: meta?.name ?? "—",
      description: meta?.description ?? null,
      weight: (r as { weight?: number | null }).weight ?? meta?.weight ?? null,
      self_rating_code: r.self_rating_code,
      manager_rating_code: r.manager_rating_code,
      self_comments: r.self_comments,
      manager_comments: r.manager_comments,
    };
  };

  const byCategory = (type: string): FactorRatingRow[] => {
    return (ratingRows ?? [])
      .filter((r: { factor_id: string }) => {
        const meta = factorMeta[r.factor_id];
        return meta && categoryTypes[meta.category_id] === type;
      })
      .sort((a: { factor_id: string }, b: { factor_id: string }) => (factorMeta[a.factor_id]?.display_order ?? 0) - (factorMeta[b.factor_id]?.display_order ?? 0))
      .map((r: { factor_id: string; self_rating_code: string | null; manager_rating_code: string | null; self_comments: string | null; manager_comments: string | null; weight?: number | null }) => toRating(r));
  };

  const coreRatings = byCategory("core");
  const productivityRatings = byCategory("productivity");
  const leadershipRatings = showLeadership ? byCategory("leadership") : [];

  const { data: techRows } = await supabase
    .from("appraisal_technical_competencies")
    .select("name, self_rating, manager_rating, self_comments, manager_comments, weight, display_order")
    .eq("appraisal_id", appraisalId)
    .order("display_order");

  const technicalRatings: FactorRatingRow[] = (techRows ?? []).map((r: Record<string, unknown>) => ({
    factor_name: String(r.name ?? ""),
    description: null,
    weight: r.weight != null ? Number(r.weight) : null,
    self_rating_code: r.self_rating != null ? String(r.self_rating) : null,
    manager_rating_code: r.manager_rating != null ? String(r.manager_rating) : null,
    self_comments: r.self_comments != null ? String(r.self_comments) : null,
    manager_comments: r.manager_comments != null ? String(r.manager_comments) : null,
  }));

  let summaryResult: SummaryResult | null = null;
  let employeeResult: SummaryResult | null = null;
  let scoreSource: PDFScoreSource | null = null;
  let reference = "—";
  try {
    const input = await buildSummaryInput(appraisalId, supabase, { showLeadership });
    summaryResult = calcSummary(input);
    employeeResult = calcSummary(input, { perspective: "employee" });
    scoreSource = { isManagementTrack: input.isManagementTrack, input, result: summaryResult };
    reference = `${SUMMARY_ENGINE_VERSION} · ${scoreInputsFingerprint(input).slice(0, 12)}`;
  } catch (err) {
    console.error("[pdf] score could not be calculated", err instanceof Error ? err.message : err);
  }

  const component = (key: string) => summaryResult?.components.find((c) => c.key === key) ?? null;
  const ratingLabel = summaryResult?.overallGrade ? GRADE_BANDS[summaryResult.overallGrade].label : "—";

  const { data: hrRec } = await supabase
    .from("appraisal_hr_recommendations")
    .select("recommendations, other_notes")
    .eq("appraisal_id", appraisalId)
    .maybeSingle();

  const rec = (hrRec?.recommendations as Record<string, boolean> | null) ?? {};
  const recLabels: string[] = [];
  const labels: Record<string, string> = {
    pay_increment: "Pay Increment",
    withhold_increment: "Withhold Increment",
    suitable_for_promotion: "Suitable for Promotion",
    remedial_action: "Remedial Action",
    probation: "Probation",
    eligible_for_award: "Eligible for Award",
    not_eligible_for_award: "Not Eligible for Award",
    job_enrichment: "Job Enrichment",
    reassignment: "Reassignment",
    separation: "Separation",
  };
  for (const [k, v] of Object.entries(rec)) {
    if (v && labels[k]) recLabels.push(labels[k]);
  }

  return {
    appraisal: { id: appraisal.id, is_management: !!appraisal.is_management, showLeadership },
    employee: { ...employee },
    manager,
    hrOfficer,
    cycle,
    workplanItems,
    coreRatings,
    technicalRatings,
    productivityRatings,
    leadershipRatings,
    scores: {
      workplan: formatScore(component("workplan")?.points),
      competency: formatScore(competencyPoints(summaryResult)),
      overall: formatScore(summaryResult?.totalPoints),
      ratingLabel,
      coreSelfScore: sectionPct(employeeResult, "cc"),
      coreMgrScore: sectionPct(summaryResult, "cc"),
      technicalSelfScore: sectionPct(employeeResult, "technical"),
      technicalMgrScore: sectionPct(summaryResult, "technical"),
      productivitySelfScore: sectionPct(employeeResult, "prod"),
      productivityMgrScore: sectionPct(summaryResult, "prod"),
      leadershipSelfScore: sectionPct(employeeResult, "leadership"),
      leadershipMgrScore: sectionPct(summaryResult, "leadership"),
      workplanTotal: sectionPct(summaryResult, "workplan"),
      selfWorkplanTotal: sectionPct(employeeResult, "workplan"),
      reference,
    },
    summaryComponents: (summaryResult?.components ?? []).map((c) => ({
      key: c.key,
      name: c.name,
      weight: c.weight,
      points: formatScore(c.points),
    })),
    hrRecommendation: {
      recommendation: recLabels.length ? recLabels.join(", ") : "—",
      comments: (hrRec?.other_notes as string) ?? "",
    },
    scoreSource,
  };
}
