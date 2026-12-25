import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { midyearSelfAssessmentBlocker } from "@/lib/midyear-lifecycle";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST: Move appraisal from IN_PROGRESS to SELF_ASSESSMENT (employee explicitly starts self-assessment).
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "start_self_assessment");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const midyearBlocker = await midyearSelfAssessmentBlocker(supabase, appraisal as { id: string; cycle_id?: string | null });
    if (midyearBlocker) {
      return NextResponse.json({ error: midyearBlocker, code: "MIDYEAR_REQUIRED" }, { status: 409 });
    }

    const transition = await transitionStatus(supabase, appraisalId, "SELF_ASSESSMENT", user.id, "Start self-assessment", {
      expectedFrom: "IN_PROGRESS",
    });
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    await notifyAppraisalParties(appraisal, {
      type: "appraisal.self_assessment_started",
      title: "Self-assessment started",
      body: "The employee has started their self-assessment.",
      to: ["manager"],
    });

    return NextResponse.json({ success: true, status: "SELF_ASSESSMENT" });
  } catch (err) {
    console.error("[start-self-assessment]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not start the self-assessment. Please try again." }, { status: 500 });
  }
}
