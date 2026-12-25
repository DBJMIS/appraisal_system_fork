import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { workplanItemBelongsTo } from "@/lib/workplan-item-scope";
import { safeEvidenceLink, validateEvidenceFile } from "@/lib/evidence-validation";

const BUCKET = "workplan-evidence";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

type Ctx = { params: Promise<{ id: string; itemId: string }> };

/** GET — list all evidence for a workplan item; returns signed URLs for FILE type */
export async function GET(_req: NextRequest, context: Ctx) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId, itemId: workplanItemId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    if (!(await workplanItemBelongsTo(supabase, workplanItemId, appraisalId)))
      return NextResponse.json({ error: "Workplan item not found" }, { status: 404 });

    const { data: rows, error } = await supabase
      .from("workplan_item_evidence")
      .select("*")
      .eq("appraisal_id", appraisalId)
      .eq("workplan_item_id", workplanItemId)
      .order("created_at", { ascending: true });

    if (error) return NextResponse.json({ error: "Could not load evidence" }, { status: 500 });

    const list = (rows ?? []) as Array<{
      id: string;
      evidence_type: string;
      file_name: string | null;
      file_size: number | null;
      file_type: string | null;
      storage_path: string | null;
      storage_bucket: string | null;
      link_url: string | null;
      link_title: string | null;
      note_text: string | null;
      created_at: string;
    }>;

    const signed: Array<Record<string, unknown> & { signed_url?: string }> = [];

    const listWithUploadedBy = list as Array<{ uploaded_by?: string | null }>;
    for (let i = 0; i < list.length; i++) {
      const row = list[i];
      const out = {
        ...row,
        link_url: row.evidence_type === "LINK" ? safeEvidenceLink(row.link_url) : row.link_url,
        can_delete:
          loaded.relation.isEmployee &&
          String(loaded.appraisal.status ?? "").toUpperCase() === "SELF_ASSESSMENT" &&
          listWithUploadedBy[i]?.uploaded_by === user?.employee_id,
      } as Record<string, unknown>;
      if (
        row.evidence_type === "FILE" &&
        row.storage_bucket === BUCKET &&
        row.storage_path?.startsWith(`${appraisalId}/`)
      ) {
        const { data: signedData } = await supabase.storage
          .from(BUCKET)
          .createSignedUrl(row.storage_path, 3600, { download: row.file_name || true });
        if (signedData?.signedUrl) (out as { signed_url?: string }).signed_url = signedData.signedUrl;
      }
      signed.push(out);
    }

    return NextResponse.json({ evidence: signed });
  } catch (e) {
    console.error("[evidence]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/** POST — upload new evidence (file, link, or note). Employee only in SELF_ASSESSMENT. */
export async function POST(req: NextRequest, context: Ctx) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId, itemId: workplanItemId } = await context.params;
    const supabase = getSupabaseAdmin();

    // Evidence belongs to the employee's self-assessment only
    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "edit_employee_inputs");
    if (!loaded.ok) return loaded.response;
    if (!user?.employee_id) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (!(await workplanItemBelongsTo(supabase, workplanItemId, appraisalId)))
      return NextResponse.json({ error: "Workplan item not found" }, { status: 404 });

    const contentType = req.headers.get("content-type") ?? "";
    let evidenceType: "FILE" | "LINK" | "NOTE" = "NOTE";
    let file: File | null = null;
    let linkUrl: string | null = null;
    let linkTitle: string | null = null;
    let noteText: string | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      evidenceType = (formData.get("evidence_type") as "FILE" | "LINK" | "NOTE") || "NOTE";
      file = formData.get("file") as File | null;
      if (typeof formData.get("link_url") === "string") linkUrl = formData.get("link_url") as string;
      if (typeof formData.get("link_title") === "string") linkTitle = formData.get("link_title") as string;
      if (typeof formData.get("note_text") === "string") noteText = formData.get("note_text") as string;
    }

    if (evidenceType === "FILE") {
      if (!file || file.size === 0)
        return NextResponse.json({ error: "File is required for FILE evidence" }, { status: 400 });

      const buf = await file.arrayBuffer();
      const check = validateEvidenceFile(file.name ?? "", file.size, new Uint8Array(buf));
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

      const stamp = Date.now();
      const safeName = (file.name ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `${appraisalId}/${workplanItemId}/${stamp}-${safeName}`;

      const { error: uploadErr } = await supabase.storage.from(BUCKET).upload(storagePath, buf, {
        contentType: check.contentType,
        upsert: false,
      });

      if (uploadErr) return NextResponse.json({ error: "Could not upload the file" }, { status: 500 });

      const { data: inserted, error: insertErr } = await supabase
        .from("workplan_item_evidence")
        .insert({
          workplan_item_id: workplanItemId,
          appraisal_id: appraisalId,
          uploaded_by: user.employee_id,
          file_name: file.name,
          file_size: file.size,
          file_type: check.contentType,
          storage_path: storagePath,
          storage_bucket: BUCKET,
          evidence_type: "FILE",
        })
        .select("id")
        .single();

      if (insertErr) return NextResponse.json({ error: "Could not save the evidence" }, { status: 500 });
      return NextResponse.json({ success: true, id: inserted?.id });
    }

    if (evidenceType === "LINK") {
      if (!(linkUrl ?? "").trim())
        return NextResponse.json({ error: "link_url is required for LINK evidence" }, { status: 400 });
      const url = safeEvidenceLink(linkUrl);
      if (!url) return NextResponse.json({ error: "Links must be full http:// or https:// addresses" }, { status: 400 });
      const { data: inserted, error: insertErr } = await supabase
        .from("workplan_item_evidence")
        .insert({
          workplan_item_id: workplanItemId,
          appraisal_id: appraisalId,
          uploaded_by: user.employee_id,
          link_url: url,
          link_title: (linkTitle ?? "").trim() || null,
          evidence_type: "LINK",
        })
        .select("id")
        .single();
      if (insertErr) return NextResponse.json({ error: "Could not save the evidence" }, { status: 500 });
      return NextResponse.json({ success: true, id: inserted?.id });
    }

    if (evidenceType === "NOTE") {
      const text = (noteText ?? "").trim();
      if (!text) return NextResponse.json({ error: "note_text is required for NOTE evidence" }, { status: 400 });
      const { data: inserted, error: insertErr } = await supabase
        .from("workplan_item_evidence")
        .insert({
          workplan_item_id: workplanItemId,
          appraisal_id: appraisalId,
          uploaded_by: user.employee_id,
          note_text: text,
          evidence_type: "NOTE",
        })
        .select("id")
        .single();
      if (insertErr) return NextResponse.json({ error: "Could not save the evidence" }, { status: 500 });
      return NextResponse.json({ success: true, id: inserted?.id });
    }

    return NextResponse.json({ error: "Invalid evidence_type" }, { status: 400 });
  } catch (e) {
    console.error("[evidence]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
