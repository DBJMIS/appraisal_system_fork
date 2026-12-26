import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { runEmployeeSync } from "@/lib/employee-sync";
import { employeeSyncResponse } from "@/lib/employee-sync-response";

function normalizeRole(r: string): string {
  return String(r ?? "").trim().toLowerCase();
}

function hasHrOrAdminRole(roles: string[] | undefined): boolean {
  if (!Array.isArray(roles) || roles.length === 0) return false;
  return roles.some((r) => {
    const n = normalizeRole(r);
    return n === "hr" || n === "admin";
  });
}

/**
 * POST /api/sync/employees: manual run by HR or an administrator. The scheduled run is GET /api/cron/employee-sync.
 * Body (optional): { "confirmDeactivations": true } releases a deactivation held by the guard.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!hasHrOrAdminRole(user?.roles)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as { confirmDeactivations?: unknown };
  const outcome = await runEmployeeSync(createClient(), "manual", { confirmDeactivations: body?.confirmDeactivations === true });
  return employeeSyncResponse(outcome);
}

/** GET /api/sync/employees -> recent sync log (HR/Admin only). */
export async function GET() {
  const user = await getCurrentUser();
  if (!hasHrOrAdminRole(user?.roles)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createClient();
  try {
    const { data, error } = await supabase
      .from("employee_sync_log")
      .select("*")
      .order("triggered_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return NextResponse.json({ log: data ?? [] });
  } catch {
    return NextResponse.json({ log: [] });
  }
}
