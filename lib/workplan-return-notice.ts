import type { SupabaseClient } from "@supabase/supabase-js";

export interface WorkplanReturnNotice {
  kind: "returned" | "reopened";
  reason: string | null;
  at: string;
  byName: string | null;
}

/** Turns the timeline note of the latest move into Draft into what the people planning need to read. */
export function parseReturnNote(fromStatus: string, note: string | null): Pick<WorkplanReturnNotice, "kind" | "reason"> | null {
  const text = (note ?? "").trim();
  if (fromStatus === "PENDING_APPROVAL") {
    const reason = text.replace(/^Request changes:\s*/i, "").trim();
    return { kind: "returned", reason: reason && reason !== "Returned for revision" ? reason : null };
  }
  if (fromStatus === "IN_PROGRESS") return { kind: "reopened", reason: text || null };
  return null;
}

/**
 * Why a Draft appraisal is back in Draft: returned from approval, or planning reopened by HR. Null for a plan
 * that has never left Draft. Read-only; a missing timeline is treated as nothing to show.
 */
export async function loadWorkplanReturnNotice(supabase: SupabaseClient, appraisalId: string): Promise<WorkplanReturnNotice | null> {
  const { data, error } = await supabase
    .from("appraisal_timeline")
    .select("from_status, note, changed_at, changed_by")
    .eq("appraisal_id", appraisalId)
    .eq("to_status", "DRAFT")
    .order("changed_at", { ascending: false })
    .limit(1);
  if (error || !data?.[0]) return null;
  const row = data[0] as { from_status: string; note: string | null; changed_at: string; changed_by: string | null };
  const parsed = parseReturnNote(row.from_status, row.note);
  if (!parsed) return null;
  let byName: string | null = null;
  if (row.changed_by) {
    const { data: u } = await supabase.from("app_users").select("display_name, email").eq("id", row.changed_by).maybeSingle();
    byName = (u as { display_name?: string | null; email?: string | null } | null)?.display_name ?? null;
  }
  return { ...parsed, at: row.changed_at, byName };
}
