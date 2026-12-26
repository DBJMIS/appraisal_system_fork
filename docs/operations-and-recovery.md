# Operations and recovery: audit, transactions, workflow exceptions and e-signatures

## Which store is authoritative for each audit event

Each kind of event has exactly one authoritative audit store. New code records events there and nowhere else.

| Event | Authoritative store | Writer | Atomic with the change? |
| --- | --- | --- | --- |
| Appraisal status change | `appraisal_audit` (`action_type` `status_change`) | `transition_appraisal_status` (0082), called only by `transitionStatus` in `lib/appraisal-workflow.ts` | **Yes** (after 0082): status, stage timestamp, timeline row and audit row in one transaction |
| Workplan approval and request for changes | `appraisal_audit`, with `appraisal_approvals` holding state | `approve`, `request-changes` routes | Partly: a return clears the approvals inside the transition; an approval row is written before the transition and withdrawn if the transition fails |
| Supervisor reassignment | `appraisal_audit` (`supervisor_reassigned`) | `reassign_appraisal_supervisor` (0082) | **Yes**: supervisor change, delegation revocation and audit row together |
| Delegation granted or revoked | `appraisal_audit` (`delegation_granted`, `delegation_revoked`), with `appraisal_delegations` holding state | `delegation` route | No |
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

`appraisal_timeline` duplicates the status rows in `appraisal_audit` and is read only by the HR dashboard activity feed. It is **not** authoritative. 0082 writes it in the same transaction as the audit row, so the two can no longer disagree; moving the feed to `appraisal_audit` and retiring the timeline is deferred (existing rows are kept).

Configuration errors, refused webhooks and provider failures go to the server log, without secrets, values or personal data. They are not audit events.

## Transaction boundaries

**Done in this release.** User administration and its audit row are one statement (0081): either both are saved or neither is, and the last-admin rule holds under a lock. The earlier compensating undo has been removed. **A compensating update is not a transaction**: a crash or failed undo between the two writes leaves an unaudited change, which is exactly what 0081 prevents.

**Done in Batch 4 (needs 0082 live).** Every status change is one call to `transition_appraisal_status`: it locks the row, applies the compare-and-set on the expected status, checks the transition table, and writes the status, its stage timestamp, the timeline row and the audit row together. A return to `DRAFT` clears the workplan approvals in the same transaction. HR supervisor reassignment is likewise one function. If the function is missing, the application answers 503 and changes nothing; it never falls back to a direct update.

**Still not atomic.** These workflows write several rows through separate calls and rely on ordering or compensation:

1. **Workplan approval** (`approve`): the approval row is inserted, the approvals are read back, and the second approval triggers the transition. If the transition fails, the approval just recorded is withdrawn. Simultaneous approvals by both parties are safe: whichever request finishes second moves the appraisal on, and the compare-and-set applies it once.
2. **`submit-self-assessment`**: item result snapshots and the development-profile snapshot are written before the transition. A failed transition leaves those snapshots in place; resubmitting overwrites them with the same values. **Design (not done):** one function per stage submission.
4. **Sign-off submission.** The Adobe call cannot join a database transaction. The design is therefore **claim, act, record, reconcile**:
   - **Claim:** a compare-and-set move to `PENDING_SIGNOFF`, so only one request proceeds.
   - **Act:** create the agreement, tagged with `externalId` equal to the appraisal id, which is new in Batch 3.
   - **Record:** insert the agreement row; the 0079 unique index permits only one open agreement.
   - **Reconcile:** a read-only report finds anything left half-done (below).
   - Batch 4 should also write the FINAL snapshot before creating the agreement, so a snapshot failure stops the submission instead of being logged and ignored.
5. **Agreement completion** (`syncAgreementWithProvider`): the appraisal moves first, then the agreement row is marked `SIGNED`. That order is deliberate: a retry after a partial failure finishes the job, and webhooks and Sync are idempotent.
6. **Withdrawal** (`withdrawCurrentAgreement` with the cancel or dispute transition): the provider is cancelled first, then the local row is updated by compare-and-set, then the appraisal moves. Each step is safe to repeat.

## Workflow exceptions

HR sees the open problems for the current cycle at **Admin, Appraisals, Workflow exceptions** (`/admin/appraisals/exceptions`, `lib/workflow-exceptions.ts`). The report is read-only: it changes nothing, and if any of its database reads fails it shows an error rather than a partial list. The HRMIS supervisor comparison is skipped, and says so, when HRMIS cannot be read.

| Exception | Meaning | Recovery |
| --- | --- | --- |
| `NO_SUPERVISOR` | Open appraisal with no supervisor of record (typically a joiner whose HRMIS record has no supervisor). The workplan cannot be submitted | HR uses **Change supervisor** on the appraisal |
| `SUPERVISOR_DIFFERS_FROM_HRMIS` | HRMIS now names a different supervisor. Nothing changes automatically | HR confirms who supervises the appraisal and, if HRMIS is right, uses **Change supervisor** |
| `INACTIVE_EMPLOYEE_OPEN_APPRAISAL` | The employee is inactive in the employee table but the appraisal is open | HR confirms the departure. The appraisal and its history are kept; cancellation is switched off until HR confirms the policy |
| `NO_TECHNICAL_COMPETENCIES` | The cycle scores the Mid-Year Review but the appraisal has no technical competency, so a scored Mid-Year could never be completed | Before approval: add competencies in Draft. After approval: **Reopen planning** (below) |
| `MIDYEAR_WITHOUT_TECHNICAL` | A scored Mid-Year Review created before Batch 4 has no technical section and can never be completed | Cancel the Mid-Year Review (HR or the supervisor), then **Reopen planning**, add competencies, approve again and start a new Mid-Year Review. The cancelled review is kept |
| `ANNUAL_SCORE_NO_TECHNICAL` | An approved appraisal (from Pending Approval to HR Review) has no technical competency, so no annual score can be calculated and sign-off will be refused | In Progress: **Reopen planning** and add one. Later stages: HR decides (scoring specification, question Q2). Nothing is scored with a guessed rule |
| `AGREEMENT_OPEN_OUTSIDE_SIGNOFF` | An e-signature request is open while the appraisal is not awaiting signatures | Check it in Adobe Sign; cancel it there if obsolete; then **Sync with Adobe Sign** |
| `AGREEMENT_OPEN_TOO_LONG` | Out for signature for more than 14 days | Remind the signers, or cancel and resend |

### Controlled HR actions

Both actions appear on the appraisal page only for HR, never on HR's own appraisal, and only when the server allows them. HR corrections (next section) follow the same rules. Each needs a reason of at least 10 characters, which is stored in the audit trail.

- **Change supervisor** (`POST /api/appraisals/[id]/reassign-supervisor`): the new supervisor must be an existing employee, not the appraisee and not the current supervisor. The request carries the supervisor HR saw on the page; if someone changed it meanwhile, the request is refused with a prompt to refresh. Refused in `PENDING_SIGNOFF`, while an agreement is open, and on completed or cancelled appraisals: cancel the sign-off request first. Active delegations end. Entered results, ratings and signatures are untouched. The new supervisor is notified in-app.
- **Reopen planning** (`POST /api/appraisals/[id]/reopen-planning`): `IN_PROGRESS` only. Returns the appraisal to `DRAFT`, clears both workplan approvals and releases the frozen management track, so the parties amend the plan and approve again. Nothing else is deleted. Refused while a formal Mid-Year Review is active (`MIDYEAR_ACTIVE`): complete or cancel it first. This is the only amendment route after approval until HR defines a mid-year amendment policy.

### HR corrections in HR Review

From Batch 6 (migration 0084), HR can **Record a correction** in the HR Review panel of an appraisal awaiting finalisation:
- The correction carries one of four issue types (Administrative, Assessment, Signature or agreement, Data integrity), a reason, and optionally the finalisation blocker.
- It records who acts next, and holds the appraisal: completion is refused until HR marks it resolved with a note.
- With `HR_RETURN_FOR_CORRECTION_ENABLED` on, an Assessment or Signature correction can also return the appraisal to the supervisor. This is off until HR decision B6-3.
- On return, the FINAL score is superseded and the signed agreement and PDF are kept. The supervisor is told why, and must send the corrected appraisal for signature again.

Full controls: [HR correction workflow](hr-correction-workflow.md).

The exceptions report names **who resolves** each exception: HR; HR and the HRMIS record owner; HR with the system owner (MIS); or the system owner with Adobe Sign access. Where the remedy waits on policy, it says so.

### Joiners

The All Appraisals page shows a banner when the latest completed sync found employees without an appraisal in the open cycle. Before Batch 6 this banner, create-missing, the exceptions report and sync recording all failed, because they looked for cycle statuses that do not exist. **Create missing** lists each person (name, job title, division) and the cycle before anything is created, and reports the outcome by name. **Admin, Appraisals, Create missing** resolves the selected employees with the same logic as cycle generation. The result lists, separately: created; created without a supervisor (also listed as `NO_SUPERVISOR`, to be assigned by HR); already had an appraisal; not eligible (not eligible in HRMIS or missing from the employee table); failed. If HRMIS cannot be read, nothing is created and the request can be repeated. Only resolved employees leave the sync's new-employee list.

### Failure behaviour of workflow actions

| Failure | What the user sees | State afterwards | Recovery |
| --- | --- | --- | --- |
| 0082 not applied (`WORKFLOW_UNAVAILABLE`) | 503 "workflow unavailable" | Unchanged | Apply 0082 |
| Someone else moved the appraisal (`STATUS_MISMATCH`) | 409 with the current status | Unchanged | Refresh the page |
| HRMIS cannot confirm the management track at approval (`TRACK_UNAVAILABLE`) | 503 | The approval just recorded is withdrawn | Approve again later |
| HRMIS names no head of department (`HOD_UNAVAILABLE`) | 422 before anything is sent | Still in Manager Review | HR corrects the HRMIS record |
| Adobe fails to create the agreement | Error | Back in Manager Review, nothing open; that attempt's FINAL superseded (`SIGNOFF_NOT_SENT`) | Resend |
| Score incomplete at sign-off (`SCORE_INCOMPLETE`) | 422 listing what is missing | Still in Manager Review; nothing stored or sent | The supervisor completes the listed items |
| FINAL score could not be stored (`SNAPSHOT_FAILED`) | 500 "nothing was sent" | Back in Manager Review; no agreement; `score_snapshot_not_stored` audited | Retry. If it persists, check that 0083 is applied and read the audit detail |
| Assessment changed while sending (`INPUTS_CHANGED`) | 409 | Back in Manager Review; that attempt's FINAL superseded | Review and send again |
| Agreement sent with a different or missing score link (`SCORE_SNAPSHOT_MISMATCH`) | 409 at HR completion; listed in the HR Review panel | Unchanged (HR Review) | The agreement has no snapshot link, or the link is not the current FINAL. The agreement is signed, so it cannot be cancelled. HR records a **Signature or agreement** correction, which holds the appraisal. With HR decision B6-3 applied, HR returns it to the supervisor, who sends it for signature again. Never edit the link by hand |
| Signer chain not satisfied (`SIGNER_CHAIN_INVALID`) | 409 at HR completion; listed in the HR Review panel | Unchanged | Check the signers in Adobe Sign. If the wrong people signed, proceed as for `SCORE_SNAPSHOT_MISMATCH` |
| An HR correction is open (`CORRECTION_OPEN`) | 409 at HR completion | Unchanged | Resolve the correction with a note (after the supervisor's re-signed version is back, if it was returned), then complete |
| 0084 not applied (`CORRECTIONS_UNAVAILABLE`) | 503 when recording or resolving a correction | Unchanged; completion works as before | Apply 0084 |
| Return switched off (`RETURN_DISABLED`) | 403 | Unchanged; nothing recorded | Record the correction without returning it, and agree the next step with HR management (B6-3) |
| Adobe unreachable during cancel | 502 | Unchanged | Retry (see e-signature scenario 3) |
| Notification fails | Success | Transition kept | None; the failure is logged |

## E-signature recovery

### Read-only reconciliation report

`GET /api/admin/signoff-reconciliation` (HR or admin) lists every appraisal whose sign-off state needs attention, with the recommended action. It reads the database only: it never calls Adobe, never changes a row, and fails closed if the server is not configured. Pre-flight checks D1, D8 and D9 give the same picture in aggregate.

**Limitation.** Because the report reads only the appraisal database, it can identify a **suspected** unrecorded Adobe agreement (from a claim without an agreement row, or from an audit entry recording a provider id that could not be stored or withdrawn), but it cannot confirm that the agreement exists, or is still open, in Adobe Sign. Confirming it needs an authorised lookup in Adobe Sign by HR or the Adobe administrator. Its findings are leads, not facts, and local test results say nothing about the live Adobe account.

| Issue | Meaning | Recommended action |
| --- | --- | --- |
| `claim_without_agreement` | Appraisal in `PENDING_SIGNOFF` for more than 30 minutes with no agreement newer than the claim. An agreement may exist in Adobe without being recorded; the report cannot tell | **Cancel sign-off** returns it to Manager Review. Before resubmitting, HR searches Adobe Sign for an agreement whose external id is the appraisal id and cancels any that is found |
| `closed_agreement_still_pending` | The latest agreement is cancelled, declined or expired, but the appraisal is still in sign-off | Cancel sign-off |
| `completed_not_advanced` | The latest agreement is `SIGNED` but the appraisal did not move on | **Sync with Adobe Sign**. Never cancel |
| `open_agreement_outside_signoff` | An agreement is out for signature while the appraisal is elsewhere | HR checks it in Adobe Sign, cancels it there if it must not be signed, then syncs |
| `multiple_open_agreements` | More than one open agreement (cannot occur once 0079 is applied) | Keep the newest, cancel the others in Adobe Sign, then sync |
| `unrecorded_provider_agreement` | **Suspected**: the audit trail (last 180 days) records a provider agreement id that the system could neither store nor withdraw. Its current state in Adobe is unknown to the report | HR looks it up in Adobe Sign and cancels it if it is still open |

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

### Score snapshot recovery

The rules are in [Scoring specification](scoring-specification.md), section 8. FINAL snapshots are never deleted or edited. Recovery always means a new revision, never a repair of an old one.

- **The score shown is wrong.** The supervisor's inputs are wrong: cancel the sign-off (or the employee disputes). The database supersedes the current FINAL in the same transaction (`SIGNOFF_WITHDRAWN`). Correct the inputs and send again, which writes the next revision.
- **Scenarios 1 and 2 above (a crash during sending).** A FINAL revision may be current with no agreement. *Cancel sign-off* returns the appraisal, and the database supersedes that revision. Adobe events for an agreement that was never recorded answer `unknown_agreement` and can never complete the appraisal.
- **A completed appraisal.** Its score is the current FINAL and is never recalculated, whatever later configuration changes. `COMPLETE` has no onward transition, and no tool edits a stored score. Correcting a completed appraisal needs an HR policy decision and a new, reviewed procedure. If such a procedure ever moves the appraisal back, the database supersedes the FINAL (`APPRAISAL_REOPENED`) and keeps it.
- **Pre-flight D14** lists appraisals back before sign-off that still have a current FINAL (from before 0083). These rows are history; the next sign-off attempt supersedes them. Do not delete them.
- **Management track backfill.** `GET /api/admin/management-track-backfill?cycleId=…[&includeHrmis=true]` (HR only) is a preview. It writes nothing and proposes a track only where the evidence agrees or the record was signed. The procedure is in the scoring specification.

### Webhook authentication and live verification

How webhooks are authenticated (client id allowlist, optional URL token, server-side re-read of every agreement) is described in [Production configuration](production-configuration.md#adobe-sign-webhook). **Not verified against the live Adobe account (E):** before go-live, the Adobe administrator and IT should confirm:

- which URL is registered (`/api/webhooks/adobe-sign` or `-v2`). Retire the other afterwards;
- that the registering application's client id is listed in `ADOBE_SIGN_WEBHOOK_CLIENT_IDS`;
- whether the URL token is in use and matches the setting;
- that the five events are subscribed;
- an end-to-end test in a non-production Adobe account: send, sign, decline and cancel one agreement each. Check that the appraisal state, the agreement row and the audit trail match, and that the server log shows no refused client ids.
