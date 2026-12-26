import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

// Links are issued only after the authorisation check above them, so they are kept short.
const SIGNOFF_DOWNLOAD_TTL_SECONDS = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    const agreementId = req.nextUrl.searchParams.get("agreementId");
    if (agreementId !== null && !UUID_RE.test(agreementId)) {
      return NextResponse.json({ error: "Invalid agreement" }, { status: 400 });
    }
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, currentUser, appraisalId, "view_signoff");
    if (!loaded.ok) return loaded.response;

    let query = supabase
      .from("appraisal_agreements")
      .select("id, draft_pdf_path, signed_pdf_path, status")
      .eq("appraisal_id", appraisalId);
    if (agreementId) query = query.eq("id", agreementId);
    const { data: agreement } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (agreementId && !agreement) {
      return NextResponse.json({ error: "Agreement not found" }, { status: 404 });
    }

    const typeParam = req.nextUrl.searchParams.get("type");
    const isDraft = typeParam === "draft" || req.nextUrl.searchParams.get("draft") === "1";

    if (isDraft) {
      if (!agreement?.draft_pdf_path) {
        return NextResponse.json({ error: "Draft PDF not available" }, { status: 404 });
      }
      const { data: signed } = await supabase.storage
        .from("appraisal-pdfs")
        .createSignedUrl(agreement.draft_pdf_path, SIGNOFF_DOWNLOAD_TTL_SECONDS);
      return NextResponse.json({ url: signed?.signedUrl ?? null });
    }

    if (agreement?.status !== "SIGNED" || !agreement.signed_pdf_path) {
      return NextResponse.json({ error: "Signed PDF not available" }, { status: 404 });
    }

    const { data: signed } = await supabase.storage
      .from("appraisal-pdfs")
      .createSignedUrl(agreement.signed_pdf_path, SIGNOFF_DOWNLOAD_TTL_SECONDS);

    return NextResponse.json({ url: signed?.signedUrl ?? null });
  } catch (err) {
    console.error("[signoff/download]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Download failed" }, { status: 500 });
  }
}
