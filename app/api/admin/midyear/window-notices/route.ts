import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { sendMidyearWindowNotices } from "@/lib/midyear-notifications";
import { cronAuth } from "@/lib/cron-auth";
import { reminderToday } from "@/lib/appraisal-reminder-policy";

function hasHrOrAdminRole(roles: string[] | undefined): boolean {
  if (!Array.isArray(roles)) return false;
  return roles.some((r) => {
    const n = String(r ?? "").trim().toLowerCase();
    return n === "hr" || n === "admin";
  });
}

async function runNotices(cycleId: string | null) {
  try {
    const summary = await sendMidyearWindowNotices(createClient(), {
      today: reminderToday(new Date()),
      cycleId,
    });
    return NextResponse.json({ success: true, ...summary });
  } catch (err) {
    console.error("[midyear window-notices] failed:", err);
    return NextResponse.json({ error: "Failed to send Mid-Year window notices" }, { status: 500 });
  }
}

/**
 * GET /api/admin/midyear/window-notices
 * Scheduler entry. Requires CRON_SECRET. Not listed in vercel.json; activation is a deployment step.
 * A missed run is safe to retry: each supervisor is notified once per appraisal while the window is open.
 */
export async function GET(req: NextRequest) {
  if (cronAuth(req) !== "valid") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return runNotices(null);
}

/**
 * POST /api/admin/midyear/window-notices
 * Sends "Mid-Year Review is now open" notices to managers (HR/Admin, or cron with x-cron-secret).
 * Safe to call repeatedly: each manager is notified once per appraisal.
 * Body (optional): { cycle_id }
 */
export async function POST(req: NextRequest) {
  const cron = cronAuth(req);
  if (cron === "invalid") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (cron === "absent") {
    const user = await getCurrentUser();
    if (!hasHrOrAdminRole(user?.roles)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const body = (await req.json().catch(() => ({}))) as { cycle_id?: unknown };
  const cycleId = typeof body.cycle_id === "string" && body.cycle_id.trim() ? body.cycle_id.trim() : null;
  return runNotices(cycleId);
}
