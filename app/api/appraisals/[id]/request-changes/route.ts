import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/** POST /api/appraisals/[id]/request-changes — return the workplan to DRAFT; the database clears both approvals. */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const reason = String(body?.reason ?? body?.comment ?? "").trim().slice(0, 2000);

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "return_plan");
    if (!loaded.ok) return loaded.response;
    const { appraisal, relation } = loaded;

    const transition = await transitionStatus(
      supabase,
      appraisalId,
      "DRAFT",
      user.id,
      reason ? `Request changes: ${reason}` : "Returned for revision",
      { expectedFrom: "PENDING_APPROVAL", detail: { reason: reason || null } }
    );
    if (transition.error) {
      return NextResponse.json({ error: transition.error, code: transition.code }, { status: transitionHttpStatus(transition.code) });
    }

    const otherParty: ("employee" | "manager")[] = relation.isEmployee ? ["manager"] : ["employee"];
    await notifyAppraisalParties(
      appraisal,
      {
        event: "WORKPLAN_RETURNED",
        title: "Work plan returned for changes",
        body: reason ? `The work plan was returned for changes: ${reason}` : "The work plan was returned for changes.",
        to: otherParty,
        emailTo: otherParty,
      },
      supabase
    );

    return NextResponse.json({ success: true, status: "DRAFT" });
  } catch (err) {
    console.error("[request-changes]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not return the workplan. Please try again." }, { status: 500 });
  }
}
