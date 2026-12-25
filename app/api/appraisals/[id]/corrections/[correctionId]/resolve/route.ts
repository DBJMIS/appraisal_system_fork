import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { CORRECTION_REASON_MIN, resolveCorrection } from "@/lib/appraisal-corrections";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * POST /api/appraisals/[id]/corrections/[correctionId]/resolve — HR only, HR Review only. Body: { note }.
 * Closes an open correction with a note of how it was resolved; completing the appraisal is a separate HR action.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; correctionId: string }> }) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId, correctionId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "resolve_correction");
    if (!loaded.ok) return loaded.response;

    const body = await req.json().catch(() => ({}));
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : "";
    if (note.length < CORRECTION_REASON_MIN) {
      return NextResponse.json(
        { error: `Describe how the issue was resolved (at least ${CORRECTION_REASON_MIN} characters).`, code: "VALIDATION_FAILED" },
        { status: 422 }
      );
    }

    const { data: correction, error } = await supabase
      .from("appraisal_corrections")
      .select("id")
      .eq("id", correctionId)
      .eq("appraisal_id", appraisalId)
      .maybeSingle();
    if (error) return NextResponse.json({ error: "Could not load the correction." }, { status: 500 });
    if (!correction) return NextResponse.json({ error: "Correction not found.", code: "NOT_FOUND" }, { status: 404 });

    const result = await resolveCorrection(supabase, { correctionId, note, actor: user!.id });
    if (!result.ok) return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
    return NextResponse.json({ success: true, id: result.id });
  } catch (err) {
    console.error("[corrections resolve]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The correction could not be resolved. Nothing was changed." }, { status: 500 });
  }
}
