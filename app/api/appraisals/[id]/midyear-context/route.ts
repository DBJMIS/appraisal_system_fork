import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { loadCycleMidyearConfig } from "@/lib/midyear-config";
import { loadMidyearFinalReviewContext } from "@/lib/midyear-final-review-context";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and service role key required");
  return createClient(url, key);
}

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/appraisals/[id]/midyear-context
 * Read-only Mid-Year results per workplan item and the current Mid-Year score, for reference in the
 * Final Review. Visible to the same people as the appraisal's check-ins. Writes nothing.
 */
export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    const appraisal = loaded.appraisal;

    const { config } = await loadCycleMidyearConfig(supabase, (appraisal as { cycle_id?: string | null }).cycle_id);
    return NextResponse.json(await loadMidyearFinalReviewContext(supabase, appraisalId, config.enabled));
  } catch (err) {
    console.error("[midyear-context]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
