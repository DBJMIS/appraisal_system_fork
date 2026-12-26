import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";
import { isActiveFormalStatus } from "@/lib/midyear-lifecycle";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

const MIN_REASON = 10;

/**
 * POST /api/appraisals/[id]/reopen-planning — HR only, In progress only. Body: { reason }.
 * Controlled amendment (docs/workflow-control-matrix.md): the appraisal returns to Draft, both workplan approvals
 * are cleared and the management track is released, so the plan must be approved again. Nothing else is deleted.
 * Refused while a formal Mid-Year Review is active; cancel or complete it first.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "reopen_planning");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const body = await req.json().catch(() => ({}));
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (reason.length < MIN_REASON) {
      return NextResponse.json(
        { error: `Give a reason for reopening planning (at least ${MIN_REASON} characters).`, code: "VALIDATION_FAILED" },
        { status: 422 }
      );
    }

    const { data: formal, error: formalErr } = await supabase
      .from("check_ins")
      .select("id, status")
      .eq("appraisal_id", appraisalId)
      .in("review_mode", ["FORMAL", "FORMAL_SCORED"]);
    if (formalErr) return NextResponse.json({ error: "Could not check the Mid-Year Review" }, { status: 500 });
    if (((formal ?? []) as { status?: string }[]).some((c) => isActiveFormalStatus(c.status))) {
      return NextResponse.json(
        {
          error: "A Mid-Year Review is in progress. Cancel or complete it before reopening planning.",
          code: "MIDYEAR_ACTIVE",
        },
        { status: 409 }
      );
    }

    const result = await transitionStatus(supabase, appraisalId, "DRAFT", user!.id, reason, {
      expectedFrom: "IN_PROGRESS",
      detail: { reason, action: "reopen_planning" },
    });
    if (result.error) {
      return NextResponse.json({ error: result.error, code: result.code }, { status: transitionHttpStatus(result.code) });
    }

    await notifyAppraisalParties(
      appraisal,
      {
        event: "PLANNING_REOPENED",
        title: "Planning reopened",
        body: `HR returned this appraisal to Draft so the workplan can be amended and approved again. Reason: ${reason}`,
      },
      supabase
    );

    return NextResponse.json({ success: true, status: "DRAFT" });
  } catch (err) {
    console.error("[reopen-planning]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not reopen planning." }, { status: 500 });
  }
}
