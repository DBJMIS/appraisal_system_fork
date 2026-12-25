# Appraisal workflow control matrix

Authoritative specification for the appraisal workflow (Batch 4). Code, tests and the user interface follow this
document; when they disagree, this document wins and the code is the defect.

Markers used below:

- **(P)** — the rule is a conservative default pending an HR policy decision. The decision needed is listed in
  [Policy decisions](#policy-decisions-needed).
- **(L)** — legacy: kept only so historical records stay readable and finishable. Nothing new enters this path.
- **(F)** — behind a feature switch that is off by default.

## 1. Actors

| Actor | How the system recognises them | Notes |
|---|---|---|
| Employee | `appraisals.employee_id` equals the signed-in user's employee id | The appraisee |
| Primary supervisor | `appraisals.manager_employee_id` equals the signed-in user's employee id | The supervisor of record. Live HRMIS changes do **not** move this; HR reassigns it (section 9) |
| Delegated supervisor (F) | An active row in `appraisal_delegations` for the appraisal: not revoked, not expired | Off until `NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED=true` |
| Head of department (HOD) | HRMIS department head of the **appraisee** equals the signed-in user's employee id | Read-only in the portal; signs in Adobe Sign when routed as final approver |
| Division GM | `gm` role and the same non-null division as the appraisal | Read-only. The role can no longer be assigned; kept for existing accounts |
| HR administrator | `hr` role | Business administration. Never acts on their own appraisal |
| System administrator | `admin` role **without** `hr` | Technical administration only: user accounts and configuration. **No appraisal content access** |
| Hierarchical oversight | Within four levels above the appraisee in the HRMIS reporting line | Read-only, content only |
| Integration actor | `system:e-signature` (Adobe Sign webhook or reconciliation) | Can only move `PENDING_SIGNOFF` forward or back, never anything else |

Identifiers are compared after normalisation (braces removed, lower case). An actor whose own employee id is empty
matches nothing (fail closed). Divisions are compared only when **both** sides are non-null.

A user can hold several relationships at once (for example HR and the appraisee). Every rule below applies to the
relationship that grants the action; where a rule says "not on their own appraisal" the self relationship wins and
the action is refused.

## 2. Status vocabulary

| Status | Purpose | Enters from | Leaves to |
|---|---|---|---|
| `DRAFT` | Employee and supervisor build the workplan and competency structure | creation; `PENDING_APPROVAL` (returned); `IN_PROGRESS` (HR reopens planning) | `PENDING_APPROVAL`; `CANCELLED` (F) |
| `PENDING_APPROVAL` | Both parties approve the same workplan | `DRAFT` | `IN_PROGRESS` (both approved); `DRAFT` (returned); `CANCELLED` (F) |
| `IN_PROGRESS` | Year in progress: check-ins and the formal Mid-Year Review | `PENDING_APPROVAL` | `SELF_ASSESSMENT`; `DRAFT` (HR reopens planning); `CANCELLED` (F) |
| `SELF_ASSESSMENT` | Employee records actual results, self-ratings and evidence | `IN_PROGRESS`; `MANAGER_REVIEW` (recalled) | `MANAGER_REVIEW`; `CANCELLED` (F) |
| `SUBMITTED` (L) | Old name for a submitted self-assessment | — | `MANAGER_REVIEW` |
| `MANAGER_REVIEW` | Supervisor verifies every result and rates every competency | `SELF_ASSESSMENT`; `PENDING_SIGNOFF` (returned) | `PENDING_SIGNOFF`; `SELF_ASSESSMENT` (recall); `CANCELLED` (F) |
| `PENDING_SIGNOFF` | Agreement out for electronic signature | `MANAGER_REVIEW` | `HR_REVIEW` (all signatures confirmed); `MANAGER_REVIEW` (dispute, cancel, decline, expiry) |
| `HOD_REVIEW` (L) | Old portal sign-off by the head of department | — (nothing enters it) | `HR_REVIEW` |
| `HR_REVIEW` | HR records recommendations and finalises | `PENDING_SIGNOFF`; `HOD_REVIEW` (L) | `COMPLETE` |
| `COMPLETE` | Closed. Read-only | `HR_REVIEW` | — |
| `CANCELLED` (F)(P) | Withdrawn by HR (for example a leaver) | any status up to `MANAGER_REVIEW` | — |

**HOD_REVIEW decision.** The stage is obsolete: Adobe Sign already collects the head of department's signature as the
final approver. No route moves an appraisal into `HOD_REVIEW`; the legacy portal sign-off is kept only to finish a
record that is already there. No new HOD stage is introduced.

**CANCELLED decision.** The database constraint already allows the value. The HR cancellation route exists but is off
(`APPRAISAL_CANCELLATION_ENABLED`), because the business has not confirmed when an appraisal may be cancelled.
Nothing cancels an appraisal automatically, and cancelling never deletes data.

## 3. Transition rules

Every status change goes through one database function, `transition_appraisal_status` (migration 0082), called only
by `transitionStatus()` in `lib/appraisal-workflow.ts`. The function:

1. locks the appraisal row;
2. refuses the change unless the current status equals the status the caller validated against
   (compare-and-set: a stale page or a repeated click gets a conflict, never a second transition);
3. refuses any pair not in the table below (the same table as `VALID_TRANSITIONS`; a test keeps them equal);
4. updates the status and its timestamp, and inserts the timeline and audit rows **in the same transaction**.

It is granted to `service_role` only, never to `anon` or `authenticated`, and performs no authorisation of its own:
the API route decides who may act, the function decides whether the move is legal and records it.

| From | To | Who | Validation before the move | Notifications | Audit summary |
|---|---|---|---|---|---|
| `DRAFT` | `PENDING_APPROVAL` | Employee, primary supervisor, delegate (F) | Completion report passes (structure, weights 100% per section, objectives complete); a supervisor is assigned; a scored Mid-Year cycle needs at least one technical competency | The other party (email + in-app) | Submitted for approval |
| `PENDING_APPROVAL` | `IN_PROGRESS` | System, after the second approval | Both approvals exist and carry the fingerprint of the current workplan; management track resolved and frozen | Employee and supervisor (in-app) | Both parties approved workplan |
| `PENDING_APPROVAL` | `DRAFT` | Employee, primary supervisor, delegate (F) | Reason optional. All approvals are cleared | The other party (in-app) | Returned for revision |
| `IN_PROGRESS` | `SELF_ASSESSMENT` | Employee | Mid-Year prerequisite when the cycle has Mid-Year enabled | Supervisor (in-app) | Self-assessment started |
| `IN_PROGRESS` | `DRAFT` | HR, not on own appraisal | Reason required; no active formal Mid-Year Review. Approvals cleared; nothing else changes | Employee and supervisor (in-app) | Planning reopened by HR |
| `SELF_ASSESSMENT` | `MANAGER_REVIEW` | Employee | Completion report for the employee stage passes | Supervisor (email + in-app) | Self-assessment submitted |
| `MANAGER_REVIEW` | `SELF_ASSESSMENT` | Employee (recall) | No supervisor work recorded yet (section 7) | Supervisor (in-app) | Submission recalled |
| `MANAGER_REVIEW` | `PENDING_SIGNOFF` | Primary supervisor, HR | Completion report for the supervisor stage passes, including an explicit supervisor result for every objective; no open agreement; signer routing resolved | Employee (in-app); Adobe Sign emails signers | Submitted for e-signature |
| `PENDING_SIGNOFF` | `MANAGER_REVIEW` | Employee (dispute), primary supervisor or HR (cancel), integration (declined, expired, cancelled in Adobe Sign) | Current agreement withdrawn first; provider confirms it is no longer signable | Supervisor (in-app) | Dispute / cancelled / declined / expired |
| `PENDING_SIGNOFF` | `HR_REVIEW` | Integration | Current agreement, provider state `SIGNED`, every participant completed, first signer is the employee | All signers (in-app) | All required signatures completed |
| `HOD_REVIEW` (L) | `HR_REVIEW` | HOD of the appraisee (legacy portal sign-off) | Appraisal is in `HOD_REVIEW` | — | HOD signed off |
| `HR_REVIEW` | `COMPLETE` | HR, not on own appraisal | Current agreement `SIGNED` (or, for a legacy record, the HOD portal sign-off); no open HR correction (0084 trigger) | Employee and supervisor (in-app) | Appraisal closed (with HR's optional note) |
| `HR_REVIEW` | `MANAGER_REVIEW` (F)(P) | HR, not on own appraisal, through `open_appraisal_correction` only (0084) | `HR_RETURN_FOR_CORRECTION_ENABLED` on; issue type Assessment or Signature; reason required; no other open correction. The FINAL is superseded (`APPRAISAL_REOPENED`); the signed agreement is kept and can no longer complete the appraisal | Employee and supervisor (in-app) | Returned by HR for correction |
| `SUBMITTED` (L) | `MANAGER_REVIEW` | — | — | — | — |
| any up to `MANAGER_REVIEW` | `CANCELLED` (F)(P) | HR, not on own appraisal | Reason required; no open agreement | Employee and supervisor (in-app) | Appraisal cancelled |

Refusals return a specific message and code: `NOT_FOUND` (404), `FORBIDDEN` (403), `INVALID_STAGE` (409, the action is
not allowed in the current status), `STATUS_MISMATCH` / `CONFLICT` (409, someone else moved the appraisal; refresh),
`INVALID_TRANSITION` (409), `VALIDATION_FAILED` (422, with the list of blockers), `WORKFLOW_UNAVAILABLE` (503, the
database function is missing: migration 0082 not applied).

## 4. Action and authorisation matrix

One server-side model (`lib/appraisal-access.ts`) decides every appraisal action from two inputs: the actor's
relationship to the appraisal and the appraisal's status. Read access never implies write access. The page uses the
same model to decide which buttons to show, so the browser and the API agree; the API check is the control.

Legend: ✓ allowed · — refused · R read-only.

### 4.1 Reading

| Action | Employee | Supervisor | Delegate (F) | HOD | GM (same division) | HR | Oversight | System admin |
|---|---|---|---|---|---|---|---|---|
| View appraisal content (workplan, competencies, summary, completion, check-ins, evidence, score snapshots) | ✓ | ✓ | ✓ | R | R | ✓ | R | — |
| View audit trail | ✓ | ✓ | ✓ | — | — | ✓ | — | — |
| View sign-off status, download signed or draft PDF | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | — |
| Refresh sign-off status from Adobe Sign | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | — |

### 4.2 Changing content (field and stage locks)

A change is accepted only when the actor owns the field **and** the appraisal is in the field's editing status. The
server compares the submitted value with the stored value, so an unchanged field in a full-form save is ignored, and a
changed field the actor does not own is refused with a message that names the field. Disabled controls in the browser
are a convenience, not the control.

| Field group | Owner | Editable only in | Route(s) |
|---|---|---|---|
| Workplan structure: objectives, links to corporate/divisional objectives, tasks, outputs, performance standard, KPI type, target, deadline, weight; adding or deleting objectives | Employee, supervisor, delegate (F) | `DRAFT` | `POST /workplan`, Excel import |
| Technical competency structure: add, rename, required level, weight, delete | Employee, supervisor, delegate (F) | `DRAFT` | `/technical-competencies` |
| Core, productivity, leadership factor weights | Employee, supervisor, delegate (F) | `DRAFT` | `/factor-ratings` |
| Employee actual results (actual %, actual value, completion date) | Employee | `SELF_ASSESSMENT` | `POST /workplan` |
| Self-ratings and self-comments (all competency sections) | Employee | `SELF_ASSESSMENT` | `/factor-ratings`, `/technical-competencies` |
| Evidence (add, delete own) and key achievements | Employee | `SELF_ASSESSMENT` | `/evidence`, `/summary/append-achievement` |
| Supervisor results per objective | Supervisor, delegate (F) | `MANAGER_REVIEW` | `PATCH /workplan-items/[id]/manager` |
| Supervisor ratings and comments (all competency sections) | Supervisor, delegate (F) | `MANAGER_REVIEW` | `/factor-ratings`, `/technical-competencies` |
| Supervisor's sign-off comments | Supervisor, HR | `MANAGER_REVIEW` (sent with the sign-off request) | `/signoff/submit` |
| HR recommendations | Supervisor (`MANAGER_REVIEW`); HR (`MANAGER_REVIEW`, `HR_REVIEW`); delegate — (P) | as listed | `/hr-recommendations` |
| Mid-Year Review inputs | As in `lib/midyear-lifecycle.ts`: employee portion by the employee, supervisor portion by the supervisor or delegate (F) | `IN_PROGRESS`, formal review open | `/checkins/...` |
| Informal check-in responses | Employee (employee fields), supervisor or delegate (F) (supervisor fields) | `IN_PROGRESS` | `/checkins/...` |
| Sign-off records | Integration actor only | `PENDING_SIGNOFF` | Adobe Sign webhook, reconciliation |
| Anything | Nobody | `COMPLETE`, `CANCELLED` | — |

HR no longer edits employee or supervisor content (it could previously overwrite self and supervisor ratings on
technical competencies and save informal check-in answers). HR corrects data through the controlled actions in
section 4.4, which are reasoned and audited.

**Amendment after approval.** Policy has not defined a mid-year workplan amendment. The only controlled route is HR
reopening planning (`IN_PROGRESS` → `DRAFT`), which requires both parties to approve again. Results, ratings and
evidence already entered are kept.

### 4.3 Workflow actions

| Action | Employee | Supervisor | Delegate (F) | HOD | HR | Others | Status |
|---|---|---|---|---|---|---|---|
| Submit workplan for approval | ✓ | ✓ | ✓ | — | — | — | `DRAFT` |
| Approve workplan as employee | ✓ | — | — | — | — | — | `PENDING_APPROVAL` |
| Approve workplan as supervisor | — | ✓ | — (P) | — | — | — | `PENDING_APPROVAL` |
| Return workplan for changes | ✓ | ✓ | ✓ | — | — | — | `PENDING_APPROVAL` |
| Start self-assessment | ✓ | — | — | — | — | — | `IN_PROGRESS` |
| Submit self-assessment | ✓ | — | — | — | — | — | `SELF_ASSESSMENT` |
| Recall self-assessment | ✓ | — | — | — | — | — | `MANAGER_REVIEW`, no supervisor work |
| Submit for e-signature | — | ✓ | — (P) | — | ✓ | — | `MANAGER_REVIEW` |
| Cancel e-signature request | — | ✓ | — (P) | — | ✓ | — | `PENDING_SIGNOFF` |
| Resend signature email | current signer only | current signer only | — | current signer only | ✓ | — | `PENDING_SIGNOFF` |
| Dispute | ✓ | — | — | — | — | — | `PENDING_SIGNOFF` |
| Finalise (mark complete) | — | — | — | — | ✓ not own | — | `HR_REVIEW`, no open correction |
| Record or resolve an HR correction | — | — | — | — | ✓ not own | — | `HR_REVIEW` |
| Return to supervisor for correction (F)(P) | — | — | — | — | ✓ not own | — | `HR_REVIEW` |
| Agree to the workplan when submitting it (F)(P) | ✓ | ✓ | — | — | — | — | `DRAFT` (records that party's approval of the submitted revision) |
| Legacy HOD portal sign-off (L) | — | — | — | ✓ | — | — | `HOD_REVIEW` |

### 4.4 Controlled administrative actions

| Action | Who | Conditions | Record |
|---|---|---|---|
| Reassign supervisor | HR, not on own appraisal | Reason required; new supervisor is an existing employee, not the appraisee and not the current supervisor; refused in `PENDING_SIGNOFF` or with an open agreement, and in `COMPLETE`/`CANCELLED`; compare-and-set on the old supervisor | Audit `supervisor_reassigned` with old and new supervisor and reason; active delegations revoked and audited; new supervisor notified in-app |
| Reopen planning | HR, not on own appraisal | `IN_PROGRESS`; reason required; no active formal Mid-Year Review | Transition audit with reason; approvals cleared |
| Cancel appraisal (F)(P) | HR, not on own appraisal | Up to `MANAGER_REVIEW`; reason required; no open agreement | Transition audit with reason |
| Create missing appraisals | HR (and system administrators, as for cycle generation (P), policy 6) | Same eligibility and supervisor resolution as the cycle generator; refused when HRMIS cannot be read | Response lists created, created without a supervisor, already existing, not eligible and failed separately |
| Grant or revoke delegation (F) | Primary supervisor (grant, revoke); HR (revoke) | See section 8 | Audit `delegation_granted` / `delegation_revoked` |

### 4.5 System administrators

A system administrator without the `hr` role manages user accounts and technical configuration. They do not see
appraisal content, audit trails or signed documents, and do not take workflow actions. A person who needs both
gets both roles explicitly. **(P)** whether any system administrator needs routine content access.

## 5. Per-status detail

Each status lists who can act, what is editable, and how to recover if something fails.

### DRAFT
- **Editable:** workplan structure, technical competency structure, factor weights (employee, supervisor, delegate).
- **Read-only:** everything else. No results or ratings are entered yet.
- **Validations on leaving:** the completion report (each objective has task, output, performance standard and a
  weight above zero; objective weights total 100%; core, productivity and — for the management track — leadership
  weights each total 100%; technical competency weights total 100% when any exist); a supervisor is assigned; a cycle
  with a scored Mid-Year Review needs at least one technical competency.
- **Failure and recovery:** a refused submission lists every blocker. An appraisal without a supervisor appears in the
  HR workflow exceptions report and HR assigns one.

### PENDING_APPROVAL
- **Editable:** nothing. The workplan is frozen while approvals are collected.
- **Approval integrity:** each approval stores a fingerprint of the workplan and competency structure. The
  appraisal moves on only when both approvals carry the fingerprint of the current structure. A return clears both
  approvals.
- **Failure and recovery:** a stale approval (fingerprint mismatch, which can only follow a data repair) is refused
  with a request to return the workplan and approve again.

### IN_PROGRESS
- **Editable:** check-ins and the formal Mid-Year Review only. Workplan, competencies and weights are frozen.
- **Management track:** frozen on entry (section 10).
- **Failure and recovery:** the Mid-Year deadlock (section 11) is recovered by HR reopening planning.

### SELF_ASSESSMENT
- **Editable:** employee actual results, self-ratings, self-comments, evidence, key achievements.
- **Validations on leaving:** every objective has an employee actual; every competency in every scored section has a
  self-rating.

### MANAGER_REVIEW
- **Editable:** supervisor results, supervisor ratings and comments, HR recommendations (supervisor or HR).
- **Explicit verification:** every objective needs a supervisor result. Zero is a valid result. "Accept" copies the
  employee's figure into the supervisor result and counts as a decision; leaving the row untouched does not.
- **Validations on leaving:** every objective has a supervisor result; every competency has a supervisor rating.
- **Recall:** see section 7.

### PENDING_SIGNOFF
- **Editable:** nothing. Signatures are collected in Adobe Sign.
- **Failure and recovery:** see section 12.

### HR_REVIEW
- **Editable:** HR recommendations (HR).
- **Validations on leaving:** both workplan approvals on record (or, for a workplan approved through the retired
  `approve_workplan` function, `workplans.status = 'approved'`), and the current agreement signed (or legacy HOD
  sign-off). Saved HR recommendations are shown but not required (P). No HR correction may be open.
- **Corrections (Batch 6):** HR records a correction (issue type, reason, who acts next), which blocks completion until
  resolved with a note. With the switch on, an Assessment or Signature correction returns the appraisal to
  `MANAGER_REVIEW` (see [HR correction workflow](hr-correction-workflow.md)).

### COMPLETE and CANCELLED
- Read-only for everyone. Any write is refused with `INVALID_STAGE`.

## 6. Workplan approval integrity
- The fingerprint is a SHA-256 hash over the objectives (structure fields and weights, sorted by id) and the
  technical competency structure. It is stored on each `appraisal_approvals` row (`workplan_fingerprint`).
- Approval is refused when the fingerprint stored on the other party's approval differs from the current fingerprint.
- **Simultaneous approvals:** each approval is recorded first and the approvals are then read back, so when both
  parties approve at the same moment the second request to finish still moves the appraisal on. The database
  compare-and-set applies that move exactly once; the other request reports success. A duplicate approval by the
  same party is refused by the unique index (409).
- Legacy routes `/workplan/approve` and `/workplan/reject` (database functions that bypassed dual approval) return
  `410 Gone`. The legacy approve/reject branch in the Workplan editor is removed.
- **Agreement at submission (Batch 6, switch `WORKPLAN_SUBMIT_APPROVAL_ENABLED`, HR decision B6-1):** the party
  submitting may tick an explicit agreement in the submit confirmation. This records their approval, with the
  fingerprint of the plan being submitted, in the same request; the other party must still approve. Submitting without
  the tick approves nothing. Drafting is never approval, and a return clears both approvals as before.

## 7. Self-assessment recall policy
The employee may recall a submitted self-assessment only while the supervisor has not started: no supervisor result
on any objective, no supervisor rating or comment on any competency, no saved HR recommendations, no sign-off
comments. Once any of these exists, recall is refused (`RECALL_BLOCKED`) with a message to ask the supervisor.
Recall never deletes anything. There is no supervisor-initiated return of a self-assessment (P).

## 8. Delegation (F)
- **Grant:** the primary supervisor names an existing employee who is neither the appraisee nor themselves, with an
  optional expiry date in the future. One active delegation per appraisal.
- **Powers:** view, enter supervisor results, ratings and comments, Mid-Year supervisor portion, submit and return
  the workplan. **Not** granted (P): approving the workplan as supervisor, submitting or cancelling the e-signature
  request, saving HR recommendations, delegating further.
- **Signing authority:** delegation never makes the delegate a signer. Adobe Sign signers are always the employee,
  the supervisor of record and the head of department, resolved at submission (section 12).
- **Revocation and expiry:** revoking records `revoked_at`/`revoked_by`; the row is kept. An expired or revoked
  delegation grants nothing, including read access. Reassigning the supervisor revokes active delegations.
- **History:** work done by a delegate stays attributed to them in the audit trail.
- **Lists:** delegated appraisals are listed with the delegate's team, not as their own appraisals.

## 9. Supervisors, joiners and leavers
- **Supervisor of record:** `appraisals.manager_employee_id`. Live HRMIS changes never change it; the workflow
  exceptions report shows where HRMIS now disagrees, and HR reassigns. The supervisor named in HRMIS but not on the
  appraisal can still view it through hierarchical oversight.
- **Joiners:** HR "Create missing appraisals" uses the cycle generator's resolution (`resolveAppraisalTargets`):
  eligible in HRMIS, present in `employees`, supervisor and division resolved from HRMIS. Duplicates are skipped and
  reported. Nothing is created when HRMIS cannot be read.
- **Joiners without a supervisor in HRMIS** are created in `DRAFT`, as cycle generation does, but never silently: the
  response lists them separately ("created without a supervisor"), they appear in the workflow exceptions report, and
  the workplan cannot be submitted until HR assigns a supervisor (completion blocker "no supervisor is assigned").
  Only employees the request resolved are removed from the sync's new-employee list. Who should supervise the most
  senior roles is policy decision 7.
- **Leavers:** nothing is cancelled or deleted automatically. Inactive employees with an open appraisal appear in the
  exceptions report. Cancellation is prepared but off (section 2).

## 10. Management track
- Determined for the **appraisee**, never the viewer, and never from a request parameter.
- Before approval it is resolved live from HRMIS (direct reports). On entering `IN_PROGRESS` it is frozen in
  `appraisals.management_track`, and every later stage, the Mid-Year Review, the summary, completion, the PDF and the
  score snapshot read the frozen value. An organisational change after approval does not change the structure.
- Appraisals approved before migration 0082 have no frozen value and are still resolved live. Freezing them needs a
  one-off backfill after deployment, reviewed by HR (deployment requirement; Batch 5 dependency).

## 11. Mid-Year Review and missing technical competencies
- Formal and scored Mid-Year Reviews, immutable revisions and reopening are unchanged.
- A scored Mid-Year Review needs at least one technical competency. Without an exemption policy (P) the system:
  1. refuses to submit a workplan without technical competencies for approval in a cycle with scored Mid-Year;
  2. refuses to start a scored Mid-Year Review on an appraisal with none, with a message naming the recovery;
  3. lists affected appraisals in the workflow exceptions report;
  4. recovers through HR reopening planning, adding competencies, and both parties approving again.
- Weights are not redistributed.
- Stale revisions: only the current formal review (the most recent, by revision) gates self-assessment and feeds the
  final review; superseded or cancelled revisions neither block nor advance it.

## 12. Electronic signature, disputes and finalisation
- **Signer routing** (`lib/signoff-routing.ts`, used by submit, status and resend): employee, then supervisor of
  record, then the HRMIS head of department as final approver. When the supervisor is the head of department, the
  supervisor is the final approver and signs once. Application roles (`gm`, `admin`) no longer change the routing.
  No head of department in HRMIS → the request is refused with a message to contact HR.
- **Dispute, cancel, decline, expiry:** the current agreement is withdrawn in Adobe Sign first; only then does the
  appraisal return to `MANAGER_REVIEW`. A superseded agreement can never move the appraisal. A new request can be sent
  once the supervisor has made any changes.
- **Interruption:** sign-off submission claims the appraisal first, and returns it to `MANAGER_REVIEW` if the
  agreement cannot be created or recorded (see `docs/operations-and-recovery.md`).
- **Finalisation:** HR cannot complete without both workplan approvals on record (`APPROVALS_MISSING`) and the signed
  current agreement (`SIGNATURES_INCOMPLETE`; for a legacy record, the HOD portal sign-off), and never on their own
  appraisal. The signer chain stored on the agreement (`signer_chain`) is recorded but not yet re-checked at
  finalisation (Batch 5).
- **FINAL score snapshots** are never deleted or superseded. A dispute after a FINAL snapshot leaves it in place; the
  next submission's FINAL snapshot is refused by the snapshot service. Reconciling this is a Batch 5 dependency.

## 13. Notifications
In-app notifications are sent for every transition in section 3 that names a recipient. Email is sent only where it
was already sent (workplan submission, self-assessment submission, sign-off events). Notification failure never blocks
or reverses a transition.

## 14. Audit
Every status change, approval, recall, dispute, cancellation, reassignment, delegation change, reopening and HR
recommendation save writes an `appraisal_audit` row. Status changes write it in the same transaction as the change.

## 15. End-to-end scenarios

Each scenario runs the real route handlers, the access model and the transition logic against one in-memory database
with the behaviour of migration 0082. Adobe Sign, HRMIS (Dataverse), email and in-app notifications are mocked; every
person is synthetic. Files: `tests/e2e/workflow-annual.test.ts` (scenarios 1-6 and 9-20) and
`tests/e2e/workflow-midyear.test.ts` (7 and 8).

| # | Scenario | What is proven | Matrix sections |
|---|---|---|---|
| 1 | Planning | Readiness and submission validation give the same blockers; weights must total 100%; submitting is not approving; the plan is frozen while pending | 3, 4.2, 5 (DRAFT, PENDING_APPROVAL) |
| 2 | Return and revised approval | A return clears both approvals and the frozen track; the revised plan needs both approvals; a stale approval is refused | 6 |
| 3 | Self-assessment | Mid-Year prerequisite; only the employee enters actuals and self-ratings; invalid ratings refused (422); supervisor fields untouched | 4.2, 5 (SELF_ASSESSMENT) |
| 4 | Recall | Allowed before supervisor work, refused after it (`RECALL_BLOCKED`); nothing deleted | 7 |
| 5 | Explicit KPI verification | Every objective needs a supervisor result; zero is valid; employee figures stay separate | 5 (MANAGER_REVIEW) |
| 6 | Missing supervisor results | Sign-off refused with the unverified-objective blocker | 3 |
| 7 | Mid-Year lifecycle | Initiation rights, completion, HR reopen (revision 2, revision 1 kept), self-assessment blocked until re-completion | 11 |
| 8 | Missing technical competencies | Scored Mid-Year refused with nothing written; exception listed; recovery by reopening planning; an active broken review must be cancelled first | 11 |
| 9 | Delegation | Off: 410 and no access. On: delegate works within powers, cannot approve, sign, send or finalise; expiry and revocation end access | 8 |
| 10 | Department head | Reads their own department's appraisals, cannot edit or complete; another department's HOD and an HRMIS outage get no access | 4.1 |
| 11 | Oversight | Read-only; every write refused (403) | 4.1 |
| 12 | Supervisor reassignment | HR only, reason, compare-and-set, refused with an open agreement, delegations revoked, audit | 4.4, 9 |
| 13 | Joiners | Generator resolution, managerless reported, no duplicates, HRMIS failure creates nothing, non-HR refused | 9 |
| 14 | Managerless exceptions | Listed; submission blocked until HR assigns; leavers flagged, not cancelled; cancellation off (410) | 2, 9 |
| 15 | Signature exceptions | Dispute, cancel, decline; resubmission creates a new agreement; an obsolete agreement cannot advance the appraisal | 12 |
| 16 | HR finalisation | Signatures and approvals required; not own appraisal; legacy RPC approval still finalisable | 12 |
| 17 | Completed appraisals | Every write path and actor refused; data unchanged | 5 (COMPLETE) |
| 18 | Cross-access and parity | Other employees, other divisions and admin-only users refused; the permissions the page uses equal the API's decisions | 4 |
| 19 | Concurrency | Simultaneous approvals by both parties move once; duplicate approvals, double submissions and parallel reassignments resolve to one change | 3, 6 |
| 20 | Failure recovery | Missing 0082 function gives 503 with nothing changed; Adobe create and cancel failures, missing head of department and notification failures leave a recoverable state | 3, 12 |
| 1b | Agreement at submission (Batch 6) | Ignored with the switch off; with it on, the submitter's approval is of exactly the submitted plan, only the other party still approves, no tick means no approval, a return clears it, an incomplete plan records nothing | 3, 6 |
| 16b | HR correction (Batch 6) | HR only, not own; type and reason required; an open correction blocks completion until resolved with a note; return refused with the switch off; with it on, the FINAL is superseded, the old agreement can neither complete nor advance the appraisal (webhook and reconciliation replayed), and re-signing is required; no correction outside HR Review | 3, 4.3, 5 (HR_REVIEW) |

## Policy decisions needed

These are consolidated, with the scoring questions and the Batch 6 decisions, in the [HR decision register](hr-decisions.md), where they are numbered W1-W10.

1. Should a delegate be able to approve the workplan, submit or cancel the e-signature request, or save HR
   recommendations?
2. When may an appraisal be cancelled, and by whom? (Enables `APPRAISAL_CANCELLATION_ENABLED`.)
3. Are some roles exempt from technical competencies? If so, how is the section weight handled? (BC-01, BC-02)
4. Is a mid-year workplan amendment permitted without a full re-approval? (BC-05)
5. Should a supervisor be able to return a self-assessment to the employee, and what happens to supervisor work?
6. Does any system administrator need routine access to appraisal content?
7. Who creates an appraisal for an employee with no supervisor in HRMIS (for example the most senior roles)?
8. Confirm the management track rule (direct reports in HRMIS) and the freeze point (workplan approval). (BC-03)
9. Confirm the head of department as the final signer, and that application roles no longer change routing.
10. Must HR recommendations be saved before HR can finalise?
