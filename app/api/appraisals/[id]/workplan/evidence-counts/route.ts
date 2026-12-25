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

type Ctx = { params: Promise<{ id: string }> };

/** GET — evidence count per workplan item for one appraisal. Same visibility as the evidence list. */
export async function GET(_req: NextRequest, context: Ctx) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;

    const { data: rows, error } = await supabase
      .from("workplan_item_evidence")
      .select("workplan_item_id")
      .eq("appraisal_id", appraisalId);
    if (error) {
      console.error("[evidence-counts]", { appraisalId, code: error.code });
      return NextResponse.json({ error: "Could not load evidence counts" }, { status: 500 });
    }

    const counts: Record<string, number> = {};
    for (const row of (rows ?? []) as Array<{ workplan_item_id: string }>) {
      counts[row.workplan_item_id] = (counts[row.workplan_item_id] ?? 0) + 1;
    }
    return NextResponse.json({ counts });
  } catch (err) {
    console.error("[evidence-counts]", err);
    return NextResponse.json({ error: "Could not load evidence counts" }, { status: 500 });
  }
}
