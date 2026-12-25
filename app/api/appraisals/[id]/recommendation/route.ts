import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

/**
 * POST /api/appraisals/[id]/recommendation — retired (Batch 5).
 * It derived recommendations from the retired second scoring engine's appraisal_section_scores.final_rating.
 * HR recommendations are recorded through /api/hr/recommendations; existing appraisal_recommendations rows are kept.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(
    {
      error: "Automatic recommendations have been retired. HR records recommendations on the appraisal.",
      code: "SCORING_ENGINE_RETIRED",
    },
    { status: 410 }
  );
}
