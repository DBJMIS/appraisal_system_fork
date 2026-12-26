import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { isFormalReviewMode } from "@/lib/midyear-config";
import { MIDYEAR_APPRAISAL_STATUS, MIDYEAR_LOCKED_MESSAGE } from "@/lib/midyear-lifecycle";
import { CHECKIN_FINAL_RECORD_MESSAGE, checkInWriteBlockedByAppraisal } from "@/lib/checkin-record-lock";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and service role key required");
  return createClient(url, key);
}

type RouteContext = { params: Promise<{ id: string; checkinId: string }> };

// PATCH — update individual response items (draft only; no status change)
export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId, checkinId } = await context.params;
    const body = await req.json().catch(() => []);
    const items = Array.isArray(body) ? body : [];

    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    const appraisal = loaded.appraisal;
    if (checkInWriteBlockedByAppraisal((appraisal as { status?: string }).status)) {
      return NextResponse.json({ error: CHECKIN_FINAL_RECORD_MESSAGE }, { status: 409 });
    }
    const isEmployee = loaded.relation.isEmployee || loaded.relation.testBypass;

    const { data: checkIn, error: ciErr } = await supabase
      .from("check_ins")
      .select("*")
      .eq("id", checkinId)
      .eq("appraisal_id", appraisalId)
      .single();

    if (ciErr || !checkIn) {
      return NextResponse.json({ error: "Check-in not found" }, { status: 404 });
    }

    if ((checkIn.status as string) !== "OPEN") {
      return NextResponse.json({ error: "Only draft (OPEN) check-ins can have responses updated via this endpoint" }, { status: 400 });
    }

    if (isFormalReviewMode((checkIn as { review_mode?: string | null }).review_mode)) {
      if ((appraisal as { status?: string }).status !== MIDYEAR_APPRAISAL_STATUS) {
        return NextResponse.json({ error: MIDYEAR_LOCKED_MESSAGE }, { status: 409 });
      }
      if (!isEmployee) {
        return NextResponse.json({ error: "Only the employee can enter the employee portion of the Mid-Year Review." }, { status: 403 });
      }
    } else if (!isEmployee) {
      // Same rule as EMPLOYEE_SAVE_DRAFT: these are the employee's fields.
      return NextResponse.json({ error: "Only the employee can update check-in responses." }, { status: 403 });
    }

    const now = new Date().toISOString();

    for (const item of items) {
      const { workplan_item_id, employee_status, progress_pct, employee_comment } = item as {
        workplan_item_id?: string;
        employee_status?: string | null;
        progress_pct?: number | null;
        employee_comment?: string | null;
      };
      if (!workplan_item_id) continue;

      const payload: Record<string, unknown> = {
        updated_at: now,
      };
      if (employee_status !== undefined) payload.employee_status = employee_status ?? null;
      if (progress_pct !== undefined) payload.progress_pct = progress_pct == null ? null : Math.min(100, Math.max(0, Number(progress_pct)));
      if (employee_comment !== undefined) payload.employee_comment = employee_comment ?? null;
      if (payload.employee_status !== undefined || payload.employee_comment !== undefined || payload.progress_pct !== undefined) {
        payload.employee_updated_at = now;
      }

      await supabase
        .from("check_in_responses")
        .update(payload)
        .eq("check_in_id", checkinId)
        .eq("workplan_item_id", workplan_item_id);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[checkin responses]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
