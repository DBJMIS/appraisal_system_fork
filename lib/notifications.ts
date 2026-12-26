/**
 * Notification service for appraisal workflow.
 * Email uses Microsoft Graph (lib/email.ts).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmailViaGraph } from "@/lib/email";
import { dispatchWorkflowEvent, type DispatchAppraisal } from "@/lib/notify/dispatch";

// ---------------------------------------------------------------------------
// Email (Microsoft Graph)
// ---------------------------------------------------------------------------

export interface SendEmailOptions {
  to: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
}

export async function sendEmail(options: SendEmailOptions): Promise<void> {
  const { to, subject, bodyText, bodyHtml } = options;
  const result = await sendEmailViaGraph({
    to,
    subject,
    textContent: bodyText,
    htmlContent: bodyHtml ?? null,
  });
  if (!result.success) {
    // eslint-disable-next-line no-console
    console.error("[email]", result.error);
  }
}

// ---------------------------------------------------------------------------
// Check-in notifications
// ---------------------------------------------------------------------------

export interface CheckInSubmittedToManagerPayload {
  appraisalId: string;
  checkInId: string;
  employeeName: string;
  checkInTitle: string;
  managerEmail: string | null;
}

export async function sendCheckInSubmittedToManager(payload: CheckInSubmittedToManagerPayload): Promise<void> {
  const { appraisalId, employeeName, checkInTitle, managerEmail } = payload;
  if (!managerEmail) return;
  const subject = `${employeeName} has submitted their check-in response`;
  const bodyText = [
    `${employeeName} has submitted their check-in: "${checkInTitle}".`,
    "Review and add your response in the appraisal portal.",
  ].join("\n\n");
  await sendEmail({ to: managerEmail, subject, bodyText });
}

export interface CheckInReviewedToEmployeePayload {
  appraisalId: string;
  checkInId: string;
  employeeName: string;
  employeeEmail: string | null;
}

export async function sendCheckInReviewedToEmployee(payload: CheckInReviewedToEmployeePayload): Promise<void> {
  const { employeeName, employeeEmail } = payload;
  if (!employeeEmail) return;
  const subject = "Your check-in has been reviewed by your manager";
  const bodyText = [
    `Hello ${employeeName},`,
    "Your manager has reviewed your check-in. Log in to the appraisal portal to view their feedback.",
  ].join("\n\n");
  await sendEmail({ to: employeeEmail, subject, bodyText });
}

// ---------------------------------------------------------------------------
// Adobe Sign / sign-off notifications: adapter over the workflow dispatcher (lib/notify/dispatch.ts)
// ---------------------------------------------------------------------------

export type SignoffNotificationType =
  | "SIGNOFF_ACTION_REQUIRED"
  | "SIGNOFF_COMPLETE"
  | "SIGNOFF_CANCELLED"
  | "SIGNOFF_DECLINED"
  | "SIGNOFF_EXPIRED";

export interface SendNotificationParams {
  /** employees.employee_id of the recipient */
  recipientEmployeeId: string;
  type: SignoffNotificationType;
  message: string;
  appraisalId?: string;
  /** Business event reference (agreement id and step); one notification per recipient per reference. */
  ref?: string;
  /** Email the recipient as well, where the matrix allows it, in this ledger role. */
  emailRole?: "manager" | "signer" | null;
}

/** Minimal Supabase-like client for sendNotification (from getSupabaseAdmin()). Use with sendNotification(..., supabase as SupabaseLike). */
export type SupabaseLike = {
  from: (table: string) => {
    select: (cols: string) => { eq: (col: string, val: string) => { single: () => Promise<{ data: { email?: string | null } | null }> } };
  };
};

const SIGNOFF_TITLES: Record<SignoffNotificationType, string> = {
  SIGNOFF_ACTION_REQUIRED: "Action required: Sign your appraisal",
  SIGNOFF_COMPLETE: "Appraisal sign-off complete",
  SIGNOFF_CANCELLED: "Appraisal sign-off cancelled",
  SIGNOFF_DECLINED: "Appraisal sign-off declined",
  SIGNOFF_EXPIRED: "Appraisal sign-off expired",
};

const SIGNOFF_EVENTS: Record<SignoffNotificationType, "SIGNATURE_REQUIRED" | "SIGNOFF_COMPLETE" | "SIGNOFF_RETURNED"> = {
  SIGNOFF_ACTION_REQUIRED: "SIGNATURE_REQUIRED",
  SIGNOFF_COMPLETE: "SIGNOFF_COMPLETE",
  SIGNOFF_CANCELLED: "SIGNOFF_RETURNED",
  SIGNOFF_DECLINED: "SIGNOFF_RETURNED",
  SIGNOFF_EXPIRED: "SIGNOFF_RETURNED",
};

/**
 * Sign-off notification to one recipient (by employee_id): in-app always; email only when emailRole is given and the
 * matrix emails the event, through the delivery ledger. The in-app text may carry a decline reason; the email never does.
 */
export async function sendNotification(params: SendNotificationParams, supabase: SupabaseLike): Promise<void> {
  const { recipientEmployeeId, type, message, appraisalId } = params;
  if (!appraisalId) return;
  const client = supabase as unknown as SupabaseClient;
  const { data: appraisal } = await client
    .from("appraisals")
    .select("id, employee_id, manager_employee_id, cycle_id")
    .eq("id", appraisalId)
    .maybeSingle();
  const target = (appraisal as DispatchAppraisal | null) ?? { id: appraisalId, employee_id: "", manager_employee_id: null };
  await dispatchWorkflowEvent(client, SIGNOFF_EVENTS[type], {
    appraisal: target,
    inApp: [recipientEmployeeId],
    email: params.emailRole ? [{ employeeId: recipientEmployeeId, role: params.emailRole }] : [],
    ref: params.ref ?? null,
    title: SIGNOFF_TITLES[type],
    body: message,
    metadata: { signoff_type: type },
  });
}