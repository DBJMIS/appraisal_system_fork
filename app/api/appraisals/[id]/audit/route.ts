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
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view_audit");
    if (!loaded.ok) return loaded.response;

    const { data: rows, error } = await supabase
      .from("appraisal_audit")
      .select("id, action_type, actor_id, acted_at, summary")
      .eq("appraisal_id", appraisalId)
      .order("acted_at", { ascending: false });

    if (error) return NextResponse.json({ error: "Could not load the audit trail" }, { status: 500 });

    const actorIds = [...new Set((rows ?? []).map((r) => r.actor_id).filter(Boolean))] as string[];
    const displayNames: Record<string, string> = {};
    if (actorIds.length > 0) {
      const { data: users } = await supabase
        .from("app_users")
        .select("id, display_name, email")
        .in("id", actorIds);
      for (const u of users ?? []) {
        displayNames[u.id] = u.display_name?.trim() || u.email || "Unknown";
      }
    }

    const events = (rows ?? []).map((r) => ({
      id: r.id,
      action_type: r.action_type,
      acted_at: r.acted_at,
      summary: r.summary,
      actor_id: r.actor_id,
      actor_name: r.actor_id ? (displayNames[r.actor_id] ?? "Unknown") : "System",
    }));

    return NextResponse.json({ events });
  } catch (err) {
    console.error("[audit]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not load the audit trail" }, { status: 500 });
  }
}
