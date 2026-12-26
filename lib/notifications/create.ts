import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NotificationType } from "./types";

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isAppUserUuid(id: string): boolean {
  return UUID_RE.test(id);
}

export interface CreateNotificationInput {
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Business event this notification reports; one notification per recipient per key. */
  dedupe_key?: string | null;
}

export type NotificationOutcome = "created" | "duplicate" | "skipped" | "failed";

const isDuplicate = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (error?.code === "23505" || /duplicate key/i.test(error?.message ?? ""));

const isMissingColumn = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (error?.code === "42703" || error?.code === "PGRST204" || /column .*(does not exist|could not find)/i.test(error?.message ?? ""));

function row(input: Omit<CreateNotificationInput, "user_id">) {
  return {
    type: input.type,
    title: input.title,
    body: input.body,
    link: input.link ?? null,
    metadata: input.metadata ?? null,
  };
}

/** For HR and admin accounts (app_users). Employees are addressed by employee id: createNotificationForEmployeeId. */
export async function createNotification(input: CreateNotificationInput): Promise<NotificationOutcome> {
  if (!isAppUserUuid(input.user_id)) return "skipped";
  const supabase = getSupabaseAdmin();
  if (!supabase) return "skipped";
  const payload = { ...row(input), user_id: input.user_id, ...(input.dedupe_key ? { dedupe_key: input.dedupe_key } : {}) };
  let { error } = await supabase.from("app_notifications").insert(payload);
  if (error && isMissingColumn(error) && input.dedupe_key) {
    ({ error } = await supabase.from("app_notifications").insert({ ...row(input), user_id: input.user_id }));
  }
  if (!error) return "created";
  if (isDuplicate(error)) return "duplicate";
  console.error("[notifications] create error:", error.code ?? "error");
  return "failed";
}

export async function createNotifications(inputs: CreateNotificationInput[]): Promise<void> {
  for (const input of inputs) await createNotification(input);
}

/**
 * In-app notification addressed to an employee (HRMIS employee id). Works for every employee, with or without an
 * app_users account; the notification routes read by the signed-in user's employee id. Never throws.
 * Before migration 0085 the table has no recipient_employee_id column: the notification then goes to the
 * employee's app_users account, as before, or is skipped when there is none.
 */
export async function createNotificationForEmployeeId(
  employeeId: string | null | undefined,
  input: Omit<CreateNotificationInput, "user_id">
): Promise<NotificationOutcome> {
  const eid = typeof employeeId === "string" ? employeeId.trim() : "";
  if (!eid) return "skipped";
  const supabase = getSupabaseAdmin();
  if (!supabase) return "skipped";
  const { error } = await supabase.from("app_notifications").insert({
    ...row(input),
    recipient_employee_id: eid,
    ...(input.dedupe_key ? { dedupe_key: input.dedupe_key } : {}),
  });
  if (!error) return "created";
  if (isDuplicate(error)) return "duplicate";
  if (!isMissingColumn(error)) {
    console.error("[notifications] create error:", error.code ?? "error");
    return "failed";
  }
  const { data, error: userErr } = await supabase
    .from("app_users")
    .select("id")
    .eq("employee_id", eid)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (userErr || !data?.id || !isAppUserUuid(data.id)) return "skipped";
  return createNotification({ ...input, user_id: data.id, dedupe_key: null });
}
