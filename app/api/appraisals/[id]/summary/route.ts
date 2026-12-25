import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { buildSummaryInput } from "@/lib/appraisal-summary-input";
import { ManagementTrackError, resolveAppraisalManagementTrack } from "@/lib/management-track";
import { calcSummary } from "@/lib/summary-calc";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/** GET: summary result (manager review = final score). Leadership follows the appraisee's track, not a client parameter. */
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
      is_management?: boolean | null;
      management_track?: boolean | null;
      cycle_id?: string | null;
    };

    const showLeadership = await resolveAppraisalManagementTrack(appraisal);
    const [input, employeeRes, cycleRes] = await Promise.all([
      buildSummaryInput(appraisalId, supabase, { showLeadership }),
      supabase.from("employees").select("full_name, employee_id, division_name").eq("employee_id", appraisal.employee_id).maybeSingle(),
      supabase.from("appraisal_cycles").select("name, fiscal_year").eq("id", appraisal.cycle_id).maybeSingle(),
    ]);
    const summaryResult = calcSummary(input);

    return NextResponse.json({
      ...summaryResult,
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
