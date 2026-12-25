import type { SupabaseClient } from "@supabase/supabase-js";

/** True when the workplan item belongs to the appraisal's workplan. Read errors count as "no". */
export async function workplanItemBelongsTo(
  supabase: SupabaseClient,
  workplanItemId: string,
  appraisalId: string
): Promise<boolean> {
  const { data: item, error } = await supabase
    .from("workplan_items")
    .select("id, workplan_id")
    .eq("id", workplanItemId)
    .maybeSingle();
  if (error || !item?.workplan_id) return false;
  const { data: workplan, error: wpErr } = await supabase
    .from("workplans")
    .select("id, appraisal_id")
    .eq("id", item.workplan_id)
    .maybeSingle();
  if (wpErr || !workplan) return false;
  return String(workplan.appraisal_id) === String(appraisalId);
}
