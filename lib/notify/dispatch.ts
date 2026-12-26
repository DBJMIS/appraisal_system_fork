/**
 * The single dispatcher for workflow notifications (lib/notify/matrix.ts). Never throws: a notification problem
 * must not block or reverse the transition that caused it.
 *
 * In-app: one row per recipient per event (dedupe_key), addressed by employee id, so every employee receives it
 * with or without an app account. Email: a row in the delivery ledger (appraisal_notification_deliveries) per
 * recipient per event, attempted at once; a failure stays FAILED with a sanitised code and the reminder job
 * retries it with backoff. The ledger's unique key makes a repeated dispatch a no-op.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createNotification, createNotificationForEmployeeId, type NotificationOutcome } from "@/lib/notifications/create";
import type { NotificationType } from "@/lib/notifications/types";
import { reminderToday } from "@/lib/appraisal-reminder-policy";
import { DELIVERY_COLUMNS, deliverReminder, type DeliveryOutcome, type DeliveryRow } from "@/lib/appraisal-reminder-delivery";
import { EVENT_TO_STATUS, NOTIFICATION_MATRIX, type DeliveryRole, type WorkflowEvent } from "@/lib/notify/matrix";

export interface DispatchAppraisal {
  id: string;
  employee_id: string;
  manager_employee_id: string | null;
  cycle_id?: unknown;
}

export interface DispatchInput {
  appraisal: DispatchAppraisal;
  /** Employee ids that receive the in-app notification. */
  inApp: (string | null | undefined)[];
  /** Also notify active HR accounts in-app. */
  hr?: boolean;
  /** Email recipients; ignored for events the matrix marks in-app only. */
  email?: { employeeId: string | null | undefined; role: DeliveryRole }[];
  /** Business event reference. Defaults to the timeline entry of the event's transition. */
  ref?: string | null;
  title: string;
  body: string;
  type?: NotificationType;
  link?: string;
  metadata?: Record<string, unknown>;
}

export interface DispatchResult {
  event: WorkflowEvent;
  dedupeKey: string | null;
  inApp: Record<string, NotificationOutcome>;
  email: Record<string, DeliveryOutcome | "QUEUED_ALREADY" | "NOT_RECORDED">;
}

const isDuplicate = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (error?.code === "23505" || /duplicate key/i.test(error?.message ?? ""));

const ids = (list: (string | null | undefined)[]) =>
  [...new Set(list.map((v) => (typeof v === "string" ? v.trim() : "")).filter(Boolean))];

/** Latest timeline entry for the appraisal's move into `toStatus`: the reference every party's notification shares. */
export async function transitionRef(supabase: SupabaseClient, appraisalId: string, toStatus: string): Promise<string | null> {
  try {
    const { data } = await supabase
      .from("appraisal_timeline")
      .select("id")
      .eq("appraisal_id", appraisalId)
      .eq("to_status", toStatus)
      .order("changed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const id = (data as { id?: string } | null)?.id;
    return id ? `T:${id}` : null;
  } catch {
    return null;
  }
}

export async function activeHrUserIds(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase.from("app_users").select("id, role, roles").eq("is_active", true);
  if (error) return [];
  return ((data ?? []) as { id: string; role?: string | null; roles?: string[] | null }[])
    .filter((u) => (Array.isArray(u.roles) && u.roles.includes("hr")) || u.role === "hr")
    .map((u) => u.id);
}

export async function dispatchWorkflowEvent(
  supabase: SupabaseClient | null,
  event: WorkflowEvent,
  input: DispatchInput,
  now: Date = new Date()
): Promise<DispatchResult> {
  const entry = NOTIFICATION_MATRIX[event];
  const result: DispatchResult = { event, dedupeKey: null, inApp: {}, email: {} };
  try {
    let ref = input.ref ?? null;
    const toStatus = EVENT_TO_STATUS[event];
    if (!ref && supabase && toStatus) ref = await transitionRef(supabase, input.appraisal.id, toStatus);
    const dedupeKey = ref ? `${event}:${ref}` : null;
    result.dedupeKey = dedupeKey;

    const notification = {
      type: input.type ?? entry.inAppType,
      title: input.title,
      body: input.body,
      link: input.link ?? `/appraisals/${input.appraisal.id}`,
      metadata: { appraisal_id: input.appraisal.id, cycle_id: input.appraisal.cycle_id ?? null, event, ...input.metadata },
      dedupe_key: dedupeKey,
    };

    for (const employeeId of ids(input.inApp)) {
      try {
        result.inApp[employeeId] = await createNotificationForEmployeeId(employeeId, notification);
      } catch {
        result.inApp[employeeId] = "failed";
      }
    }
    if (input.hr && supabase) {
      for (const userId of await activeHrUserIds(supabase)) {
        try {
          result.inApp[`user:${userId}`] = await createNotification({ ...notification, user_id: userId });
        } catch {
          result.inApp[`user:${userId}`] = "failed";
        }
      }
    }

    // Without a reference there is no safe key for the ledger, so no email is queued (the in-app notice still goes).
    if (!entry.email || !supabase || !dedupeKey || !input.email?.length) return result;
    const today = reminderToday(now);
    const seen = new Set<string>();
    for (const target of input.email) {
      const employeeId = typeof target.employeeId === "string" ? target.employeeId.trim() : "";
      if (!employeeId || seen.has(employeeId)) continue;
      seen.add(employeeId);
      const { data, error } = await supabase
        .from("appraisal_notification_deliveries")
        .insert({
          appraisal_id: input.appraisal.id,
          cycle_id: typeof input.appraisal.cycle_id === "string" ? input.appraisal.cycle_id : null,
          recipient_employee_id: employeeId,
          recipient_role: target.role,
          notification_kind: entry.email,
          reminder_key: dedupeKey,
          scheduled_for: today,
          status: "PENDING",
          attempt_count: 0,
          in_app_notified_at: now.toISOString(),
        })
        .select(DELIVERY_COLUMNS)
        .single();
      if (error) {
        result.email[employeeId] = isDuplicate(error) ? "QUEUED_ALREADY" : "NOT_RECORDED";
        if (!isDuplicate(error)) console.error("[notify] ledger insert failed", { event, code: error.code ?? "error" });
        continue;
      }
      result.email[employeeId] = data ? await deliverReminder(supabase, data as DeliveryRow, now) : "NOT_RECORDED";
    }
  } catch (err) {
    console.error("[notify] dispatch failed", { event, error: err instanceof Error ? err.name : "error" });
  }
  return result;
}
