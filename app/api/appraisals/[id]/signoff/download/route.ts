import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, currentUser, appraisalId, "view_signoff");
    if (!loaded.ok) return loaded.response;

    const { data: agreement } = await supabase
      .from("appraisal_agreements")
      .select("draft_pdf_path, signed_pdf_path, status")
      .eq("appraisal_id", appraisalId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const typeParam = req.nextUrl.searchParams.get("type");
    const isDraft = typeParam === "draft" || req.nextUrl.searchParams.get("draft") === "1";

    if (isDraft) {
      if (!agreement?.draft_pdf_path) {
        return NextResponse.json({ error: "Draft PDF not available" }, { status: 404 });
      }
      const { data: signed } = await supabase.storage
        .from("appraisal-pdfs")
        .createSignedUrl(agreement.draft_pdf_path, 3600);
      return NextResponse.json({ url: signed?.signedUrl ?? null });
    }

    if (agreement?.status !== "SIGNED" || !agreement.signed_pdf_path) {
      return NextResponse.json({ error: "Signed PDF not available" }, { status: 404 });
    }

    const { data: signed } = await supabase.storage
      .from("appraisal-pdfs")
      .createSignedUrl(agreement.signed_pdf_path, 3600);

    return NextResponse.json({ url: signed?.signedUrl ?? null });
  } catch (err) {
    console.error("[signoff/download]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Download failed" }, { status: 500 });
  }
}
