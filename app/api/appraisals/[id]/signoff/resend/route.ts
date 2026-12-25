import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { sendReminder } from "@/lib/adobe-sign";
import { allowAppraisalTestBypass } from "@/lib/appraisal-test-bypass";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { sameEmployeeId } from "@/lib/appraisal-manager-access";
import { currentSigner, resolveSignoffRouting, storedSignerChain } from "@/lib/signoff-routing";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/** POST /api/appraisals/[id]/signoff/resend — the person whose signature is awaited, or HR, re-sends the email. */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, currentUser, appraisalId, "resend_signoff");
    if (!loaded.ok) return loaded.response;
    const { appraisal, relation } = loaded;

    const { data: agreement } = await supabase
      .from("appraisal_agreements")
      .select("*")
      .eq("appraisal_id", appraisalId)
      .eq("status", "OUT_FOR_SIGNATURE")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!agreement) return NextResponse.json({ error: "No active agreement", code: "NO_OPEN_AGREEMENT" }, { status: 404 });

    let chain = storedSignerChain(agreement.signer_chain);
    if (!chain) {
      const routing = await resolveSignoffRouting(supabase, appraisal, { employeeOnly: allowAppraisalTestBypass() });
      if (!routing.ok) return NextResponse.json({ error: routing.error, code: routing.code }, { status: 422 });
      chain = routing.signers;
    }
    const awaiting = currentSigner(chain, agreement);
    if (!awaiting) {
      return NextResponse.json({ error: "Every signer has signed. Refresh the sign-off status.", code: "ALREADY_SIGNED" }, { status: 409 });
    }
    if (!relation.isHr && !sameEmployeeId(awaiting.employeeId, currentUser.employee_id)) {
      return NextResponse.json({ error: "Only the current signer or HR may resend the email", code: "FORBIDDEN" }, { status: 403 });
    }

    await sendReminder(agreement.adobe_agreement_id);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[signoff/resend]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The reminder could not be sent. Please try again." }, { status: 500 });
  }
}
