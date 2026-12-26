/**
 * Workflow notification matrix (docs/notification-matrix.md is generated from the same decisions).
 *
 * One entry per business event. In-app notifications go to every listed party; email only for events that ask the
 * recipient to act, through the delivery ledger (appraisal_notification_deliveries) so a failed send is visible,
 * retried and never sent twice. Channel choices are MIS technical recommendations pending HR confirmation (B7-N1).
 */

import type { EventEmailKind } from "@/lib/email-templates";
import type { NotificationType } from "@/lib/notifications/types";

export const WORKFLOW_EVENTS = [
  "WORKPLAN_SUBMITTED",
  "WORKPLAN_APPROVED",
  "WORKPLAN_RETURNED",
  "PLANNING_REOPENED",
  "SELF_ASSESSMENT_STARTED",
  "SELF_ASSESSMENT_RECALLED",
  "SELF_ASSESSMENT_SUBMITTED",
  "SIGNATURE_REQUIRED",
  "SIGNOFF_COMPLETE",
  "SIGNOFF_RETURNED",
  "READY_FOR_HR",
  "RETURNED_FOR_CORRECTION",
  "DISPUTED",
  "COMPLETED",
  "CANCELLED",
  "SUPERVISOR_REASSIGNED",
  "DELEGATION_CHANGED",
  "MIDYEAR_WINDOW_OPEN",
  "MIDYEAR_READY",
  "MIDYEAR_SUBMITTED",
  "MIDYEAR_COMPLETED",
  "MIDYEAR_REOPENED",
  "MIDYEAR_REVISION_COMPLETED",
] as const;

export type WorkflowEvent = (typeof WORKFLOW_EVENTS)[number];

/** Ledger recipient roles (migration 0085). "manager" deliveries are skipped if the supervisor changes first. */
export type DeliveryRole = "employee" | "manager" | "signer" | "hr";

export interface MatrixEntry {
  label: string;
  trigger: string;
  /** Who receives the in-app notification. */
  inAppRecipients: string;
  /** Who receives the email; null when the event is in-app only. */
  emailRecipients: string | null;
  email: EventEmailKind | null;
  inAppType: NotificationType;
  priority: "action" | "information";
  /** What makes two notifications "the same event": one per recipient per key. */
  dedupe: string;
  /** What the email may not contain; in-app text is only visible to signed-in, authorised recipients. */
  confidentiality: string;
}

const TRANSITION = "Status-change timeline entry (appraisal_timeline.id): one per recipient per transition.";
const NO_REASON = "Email names the employee and step only. Reasons, comments, ratings and scores stay in the app.";
const IN_APP_ONLY = "In-app only.";

export const NOTIFICATION_MATRIX: Record<WorkflowEvent, MatrixEntry> = {
  WORKPLAN_SUBMITTED: {
    label: "Workplan submitted for approval",
    trigger: "DRAFT to PENDING_APPROVAL (submit-for-approval)",
    inAppRecipients: "The party who has not yet approved (supervisor when the employee submits, employee when the supervisor submits)",
    emailRecipients: "Same party",
    email: "EVENT_WORKPLAN_SUBMITTED",
    inAppType: "appraisal.workplan_pending",
    priority: "action",
    dedupe: TRANSITION,
    confidentiality: NO_REASON,
  },
  WORKPLAN_APPROVED: {
    label: "Workplan approved",
    trigger: "PENDING_APPROVAL to IN_PROGRESS (both approvals recorded)",
    inAppRecipients: "Employee and supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.workplan_approved",
    priority: "information",
    dedupe: TRANSITION,
    confidentiality: IN_APP_ONLY,
  },
  WORKPLAN_RETURNED: {
    label: "Workplan returned for changes",
    trigger: "PENDING_APPROVAL to DRAFT (request-changes)",
    inAppRecipients: "The other party (the one who must revise)",
    emailRecipients: "Same party",
    email: "EVENT_WORKPLAN_RETURNED",
    inAppType: "appraisal.workplan_returned",
    priority: "action",
    dedupe: TRANSITION,
    confidentiality: NO_REASON,
  },
  PLANNING_REOPENED: {
    label: "Planning reopened by HR",
    trigger: "IN_PROGRESS to DRAFT (HR reopen-planning)",
    inAppRecipients: "Employee and supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.planning_reopened",
    priority: "action",
    dedupe: TRANSITION,
    confidentiality: IN_APP_ONLY,
  },
  SELF_ASSESSMENT_STARTED: {
    label: "Self-assessment started",
    trigger: "IN_PROGRESS to SELF_ASSESSMENT",
    inAppRecipients: "Supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.self_assessment_started",
    priority: "information",
    dedupe: TRANSITION,
    confidentiality: IN_APP_ONLY,
  },
  SELF_ASSESSMENT_RECALLED: {
    label: "Self-assessment recalled",
    trigger: "MANAGER_REVIEW to SELF_ASSESSMENT (employee recall before supervisor work)",
    inAppRecipients: "Supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.self_assessment_recalled",
    priority: "information",
    dedupe: TRANSITION,
    confidentiality: IN_APP_ONLY,
  },
  SELF_ASSESSMENT_SUBMITTED: {
    label: "Self-assessment submitted",
    trigger: "SELF_ASSESSMENT to MANAGER_REVIEW (self-assessment submitted)",
    inAppRecipients: "Supervisor",
    emailRecipients: "Supervisor",
    email: "EVENT_SELF_ASSESSMENT_SUBMITTED",
    inAppType: "appraisal.submitted",
    priority: "action",
    dedupe: TRANSITION,
    confidentiality: NO_REASON,
  },
  SIGNATURE_REQUIRED: {
    label: "Signature required",
    trigger: "Agreement sent (first signer, the employee) or, on a 3-signer agreement, the previous signature recorded",
    inAppRecipients: "The signer whose turn it is",
    emailRecipients: "Signers after the first. Adobe Sign emails every signer the signing link; the employee is told in-app when it is sent",
    email: "EVENT_SIGNATURE_REQUIRED",
    inAppType: "appraisal.sign_off_ready",
    priority: "action",
    dedupe: "Agreement id and the signatures recorded so far: one per signer per step.",
    confidentiality: NO_REASON,
  },
  SIGNOFF_COMPLETE: {
    label: "Sign-off complete",
    trigger: "PENDING_SIGNOFF to HR_REVIEW (all signatures verified)",
    inAppRecipients: "Employee and every signer",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.signed",
    priority: "information",
    dedupe: "Agreement id.",
    confidentiality: "In-app only; Adobe Sign emails the signed document to the signers.",
  },
  SIGNOFF_RETURNED: {
    label: "Sign-off declined, expired or cancelled",
    trigger: "PENDING_SIGNOFF to MANAGER_REVIEW (Adobe Sign decline/expiry, or cancel from the app)",
    inAppRecipients: "Declined: supervisor. Expired: final approver. Cancelled in the app: employee",
    emailRecipients: "Declined: supervisor. Expired: final approver. Cancelled in the app: none (in-app)",
    email: "EVENT_SIGNOFF_RETURNED",
    inAppType: "system.announcement",
    priority: "action",
    dedupe: "Agreement id.",
    confidentiality: "Email never includes the decline reason.",
  },
  READY_FOR_HR: {
    label: "Ready for HR review",
    trigger: "PENDING_SIGNOFF to HR_REVIEW",
    inAppRecipients: "Active HR accounts (app_users with the hr role)",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.sign_off_ready",
    priority: "action",
    dedupe: TRANSITION,
    confidentiality: "In-app only; the HR Review queue is the working list.",
  },
  RETURNED_FOR_CORRECTION: {
    label: "Returned by HR for correction",
    trigger: "HR_REVIEW to MANAGER_REVIEW (correction with return; switch off by default)",
    inAppRecipients: "Employee and supervisor",
    emailRecipients: "Supervisor",
    email: "EVENT_RETURNED_FOR_CORRECTION",
    inAppType: "appraisal.returned_for_correction",
    priority: "action",
    dedupe: "Correction record id.",
    confidentiality: NO_REASON,
  },
  DISPUTED: {
    label: "Appraisal disputed by the employee",
    trigger: "PENDING_SIGNOFF to MANAGER_REVIEW (employee dispute)",
    inAppRecipients: "Supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.disputed",
    priority: "action",
    dedupe: TRANSITION,
    confidentiality: IN_APP_ONLY,
  },
  COMPLETED: {
    label: "Appraisal completed by HR",
    trigger: "HR_REVIEW to COMPLETE",
    inAppRecipients: "Employee and supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.completed",
    priority: "information",
    dedupe: TRANSITION,
    confidentiality: IN_APP_ONLY,
  },
  CANCELLED: {
    label: "Appraisal cancelled",
    trigger: "Any open status to CANCELLED (switch off by default)",
    inAppRecipients: "Employee and supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.cancelled",
    priority: "information",
    dedupe: TRANSITION,
    confidentiality: IN_APP_ONLY,
  },
  SUPERVISOR_REASSIGNED: {
    label: "Supervisor changed",
    trigger: "HR reassigns the supervisor of record",
    inAppRecipients: "Employee, previous supervisor and new supervisor",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.supervisor_reassigned",
    priority: "information",
    dedupe: "Audit entry id of the reassignment.",
    confidentiality: IN_APP_ONLY,
  },
  DELEGATION_CHANGED: {
    label: "Delegation granted or ended",
    trigger: "Delegation created or revoked (switch off by default)",
    inAppRecipients: "The delegate",
    emailRecipients: null,
    email: null,
    inAppType: "appraisal.delegation_changed",
    priority: "information",
    dedupe: "Delegation id and whether it was granted or ended.",
    confidentiality: IN_APP_ONLY,
  },
  MIDYEAR_WINDOW_OPEN: {
    label: "Mid-Year Review window open",
    trigger: "Daily window-notice job, first run inside the window",
    inAppRecipients: "Supervisor",
    emailRecipients: "Supervisor",
    email: "EVENT_MIDYEAR_WINDOW_OPEN",
    inAppType: "checkin.requested",
    priority: "action",
    dedupe: "midyear_window_notices row (one per appraisal and supervisor).",
    confidentiality: NO_REASON,
  },
  MIDYEAR_READY: {
    label: "Mid-Year Review ready for input",
    trigger: "Supervisor initiates the formal Mid-Year Review",
    inAppRecipients: "Employee",
    emailRecipients: "Employee",
    email: "EVENT_MIDYEAR_READY",
    inAppType: "checkin.requested",
    priority: "action",
    dedupe: "Check-in id.",
    confidentiality: NO_REASON,
  },
  MIDYEAR_SUBMITTED: {
    label: "Mid-Year Review submitted",
    trigger: "Employee submits the Mid-Year Review",
    inAppRecipients: "Supervisor",
    emailRecipients: "Supervisor",
    email: "EVENT_MIDYEAR_SUBMITTED",
    inAppType: "checkin.completed",
    priority: "action",
    dedupe: "Check-in id.",
    confidentiality: NO_REASON,
  },
  MIDYEAR_COMPLETED: {
    label: "Mid-Year Review completed",
    trigger: "Supervisor completes the Mid-Year Review",
    inAppRecipients: "Employee",
    emailRecipients: "Employee",
    email: "EVENT_MIDYEAR_COMPLETED",
    inAppType: "checkin.completed",
    priority: "information",
    dedupe: "Check-in id.",
    confidentiality: NO_REASON,
  },
  MIDYEAR_REOPENED: {
    label: "Mid-Year Review reopened by HR",
    trigger: "HR reopens a completed Mid-Year Review",
    inAppRecipients: "Employee and supervisor",
    emailRecipients: "Employee and supervisor",
    email: "EVENT_MIDYEAR_REOPENED",
    inAppType: "checkin.requested",
    priority: "action",
    dedupe: "Check-in id and revision number.",
    confidentiality: "Email never includes HR's reopen reason.",
  },
  MIDYEAR_REVISION_COMPLETED: {
    label: "Revised Mid-Year Review completed",
    trigger: "Supervisor completes a reopened Mid-Year Review",
    inAppRecipients: "Employee",
    emailRecipients: "Employee",
    email: "EVENT_MIDYEAR_REVISION_COMPLETED",
    inAppType: "checkin.completed",
    priority: "information",
    dedupe: "Check-in id and revision number.",
    confidentiality: NO_REASON,
  },
};

/** Events the timeline sweeper can rebuild from a status transition alone, keyed "FROM>TO". */
export const TRANSITION_EVENTS: Record<string, WorkflowEvent> = {
  "IN_PROGRESS>SELF_ASSESSMENT": "SELF_ASSESSMENT_STARTED",
  "SELF_ASSESSMENT>MANAGER_REVIEW": "SELF_ASSESSMENT_SUBMITTED",
  "MANAGER_REVIEW>SELF_ASSESSMENT": "SELF_ASSESSMENT_RECALLED",
  "PENDING_APPROVAL>IN_PROGRESS": "WORKPLAN_APPROVED",
  "HR_REVIEW>COMPLETE": "COMPLETED",
  "PENDING_SIGNOFF>HR_REVIEW": "READY_FOR_HR",
};

/** Status an event's transition ends in; its timeline entry is the event reference used for deduplication. */
export const EVENT_TO_STATUS: Partial<Record<WorkflowEvent, string>> = {
  WORKPLAN_SUBMITTED: "PENDING_APPROVAL",
  WORKPLAN_APPROVED: "IN_PROGRESS",
  WORKPLAN_RETURNED: "DRAFT",
  PLANNING_REOPENED: "DRAFT",
  SELF_ASSESSMENT_STARTED: "SELF_ASSESSMENT",
  SELF_ASSESSMENT_RECALLED: "SELF_ASSESSMENT",
  SELF_ASSESSMENT_SUBMITTED: "MANAGER_REVIEW",
  READY_FOR_HR: "HR_REVIEW",
  DISPUTED: "MANAGER_REVIEW",
  COMPLETED: "COMPLETE",
  CANCELLED: "CANCELLED",
};
