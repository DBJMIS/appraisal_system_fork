import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/signoff — legacy portal sign-off. Only one use remains: the appraisee's head of
 * department signing off a legacy appraisal still in HOD_REVIEW, which moves it to HR_REVIEW. Sign-off for current
 * appraisals is collected through Adobe Sign; the other role/stage combinations are retired.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const role = body?.role as string | undefined;
    const stage = body?.stage as string | undefined;
    const comment = typeof body?.comment === "string" ? body.comment.trim().slice(0, 2000) : null;

    if (role !== "HOD" || stage !== "HOD_REVIEW") {
      return NextResponse.json(
        {
          error: "Portal sign-off has been retired. Signatures are collected through Adobe Sign on the Sign-offs tab.",
          code: "ENDPOINT_RETIRED",
        },
        { status: 410 }
      );
    }

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "legacy_hod_signoff");
    if (!loaded.ok) return loaded.response;

    const { error: insErr } = await supabase.from("appraisal_signoffs").insert({
      appraisal_id: appraisalId,
      signed_by: user.id,
      role,
      stage,
      comment,
      signoff_role: "reviewing_manager_signoff",
    });
    if (insErr) {
      if (insErr.code === "23505") {
        return NextResponse.json({ error: "You have already signed off for this stage", code: "ALREADY_SIGNED" }, { status: 409 });
      }
      return NextResponse.json({ error: "Could not record the sign-off. Please try again." }, { status: 500 });
    }

    const transition = await transitionStatus(supabase, appraisalId, "HR_REVIEW", user.id, "HOD signed off", {
      expectedFrom: "HOD_REVIEW",
      detail: { legacy_portal_signoff: true },
    });
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }
    return NextResponse.json({ success: true, status: "HR_REVIEW", advanced: true });
  } catch (err) {
    console.error("[signoff]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not record the sign-off. Please try again." }, { status: 500 });
  }
}
