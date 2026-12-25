import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@supabase/supabase-js";
import { buildAppraisalPDFHTML } from "@/lib/appraisal-pdf";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/** GET — returns rendered HTML for the appraisal PDF (dev only). Preview in browser at /api/appraisals/[id]/pdf-preview */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view_signoff");
    if (!loaded.ok) return loaded.response;

    const html = await buildAppraisalPDFHTML(appraisalId);
    return new NextResponse(html, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  } catch (err) {
    console.error("[pdf-preview]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Preview failed" }, { status: 500 });
  }
}
