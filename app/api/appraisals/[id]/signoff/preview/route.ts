import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { generateAppraisalPDFWithScore } from "@/lib/appraisal-pdf";
import { buildSummaryInput } from "@/lib/appraisal-summary-input";
import { scoreInputsFingerprint } from "@/lib/appraisal-score-snapshot";
import { formatScore } from "@/lib/summary-calc";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * GET: the PDF that would be sent for signature, generated from the current assessment and not stored or sent.
 * The response names the score and the fingerprint of the inputs it was built from. If the assessment changes
 * while the PDF is generated, the preview is refused rather than showing a document that no longer matches.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const currentUser = await getCurrentUser();
  const { id: appraisalId } = await params;
  const supabase = getSupabaseAdmin();
  const loaded = await loadAppraisalForAction(supabase, currentUser, appraisalId, "submit_signoff");
  if (!loaded.ok) return loaded.response;

  try {
    const generated = await generateAppraisalPDFWithScore(appraisalId);
    const source = generated.scoreSource;
    if (!source?.result.complete || source.result.overallPct == null) {
      return NextResponse.json({ error: "The score is not complete, so there is no document to preview." }, { status: 409 });
    }
    const fingerprint = scoreInputsFingerprint(source.input);
    const again = await buildSummaryInput(appraisalId, supabase, { showLeadership: source.isManagementTrack });
    if (scoreInputsFingerprint(again) !== fingerprint) {
      return NextResponse.json({ error: "The assessment changed while the preview was prepared. Try again." }, { status: 409 });
    }
    return new NextResponse(new Uint8Array(generated.pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="appraisal-preview.pdf"',
        "Cache-Control": "no-store",
        "X-Score-Total": formatScore(source.result.overallPct),
        "X-Score-Grade": String(source.result.overallGrade ?? ""),
        "X-Inputs-Fingerprint": fingerprint,
      },
    });
  } catch (err) {
    console.error("[signoff/preview]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The preview could not be generated." }, { status: 500 });
  }
}
