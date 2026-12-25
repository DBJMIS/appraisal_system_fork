import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import type { ColumnMapping } from "../analyse-columns/route";
import { enrichRowsWithAI } from "@/lib/workplan-excel-parse";
import { loadAppraisalForAction } from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase config required");
  return createClient(url, key);
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await context.params;
    const body = await req.json();
    const { rows = [], mappings = [] } = body as {
      rows?: Record<string, unknown>[];
      mappings?: ColumnMapping[];
    };

    const supabase = getSupabaseAdmin();
    // Spreadsheet import is part of planning
    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "edit_plan");
    if (!loaded.ok) return loaded.response;

    const rowList = Array.isArray(rows) ? rows : [];
    const mappingList = Array.isArray(mappings) ? mappings : [];
    const enriched = await enrichRowsWithAI(rowList, mappingList);

    return NextResponse.json({ rows: enriched });
  } catch (err) {
    console.error("[workplan/enrich-rows]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
