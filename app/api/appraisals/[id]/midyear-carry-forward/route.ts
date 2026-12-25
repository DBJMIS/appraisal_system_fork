import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { loadCycleMidyearConfig } from "@/lib/midyear-config";
import { loadMidyearCarryForward } from "@/lib/midyear-final-review-context";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and service role key required");
  return createClient(url, key);
}

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/appraisals/[id]/midyear-carry-forward
 * The employee's own inputs from their completed Mid-Year Review, so they can copy them into blank
 * self-assessment fields. Only the employee, only while they can edit their self-assessment. Writes nothing.
 */
export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "edit_employee_inputs");
    if (!loaded.ok) return loaded.response;

    const { config } = await loadCycleMidyearConfig(supabase, (loaded.appraisal as { cycle_id?: string | null }).cycle_id);
    return NextResponse.json(await loadMidyearCarryForward(supabase, appraisalId, config.enabled));
  } catch (err) {
    console.error("[midyear-carry-forward]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
