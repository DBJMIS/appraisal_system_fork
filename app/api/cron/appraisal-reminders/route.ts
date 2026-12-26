import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireHrOrAdmin } from "@/lib/route-guards";
import { runAppraisalReminders } from "@/lib/appraisal-reminder-delivery";
import { cronAuth } from "@/lib/cron-auth";
import { sweepMissedNotifications } from "@/lib/notify/sweep";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const unauthorized = () => NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 });

async function run(dryRun: boolean, source: "cron" | "manual", actor?: string) {
  try {
    const supabase = createClient();
    const summary = await runAppraisalReminders(supabase, { dryRun });
    if (source === "manual") {
      console.info("[appraisal-reminders] manual run", { actor, dryRun, date: summary.date });
    }
    if (dryRun) return NextResponse.json(summary);
    // Missed workflow notifications are rebuilt after the reminders; a sweep failure never fails the reminder run.
    const notificationSweep = await sweepMissedNotifications(supabase).catch((err) => {
      console.error("[appraisal-reminders] notification sweep failed:", err instanceof Error ? err.message : "unknown error");
      return { checked: 0, dispatched: 0, skipped: "failed" as const };
    });
    return NextResponse.json({ ...summary, notificationSweep });
  } catch (err) {
    console.error("[appraisal-reminders] run failed:", err instanceof Error ? err.message : "unknown error");
    return NextResponse.json({ error: "The reminder check could not be completed.", code: "RUN_FAILED" }, { status: 500 });
  }
}

/** GET /api/cron/appraisal-reminders: the daily scheduled run (Vercel Cron). Scheduler secret only. */
export async function GET(req: NextRequest) {
  if (cronAuth(req) !== "valid") return unauthorized();
  return run(false, "cron");
}

/**
 * POST /api/cron/appraisal-reminders: scheduler (secret) or HR/Admin manual run.
 * Body (optional): { dryRun: true } previews the run without creating deliveries, emails or notifications.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { dryRun?: unknown };
  const dryRun = body?.dryRun === true;

  const cron = cronAuth(req);
  if (cron === "valid") return run(dryRun, "cron");
  if (cron === "invalid") return unauthorized();

  const guard = await requireHrOrAdmin();
  if (!guard.ok) return guard.response;
  return run(dryRun, "manual", guard.user.id);
}
