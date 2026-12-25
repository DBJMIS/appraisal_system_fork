# Operations and recovery: audit, transactions and e-signatures

## Which store is authoritative for each audit event

Each kind of event has exactly one authoritative audit store. New code records events there and nowhere else.

| Event | Authoritative store | Writer | Atomic with the change? |
| --- | --- | --- | --- |
| Appraisal status change | `appraisal_audit` (`action_type` `status_change`) | `transitionStatus` in `lib/appraisal-workflow.ts` | No: the status update and audit insert are separate calls (Batch 4) |
| Workplan approval and request for changes | `appraisal_audit`, with `appraisal_approvals` holding state | `approve`, `request-changes` routes | No |
| E-signature lifecycle (sent, completed, declined, cancelled, withdrawn, unrecorded) | `appraisal_audit` (`action_type` `esignature`), with `appraisal_agreements` holding state | `recordAgreementAudit` in `lib/signoff-agreements.ts` | No; the provider call cannot share a transaction |
| Official score recorded | `appraisal_audit` (`score_snapshot_recorded`), with `appraisal_score_snapshots` holding the value | `lib/appraisal-score-snapshot.ts` | No |
| Mid-year actions | `appraisal_audit` | `recordMidyearAudit` | No |
| Mid-year review reopened | `midyear_review_revisions` | `reopen_midyear_review()` (0075) | **Yes** |
| HR recommendation | `appraisal_audit` | `hr-recommendations` route | No |
| Reminder retry | `appraisal_audit`, with delivery state in `appraisal_notification_deliveries` | `lib/reminder-operations.ts` | No |
| User created, role changed, activated or deactivated | `audit_log` | `admin_create_app_user` / `admin_update_app_user` (0081) | **Yes** |
| 360 feedback administration | `feedback_audit_log` | `lib/feedback-audit.ts`, trigger from 0049 | No |
| AI suggestion generated | `ai_audit_log` | `generate-suggestions` route | No |
| Employee sync run | `employee_sync_log` | `/api/sync/employees` | n/a |

`appraisal_timeline` duplicates the status rows in `appraisal_audit` and is read only by the HR dashboard activity feed. It is **not** authoritative. Batch 4 moves the feed to `appraisal_audit` and stops writing the timeline; existing rows are kept.

Configuration errors, refused webhooks and provider failures go to the server log, without secrets, values or personal data. They are not audit events.

## Transaction boundaries

**Done in this release.** User administration and its audit row are one statement (0081): either both are saved or neither is, and the last-admin rule holds under a lock. The earlier compensating undo has been removed. **A compensating update is not a transaction**: a crash or failed undo between the two writes leaves an unaudited change, which is exactly what 0081 prevents.

**Not yet atomic (designed for Batch 4).** These workflows still write several rows through separate calls and rely on ordering or compensation:

1. **`transitionStatus`**: a compare-and-set status update, then a timeline insert, then an audit insert. A failure after the update leaves the status changed with no audit row.
   - **Design:** a `transition_appraisal_status(p_appraisal_id, p_expected_from, p_to, p_actor, p_note, p_extra jsonb)` SQL function, service role only like 0081. It performs the compare-and-set and the audit insert in one transaction, plus any stage columns (`submitted_at`, `hr_closed_at`). The application calls it through RPC and treats "no row updated" as a conflict.
2. **Workplan approval** (`approve`, `request-changes`): approval rows and the transition. **Design:** fold them into the same function, or a sibling `record_workplan_approval` function.
3. **`submit-self-assessment`**: item result snapshots, the development-profile snapshot and the transition. **Design:** one function per stage submission.
4. **Sign-off submission.** The Adobe call cannot join a database transaction. The design is therefore **claim, act, record, reconcile**:
   - **Claim:** a compare-and-set move to `PENDING_SIGNOFF`, so only one request proceeds.
   - **Act:** create the agreement, tagged with `externalId` equal to the appraisal id, which is new in Batch 3.
   - **Record:** insert the agreement row; the 0079 unique index permits only one open agreement.
   - **Reconcile:** a read-only report finds anything left half-done (below).
   - Batch 4 should also write the FINAL snapshot before creating the agreement, so a snapshot failure stops the submission instead of being logged and ignored.
5. **Agreement completion** (`syncAgreementWithProvider`): the appraisal moves first, then the agreement row is marked `SIGNED`. That order is deliberate: a retry after a partial failure finishes the job, and webhooks and Sync are idempotent.
6. **Withdrawal** (`withdrawCurrentAgreement` with the cancel or dispute transition): the provider is cancelled first, then the local row is updated by compare-and-set, then the appraisal moves. Each step is safe to repeat.

## E-signature recovery

### Read-only reconciliation report

`GET /api/admin/signoff-reconciliation` (HR or admin) lists every appraisal whose sign-off state needs attention, with the recommended action. It reads the database only: it never calls Adobe, never changes a row, and fails closed if the server is not configured. Pre-flight checks D1, D8 and D9 give the same picture in aggregate.

| Issue | Meaning | Recommended action |
| --- | --- | --- |
| `claim_without_agreement` | Appraisal in `PENDING_SIGNOFF` for more than 30 minutes with no agreement newer than the claim | **Cancel sign-off** returns it to Manager Review. Before resubmitting, HR searches Adobe Sign for an agreement whose external id is the appraisal id and cancels it |
| `closed_agreement_still_pending` | The latest agreement is cancelled, declined or expired, but the appraisal is still in sign-off | Cancel sign-off |
| `completed_not_advanced` | The latest agreement is `SIGNED` but the appraisal did not move on | **Sync with Adobe Sign**. Never cancel |
| `open_agreement_outside_signoff` | An agreement is out for signature while the appraisal is elsewhere | HR checks it in Adobe Sign, cancels it there if it must not be signed, then syncs |
| `multiple_open_agreements` | More than one open agreement (cannot occur once 0079 is applied) | Keep the newest, cancel the others in Adobe Sign, then sync |
| `unrecorded_provider_agreement` | Adobe created an agreement that the system could neither record nor withdraw (from the audit trail, last 180 days) | HR cancels it in Adobe Sign |

### Failure scenarios

1. **Crash after the claim, before Adobe is called.** The appraisal stays in `PENDING_SIGNOFF` with no agreement. After 30 minutes the report shows `claim_without_agreement`. *Cancel sign-off* recognises the case: the appraisal is in sign-off, no agreement is open and nothing is signed, so it returns the appraisal to Manager Review without calling Adobe.
2. **Adobe created the agreement, but the local row was not written.**
   - **If the insert failed,** the route withdraws the agreement in Adobe, releases the claim and audits whether the withdrawal worked. If it did not, the report shows `unrecorded_provider_agreement`.
   - **If the process died between Adobe's reply and the insert,** nothing was audited. The report shows `claim_without_agreement`, and HR must find the agreement in Adobe Sign by its external id (the appraisal id) and cancel it before resubmitting. Agreements created before Batch 3 carry no external id; search them by name.
3. **Cancel fails at Adobe.** The application re-reads the agreement from Adobe:
   - if it was fully signed meanwhile, the cancel is refused (409) and nothing changes;
   - if it is still open, the response is 502 and nothing changes;
   - if Adobe shows it already withdrawn, the local cancel proceeds.
   - If Adobe accepted the cancel but the local update failed (500), repeating *Cancel sign-off* is safe: the second Adobe cancel fails, the re-read shows "withdrawn", and the local update completes.
4. **Cancel races the completion webhook.**
   - If the last signature lands first, Adobe refuses the cancel, the application answers 409, and the webhook or *Sync* moves the appraisal to HR Review.
   - If the cancel lands first, the agreement can no longer be signed, and the local compare-and-set marks it cancelled exactly once.
   - **A completed agreement is never cancelled:** only `OUT_FOR_SIGNATURE` rows are withdrawn, and a signed agreement is completed, not withdrawn.
5. **`PENDING_SIGNOFF` with no agreement at all** (for example, data from before Batch 2). This is handled as scenario 1. Pre-flight D8 counts these cases.

### Webhook authentication and live verification

How webhooks are authenticated (client id allowlist, optional URL token, server-side re-read of every agreement) is described in [Production configuration](production-configuration.md#adobe-sign-webhook). **Not verified against the live Adobe account (E):** before go-live, the Adobe administrator and IT should confirm:

- which URL is registered (`/api/webhooks/adobe-sign` or `-v2`). Retire the other afterwards;
- that the registering application's client id is listed in `ADOBE_SIGN_WEBHOOK_CLIENT_IDS`;
- whether the URL token is in use and matches the setting;
- that the five events are subscribed;
- an end-to-end test in a non-production Adobe account: send, sign, decline and cancel one agreement each. Check that the appraisal state, the agreement row and the audit trail match, and that the server log shows no refused client ids.
