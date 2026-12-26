# Notification matrix

Workflow emails name the employee and the step. They do not include a reason, comment, rating or score. The recipient signs in to read those. Each email is recorded in `appraisal_notification_deliveries` before it is sent, so a retry does not send a second copy of the same event.

In-app notifications are addressed to the employee id. An employee with no `app_users` row still receives them. One notification is stored per recipient per event.

| Event | Who is told | In-app | Email |
| --- | --- | --- | --- |
| Workplan submitted | Supervisor | Yes | `EVENT_WORKPLAN_SUBMITTED` |
| Workplan returned | Employee | Yes | `EVENT_WORKPLAN_RETURNED` |
| Self-assessment submitted | Supervisor | Yes | `EVENT_SELF_ASSESSMENT_SUBMITTED` |
| Signature required | Next signer | Yes | `EVENT_SIGNATURE_REQUIRED` |
| Sign-off returned | Supervisor | Yes | `EVENT_SIGNOFF_RETURNED` |
| Returned for correction | The role the correction names | Yes | `EVENT_RETURNED_FOR_CORRECTION` |
| Mid-Year window opens | Supervisor | Yes | `EVENT_MIDYEAR_WINDOW_OPEN` |
| Mid-Year ready for the employee | Employee | Yes | `EVENT_MIDYEAR_READY` |
| Mid-Year submitted | Supervisor | Yes | `EVENT_MIDYEAR_SUBMITTED` |
| Mid-Year completed | Employee | Yes | `EVENT_MIDYEAR_COMPLETED` |
| Mid-Year reopened | Employee | Yes | `EVENT_MIDYEAR_REOPENED` |
| Mid-Year revision completed | Employee | Yes | `EVENT_MIDYEAR_REVISION_COMPLETED` |
| Scheduled Mid-Year and Final reminders | Employee or supervisor, by the outstanding step | Yes | Reminder kinds already in the ledger |
| Appraisal completed | Employee | Yes | No completion email. Sending one was not confirmed (B7-N1) |

A failed send does not reverse the status change. The failure stays on the delivery row, is retried with the existing backoff, and appears on Workflow exceptions once it has failed. A deactivated employee is not emailed. After a supervisor change, the next notification goes to the supervisor now recorded.

Dry runs, the Jamaica calendar date, and per-cycle reminder settings are unchanged.

Live delivery is externally unverified. Nothing in Batch 7 sent a real email.
