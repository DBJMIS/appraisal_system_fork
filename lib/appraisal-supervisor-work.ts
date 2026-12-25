import type { SupabaseClient } from "@supabase/supabase-js";

const filled = (v: unknown) => v != null && String(v).trim() !== "";

/**
 * What the supervisor has already recorded on an appraisal in review (docs/workflow-control-matrix.md section 7).
 * An empty list means the supervisor has not started. A read failure throws: callers must not assume "nothing".
 */
export async function supervisorWorkRecorded(supabase: SupabaseClient, appraisalId: string): Promise<string[]> {
  const found: string[] = [];

  const { data: wp, error: wpErr } = await supabase.from("workplans").select("id").eq("appraisal_id", appraisalId).maybeSingle();
  if (wpErr) throw new Error(wpErr.message);
  if (wp?.id) {
    const { data, error } = await supabase.from("workplan_items").select("mgr_result").eq("workplan_id", wp.id);
    if (error) throw new Error(error.message);
    if ((data ?? []).some((r) => filled((r as { mgr_result?: unknown }).mgr_result))) found.push("supervisor results on objectives");
  }

  const { data: factors, error: fErr } = await supabase
    .from("appraisal_factor_ratings")
    .select("manager_rating_code, manager_comments")
    .eq("appraisal_id", appraisalId);
  if (fErr) throw new Error(fErr.message);
  if ((factors ?? []).some((r) => filled(r.manager_rating_code) || filled(r.manager_comments))) {
    found.push("supervisor competency ratings or comments");
  }

  const { data: tech, error: tErr } = await supabase
    .from("appraisal_technical_competencies")
    .select("manager_rating, manager_comments")
    .eq("appraisal_id", appraisalId);
  if (tErr) throw new Error(tErr.message);
  if ((tech ?? []).some((r) => filled(r.manager_rating) || filled(r.manager_comments))) {
    found.push("supervisor technical competency ratings or comments");
  }

  const { data: recs, error: rErr } = await supabase
    .from("appraisal_hr_recommendations")
    .select("saved_at")
    .eq("appraisal_id", appraisalId)
    .maybeSingle();
  if (rErr) throw new Error(rErr.message);
  if (recs?.saved_at) found.push("HR recommendations");

  const { data: app, error: aErr } = await supabase.from("appraisals").select("manager_comments").eq("id", appraisalId).maybeSingle();
  if (aErr) throw new Error(aErr.message);
  if (filled(app?.manager_comments)) found.push("sign-off comments");

  return found;
}
