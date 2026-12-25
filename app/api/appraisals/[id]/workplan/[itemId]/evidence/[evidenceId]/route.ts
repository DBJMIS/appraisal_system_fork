import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

const BUCKET = "workplan-evidence";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

type Ctx = { params: Promise<{ id: string; itemId: string; evidenceId: string }> };

/** DELETE — remove an evidence item. Only its uploader (the employee), and only during the self-assessment. */
export async function DELETE(_req: NextRequest, context: Ctx) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId, itemId: workplanItemId, evidenceId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "edit_employee_inputs");
    if (!loaded.ok) return loaded.response;

    const { data: row, error: fetchErr } = await supabase
      .from("workplan_item_evidence")
      .select("id, workplan_item_id, storage_path, storage_bucket, uploaded_by")
      .eq("id", evidenceId)
      .eq("appraisal_id", appraisalId)
      .maybeSingle();

    if (fetchErr || !row || String(row.workplan_item_id) !== String(workplanItemId))
      return NextResponse.json({ error: "Evidence not found" }, { status: 404 });

    const uploadedBy = (row as { uploaded_by?: string | null }).uploaded_by;
    if (!user?.employee_id || uploadedBy !== user.employee_id)
      return NextResponse.json({ error: "Only the person who added this evidence can delete it" }, { status: 403 });

    const { error: delErr } = await supabase.from("workplan_item_evidence").delete().eq("id", evidenceId);
    if (delErr) return NextResponse.json({ error: "Could not delete the evidence" }, { status: 500 });

    // The record goes first: a file left behind is harmless, a record pointing at a missing file is not
    const storagePath = row.storage_path as string | null;
    if (row.storage_bucket === BUCKET && storagePath?.startsWith(`${appraisalId}/`)) {
      const { error: rmErr } = await supabase.storage.from(BUCKET).remove([storagePath]);
      if (rmErr) console.error("[evidence] file not removed after delete", { evidenceId });
    }
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[evidence]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
