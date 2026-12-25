# HR correction of an appraisal in HR Review

Batch 6 resolves the gap recorded as R-B5-2: before this batch an appraisal in `HR_REVIEW` could only move to `COMPLETE`. An appraisal that HR could not, or should not, finalise had no controlled route back, so a signature or scoring problem found at the last step had no remedy inside the system.

This document describes what is implemented, what is switched off pending an HR decision, and the controls that apply. The HR decision is B6-3 in [HR decisions](hr-decisions.md).

## Summary

| Capability | State | Switch |
| --- | --- | --- |
| Record a correction (issue type, reason, what blocks finalisation, who acts next) | Implemented, **on** | None. It changes no appraisal content and only holds the appraisal in HR Review |
| An open correction blocks completion | Implemented, **on** | None (database trigger) |
| Resolve a correction with a note | Implemented, **on** | None |
| Return a signed appraisal to the supervisor (`HR_REVIEW` → `MANAGER_REVIEW`) | Implemented, **off** | `HR_RETURN_FOR_CORRECTION_ENABLED=true` (server). Needs HR decision B6-3 |

With the switch off, HR can still record an assessment or signature problem, which stops the appraisal being completed in error. The remedy is then agreed outside the system until B6-3 is decided. Nothing is re-opened.

## Who can do what

| Action | Who | When | Refused with |
| --- | --- | --- | --- |
| See corrections | HR, the supervisor and an active delegate | Any status | 403 for anyone else |
| Raise a correction | HR, **not on their own appraisal** | `HR_REVIEW` only | 403 (`FORBIDDEN`); 409 (`STATUS_MISMATCH`) outside HR Review |
| Return to the supervisor | HR, not own, **switch on**, issue type Assessment or Signature | `HR_REVIEW` | 403 (`RETURN_DISABLED`) with the switch off; 400 (`RETURN_NOT_ALLOWED`) for other issue types |
| Resolve a correction | HR, not own | The appraisal is back in `HR_REVIEW` | 409 (`NOT_BACK_IN_HR_REVIEW`) while the supervisor is still correcting it |
| Complete the appraisal | HR, not own | `HR_REVIEW`, no open correction, every existing finalisation check passes | 409 (`CORRECTION_OPEN`), plus the Batch 4 and 5 checks |

Only one correction can be open on an appraisal at a time (a partial unique index), so two HR officers cannot raise competing corrections. A reason of at least 10 characters is required to raise a correction, and a resolution note of at least 10 characters to resolve one. Both are enforced in the route and by database constraints.

Delegates, heads of department, oversight roles and system administrators without the `hr` role cannot raise, return or resolve corrections.

## Issue types

| Type | Meaning | Who acts next | May return to supervisor |
| --- | --- | --- | --- |
| Administrative | Something HR can put right without changing the assessment, such as a missing HR recommendation or a wrong record outside the scores | HR | No |
| Assessment | A result, rating or comment is wrong and the supervisor has to change it. The appraisal must be signed again | Supervisor | Yes (switch) |
| Signature or agreement | The signed document or its signers do not match the appraisal. The appraisal must be signed again | Supervisor | Yes (switch) |
| Data integrity (MIS) | Stored data is inconsistent and the system owner has to investigate before HR continues | System owner (MIS) | No |

The HR Review panel also lists the current finalisation blockers (for example `SIGNER_CHAIN_INVALID`, `SCORE_SNAPSHOT_MISMATCH` or `APPROVALS_MISSING`), so HR can copy the relevant one into the correction.

## What is recorded

Each correction is a row in `appraisal_corrections` (migration 0084) holding:
- the issue type, the reason and the finalisation blocker;
- the status it was raised in (`original_status`, always `HR_REVIEW`), and `returned_to_status` if it was returned;
- who acts next: the role and, for the supervisor, their employee id;
- the agreement and the current FINAL score snapshot at the time it was raised;
- who raised and who resolved it, when, and the resolution note.

Rows are history. They are resolved, never deleted.

Each step also writes an `appraisal_audit` row in the same transaction: `correction_opened` and `correction_resolved`. A return also writes the normal status-change audit through `transition_appraisal_status`, with the reason "Returned by HR for correction: …".

## Return to the supervisor (switch on)

One database transaction (`open_appraisal_correction`) does the following:
1. locks the appraisal and checks that it is still in HR Review;
2. records the correction and its audit row;
3. moves the appraisal from `HR_REVIEW` to `MANAGER_REVIEW` through `transition_appraisal_status`, the only status writer;
4. through the existing 0083 trigger, supersedes the current FINAL score snapshot with reason `APPRAISAL_REOPENED`.

If any step fails, nothing is recorded.

**What is preserved:**
- The signed Adobe Sign agreement row, its status (`SIGNED`) and the signed PDF are unchanged. A completed Adobe agreement is never cancelled.
- The superseded FINAL snapshot stays in the table with its supersession reason; it is never deleted or edited.
- Workplan approvals, employee inputs and every earlier audit row are unchanged.

**Why the old agreement cannot complete the appraisal:** completion requires the current agreement to be linked to the current FINAL snapshot. After the return the old snapshot is superseded, so the old agreement no longer qualifies. A late webhook or a reconciliation run for the old agreement cannot move the appraisal either: the e2e test replays both and checks that the appraisal stays in Manager Review and the agreement row is unchanged.

**What happens next:**
1. The employee and the supervisor get an in-app notification "Appraisal returned for correction", with HR's reason.
2. The supervisor's dashboard shows "Correct ⟨name⟩'s appraisal — returned by HR" and links to the appraisal. The appraisal page shows HR's reason.
3. The supervisor corrects the assessment and sends it for e-signature again. This creates a new FINAL revision and a new agreement, and all signers sign again.
4. When the signatures arrive the appraisal is back in HR Review. HR resolves the correction with a note, then completes it.

## Browser evidence (local, synthetic, mocked Adobe Sign)

| Step | Screenshot |
| --- | --- |
| HR Review panel with the finalisation checks | `batch6-screenshots/b6-after-34-hr-review-panel.png` |
| Assessment issue with the return switch off: the option is explained, not offered | `b6-after-35-correction-assessment-return-off.png` |
| Recording an administrative correction | `b6-after-36-record-administrative-correction.png` |
| The open correction blocks completion | `b6-after-37-open-correction-blocks-completion.png` |
| Complete, with a confirmation | `b6-after-38-complete-confirm.png`, `b6-after-39-complete.png` |
| Switch on: return to the supervisor | `b6-after-40-hr-return-to-supervisor.png`, `b6-after-41-returned-hr-view.png` |
| The supervisor's dashboard item and the reason on the appraisal | `b6-after-42-supervisor-dashboard-after-return.png`, `b6-after-43-supervisor-sees-correction.png` |
| Re-signed, back in HR Review; resolved and completed | `b6-after-44-back-in-hr-review.png`, `b6-after-45-corrected-and-complete.png` |

Database state after the local return journey (read-only queries):
- FINAL revision 1 was superseded with `APPRAISAL_REOPENED`.
- The signed agreement `local-agr-6` stayed `SIGNED`, with no cancellation call.
- Re-signing created agreement `local-agr-8` and FINAL revision 2.
- The correction was resolved and the appraisal completed.

## Tests

- `tests/e2e/workflow-annual.test.ts`, "E2E-16b HR correction in HR Review", covers:
  - only HR, never on their own appraisal;
  - type and reason required;
  - an open correction blocks completion;
  - the return is refused with the switch off and records nothing;
  - with the switch on: the FINAL snapshot is superseded, the old agreement can neither complete nor advance the appraisal (webhook and reconciliation replayed), and re-signing is required;
  - no correction outside HR Review.
- `tests/lib/action-items.test.ts`: the supervisor's dashboard item after a return.
- `tests/static/workflow-guards.test.ts`: the transition table in the latest migration equals `VALID_TRANSITIONS`.
- `tests/db/preflight.test.ts`: D22 counts open corrections.
- The migration replay applies 0084 to an empty database.

## Policy-dependent points (not decided by MIS)

- **B6-3:** whether a signed appraisal may be re-opened at all, and for which issue types. Until this is decided, the switch stays off.
- **B6-4:** whether a different HR officer must resolve a correction (four-eyes). The same officer can resolve today.
- Whether the employee must be told before a return, beyond the in-app notification.
- Whether an Administrative or Data-integrity correction needs a time limit or escalation. None exists.

## Deployment and rollback

See [Database deployment](database-deployment.md#migration-0084-hr-corrections). Migration 0084 is additive. Without it, the correction routes answer 503 ("HR corrections are unavailable until the database update (migration 0084) is applied") and completion works as in Batch 5.
