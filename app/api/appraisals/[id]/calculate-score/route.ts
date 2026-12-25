import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

/**
 * POST /api/appraisals/[id]/calculate-score — retired (Batch 5).
 * The second scoring engine (lib/score-engine.ts) wrote alternative scores to appraisal_section_scores. All scores
 * now come from lib/summary-calc.ts; official results are the FINAL score snapshots (docs/scoring-specification.md).
 * Historical appraisal_section_scores rows are kept and read only for appraisals completed before snapshots.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(
    {
      error: "This scoring service has been retired. Scores are calculated automatically on the appraisal summary.",
      code: "SCORING_ENGINE_RETIRED",
    },
    { status: 410 }
  );
}
