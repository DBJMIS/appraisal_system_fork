import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { loadAppraisalScoreView } from "@/lib/appraisal-score-view";
import { ManagementTrackError } from "@/lib/management-track";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * GET: the appraisal's score (lib/appraisal-score-view.ts). From sign-off onward this is the stored FINAL
 * snapshot; before that a provisional calculation. The top level is the supervisor (official) perspective;
 * `employeeView` is the employee's self-assessment, never mixed into it.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    const appraisal = loaded.appraisal as typeof loaded.appraisal & {
      status?: string | null;
      is_management?: boolean | null;
      management_track?: boolean | null;
      cycle_id?: string | null;
    };

    const [view, employeeRes, cycleRes] = await Promise.all([
      loadAppraisalScoreView(supabase, { ...appraisal, id: appraisalId }),
      supabase.from("employees").select("full_name, employee_id, division_name").eq("employee_id", appraisal.employee_id).maybeSingle(),
      supabase.from("appraisal_cycles").select("name, fiscal_year").eq("id", appraisal.cycle_id).maybeSingle(),
    ]);

    return NextResponse.json({
      ...view.result,
      standing: view.standing,
      source: view.source,
      snapshot: view.snapshot,
      employeeView: view.employee
        ? {
            totalPoints: view.employee.totalPoints,
            overallGrade: view.employee.overallGrade,
            complete: view.employee.complete,
            components: view.employee.components.map((c) => ({ key: c.key, actual: c.actual, points: c.points, complete: c.complete })),
          }
        : null,
      header: { employee: employeeRes.data ?? null, cycle: cycleRes.data ?? null },
    });
  } catch (err) {
    if (err instanceof ManagementTrackError) {
      return NextResponse.json({ error: err.message, code: "TRACK_UNAVAILABLE" }, { status: 503 });
    }
    console.error("[summary] failed", { error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "The summary could not be loaded." }, { status: 500 });
  }
}
