import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { calculateAppraisalScore } from "@/lib/score-engine";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/calculate-score
 * Runs the scoring engine for the appraisal and stores results in appraisal_section_scores.
 * HR only, never on their own appraisal; the admin role alone does not grant appraisal content.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const loaded = await loadAppraisalForAction(getSupabaseAdmin(), user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    if (!loaded.relation.isHr || loaded.relation.isEmployee) {
      return NextResponse.json({ error: "Only HR can recalculate scores", code: "FORBIDDEN" }, { status: 403 });
    }

    const scores = await calculateAppraisalScore(appraisalId);

    return NextResponse.json(scores);
  } catch (err) {
    console.error("[calculate-score]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Calculate score failed" }, { status: 500 });
  }
}
