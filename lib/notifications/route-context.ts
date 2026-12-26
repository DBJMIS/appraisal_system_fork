import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getCurrentUser, isPlaceholderUser } from "@/lib/auth";
import { isAppUserUuid } from "@/lib/notifications/create";
import type { AppNotification } from "@/lib/notifications/types";

export function getNotificationsSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

/**
 * Whose notifications the signed-in person may read: their own employee id (every employee) and, for HR and admin
 * accounts, their app_users id. Both come from the session, never from the request.
 */
export interface NotificationRecipient {
  employeeId: string | null;
  userId: string | null;
}

export async function getNotificationRecipient(): Promise<NotificationRecipient | null> {
  const user = await getCurrentUser();
  if (!user || isPlaceholderUser(user)) return null;
  const employeeId = typeof user.employee_id === "string" && user.employee_id.trim() ? user.employee_id.trim() : null;
  const userId = user.id && isAppUserUuid(user.id) ? user.id : null;
  if (!employeeId && !userId) return null;
  return { employeeId, userId };
}

type DbError = { code?: string; message?: string } | null;
const missingColumn = (e: DbError) =>
  Boolean(e) && (e?.code === "42703" || /recipient_employee_id/i.test(e?.message ?? ""));

// Rows addressed to the employee carry recipient_employee_id; rows addressed to an account (HR/admin, and every row
// written before migration 0085) carry user_id with no recipient_employee_id. The two sets never overlap, so lists
// are merged and counts added. Before 0085 the employee key does not exist and only the account rows are read.

export async function listNotificationsFor(
  supabase: SupabaseClient,
  r: NotificationRecipient,
  limit: number
): Promise<{ data: AppNotification[]; error: DbError }> {
  const rows: AppNotification[] = [];
  let preMigration = false;
  if (r.employeeId) {
    const { data, error } = await supabase
      .from("app_notifications")
      .select("*")
      .eq("recipient_employee_id", r.employeeId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error && !missingColumn(error)) return { data: [], error };
    preMigration = missingColumn(error);
    rows.push(...((data ?? []) as AppNotification[]));
  }
  if (r.userId) {
    let q = supabase.from("app_notifications").select("*").eq("user_id", r.userId);
    if (!preMigration) q = q.is("recipient_employee_id", null);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
    if (error) return { data: [], error };
    rows.push(...((data ?? []) as AppNotification[]));
  }
  rows.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  return { data: rows.slice(0, limit), error: null };
}

export async function countUnreadFor(supabase: SupabaseClient, r: NotificationRecipient): Promise<number> {
  let total = 0;
  let preMigration = false;
  if (r.employeeId) {
    const { count, error } = await supabase
      .from("app_notifications")
      .select("*", { count: "exact", head: true })
      .eq("recipient_employee_id", r.employeeId)
      .is("read_at", null);
    preMigration = missingColumn(error);
    if (!error) total += count ?? 0;
  }
  if (r.userId) {
    let q = supabase.from("app_notifications").select("*", { count: "exact", head: true }).eq("user_id", r.userId).is("read_at", null);
    if (!preMigration) q = q.is("recipient_employee_id", null);
    const { count, error } = await q;
    if (!error) total += count ?? 0;
  }
  return total;
}

/** Marks one notification (id) or all unread notifications (id null) as read, only within the recipient's own rows. */
export async function markReadFor(supabase: SupabaseClient, r: NotificationRecipient, id: string | null): Promise<DbError> {
  const now = new Date().toISOString();
  let preMigration = false;
  if (r.employeeId) {
    let q = supabase.from("app_notifications").update({ read_at: now }).eq("recipient_employee_id", r.employeeId);
    q = id ? q.eq("id", id) : q.is("read_at", null);
    const { error } = await q;
    if (error && !missingColumn(error)) return error;
    preMigration = missingColumn(error);
  }
  if (r.userId) {
    let q = supabase.from("app_notifications").update({ read_at: now }).eq("user_id", r.userId);
    if (!preMigration) q = q.is("recipient_employee_id", null);
    q = id ? q.eq("id", id) : q.is("read_at", null);
    const { error } = await q;
    if (error) return error;
  }
  return null;
}
