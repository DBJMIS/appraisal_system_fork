/**
 * Management track backfill PREVIEW (read-only, docs/scoring-specification.md "Management track backfill").
 *
 * Appraisals approved before migration 0082 have no frozen appraisals.management_track; their track is still
 * resolved live from HRMIS, so a reporting-line change can silently move them between the 60% and 70% workplan
 * structures. This module proposes the track to freeze for each of them from the evidence already stored, and
 * flags every record a person has to decide. It never writes: applying a backfill is a separate, HR-approved step.
 *
 * Evidence, strongest first. Signed history always wins and is never re-scored:
 *   SIGNED_FINAL       the FINAL score snapshot of an appraisal that is signed (HR Review, Complete, or a signed agreement)
 *   FINAL              the current FINAL snapshot of an appraisal still in sign-off
 *   MIDYEAR            the current scored Mid-Year snapshot
 *   IS_MANAGEMENT_FLAG appraisals.is_management = true (false is the column default, so it is not evidence)
 *   LEADERSHIP_RATINGS leadership ratings were entered (absence is not evidence)
 *   HRMIS_CURRENT      today's HRMIS answer, only when a resolver is supplied; it may differ from the cycle's
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { listScoreSnapshotsByType } from "@/lib/appraisal-score-snapshot";

export type TrackEvidenceSource = "SIGNED_FINAL" | "FINAL" | "MIDYEAR" | "IS_MANAGEMENT_FLAG" | "LEADERSHIP_RATINGS" | "HRMIS_CURRENT";

export interface TrackEvidence {
  source: TrackEvidenceSource;
  managementTrack: boolean;
}

export type BackfillDecision =
  /** management_track is stored and no stored score contradicts it. */
  | "ALREADY_SET"
  /** management_track is stored but a stored score was calculated on the other track: HR review. */
  | "STORED_CONFLICT"
  /** One track is supported by the evidence (or by the signed record). */
  | "PROPOSE"
  /** The evidence disagrees and nothing is signed: HR decision. */
  | "AMBIGUOUS"
  /** Nothing stored indicates the track: HRMIS or HR decision. */
  | "NO_EVIDENCE";

export interface BackfillCandidate {
  appraisalId: string;
  status: string;
  stored: boolean | null;
  proposed: boolean | null;
  decision: BackfillDecision;
  basis: TrackEvidenceSource | null;
  signedHistory: boolean;
  evidence: TrackEvidence[];
  /** Evidence that disagrees with the proposal (a signed record is kept regardless). */
  conflicts: TrackEvidenceSource[];
}

export interface BackfillAppraisal {
  id: string;
  status: string;
  is_management: boolean | null;
  management_track: boolean | null;
}

export interface BackfillFacts {
  appraisal: BackfillAppraisal;
  signed: boolean;
  currentFinal: boolean | null;
  currentMidyear: boolean | null;
  leadershipRated: boolean;
  hrmis: boolean | null;
}

const OUT_OF_SCOPE = new Set(["DRAFT", "PENDING_APPROVAL", "CANCELLED"]);
const SIGNED_STATUSES = new Set(["HR_REVIEW", "COMPLETE"]);
const PRIORITY: TrackEvidenceSource[] = ["SIGNED_FINAL", "FINAL", "MIDYEAR", "IS_MANAGEMENT_FLAG", "LEADERSHIP_RATINGS", "HRMIS_CURRENT"];

export function classifyTrackBackfill(f: BackfillFacts): BackfillCandidate {
  const evidence: TrackEvidence[] = [];
  if (f.currentFinal != null) evidence.push({ source: f.signed ? "SIGNED_FINAL" : "FINAL", managementTrack: f.currentFinal });
  if (f.currentMidyear != null) evidence.push({ source: "MIDYEAR", managementTrack: f.currentMidyear });
  if (f.appraisal.is_management === true) evidence.push({ source: "IS_MANAGEMENT_FLAG", managementTrack: true });
  if (f.leadershipRated) evidence.push({ source: "LEADERSHIP_RATINGS", managementTrack: true });
  if (f.hrmis != null) evidence.push({ source: "HRMIS_CURRENT", managementTrack: f.hrmis });
  evidence.sort((a, b) => PRIORITY.indexOf(a.source) - PRIORITY.indexOf(b.source));

  const stored = typeof f.appraisal.management_track === "boolean" ? f.appraisal.management_track : null;
  const base = { appraisalId: f.appraisal.id, status: f.appraisal.status, stored, signedHistory: f.signed, evidence };
  const disagreeing = (track: boolean) => evidence.filter((e) => e.managementTrack !== track).map((e) => e.source);

  if (stored != null) {
    const scored = evidence.filter((e) => e.source === "SIGNED_FINAL" || e.source === "FINAL" || e.source === "MIDYEAR");
    const contradicted = scored.some((e) => e.managementTrack !== stored);
    return {
      ...base,
      proposed: stored,
      decision: contradicted ? "STORED_CONFLICT" : "ALREADY_SET",
      basis: null,
      conflicts: contradicted ? scored.filter((e) => e.managementTrack !== stored).map((e) => e.source) : [],
    };
  }

  const signedFinal = evidence.find((e) => e.source === "SIGNED_FINAL");
  if (signedFinal) {
    return { ...base, proposed: signedFinal.managementTrack, decision: "PROPOSE", basis: "SIGNED_FINAL", conflicts: disagreeing(signedFinal.managementTrack) };
  }
  if (evidence.length === 0) {
    return { ...base, proposed: null, decision: "NO_EVIDENCE", basis: null, conflicts: [] };
  }
  const top = evidence[0];
  const conflicts = disagreeing(top.managementTrack);
  if (conflicts.length > 0) {
    return { ...base, proposed: null, decision: "AMBIGUOUS", basis: null, conflicts };
  }
  return { ...base, proposed: top.managementTrack, decision: "PROPOSE", basis: top.source, conflicts: [] };
}

export interface BackfillPreview {
  readOnly: true;
  generatedAt: string;
  cycleId: string | null;
  hrmisConsulted: boolean;
  summary: Record<BackfillDecision, number> & { total: number; withConflicts: number };
  candidates: BackfillCandidate[];
}

const CHUNK = 200;

/** Reads only; throws on any database error so a partial preview is never shown as complete. */
export async function loadManagementTrackBackfillPreview(
  supabase: SupabaseClient,
  options: { cycleId?: string | null; hrmis?: (appraisal: BackfillAppraisal & { employee_id: string }) => Promise<boolean | null>; now?: Date } = {}
): Promise<BackfillPreview> {
  const fail = (what: string, err: { message: string } | null) => {
    if (err) throw new Error(`${what}: ${err.message}`);
  };

  let query = supabase.from("appraisals").select("id, employee_id, status, is_management, management_track").eq("review_type", "annual");
  if (options.cycleId) query = query.eq("cycle_id", options.cycleId);
  const { data: appraisalRows, error: aErr } = await query;
  fail("appraisals", aErr);
  const appraisals = ((appraisalRows ?? []) as (BackfillAppraisal & { employee_id: string })[])
    .map((a) => ({ ...a, status: String(a.status ?? "").toUpperCase() }))
    .filter((a) => !OUT_OF_SCOPE.has(a.status));
  const ids = appraisals.map((a) => a.id);

  const { data: categories, error: cErr } = await supabase.from("evaluation_categories").select("id").eq("category_type", "leadership");
  fail("evaluation categories", cErr);
  const leadershipCategoryIds = (categories ?? []).map((c: { id: string }) => c.id);
  let leadershipFactorIds = new Set<string>();
  if (leadershipCategoryIds.length > 0) {
    const { data: factors, error: fErr } = await supabase.from("evaluation_factors").select("id").in("category_id", leadershipCategoryIds);
    fail("evaluation factors", fErr);
    leadershipFactorIds = new Set((factors ?? []).map((f: { id: string }) => f.id));
  }

  const [finals, midyears] = await Promise.all([
    listScoreSnapshotsByType(supabase, "FINAL", ids),
    listScoreSnapshotsByType(supabase, "MIDYEAR", ids),
  ]);
  const currentFinal = new Map([...finals].map(([appraisalId, s]) => [appraisalId, s.is_management_track]));
  const currentMidyear = new Map([...midyears].map(([appraisalId, s]) => [appraisalId, s.is_management_track]));
  const signedAgreement = new Set<string>();
  const leadershipRated = new Set<string>();

  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const { data: agreements, error: gErr } = await supabase.from("appraisal_agreements").select("appraisal_id, status").in("appraisal_id", chunk);
    fail("agreements", gErr);
    for (const g of (agreements ?? []) as { appraisal_id: string; status: string }[]) {
      if (String(g.status).toUpperCase() === "SIGNED") signedAgreement.add(g.appraisal_id);
    }

    if (leadershipFactorIds.size > 0) {
      const { data: ratings, error: rErr } = await supabase
        .from("appraisal_factor_ratings")
        .select("appraisal_id, factor_id, self_rating_code, manager_rating_code")
        .in("appraisal_id", chunk);
      fail("factor ratings", rErr);
      for (const r of (ratings ?? []) as { appraisal_id: string; factor_id: string; self_rating_code: string | null; manager_rating_code: string | null }[]) {
        if (leadershipFactorIds.has(r.factor_id) && (r.self_rating_code || r.manager_rating_code)) leadershipRated.add(r.appraisal_id);
      }
    }
  }

  const candidates: BackfillCandidate[] = [];
  for (const a of appraisals) {
    const hrmis = options.hrmis && a.management_track == null ? await options.hrmis(a) : null;
    candidates.push(
      classifyTrackBackfill({
        appraisal: a,
        signed: SIGNED_STATUSES.has(a.status) || signedAgreement.has(a.id),
        currentFinal: currentFinal.get(a.id) ?? null,
        currentMidyear: currentMidyear.get(a.id) ?? null,
        leadershipRated: leadershipRated.has(a.id),
        hrmis,
      })
    );
  }

  const summary = { ALREADY_SET: 0, STORED_CONFLICT: 0, PROPOSE: 0, AMBIGUOUS: 0, NO_EVIDENCE: 0, total: candidates.length, withConflicts: 0 };
  for (const c of candidates) {
    summary[c.decision]++;
    if (c.conflicts.length > 0) summary.withConflicts++;
  }
  return {
    readOnly: true,
    generatedAt: (options.now ?? new Date()).toISOString(),
    cycleId: options.cycleId ?? null,
    hrmisConsulted: Boolean(options.hrmis),
    summary,
    candidates,
  };
}
