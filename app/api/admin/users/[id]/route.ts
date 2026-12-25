import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/route-guards";
import { legacyRoleForRoles } from "@/lib/app-user-legacy-role";
import {
  AUDIT_FAILURE_MESSAGE,
  appUserIsActiveAdmin,
  countOtherActiveAdmins,
  recordAppUserAudit,
} from "@/lib/app-user-audit";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

const ALLOWED_ROLES = ["admin", "hr"] as const;
const AUDITED_FIELDS = "id, email, display_name, role, roles, employee_id, division_id, is_active";

/**
 * PATCH /api/admin/users/[id]
 * Update app user display_name, roles, employee_id, division_id, or is_active. Admin only.
 * Admins cannot change their own roles or deactivate themselves, and the last active admin cannot be removed.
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

    const { data: previous, error: prevErr } = await supabase
      .from("app_users")
      .select(AUDITED_FIELDS)
      .eq("id", id)
      .maybeSingle();
    if (prevErr) {
      return NextResponse.json({ error: "Could not load user" }, { status: 500 });
    }
    if (!previous) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const removesAdmin =
      appUserIsActiveAdmin(previous) &&
      ((roles !== undefined && !roles.includes("admin")) || is_active === false);
    if (removesAdmin) {
      const others = await countOtherActiveAdmins(supabase, id);
      if (others === null) {
        return NextResponse.json({ error: "Could not verify remaining admins" }, { status: 500 });
      }
      if (others === 0) {
        return NextResponse.json({ error: "At least one active admin must remain" }, { status: 400 });
      }
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (display_name !== undefined) updates.display_name = display_name;
    if (roles !== undefined) {
      updates.roles = roles;
      updates.role = legacyRoleForRoles(roles);
    }
    if (employee_id !== undefined) updates.employee_id = employee_id || null;
    if (division_id !== undefined) updates.division_id = division_id || null;
    if (is_active !== undefined) updates.is_active = is_active;

    const { data, error } = await supabase
      .from("app_users")
      .update(updates)
      .eq("id", id)
      .select(AUDITED_FIELDS)
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const audited = await recordAppUserAudit(supabase, {
      actorId: user.id,
      targetId: id,
      action: "update",
      previous: previous as Record<string, unknown>,
      next: data as Record<string, unknown>,
    });
    if (!audited) {
      const { error: restoreErr } = await supabase
        .from("app_users")
        .update({
          display_name: previous.display_name,
          role: previous.role,
          roles: previous.roles,
          employee_id: previous.employee_id,
          division_id: previous.division_id,
          is_active: previous.is_active,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (restoreErr) {
        console.error("[admin/users] unaudited change could not be reverted", { targetId: id, code: restoreErr.code });
        return NextResponse.json(
          { error: "The change could not be audited or reverted. Contact a system administrator." },
          { status: 500 }
        );
      }
      return NextResponse.json({ error: AUDIT_FAILURE_MESSAGE }, { status: 500 });
    }

    return NextResponse.json({ ok: true, user: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Update user failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
