/**
 * In-app notifications for workflow events (docs/workflow-control-matrix.md section 13).
 * Never throws: a notification failure must not block or reverse a transition.
 */

import { createNotificationForEmployeeId } from "@/lib/notifications/create";
import type { NotificationType } from "@/lib/notifications/types";

type Recipient = "employee" | "manager";

export async function notifyAppraisalParties(
  appraisal: { id: string; employee_id: string; manager_employee_id: string | null; cycle_id?: unknown },
  message: {
    type: NotificationType;
    title: string;
    body: string;
    to?: Recipient[];
    /** Further employee ids, for example a newly assigned supervisor. */
    extraEmployeeIds?: (string | null | undefined)[];
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  const to = message.to ?? ["employee", "manager"];
  const ids = [
    to.includes("employee") ? appraisal.employee_id : null,
    to.includes("manager") ? appraisal.manager_employee_id : null,
    ...(message.extraEmployeeIds ?? []),
  ].filter((id): id is string => !!id);
  for (const employeeId of new Set(ids)) {
    try {
      await createNotificationForEmployeeId(employeeId, {
        type: message.type,
        title: message.title,
        body: message.body,
        link: `/appraisals/${appraisal.id}`,
        metadata: { appraisal_id: appraisal.id, cycle_id: appraisal.cycle_id ?? null, ...message.metadata },
      });
    } catch (err) {
      console.warn("[appraisal-notify] failed", message.type, err instanceof Error ? err.name : "error");
    }
  }
}
