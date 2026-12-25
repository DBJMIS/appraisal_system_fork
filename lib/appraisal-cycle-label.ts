import type { SupabaseClient } from "@supabase/supabase-js";
import { fiscalYearLabel, formatCycleLabel } from "@/lib/midyear-config";

/**
 * The appraisal cycle's display name for messages and document titles ("FY 2026/27"), from the cycle record.
 * Falls back to a neutral label rather than a hard-coded year.
 */
export async function appraisalCycleLabel(supabase: SupabaseClient, cycleId: string | null | undefined): Promise<string> {
  if (!cycleId) return "current";
  const { data, error } = await supabase.from("appraisal_cycles").select("name, fiscal_year").eq("id", cycleId).maybeSingle();
  if (error || !data) return "current";
  const name = formatCycleLabel((data as { name?: string | null }).name ?? "");
  return name || fiscalYearLabel((data as { fiscal_year?: string | null }).fiscal_year) || "current";
}

/** File-name-safe form: "FY 2026/27" → "FY2026-27". */
export function cycleLabelForFileName(label: string): string {
  return label.replace(/\s+/g, "").replace(/[\\/:*?"<>|]+/g, "-") || "Appraisal";
}
