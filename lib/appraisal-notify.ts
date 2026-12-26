/**
 * Workflow notifications for an appraisal's parties (docs/notification-matrix.md). Routes everything through the
 * single dispatcher; never throws, so a notification failure cannot block or reverse a transition.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { dispatchWorkflowEvent, type DispatchResult } from "@/lib/notify/dispatch";
import type { DeliveryRole, WorkflowEvent } from "@/lib/notify/matrix";
import type { NotificationType } from "@/lib/notifications/types";

type Recipient = "employee" | "manager";

export async function notifyAppraisalParties(
  appraisal: { id: string; employee_id: string; manager_employee_id: string | null; cycle_id?: unknown },
  message: {
    event: WorkflowEvent;
    type?: NotificationType;
    title: string;
    body: string;
    to?: Recipient[];
    /** Further employee ids, for example a newly assigned supervisor. */
    extraEmployeeIds?: (string | null | undefined)[];
    metadata?: Record<string, unknown>;
    /** Parties who also get the event email (only for events the matrix emails). */
    emailTo?: Recipient[];
    /** Event reference for deduplication; defaults to the transition's timeline entry. */
    ref?: string | null;
    hr?: boolean;
  },
  supabase: SupabaseClient | null = null
): Promise<DispatchResult | null> {
  const to = message.to ?? ["employee", "manager"];
  const party = (r: Recipient) => (r === "employee" ? appraisal.employee_id : appraisal.manager_employee_id);
  try {
    return await dispatchWorkflowEvent(supabase, message.event, {
      appraisal,
      inApp: [...to.map(party), ...(message.extraEmployeeIds ?? [])],
      hr: message.hr,
      email: (message.emailTo ?? []).map((r) => ({ employeeId: party(r), role: r as DeliveryRole })),
      ref: message.ref,
      title: message.title,
      body: message.body,
      type: message.type,
      metadata: message.metadata,
    });
  } catch (err) {
    console.warn("[appraisal-notify] failed", message.event, err instanceof Error ? err.name : "error");
    return null;
  }
}
