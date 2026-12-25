import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { getReportingStructureFromDynamics } from "@/lib/reporting-structure";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * GET /api/appraisals/[id]/has-direct-reports
 * Returns whether the appraisal's employee has direct reports in HRMIS (same logic as profile).
 * Anyone who may view the appraisal (lib/appraisal-access.ts).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabase();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    const appraisal = loaded.appraisal;

    const structure = await getReportingStructureFromDynamics(
      appraisal.employee_id,
      null
    );
    const hasDirectReports = (structure.directReports?.length ?? 0) > 0;

    return NextResponse.json({ hasDirectReports });
  } catch (err) {
    console.error("[has-direct-reports]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Failed to check direct reports" }, { status: 500 });
  }
}
