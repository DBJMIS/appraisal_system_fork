import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { cronAuth } from "@/lib/cron-auth";
import { runEmployeeSync } from "@/lib/employee-sync";
import { employeeSyncResponse } from "@/lib/employee-sync-response";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/employee-sync: scheduled employee synchronisation. Requires CRON_SECRET and does nothing unless
 * EMPLOYEE_SYNC_SCHEDULE_ENABLED is "true". Not listed in vercel.json; activation is a deployment step.
 */
export async function GET(req: NextRequest) {
  if (cronAuth(req) !== "valid") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (process.env.EMPLOYEE_SYNC_SCHEDULE_ENABLED?.trim() !== "true") {
    return NextResponse.json({ ok: true, skipped: "disabled" });
  }
  return employeeSyncResponse(await runEmployeeSync(createClient(), "cron"));
}
