import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { generateRecommendation } from "@/lib/recommendation-engine";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/recommendation
 * Generates system recommendation from appraisal score and recommendation_rules.
 * Does not modify manager override; idempotent. HR only, never on their own appraisal.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const loaded = await loadAppraisalForAction(getSupabaseAdmin(), user, appraisalId, "view_hr_recommendations");
    if (!loaded.ok) return loaded.response;
    if (!loaded.relation.isHr) {
      return NextResponse.json({ error: "Only HR can generate recommendations", code: "FORBIDDEN" }, { status: 403 });
    }

    const result = await generateRecommendation(appraisalId);

    return NextResponse.json({
      appraisalId: result.appraisalId,
      recommendation: result.recommendation,
      status: result.status,
    });
  } catch (err) {
    console.error("[recommendation]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Recommendation failed" }, { status: 500 });
  }
}
