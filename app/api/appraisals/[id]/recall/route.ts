import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { supervisorWorkRecorded } from "@/lib/appraisal-supervisor-work";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/recall — the employee takes back a submitted self-assessment, only while the supervisor
 * has not started (docs/workflow-control-matrix.md section 7). Nothing is deleted.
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

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "recall_self_assessment");
    if (!loaded.ok) return loaded.response;

    let work: string[];
    try {
      work = await supervisorWorkRecorded(supabase, appraisalId);
    } catch (err) {
      console.error("[recall] supervisor work check failed", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "Could not check the supervisor's progress. Please try again." }, { status: 500 });
    }
    if (work.length > 0) {
      return NextResponse.json(
        {
          error: `Your supervisor has already started the review (${work.join(", ")}), so the self-assessment can no longer be recalled. Ask your supervisor if something needs to change.`,
          code: "RECALL_BLOCKED",
          recorded: work,
        },
        { status: 409 }
      );
    }

    const transition = await transitionStatus(supabase, appraisalId, "SELF_ASSESSMENT", user.id, "Submission recalled", {
      expectedFrom: "MANAGER_REVIEW",
    });
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    await notifyAppraisalParties(
      loaded.appraisal,
      {
        event: "SELF_ASSESSMENT_RECALLED",
        title: "Self-assessment recalled",
        body: "The employee recalled their self-assessment to make changes. You will be notified when it is resubmitted.",
        to: ["manager"],
      },
      supabase
    );

    return NextResponse.json({ success: true, status: "SELF_ASSESSMENT" });
  } catch (err) {
    console.error("[recall]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not recall the self-assessment. Please try again." }, { status: 500 });
  }
}
