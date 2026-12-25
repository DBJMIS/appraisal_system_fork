import type { SupabaseClient } from "@supabase/supabase-js";

type AppUserAuditAction = "create" | "update";

/** Non-blocking: a failed audit write is logged, never surfaced to the caller. */
export async function recordAppUserAudit(
  supabase: SupabaseClient,
  params: {
    actorId: string;
    targetId: string;
    action: AppUserAuditAction;
    previous: Record<string, unknown> | null;
    next: Record<string, unknown> | null;
  }
): Promise<void> {
  try {
    const { error } = await supabase.from("audit_log").insert({
      user_id: params.actorId,
      entity_type: "app_user",
      entity_id: params.targetId,
      action: params.action,
      previous_data: params.previous,
      new_data: params.next,
    });
    if (error) {
      console.error("[app-user-audit] audit insert failed", { targetId: params.targetId, code: error.code });
    }
  } catch (err) {
    console.error("[app-user-audit] audit insert failed", { targetId: params.targetId, err });
  }
}

function rowRoles(row: { roles?: unknown; role?: unknown }): string[] {
  if (Array.isArray(row.roles) && row.roles.length > 0) return row.roles.map((r) => String(r).toLowerCase());
  return typeof row.role === "string" ? [row.role.toLowerCase()] : [];
}

export function appUserIsActiveAdmin(row: { roles?: unknown; role?: unknown; is_active?: unknown } | null | undefined): boolean {
  if (!row || row.is_active === false) return false;
  return rowRoles(row).includes("admin");
}

/** Number of active admins other than `excludeId`; null when the lookup fails. */
export async function countOtherActiveAdmins(supabase: SupabaseClient, excludeId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from("app_users")
    .select("id, role, roles, is_active")
    .eq("is_active", true);
  if (error) return null;
  return (data ?? []).filter((row) => row.id !== excludeId && appUserIsActiveAdmin(row)).length;
}
