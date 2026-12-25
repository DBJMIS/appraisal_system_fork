import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { fetchCompletionReport } from "@/lib/appraisal-completion-report";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { ManagementTrackError } from "@/lib/management-track";
import { withRetry } from "@/lib/retry-transient";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/** Completion and readiness. The management track is the appraisee's; no client parameter is read. */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;

    const report = await withRetry(() => fetchCompletionReport(supabase, appraisalId));
    if (!report) {
      return NextResponse.json({ error: "Failed to compute completion" }, { status: 500 });
    }
    return NextResponse.json(report, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (err) {
    if (err instanceof ManagementTrackError) {
      return NextResponse.json({ error: err.message, code: "TRACK_UNAVAILABLE" }, { status: 503 });
    }
    console.error("[completion]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Failed to compute completion" }, { status: 500 });
  }
}
