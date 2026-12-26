import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { finalisationBlockers } from "@/lib/appraisal-finalisation";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/** POST /api/appraisals/[id]/complete — HR closes a signed appraisal (HR_REVIEW → COMPLETE), never their own. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();
    const body = await req.json().catch(() => ({}));
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : "";

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "finalize");
    if (!loaded.ok) return loaded.response;

    let blockers: Awaited<ReturnType<typeof finalisationBlockers>>;
    try {
      blockers = await finalisationBlockers(supabase, { id: appraisalId, employee_id: String(loaded.appraisal.employee_id) });
    } catch (err) {
      console.error("[complete] approval or signature check failed", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "Could not confirm the approvals and signatures. Please try again." }, { status: 500 });
    }
    if (blockers.length > 0) {
      return NextResponse.json({ error: blockers[0].message, code: blockers[0].code }, { status: 409 });
    }

    const transition = await transitionStatus(supabase, appraisalId, "COMPLETE", user.id, note ? `Appraisal closed: ${note}` : "Appraisal closed", {
      expectedFrom: "HR_REVIEW",
    });
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    await notifyAppraisalParties(
      loaded.appraisal,
      { event: "COMPLETED", title: "Appraisal complete", body: "HR has completed the appraisal. It is now read-only." },
      supabase
    );

    return NextResponse.json({ success: true, status: "COMPLETE" });
  } catch (err) {
    console.error("[complete]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not complete the appraisal. Please try again." }, { status: 500 });
  }
}
