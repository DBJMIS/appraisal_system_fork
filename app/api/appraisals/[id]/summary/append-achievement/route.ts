import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase config required");
  return createClient(url, key);
}

const MAX_TEXT = 4000;

/** Appends to the employee's key accomplishments. Employee only, during the self-assessment. */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "edit_employee_inputs");
    if (!loaded.ok) return loaded.response;

    const body = await req.json().catch(() => ({}));
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) {
      return NextResponse.json({ error: "Missing text", code: "VALIDATION_FAILED" }, { status: 400 });
    }
    if (text.length > MAX_TEXT) {
      return NextResponse.json({ error: `The achievement is too long (maximum ${MAX_TEXT} characters).`, code: "VALIDATION_FAILED" }, { status: 422 });
    }

    const { data: existing, error: readErr } = await supabase
      .from("appraisal_summary_data")
      .select("id, key_accomplishments")
      .eq("appraisal_id", appraisalId)
      .maybeSingle();
    if (readErr) return NextResponse.json({ error: "Could not load the summary" }, { status: 500 });

    const current = (existing?.key_accomplishments ?? "").trim();
    const appended = current ? `${current}\n\n• ${text}` : `• ${text}`;

    const { error: writeErr } = existing
      ? await supabase.from("appraisal_summary_data").update({ key_accomplishments: appended }).eq("id", existing.id)
      : await supabase.from("appraisal_summary_data").insert({ appraisal_id: appraisalId, key_accomplishments: appended });
    if (writeErr) return NextResponse.json({ error: "Could not save the achievement" }, { status: 500 });

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[summary/append-achievement]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
