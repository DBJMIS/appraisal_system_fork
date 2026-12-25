import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { listMidyearScoreRevisions, loadScoreSnapshotSummaries, type ScoreSnapshotSummary } from "@/lib/appraisal-score-snapshot";
import { compareScores, type StoredScore } from "@/lib/score-comparison";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and service role key required");
  return createClient(url, key);
}

type RouteContext = { params: Promise<{ id: string }> };

const stored = (s: ScoreSnapshotSummary | undefined): StoredScore | null =>
  s ? { total: s.total_points, grade: s.overall_grade, gradeLabel: s.grade_label } : null;

/**
 * GET /api/appraisals/[id]/score-snapshots
 * Read-only MIDYEAR and FINAL scores as stored, with the change between them. No recalculation.
 * Visible to the same people as the appraisal's check-ins.
 */
export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;

    const snapshots = await loadScoreSnapshotSummaries(supabase, appraisalId);
    const comparison = compareScores(stored(snapshots.MIDYEAR), stored(snapshots.FINAL));
    const midyearRevisions = await listMidyearScoreRevisions(supabase, appraisalId);
    return NextResponse.json({
      ...comparison,
      midyearRecordedAt: snapshots.MIDYEAR?.calculated_at ?? null,
      finalRecordedAt: snapshots.FINAL?.calculated_at ?? null,
      midyearRevision: snapshots.MIDYEAR?.revision ?? null,
      midyearRevisions: midyearRevisions.map((r) => ({
        revision: r.revision,
        total: r.total_points,
        grade: r.overall_grade,
        gradeLabel: r.grade_label,
        recordedAt: r.calculated_at,
        supersededAt: r.superseded_at,
      })),
    });
  } catch (err) {
    console.error("[score-snapshots]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
