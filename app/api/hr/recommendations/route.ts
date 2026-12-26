import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser, isPlaceholderUser } from "@/lib/auth";

const DECISION_MAX = 500;

/**
 * PATCH /api/hr/recommendations
 * Body: { appraisalId: string, hrFinalDecision: string }
 * Records the HR final decision on appraisal_recommendations.
 * HR only, not on the caller's own appraisal, and only while the appraisal is in HR Review.
 * Completed and cancelled records cannot be changed. The write is audited.
 */
export async function PATCH(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user?.id || isPlaceholderUser(user)) {
      return NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 });
    }
    if (!user.roles?.includes("hr")) {
      return NextResponse.json({ error: "Forbidden", code: "FORBIDDEN" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const appraisalId = typeof body?.appraisalId === "string" ? body.appraisalId.trim() : "";
    const hrFinalDecision = typeof body?.hrFinalDecision === "string" ? body.hrFinalDecision.trim() : null;

    if (!appraisalId) {
      return NextResponse.json({ error: "appraisalId is required" }, { status: 400 });
    }
    if (hrFinalDecision && hrFinalDecision.length > DECISION_MAX) {
      return NextResponse.json({ error: "The HR decision is too long." }, { status: 400 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
    }

    const supabase = createClient(url, key);
    const { data: appraisal, error: appraisalErr } = await supabase
      .from("appraisals")
      .select("id, employee_id, status")
      .eq("id", appraisalId)
      .maybeSingle();
    if (appraisalErr) return NextResponse.json({ error: "The appraisal could not be read." }, { status: 500 });
    if (!appraisal) return NextResponse.json({ error: "Appraisal not found" }, { status: 404 });

    const status = String(appraisal.status ?? "").toUpperCase();
    if (user.employee_id && user.employee_id === appraisal.employee_id) {
      return NextResponse.json({ error: "HR cannot record a decision on their own appraisal." }, { status: 403 });
    }
    if (status === "COMPLETE" || status === "CANCELLED") {
      return NextResponse.json({ error: "A completed or cancelled appraisal cannot be changed." }, { status: 409 });
    }
    if (status !== "HR_REVIEW") {
      return NextResponse.json({ error: "An HR decision can be recorded only while the appraisal is in HR Review." }, { status: 409 });
    }

    const now = new Date().toISOString();
    const { data: existing } = await supabase
      .from("appraisal_recommendations")
      .select("appraisal_id")
      .eq("appraisal_id", appraisalId)
      .maybeSingle();

    const payload = {
      hr_final_decision: hrFinalDecision,
      hr_decided_by: user.id,
      hr_decided_at: now,
      updated_at: now,
    };

    if (existing) {
      const { error: updateError } = await supabase
        .from("appraisal_recommendations")
        .update(payload)
        .eq("appraisal_id", appraisalId);
      if (updateError) return NextResponse.json({ error: "The decision could not be saved." }, { status: 500 });
    } else {
      const { error: insertError } = await supabase.from("appraisal_recommendations").insert({
        appraisal_id: appraisalId,
        ...payload,
      });
      if (insertError) return NextResponse.json({ error: "The decision could not be saved." }, { status: 500 });
    }

    const { error: auditError } = await supabase.from("appraisal_audit").insert({
      appraisal_id: appraisalId,
      action_type: "hr_final_decision_saved",
      actor_id: user.id,
      summary: "Saved the HR final decision",
      detail: { status, actor_employee_id: user.employee_id ?? null },
    });
    if (auditError) return NextResponse.json({ error: "The decision was saved but the audit record failed." }, { status: 500 });

    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Request failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
