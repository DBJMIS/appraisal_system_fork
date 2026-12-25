import type { PostgrestError } from "@supabase/supabase-js";

/**
 * User administration goes through the database functions from migration 0081, which write the app_users
 * change and its audit_log row in one transaction and enforce the last-active-admin rule under a lock.
 */
export const APP_USER_ADMIN_RPC = {
  create: "admin_create_app_user",
  update: "admin_update_app_user",
} as const;

export type AppUserAdminFailure = { status: number; error: string };

/** PostgREST and Postgres codes for a function that does not exist (migration 0081 not applied). */
const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

export function appUserAdminFailure(error: Pick<PostgrestError, "code" | "message">): AppUserAdminFailure {
  const message = error.message ?? "";
  if (MISSING_FUNCTION_CODES.has(error.code)) {
    console.error("[admin/users] database function missing; apply migration 0081_atomic_app_user_admin.sql", {
      code: error.code,
    });
    return {
      status: 503,
      error: "User administration is unavailable until the database is updated. Contact a system administrator.",
    };
  }
  if (message.includes("APP_USER_NOT_FOUND") || error.code === "22P02") return { status: 404, error: "User not found" };
  if (message.includes("LAST_ACTIVE_ADMIN")) return { status: 400, error: "At least one active admin must remain" };
  if (error.code === "23505") return { status: 409, error: "A user with this email already exists" };
  console.error("[admin/users] change not saved", { code: error.code });
  return {
    status: 500,
    error: "The change was not saved and nothing was recorded. Please try again.",
  };
}
