/**
 * Which workplan_items columns belong to the approved plan, and the plan fingerprint stored with each approval
 * (appraisal_approvals.workplan_fingerprint, migration 0082). Both approvals must be for the same plan.
 * Server-only (node:crypto).
 */

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseWorkplanDateForDb } from "@/lib/workplan-excel-parse";

/** Set during planning (DRAFT) and frozen by approval. */
export const WORKPLAN_PLAN_FIELDS = [
  "corporate_objective",
  "division_objective",
  "corporate_objective_id",
  "divisional_objective_id",
  "individual_objective",
  "major_task",
  "key_output",
  "performance_standard",
  "weight",
  "metric_type",
  "metric_target",
  "metric_deadline",
] as const;

/** Entered by the employee during self-assessment. */
export const WORKPLAN_EMPLOYEE_RESULT_FIELDS = ["actual_result", "points", "metric_actual_raw", "metric_completion_date"] as const;

const NUMERIC = new Set(["weight", "metric_target", "actual_result", "points", "metric_actual_raw"]);
const DATES = new Set(["metric_deadline", "metric_completion_date"]);

/** Comparable form of one column value: "" and null are the same, numbers by value, dates as YYYY-MM-DD. */
export function normalizePlanValue(field: string, value: unknown): string | number | null {
  // the database default and the save route both treat a missing metric type as PERCENT
  if (field === "metric_type") return String(value ?? "").trim().toUpperCase() || "PERCENT";
  if (value === undefined || value === null) return null;
  if (NUMERIC.has(field)) {
    if (typeof value === "string" && value.trim() === "") return null;
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }
  if (DATES.has(field)) {
    const iso = typeof value === "string" ? /^(\d{4}-\d{2}-\d{2})(?:[T ]|$)/.exec(value.trim()) : null;
    return iso ? iso[1] : parseWorkplanDateForDb(value);
  }
  const s = String(value).trim();
  return s === "" ? null : s;
}

/** Plan fields whose submitted value differs from the stored row. */
export function changedPlanFields(stored: Record<string, unknown>, submitted: Record<string, unknown>): string[] {
  return WORKPLAN_PLAN_FIELDS.filter(
    (f) => submitted[f] !== undefined && normalizePlanValue(f, stored[f]) !== normalizePlanValue(f, submitted[f])
  );
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * SHA-256 over the plan: objectives (plan fields), technical competency structure and competency weights,
 * each ordered by id. Results and ratings are excluded.
 */
export async function computePlanFingerprint(supabase: SupabaseClient, appraisalId: string): Promise<string> {
  const { data: wp, error: wpErr } = await supabase.from("workplans").select("id").eq("appraisal_id", appraisalId).maybeSingle();
  if (wpErr) throw new Error(`workplan read failed: ${wpErr.message}`);
  let items: Record<string, unknown>[] = [];
  if (wp?.id) {
    const { data, error } = await supabase.from("workplan_items").select("*").eq("workplan_id", wp.id);
    if (error) throw new Error(`workplan items read failed: ${error.message}`);
    items = (data ?? []) as Record<string, unknown>[];
  }
  const { data: tech, error: techErr } = await supabase
    .from("appraisal_technical_competencies")
    .select("id, name, required_level, weight")
    .eq("appraisal_id", appraisalId);
  if (techErr) throw new Error(`technical competencies read failed: ${techErr.message}`);
  const { data: factors, error: facErr } = await supabase
    .from("appraisal_factor_ratings")
    .select("factor_id, weight")
    .eq("appraisal_id", appraisalId);
  if (facErr) throw new Error(`competency weights read failed: ${facErr.message}`);

  const byId = (a: { id?: unknown }, b: { id?: unknown }) => String(a.id).localeCompare(String(b.id));
  const plan = {
    objectives: items
      .map((row) => ({ id: row.id, ...Object.fromEntries(WORKPLAN_PLAN_FIELDS.map((f) => [f, normalizePlanValue(f, row[f])])) }))
      .sort(byId),
    technical: ((tech ?? []) as Record<string, unknown>[])
      .map((t) => ({ id: t.id, name: t.name ?? null, required_level: t.required_level ?? null, weight: normalizePlanValue("weight", t.weight) }))
      .sort(byId),
    competency_weights: ((factors ?? []) as Record<string, unknown>[])
      .map((f) => ({ id: f.factor_id, weight: normalizePlanValue("weight", f.weight) }))
      .sort(byId),
  };
  return createHash("sha256").update(canonical(plan)).digest("hex");
}
