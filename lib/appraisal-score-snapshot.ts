/**
 * Durable score snapshots (appraisal_score_snapshots). Server-only: callers pass a service-role client.
 * Stores the output of the canonical engine (lib/summary-calc.ts calcSummary) without recalculating it.
 *
 * Lifecycle (docs/scoring-specification.md section 8): MIDYEAR and FINAL each keep every revision and have at
 * most one current (not superseded) row. A FINAL revision is written for each sign-off attempt and is never
 * edited; migration 0083 supersedes it when the appraisal leaves the sign-off stages backwards.
 */

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CALCULATION_RULES,
  SUMMARY_ENGINE_VERSION,
  type ComponentScore,
  type SummaryCalcProps,
  type SummaryResult,
} from "@/lib/summary-calc";

export { SUMMARY_ENGINE_VERSION };

export const SCORE_SNAPSHOT_TYPES = ["MIDYEAR", "FINAL"] as const;
export type ScoreSnapshotType = (typeof SCORE_SNAPSHOT_TYPES)[number];

/** Why a FINAL snapshot stopped being current (0083). The two workflow reasons are set by the database trigger. */
export type FinalSupersededReason =
  | "SIGNOFF_WITHDRAWN"
  | "APPRAISAL_REOPENED"
  | "RESUBMITTED"
  | "INPUTS_CHANGED"
  | "SIGNOFF_NOT_SENT";

export class IncompleteScoreError extends Error {
  constructor(readonly missing: string[]) {
    super(`An incomplete score cannot be stored: ${missing.join("; ") || "incomplete"}`);
    this.name = "IncompleteScoreError";
  }
}

export interface PersistScoreSnapshotParams {
  supabase: SupabaseClient;
  appraisalId: string;
  scoreType: ScoreSnapshotType;
  checkInId?: string | null;
  isManagementTrack: boolean;
  input: SummaryCalcProps;
  result: SummaryResult;
  /** Who triggered the calculation (app user id). */
  actor: string | null;
  /** FINAL: the unsigned PDF printed from the same input and result. */
  document?: { path: string; sha256: string } | null;
}

export interface ScoreSnapshotRow {
  id?: string;
  appraisal_id: string;
  score_type: ScoreSnapshotType;
  /** Counts up from 1 for each type; earlier revisions are kept with superseded_at set. */
  revision: number;
  check_in_id: string | null;
  is_management_track: boolean;
  total_points: number;
  overall_grade: string | null;
  grade_label: string | null;
  cc_actual: number | null;
  cc_points: number | null;
  prod_actual: number | null;
  prod_points: number | null;
  technical_actual: number | null;
  technical_points: number | null;
  leadership_actual: number | null;
  leadership_points: number | null;
  workplan_actual: number | null;
  workplan_points: number | null;
  components: SummaryResult["components"];
  inputs: SummaryCalcProps;
  engine_version: string;
  calculation_rules: typeof CALCULATION_RULES;
  inputs_sha256: string;
  document_path: string | null;
  document_sha256: string | null;
  calculated_at: string;
  calculated_by: string | null;
}

export type PersistScoreSnapshotOutcome =
  | { written: true; row: ScoreSnapshotRow }
  | { written: false; reason: "appraisal_complete" };

const SECTION_COLUMNS = {
  cc: ["cc_actual", "cc_points"],
  prod: ["prod_actual", "prod_points"],
  technical: ["technical_actual", "technical_points"],
  leadership: ["leadership_actual", "leadership_points"],
  workplan: ["workplan_actual", "workplan_points"],
} as const;

function toJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Canonical JSON (sorted keys) so the same inputs always give the same fingerprint. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The scored inputs as stored on a snapshot. */
export function snapshotInputs(input: SummaryCalcProps): SummaryCalcProps {
  return toJson({
    workplanItems: input.workplanItems,
    competencies: input.competencies,
    technical: input.technical,
    productivity: input.productivity,
    leadership: input.leadership ?? [],
    isManagementTrack: input.isManagementTrack,
  });
}

/** SHA-256 fingerprint of the scored inputs: two calculations with the same fingerprint scored the same data. */
export function scoreInputsFingerprint(input: SummaryCalcProps): string {
  return createHash("sha256").update(canonicalJson(snapshotInputs(input))).digest("hex");
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function buildScoreSnapshotRow(
  params: Omit<PersistScoreSnapshotParams, "supabase">,
  calculatedAt: string = new Date().toISOString()
): ScoreSnapshotRow {
  const { appraisalId, scoreType, checkInId, isManagementTrack, input, result, actor, document } = params;

  if (!SCORE_SNAPSHOT_TYPES.includes(scoreType)) {
    throw new Error(`Invalid score snapshot type: ${String(scoreType)}`);
  }
  if (input.isManagementTrack !== isManagementTrack || result.isManagementTrack !== isManagementTrack) {
    throw new Error("Score snapshot track does not match the calculation input/result");
  }
  if (result.perspective !== "supervisor") {
    throw new Error("Only the supervisor (official) score can be stored");
  }
  if (!result.complete || result.totalPoints == null) {
    throw new IncompleteScoreError(result.missing);
  }

  const sections: Record<string, number | null> = {};
  for (const [key, [actualCol, pointsCol]] of Object.entries(SECTION_COLUMNS)) {
    const component = result.components.find((c) => c.key === key);
    sections[actualCol] = component ? component.actual : null;
    sections[pointsCol] = component ? component.points : null;
  }

  return {
    appraisal_id: appraisalId,
    score_type: scoreType,
    revision: 1,
    check_in_id: checkInId ?? null,
    is_management_track: isManagementTrack,
    total_points: result.totalPoints,
    overall_grade: result.overallGrade ?? null,
    grade_label: result.gradeBand ?? null,
    cc_actual: sections.cc_actual,
    cc_points: sections.cc_points,
    prod_actual: sections.prod_actual,
    prod_points: sections.prod_points,
    technical_actual: sections.technical_actual,
    technical_points: sections.technical_points,
    leadership_actual: sections.leadership_actual,
    leadership_points: sections.leadership_points,
    workplan_actual: sections.workplan_actual,
    workplan_points: sections.workplan_points,
    components: toJson(result.components),
    inputs: snapshotInputs(input),
    engine_version: SUMMARY_ENGINE_VERSION,
    calculation_rules: toJson(CALCULATION_RULES),
    inputs_sha256: scoreInputsFingerprint(input),
    document_path: scoreType === "FINAL" ? document?.path ?? null : null,
    document_sha256: scoreType === "FINAL" ? document?.sha256 ?? null : null,
    calculated_at: calculatedAt,
    calculated_by: actor,
  };
}

/** The current (not superseded) snapshot of a type for an appraisal, or null. */
export async function findScoreSnapshot(
  supabase: SupabaseClient,
  appraisalId: string,
  scoreType: ScoreSnapshotType
): Promise<{ id: string; check_in_id: string | null; revision: number } | null> {
  const { data, error } = await supabase
    .from("appraisal_score_snapshots")
    .select("id, check_in_id, revision")
    .eq("appraisal_id", appraisalId)
    .eq("score_type", scoreType)
    .is("superseded_at", null)
    .maybeSingle();
  if (error) throw new Error(`Score snapshot lookup failed: ${error.message}`);
  if (!data) return null;
  const row = data as { id: string; check_in_id: string | null; revision?: number | null };
  return { id: row.id, check_in_id: row.check_in_id, revision: Number(row.revision ?? 1) || 1 };
}

/** A stored FINAL snapshot in full, as the Summary, sign-off status and finalisation read it. */
export interface StoredFinalScore {
  id: string;
  revision: number;
  isManagementTrack: boolean;
  totalPoints: number;
  overallGrade: string | null;
  gradeLabel: string | null;
  components: ComponentScore[];
  inputs: SummaryCalcProps | null;
  engineVersion: string;
  inputsSha256: string | null;
  documentPath: string | null;
  documentSha256: string | null;
  calculatedAt: string;
}

/** The current FINAL snapshot with its stored components, or null. Never recalculates. */
export async function loadCurrentFinalScore(supabase: SupabaseClient, appraisalId: string): Promise<StoredFinalScore | null> {
  const { data, error } = await supabase
    .from("appraisal_score_snapshots")
    .select("*")
    .eq("appraisal_id", appraisalId)
    .eq("score_type", "FINAL")
    .is("superseded_at", null)
    .maybeSingle();
  if (error) throw new Error(`Score snapshot lookup failed: ${error.message}`);
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const components = (Array.isArray(row.components) ? row.components : []) as Partial<ComponentScore>[];
  return {
    id: String(row.id),
    revision: Number(row.revision ?? 1) || 1,
    isManagementTrack: row.is_management_track === true,
    totalPoints: Number(row.total_points),
    overallGrade: (row.overall_grade as string | null) ?? null,
    gradeLabel: (row.grade_label as string | null) ?? null,
    // v1 snapshots predate the completeness fields; a stored snapshot was always a complete calculation
    components: components.map((c) => ({
      ...(c as ComponentScore),
      complete: c.complete ?? true,
      required: c.required ?? 0,
      assessed: c.assessed ?? 0,
    })),
    inputs: (row.inputs as SummaryCalcProps | null) ?? null,
    engineVersion: String(row.engine_version ?? ""),
    inputsSha256: (row.inputs_sha256 as string | null) ?? null,
    documentPath: (row.document_path as string | null) ?? null,
    documentSha256: (row.document_sha256 as string | null) ?? null,
    calculatedAt: String(row.calculated_at ?? ""),
  };
}

/** Read-only headline fields of a stored snapshot, for presentation and reporting. */
export interface ScoreSnapshotSummary {
  appraisal_id: string;
  score_type: ScoreSnapshotType;
  revision: number;
  total_points: number;
  overall_grade: string | null;
  grade_label: string | null;
  check_in_id: string | null;
  is_management_track: boolean;
  calculated_at: string;
}

const SUMMARY_COLUMNS =
  "appraisal_id, score_type, total_points, overall_grade, grade_label, check_in_id, is_management_track, calculated_at";

function toSummary(row: Record<string, unknown>): ScoreSnapshotSummary {
  return {
    appraisal_id: String(row.appraisal_id),
    score_type: row.score_type as ScoreSnapshotType,
    revision: Number(row.revision ?? 1) || 1,
    total_points: Number(row.total_points),
    overall_grade: (row.overall_grade as string | null) ?? null,
    grade_label: (row.grade_label as string | null) ?? null,
    check_in_id: (row.check_in_id as string | null) ?? null,
    is_management_track: row.is_management_track === true,
    calculated_at: String(row.calculated_at ?? ""),
  };
}

/** The current MIDYEAR and FINAL snapshots of one appraisal, keyed by type (absent when not recorded). */
export async function loadScoreSnapshotSummaries(
  supabase: SupabaseClient,
  appraisalId: string
): Promise<Partial<Record<ScoreSnapshotType, ScoreSnapshotSummary>>> {
  const { data, error } = await supabase
    .from("appraisal_score_snapshots")
    .select(`${SUMMARY_COLUMNS}, revision`)
    .eq("appraisal_id", appraisalId)
    .in("score_type", [...SCORE_SNAPSHOT_TYPES])
    .is("superseded_at", null);
  if (error) throw new Error(`Score snapshot lookup failed: ${error.message}`);
  const out: Partial<Record<ScoreSnapshotType, ScoreSnapshotSummary>> = {};
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const s = toSummary(row);
    if (SCORE_SNAPSHOT_TYPES.includes(s.score_type) && !out[s.score_type]) out[s.score_type] = s;
  }
  return out;
}

/** One recorded MIDYEAR score revision, current or superseded. */
export interface MidyearScoreRevision {
  revision: number;
  total_points: number;
  overall_grade: string | null;
  grade_label: string | null;
  check_in_id: string | null;
  calculated_at: string;
  superseded_at: string | null;
}

/** Every MIDYEAR revision of one appraisal, oldest first. The current one has superseded_at null. */
export async function listMidyearScoreRevisions(supabase: SupabaseClient, appraisalId: string): Promise<MidyearScoreRevision[]> {
  const { data, error } = await supabase
    .from("appraisal_score_snapshots")
    .select("revision, total_points, overall_grade, grade_label, check_in_id, calculated_at, superseded_at")
    .eq("appraisal_id", appraisalId)
    .eq("score_type", "MIDYEAR")
    .order("revision", { ascending: true });
  if (error) throw new Error(`Score snapshot lookup failed: ${error.message}`);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    revision: Number(row.revision ?? 1) || 1,
    total_points: Number(row.total_points),
    overall_grade: (row.overall_grade as string | null) ?? null,
    grade_label: (row.grade_label as string | null) ?? null,
    check_in_id: (row.check_in_id as string | null) ?? null,
    calculated_at: String(row.calculated_at ?? ""),
    superseded_at: (row.superseded_at as string | null) ?? null,
  }));
}

const ID_CHUNK = 200;

/**
 * Current snapshots of exactly one score type for the given appraisals: one entry per appraisal.
 * Reports call this once per type, so MIDYEAR and FINAL are never mixed. Superseded revisions of either type
 * are excluded.
 */
export async function listScoreSnapshotsByType(
  supabase: SupabaseClient,
  scoreType: ScoreSnapshotType,
  appraisalIds: string[]
): Promise<Map<string, ScoreSnapshotSummary>> {
  if (!SCORE_SNAPSHOT_TYPES.includes(scoreType)) throw new Error(`Invalid score snapshot type: ${String(scoreType)}`);
  const out = new Map<string, ScoreSnapshotSummary>();
  const ids = [...new Set(appraisalIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await supabase
      .from("appraisal_score_snapshots")
      .select(`${SUMMARY_COLUMNS}, revision`)
      .eq("score_type", scoreType)
      .in("appraisal_id", ids.slice(i, i + ID_CHUNK))
      .is("superseded_at", null);
    if (error) throw new Error(`Score snapshot lookup failed: ${error.message}`);
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      const s = toSummary(row);
      if (s.score_type === scoreType && !out.has(s.appraisal_id)) out.set(s.appraisal_id, s);
    }
  }
  return out;
}

/** Number of superseded (kept, no longer current) FINAL revisions per appraisal; appraisals with none are absent. */
export async function countSupersededFinalRevisions(supabase: SupabaseClient, appraisalIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const ids = [...new Set(appraisalIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await supabase
      .from("appraisal_score_snapshots")
      .select("appraisal_id, superseded_at")
      .eq("score_type", "FINAL")
      .in("appraisal_id", ids.slice(i, i + ID_CHUNK))
      .not("superseded_at", "is", null);
    if (error) throw new Error(`Score snapshot lookup failed: ${error.message}`);
    for (const row of (data ?? []) as { appraisal_id: string; superseded_at: string | null }[]) {
      if (row.superseded_at) out.set(row.appraisal_id, (out.get(row.appraisal_id) ?? 0) + 1);
    }
  }
  return out;
}

/**
 * Marks the current FINAL snapshot superseded (kept, never deleted). Used when a sign-off attempt is abandoned
 * before an agreement exists, and before a resubmission writes the next revision. Returns the superseded id.
 */
export async function supersedeCurrentFinal(
  supabase: SupabaseClient,
  appraisalId: string,
  params: { actor: string | null; reason: FinalSupersededReason; onlyId?: string }
): Promise<string | null> {
  let query = supabase
    .from("appraisal_score_snapshots")
    .update({ superseded_at: new Date().toISOString(), superseded_by: params.actor, superseded_reason: params.reason })
    .eq("appraisal_id", appraisalId)
    .eq("score_type", "FINAL")
    .is("superseded_at", null);
  if (params.onlyId) query = query.eq("id", params.onlyId);
  const { data, error } = await query.select("id");
  if (error) throw new Error(`Failed to supersede score snapshot: ${error.message}`);
  return ((data ?? []) as { id: string }[])[0]?.id ?? null;
}

/**
 * Writes the next revision of a snapshot type. A current revision still in place is marked superseded first,
 * never overwritten (FINAL: reason RESUBMITTED). Refuses an incomplete result, and never writes once the
 * appraisal is COMPLETE. Returns the stored row including its id.
 */
export async function persistScoreSnapshot(
  params: PersistScoreSnapshotParams
): Promise<PersistScoreSnapshotOutcome> {
  const { supabase, ...rest } = params;
  const row = buildScoreSnapshotRow(rest);

  const { data: appraisal, error: appErr } = await supabase
    .from("appraisals")
    .select("status")
    .eq("id", row.appraisal_id)
    .single();
  if (appErr || !appraisal) {
    throw new Error(`Score snapshot: appraisal not found (${appErr?.message ?? "no row"})`);
  }

  if (String(appraisal.status).toUpperCase() === "COMPLETE") {
    console.warn(`[score-snapshot] ${row.score_type} snapshot for appraisal ${row.appraisal_id} not written: appraisal is COMPLETE`);
    return { written: false, reason: "appraisal_complete" };
  }

  const { data: prior, error: priorErr } = await supabase
    .from("appraisal_score_snapshots")
    .select("id, revision, superseded_at")
    .eq("appraisal_id", row.appraisal_id)
    .eq("score_type", row.score_type);
  if (priorErr) throw new Error(`Score snapshot lookup failed: ${priorErr.message}`);
  const revisions = (prior ?? []) as { id: string; revision?: number | null; superseded_at?: string | null }[];
  const current = revisions.find((r) => r.superseded_at == null);
  if (current) {
    const update =
      row.score_type === "FINAL"
        ? { superseded_at: row.calculated_at, superseded_by: row.calculated_by, superseded_reason: "RESUBMITTED" }
        : { superseded_at: row.calculated_at, superseded_by: row.calculated_by };
    const { error: supErr } = await supabase
      .from("appraisal_score_snapshots")
      .update(update)
      .eq("id", current.id)
      .is("superseded_at", null);
    if (supErr) throw new Error(`Failed to supersede score snapshot: ${supErr.message}`);
  }
  row.revision = revisions.reduce((max, r) => Math.max(max, Number(r.revision ?? 1) || 1), 0) + 1;
  const { data: inserted, error } = await supabase.from("appraisal_score_snapshots").insert(row).select("id").single();
  if (error || !inserted) throw new Error(`Failed to store score snapshot: ${error?.message ?? "no row returned"}`);
  row.id = String((inserted as { id: string }).id);

  await recordScoreSnapshotAudit(supabase, row);
  return { written: true, row };
}

const SNAPSHOT_AUDIT_SUMMARY: Record<ScoreSnapshotType, string> = {
  MIDYEAR: "Mid-Year score recorded",
  FINAL: "Final score recorded",
};

/** Non-blocking audit of a stored snapshot. Identifies the calculation, not the score itself. */
async function recordScoreSnapshotAudit(supabase: SupabaseClient, row: ScoreSnapshotRow): Promise<void> {
  const revised = row.revision > 1;
  const summary =
    row.score_type === "MIDYEAR" && revised
      ? `Revised Mid-Year score recorded (revision ${row.revision})`
      : row.score_type === "FINAL" && revised
        ? `Final score recorded for sign-off (revision ${row.revision})`
        : SNAPSHOT_AUDIT_SUMMARY[row.score_type];
  try {
    await supabase.from("appraisal_audit").insert({
      appraisal_id: row.appraisal_id,
      action_type: "score_snapshot_recorded",
      actor_id: row.calculated_by,
      summary,
      detail: {
        score_type: row.score_type,
        snapshot_id: row.id ?? null,
        revision: row.revision,
        superseded_revision: revised ? row.revision - 1 : null,
        check_in_id: row.check_in_id,
        is_management_track: row.is_management_track,
        engine_version: row.engine_version,
        inputs_sha256: row.inputs_sha256,
        document_sha256: row.document_sha256,
        calculated_at: row.calculated_at,
      },
    });
  } catch (err) {
    console.error("[score-snapshot] audit not recorded:", err instanceof Error ? err.message : err);
  }
}
