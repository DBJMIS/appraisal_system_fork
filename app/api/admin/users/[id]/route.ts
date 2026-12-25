import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/route-guards";
import { APP_USER_ADMIN_RPC, appUserAdminFailure } from "@/lib/app-user-audit";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

const ALLOWED_ROLES = ["admin", "hr"] as const;

/**
 * PATCH /api/admin/users/[id]
 * Update app user display_name, roles, employee_id, division_id, or is_active. Admin only.
 * Admins cannot change their own roles or deactivate themselves, and the last active admin cannot be removed.
 * Requires migration 0081 (admin_update_app_user); returns 503 until it is applied.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireAdmin();
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
    }
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "User id required" }, { status: 400 });
    }
    const body = await request.json().catch(() => ({}));
    const display_name = body.display_name !== undefined ? (body.display_name === null || body.display_name === "" ? null : String(body.display_name).trim()) : undefined;
    const legacyRole = typeof body.role === "string" ? body.role.trim().toLowerCase() : undefined;
    const rolesRaw = Array.isArray(body.roles) ? body.roles : legacyRole ? [legacyRole] : undefined;
    const roles = rolesRaw
      ? rolesRaw
          .map((r: unknown) => String(r).trim().toLowerCase())
          .filter((r: string): r is (typeof ALLOWED_ROLES)[number] =>
            ALLOWED_ROLES.includes(r as (typeof ALLOWED_ROLES)[number])
          )
      : undefined;
    const employee_id = body.employee_id !== undefined ? (body.employee_id === null ? null : String(body.employee_id).trim()) : undefined;
    const division_id = body.division_id !== undefined ? (body.division_id === null ? null : String(body.division_id).trim()) : undefined;
    const is_active = typeof body.is_active === "boolean" ? body.is_active : undefined;

    if (rolesRaw !== undefined && (!roles || roles.length !== rolesRaw.length)) {
      return NextResponse.json({ error: "Invalid roles (only hr/admin allowed)" }, { status: 400 });
    }

    const isSelf = id === user.id;
    if (isSelf && (rolesRaw !== undefined || is_active === false)) {
      return NextResponse.json({ error: "You cannot change your own roles or deactivate your own account" }, { status: 400 });
    }

    const changes: Record<string, unknown> = {};
    if (display_name !== undefined) changes.display_name = display_name;
    if (roles !== undefined) changes.roles = roles;
    if (employee_id !== undefined) changes.employee_id = employee_id;
    if (division_id !== undefined) changes.division_id = division_id;
    if (is_active !== undefined) changes.is_active = is_active;

    // One transaction: the change, the last-active-admin rule (under a lock) and the audit_log row.
    const { data, error } = await supabase.rpc(APP_USER_ADMIN_RPC.update, {
      p_actor_id: user.id,
      p_target_id: id,
      p_changes: changes,
    });
    if (error) {
      const failure = appUserAdminFailure(error);
      return NextResponse.json({ error: failure.error }, { status: failure.status });
    }

    return NextResponse.json({ ok: true, user: data });
  } catch (err) {
    console.error("[admin/users] update failed", { error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "Update user failed" }, { status: 500 });
  }
}
