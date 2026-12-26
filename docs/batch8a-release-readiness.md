# Batch 8A: Final functional assessment and release readiness

Local assessment of DBJ Ascend after Batches 1–7. Nothing was pushed, deployed, or applied to a live database. No live email, Adobe Sign, HRMIS, or paid AI call was made. `.env` was not read. The UI audit on `master` was not merged.

The original Batch 7 request text is not in the repository or the retained transcript. Batch 7 is assessed against the requirement headings in the Batch 8A request and the implementation that was restored from the stash.

## 1. Release candidate

| Item | Result |
| --- | --- |
| Branch | `production-readiness` |
| HEAD commit | `0a98795f32688af254c63694d8d01715a9f764c9` — Batch 6 only |
| Batches 1–6 | Present in the commit history of `production-readiness` |
| Batch 7 | Not committed. Present in `stash@{0}` (`ui-audit: preserve production-readiness working tree`) and restored onto the working tree. All 32 untracked stash files matched the working tree by hash. The stash was applied, not dropped |
| `master` | `ebcad9d` (`docs: add UI audit`). Not an ancestor of HEAD. Not merged |
| Assessed tree | The restored Batch 7 working tree, plus the Batch 8A corrections listed in section 5 |

There is no commit that contains Batches 1–7. The tree that was tested is the uncommitted working tree on `production-readiness` at HEAD `0a98795` plus the restored Batch 7 files and the Batch 8A corrections. Staging cannot treat `0a98795` alone as the release candidate.

## 2. Batch 7 implementation report

Status words: **fully implemented** (present and covered locally), **partial**, **deferred**, **not verified** (needs the live database or a live integration).

| Requirement | Status | Evidence |
| --- | --- | --- |
| HR reporting and analytics | Fully implemented locally | `/hr/operations`, `/hr/analytics`; `/hr/trends` redirects to analytics. One cycle per report. Official grades come from stored standings, not a second formula. `tests/lib/batch7-reporting.test.ts` |
| Department head oversight | Fully implemented locally; HRMIS not verified | `/department` is read-only. Grades only when the standing is official. Head-of-department resolution depends on live HRMIS |
| Historical appraisal records | Partial, then corrected in 8A | `/history` reads completed records as stored and refuses another employee's history unless the caller is HR. The signed-document control previously opened the download route's JSON. It now requests the authorised short-lived URL and opens that URL |
| Employee synchronisation | Partial, then corrected in 8A | One path in `lib/employee-sync.ts`. A failed Dynamics read writes nothing. Overlap lock and deactivation guard are present. The local employee snapshot was unpaged; it is now read in pages of 1,000. Live HRMIS is not verified |
| Scheduled operations | Partial | Reminder cron is authenticated and scheduled. Employee-sync cron is authenticated and disabled (`EMPLOYEE_SYNC_SCHEDULE_ENABLED`). Mid-Year window notices are not on the middleware cron bypass and are not in `vercel.json` |
| Notifications and reminders | Fully implemented locally; live email not verified | In-app notices addressed to the employee id. Delivery ledger, retry, and failure visibility. Emails name the employee and the step only. The notification matrix previously said the Mid-Year window notice went to the employee; the code notifies the supervisor. The matrix was corrected |
| HR exception management | Fully implemented locally | `/admin/appraisals/exceptions` lists the operational categories and does not mutate records |
| Reporting exports | Fully implemented locally | `/api/hr/reports/export` is HR-only, writes the audit row first, escapes formula cells, and omits scores, emails, and comments |
| Database migration | Implemented in the repository; not applied | `0085_operations_and_notifications.sql`. Live database last inferred at 0068. 0069–0085 remain unverified |
| Outstanding gaps | See sections 5, 8, and 9 | `/hr/review` still filters obsolete statuses and is unlinked. Cycle readiness always passes zero employees without a supervisor. Scheduled sync stays off |

Batch 6 gaps recorded as addressed in Batch 7: department overview, PDF preview before send, breadcrumb wording, reporting pages, assessment table layout, dashboard pipeline links. Browser screenshots of the Batch 7 pages were not taken in Batch 7 and were not retaken here.

## 3. Fresh end-to-end assessment

This assessment traced the current routes, libraries, and tests. It does not repeat the Batch 1–7 reports as the finding.

| Area | Current behaviour | Original gap closed? |
| --- | --- | --- |
| Authentication and authorization | Session required. Missing `NEXTAUTH_SECRET` fails closed. Appraisal actions use one relation model. A system administrator without HR has no appraisal-content access on the report pages | Yes for the original open routes. Admin is still treated as HR on cycle generation, cycle open, create-missing, and the `/hr` layout |
| Employee and organisational data | Manual sync is the supported path. Supervisor on an appraisal is the stored manager, refreshed only by HR reassignment | Mostly. Live HRMIS data quality is unverified. Login does not check `employees.is_active` |
| Cycle administration | Open checks dates, Mid-Year dates, and the competency set. Start and end dates are not edited after creation | Partial. The supervisor warning is never populated. Opening warnings are confirmed in the UI, not required by the API |
| Appraisal creation | Generation and create-missing require HR or admin. A failed HRMIS read creates nothing | Yes, locally |
| Workplan planning and approval | One approval path. Return to Draft clears approvals. A missing workplan is created on read only in Draft | Yes, with the Draft-only create corrected in 8A |
| Competency setup | Submission refuses a missing technical section. Weights are not invented | Prevention is in place. Exemption remains an HR decision |
| Performance monitoring | Check-ins can be created only in In progress. Informal check-ins can still be edited after the appraisal leaves that stage; a recorded test requires that behaviour | Partial |
| Mid-year reviews | Formal actions lock once the appraisal leaves In progress. Reopen keeps the earlier revision | Yes, locally |
| Employee self-assessment | Employee-only writes in Self-assessment. Recall is refused after supervisor work | Yes, locally |
| Supervisor assessment | Explicit supervisor result or acceptance. Employee figures stay separate | Yes, locally |
| Scoring and grades | `calcSummary` is the calculation. `lib/score-engine.ts` is gone. Official reports read stored standings | Yes, locally. Policy questions Q1–Q12 remain open |
| Electronic signatures | One completion path to HR Review. Dispute withdraws the agreement. Download issues a 5-minute URL after authorisation | Yes, locally. Live Adobe is unverified |
| Disputes and corrections | Dispute returns the appraisal to Manager Review. HR can record a correction. Return of a signed appraisal stays switched off | Partial. Return awaits HR decision B6-3 |
| HR finalisation | HR only, not on their own appraisal, after signature, signer chain, and snapshot checks | Yes, locally. Legacy approvals without rows can still finalise |
| Appraisal closure | `COMPLETE` has no outbound transition. Assessment write routes refuse completed records | Mostly. Informal check-in edits and the legacy recommendation PATCH are outside that lock |
| Historical records | History shows stored scores and flags records that cannot be reconciled | Yes, after the signed-document correction |
| Reporting | Operations, analytics, department, and history use current statuses | Yes for those pages. `/hr/review` still queries lowercase statuses and returns nothing |
| Employee synchronisation | Partial Dynamics reads deactivate nobody. Local snapshot is now paged | Yes, locally. Schedule remains off |
| Notifications and reminders | Failures do not reverse a status change and can be retried | Yes, locally. Live delivery unverified |
| Administrative exceptions | Exceptions page lists recovery owners and does not offer a bulk action | Yes, locally |

New inconsistencies found in this pass are in section 5. Several were corrected. The rest remain open.

## 4. Original defect closure matrix

Original diagnostic numbering. A later batch reused some of the same ids for different findings; those later ids are listed with the remediation register, not substituted here.

| Id | Original finding | Classification | Evidence |
| --- | --- | --- | --- |
| F-01 | Any logged-in user could change any appraisal status | Resolved and locally verified | `PATCH .../status` returns 410. Status changes go through `transition_appraisal_status`. Live 0082 still required |
| F-02 | Employee could write manager ratings at any status | Resolved and locally verified | Manager fields require the supervisor and Manager Review. E2E-05 and E2E-17 |
| F-03 | Workplan save had no status lock | Resolved and locally verified | Save is refused outside Draft and Self-assessment. GET no longer creates a workplan after Draft |
| F-04 | Workplan item writes were not scoped to the appraisal | Resolved and locally verified | Writes are limited to the appraisal's workplan. E2E-18 |
| F-05 | Generate and calculate-score lacked role checks | Partially resolved | Generate requires HR or admin. `calculate-score` is retired (410) and writes nothing. Admin without HR can still generate |
| F-06 | HR could grant admin and edit `employee_id` | Partially resolved | User administration is admin-only and audited, and needs 0081 live. An admin can still rebind `employee_id`. Azure identity is taken from HRMIS, not from that column |
| F-07 | Adobe webhooks did not verify the sender | Awaiting live integration verification | Client id is required and an unset allow-list fails closed. The client id is not a secret. The URL token is optional. Live Adobe registration is unverified |
| F-08 | Competing sign-off paths left appraisals in HOD Review | Resolved and locally verified | Submit does not register a webhook. Completion moves Pending Sign-off to HR Review. Legacy HOD Review can still be finished by the head of department |
| F-09 | HR reports filtered obsolete lowercase statuses | Partially resolved | Operations, analytics, history, and the dashboard use current statuses. `/hr/review` still filters `manager_completed` and similar values |
| F-10 | A second scoring engine used a different formula | Resolved and locally verified | `score-engine.ts` is absent. Official consumers use `calcSummary` or a stored snapshot. Legacy completed rows without a snapshot keep their stored total |
| F-11 | Scores were not frozen and completed appraisals stayed editable | Partially resolved | FINAL snapshots are immutable after 0083. Assessment writes refuse Complete. Informal check-ins and `PATCH /api/hr/recommendations` are not stage-locked. Live 0083 is unverified |
| F-12 | Live manager and stored manager disagreed; delegates could not rate | Partially resolved | Actions use the stored supervisor. Delegation is implemented and switched off, so a delegate still has no access in the default configuration |
| F-13 | Two approval mechanisms; approvals survived a return | Resolved and locally verified | Legacy approve and reject routes return 410. Return to Draft deletes approvals. Finalisation still accepts a legacy approved workplan with no approval rows |
| F-14 | In-app sign-off attempted an invalid transition | Resolved and locally verified | The route finishes only legacy HOD Review records |
| F-15 | Dispute did not cancel the Adobe agreement | Awaiting live integration verification | Dispute withdraws the agreement before the status change, and an obsolete agreement cannot advance the appraisal. Live Adobe cancel is unverified |
| F-16 | Status writes skipped the transition map | Awaiting database validation | Application code does not write `appraisals.status` directly. The control exists only after 0082 is applied |
| F-17 | Test bypass ignored the development check | Resolved and locally verified | Bypass requires development mode and the explicit flag |
| F-18 | One-year signed PDF URLs were stored | Partially resolved | New downloads use a 5-minute URL and store a path. Old `signed_pdf_url` values may still be in the table until pre-flight counts them |

### Remediation register

| Ref | Classification | Note |
| --- | --- | --- |
| R-01, R-02, R-04, R-05, R-06, R-10, R-12, R-15, R-19, R-20 | Resolved and locally verified | Covered by the Batch 1–5 tests that still pass |
| R-03, R-07, R-08, R-09, R-11, R-13, R-16, R-22 | Awaiting database validation or live integration verification | Local controls exist. Live application of 0069–0085 is unverified |
| R-14 | Awaiting live integration verification | Obsolete agreements cannot advance locally |
| R-17 | Awaiting HR policy confirmation | Missing technical competencies block scoring. Exemption is Q2 |
| R-18 | Awaiting HR policy confirmation and database validation | Backfill preview only. Q10 |
| R-21 | Implemented but disabled | Delegation is off |
| R-23, R-24, R-25 | Partially resolved | Local Batch 7 behaviour is in place. Live email and HRMIS are unverified. Scheduled sync is disabled |
| R-26 | Partially resolved | Usability work is outside this functional review. `/api/health` behind login and CI remain open |
| R-B4-1 to R-B4-4, R-B4-7 | Resolved and locally verified | |
| R-B4-5, R-B4-6 | Awaiting database validation | Backfill and stale pre-0082 approvals |
| R-B5-1, R-B5-5, R-B5-6 | Awaiting HR policy confirmation | Floor, labels, thresholds |
| R-B5-2 | Implemented but disabled | Signed-appraisal return is off |
| R-B5-3 | Unresolved residual | Crash between Adobe create and the local agreement row |
| R-B5-4 | Awaiting database validation | Pre-snapshot records stay unverified rather than recalculated into an official score |
| R-B6-1 to R-B6-8, R-B6-11 | Resolved and locally verified | |
| R-B6-9 | Implemented but disabled | Agreement at submission is off |
| R-B6-10 | Implemented but disabled | Same item as R-B5-2 |
| R-B6-12 | Awaiting HR policy confirmation | Default factor weights |
| F-19 | Partially resolved | Workflow and admin actions are audited. Not every rating edit has a before-and-after row |
| F-20 | Awaiting database validation | Replay passes locally. Duplicate versions 0049 and 0063 are intentionally not renumbered. Live history unread |
| F-21 | Resolved and locally verified | Automated suite exists. No CI pipeline was added |
| F-22 | Unresolved | `xlsx@0.18.5` still parses uploads. No fixed npm release |
| F-23 | Partially resolved | One authorisation module. RLS remains bypassed by the service role |
| F-24 | Partially resolved | Cron routes can authenticate. Scheduled sync is disabled. Live division mapping unverified |
| F-25 | Resolved and locally verified | Middleware fails closed without `NEXTAUTH_SECRET` |
| F-26 | Resolved and locally verified | Signed download requires agreement status `SIGNED` |
| F-27 | Awaiting HR policy confirmation | 20% floor kept. Q1 |
| F-28 | Resolved and locally verified | Debug fetches are covered by containment tests that still pass |
| F-29 | Partially resolved | Not re-audited line by line in this pass beyond the notification templates, which no longer depend on a hard-coded HR mailbox for workflow events |
| F-30 | Resolved and locally verified | Recall is refused after supervisor work. E2E-04 |

## 5. Newly discovered defects

| Id | Defect | Disposition |
| --- | --- | --- |
| N-01 | History "Signed document" linked to a JSON download response | Corrected. The control now opens the short-lived URL |
| N-02 | Employee sync read the local employee table without paging, so a list longer than 1,000 could miss leavers | Corrected. The snapshot is paged. A test simulates the 1,000-row cap |
| N-03 | Reading a workplan created a draft row on a completed appraisal that had none | Corrected. Creation happens only in Draft |
| N-04 | `/hr/review` still filters obsolete statuses | Open. The page is unlinked and the recommendation rules are unconfirmed (B7-4) |
| N-05 | `PATCH /api/hr/recommendations` does not check appraisal status or ownership | Open. Locking it would decide when an HR recommendation may be recorded |
| N-06 | Informal check-ins remain editable after In progress | Open. An existing test requires that behaviour |
| N-07 | Dashboard HR figures load for an administrator without the HR role | Open. Report pages themselves require HR |
| N-08 | Cycle readiness always reports zero employees without a supervisor | Open. The warning cannot fire |
| N-09 | Cycle-open warnings are confirmed only in the browser | Open |
| N-10 | Mid-Year window job is not reachable by the scheduler without a session | Open |
| N-11 | Evidence collection can use an application Graph token for a named employee | Open. Pre-existing. Not changed in this batch |
| N-12 | `npm audit --omit=dev` reports 26 vulnerabilities, including critical findings in `next` and `next-auth`, and high findings in `xlsx` with no fix | Open. Packages were not upgraded in this batch |

## 6. End-to-end scenario results

Executed through the automated workflow suites against synthetic employees. Adobe Sign, HRMIS, and email were mocked. This is local verification, not a live run, and not a browser session.

| # | Scenario | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Non-management annual lifecycle | Passed locally | E2E-01, 03, 05, 16 and scoring fixtures |
| 2 | Management annual lifecycle | Passed locally | Management-track tests; the same workflow uses the frozen track |
| 3 | Workplan returned and resubmitted | Passed locally | E2E-02 |
| 4 | Mid-year review and reopening | Passed locally | E2E-07 |
| 5 | Mid-year carry-forward | Passed locally | Batch 6 carry-forward test in the full suite |
| 6 | Self-assessment recall | Passed locally | E2E-04 |
| 7 | Supervisor assessment and KPI acceptance | Passed locally | E2E-05, E2E-06 |
| 8 | Signature submission and completion | Passed locally, Adobe mocked | E2E-15, E2E-16 |
| 9 | Dispute, correction, resubmission | Passed locally | E2E-15, E2E-16b |
| 10 | HR finalisation | Passed locally | E2E-16 |
| 11 | New employee onboarding | Passed locally | E2E-13, E2E-14 |
| 12 | Supervisor reassignment | Passed locally | E2E-12 |
| 13 | Department head oversight | Passed locally; live HRMIS unverified | E2E-10 and department report tests |
| 14 | Historical appraisal retrieval | Passed locally | Batch 7 history tests and the signed-document test |
| 15 | Notification delivery and retry | Passed locally, email mocked | Notification architecture and reminder tests |
| 16 | Employee synchronisation failure | Passed locally, Dynamics mocked | Sync run tests, including a failed page and the paged snapshot |
| 17 | Concurrent workflow actions | Passed locally | E2E-19 |
| 18 | Unauthorised access | Passed locally | E2E-18 and oversight tests |
| 19 | Modification of a completed appraisal | Passed for assessment writes | E2E-17. A completed read no longer creates a workplan. Informal check-in edits and the legacy recommendation PATCH remain possible |
| 20 | Administrative exception recovery | Passed locally for the covered failures | E2E-20, E2E-08, E2E-14 |

No covered annual or mid-year workflow required a manual database change. Workflow actions return 503 until migration 0082 is applied. HR correction routes return 503 until 0084 is applied. Those are deployment prerequisites, not a user workaround.

Signed-appraisal return, cancellation, and delegation stay unavailable while their switches are off. That is intentional, and it is not classified as resolved.

## 7. Intermittent test failures

The recorded failures were:

- `tests/components/appraisal-oversight-view.test.ts` — hierarchy viewers never receive manager and HR flags
- `tests/static/workflow-guards.test.ts` — no e-signature action is open to a delegate

Captured results from the Batch 6 worktree, 2,530 tests:

| Run | Result | Failed test duration |
| --- | --- | --- |
| 1 | 2 failed | 5117.73 ms and 5065.99 ms |
| 2 | 2 failed | 5138.41 ms and 5370.38 ms |
| 3 | 2,530 passed | The same tests passed in 4581.97 ms and 3224.25 ms |

The JSON reporter stored `Error: STACK_TRACE_ERROR` and a stack that ends at the `it(` line. That is the same shape produced when a test exceeds the timeout: a forced 200 ms timeout of the delegate test wrote `STACK_TRACE_ERROR` into the JSON report, while the verbose reporter printed `Test timed out in 200ms`. Vitest's default `testTimeout` is 5,000 ms. `vitest.config.mts` does not raise it.

Both failing tests, in the Batch 6 tree, began with `await import("@/lib/appraisal-access")` inside the test. The next test in the delegate suite reads a source file and passed in 7 ms. On a later full run of that same tree, the two tests passed, in 3,340 ms and 3,387 ms, still close to the 5,000 ms limit.

Root cause: those two tests performed a dynamic import of the authorisation module inside the timed test. Under the full suite that import sometimes exceeded the 5,000 ms limit. The JSON reporter then replaced the timeout message with `STACK_TRACE_ERROR`.

The current tree already imports those modules at the top of each file. On the second full run of the assessed tree, the same two tests passed in 12 ms and 13 ms. Coverage was not reduced. No further test change was required.

Two full-suite runs of the assessed tree: 2,664 passed, 0 failed, both times.

## 8. Scoring and record integrity

- `calcSummary` in `lib/summary-calc.ts` is the calculation. Analytics, history, and the HR dashboard read stored standings and do not recompute an official total.
- Employee and supervisor results remain separate. The supervisor result is the official figure after acceptance or override.
- Management and non-management tracks are taken from the appraisal, not from the viewer. Pre-0082 records without a frozen track still resolve live until an HR-reviewed backfill.
- A FINAL snapshot is written for sign-off and is immutable except for supersession. Completed appraisals with a snapshot read that snapshot. A past-sign-off record with no snapshot is shown as unverified, not as an official score.
- Superseded revisions are kept. Reports and history use the current signed revision.
- The PDF for a new sign-off is built from the same summary input. A signed download serves the stored PDF.
- Agreement completion requires the stored signer chain. Download requires a signed agreement and an authorisation check.
- Assessment writes on a completed appraisal are refused. Residual writes are listed in N-05 and N-06.
- No alternative official scoring engine was found. `deriveGrade` is used only to label a stored total that has no stored letter.

Scoring policy questions Q1–Q12 are unchanged and unconfirmed.

## 9. Security and operational risks

| Risk | State |
| --- | --- |
| Privilege escalation | Original status and rating holes are closed locally. Admin can still generate appraisals and open cycles. User administration is admin-only |
| Unauthorised employee record access | Appraisal reads use the relation model. History of another employee is HR-only. Report pages are HR-only |
| Deactivated accounts | An inactive `app_users` row loses HR and admin rights on the next API call. Session navigation can lag until refresh. Local `employees.is_active` is not checked at login |
| Confidential feedback | Participant results keep the anonymity floor. The HR 360 results route was reported by code review as not applying that floor; that route was not re-tested in this pass |
| Evidence security | Upload is limited to the employee in Self-assessment. Any appraisal viewer can receive a one-hour evidence URL. Graph collection remains an application-token path |
| Signature verification | Webhook client id is required. Payload is not trusted. URL token and mTLS are deployment choices |
| Scheduled job authentication | Reminder and employee-sync cron routes require `CRON_SECRET`. An unset secret never matches |
| Notification confidentiality | Workflow emails carry no score, comment, or reason |
| Reporting access | Exports and report pages require HR. The dashboard still shows HR figures to an administrator |
| Database configuration | Service role only. Anon fallback is absent. Live schema is unverified |
| Dependencies | `npm audit --omit=dev`: 26 vulnerabilities, 2 critical (`next`, `next-auth`), 19 high, 5 moderate. `xlsx` has no fix |

Operational recovery, local only:

| Failure | Behaviour |
| --- | --- |
| HRMIS unavailable | Sync writes nothing. Create-missing writes nothing. Head-of-department access fails closed |
| Adobe unavailable | A failed create leaves the appraisal with the supervisor. A failed cancel changes nothing locally |
| Email failure | Status change stands. The delivery row can be retried |
| Interrupted sync | A run with no heartbeat for 30 minutes is marked interrupted. The schedule is off |
| Database transaction failure | Status change and its audit row are one function. A missing 0082 function changes nothing and returns 503 |
| Concurrent requests | Compare-and-set allows one winner. E2E-19 |
| Incomplete signature agreement | Completion is refused until the agreement is signed and the snapshot matches |

MIS intervention is still required for: applying migrations, reviewing pre-flight counts, the management-track backfill, legacy agreements without a snapshot link, incomplete competency records, duplicate migration versions, and any deactivation held by the sync guard. HR can confirm a held deactivation. Routine cycle opening does not require MIS if readiness blockers are respected.

## 10. Production blocker register

Duplicates from earlier registers are combined. "Staging" means a representative staging environment, not organisation-wide production.

| Id | Description | Impact | Severity | Owner | Resolution | Verification | Blocks |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B-01 | Release candidate is uncommitted. HEAD `0a98795` is Batch 6 | Staging could deploy the wrong tree | High | MIS | Commit the assessed tree on `production-readiness` without merging `master` | `git rev-parse` of the committed tree | Staging |
| B-02 | Live database inferred at 0068; 0069–0085 not applied or verified | Workflow, scores, corrections, and notifications will not run | Critical | MIS | Backup, pre-flight, apply 0069–0085 in order | Pre-flight A3 and A6 after apply | Staging |
| B-03 | Migration history unread; duplicate versions 0049 and 0063 | CLI apply can mis-record history | High | MIS | Read history in pre-flight. Do not use `db push` | Pre-flight A5 | Staging |
| B-04 | Existing signed appraisals, pre-snapshot scores, and agreements sent without a snapshot link | Completion can refuse records, or history can show an unverified score | High | HR and MIS | Pre-flight D14, D16, D21. Cancel and re-send old open agreements. Do not invent approvals | Pre-flight counts and a sample of signed records | Controlled pilot |
| B-05 | Management track not frozen for appraisals approved before 0082 | The same appraisal can change track | High | HR | Confirm Q10, review the backfill preview, then apply | Preview versus stored track | Controlled pilot |
| B-06 | Appraisals with no technical competencies, or competency weights that do not total 100 | No official score, or a flagged weighted average | High | HR | Decide Q2 and Q3. Repair or accept each counted record | Pre-flight D19 and D20 | Controlled pilot |
| B-07 | Legacy approvals missing, or stale pre-0082 approvals | Finalisation refused, or parties asked to approve again | High | HR | Investigate each D16 record. Do not insert approvals by hand | Pre-flight D16 | Controlled pilot |
| B-08 | HR return of a signed appraisal is switched off | A wrong signed assessment can be held and cannot be corrected in the system | High | HR | Decide B6-3 | Switch remains off until the decision is recorded | Controlled pilot, for those records |
| B-09 | Cancellation, delegation, and agreement-at-submission are switched off | Those paths are unavailable | Medium | HR | Decide W2, W1, B6-1 | Switches remain off | Does not block staging |
| B-10 | Live Adobe, email, and HRMIS unverified | Sign-off, notices, and hierarchy can fail in the real services | High | MIS | Verify in staging with non-production credentials | Staging checklist | Controlled pilot |
| B-11 | Scheduled employee sync disabled | Sync stays manual | Medium | MIS | Enable only after a staging sync | Cron secret and a staging run | Does not block staging |
| B-12 | Critical and high dependency advisories, including `next`, `next-auth`, and `xlsx` | Authentication and upload exposure | Critical | MIS | Review and upgrade where a safe upgrade exists. `xlsx` has no npm fix; constrain upload handling or replace the parser | Repeat `npm audit` | Controlled pilot |
| B-13 | `/hr/review` returns no current appraisals; recommendation writes are not stage-locked | HR cannot use that screen; the API can still write a decision | Medium | MIS and HR | Decide B7-4 before repairing the screen. Do not treat the empty page as a working queue | Page query and API status check | Does not block staging. The page is unlinked |
| B-14 | Historical `signed_pdf_url` values may still be stored | Old bearer links may still work | Medium | MIS | Pre-flight count, then retire stored URLs | Pre-flight | Controlled pilot |
| B-15 | Open HR policy decisions in section 11 | Scoring, exemptions, and correction rules are not approved policy | High | HR | Record decisions before pilot scoring is treated as final | Decision register | Controlled pilot |
| B-16 | Informal check-ins remain editable after In progress | A later-stage check-in note can still change | Low | MIS | Confirm whether that recorded behaviour should stay | Existing lifecycle test | Does not block staging |
| B-17 | Environment secrets and webhook token not confirmed for staging | Sign-in or webhooks fail closed, or webhooks rely only on the client id | High | MIS | Set the variables in section 12. Do not put values in the repository | Staging configuration review | Staging |

## 11. HR decision register

No item below has been confirmed by HR. The full wording remains in `docs/hr-decisions.md`.

Blocking a pilot for some records: Q2/W3, B6-3, Q10/W8.

Other open decisions: B6-1, B6-2, W4, W2, W7, B6-14, Q1, Q3–Q9, Q11, Q12, B6-6, B6-5, B6-8, W5, B6-9, W9, W1, B6-4, W10, B6-7, B6-12, W6, B6-13, B6-15, B7-1, B7-2, B7-3, B7-N1, B7-4.

Scoring rules currently applied by the code are not HR-approved policy.

## 12. Database and integration dependencies, and Batch 8B prerequisites

Do not execute these in Batch 8A.

1. Commit the assessed working tree. Do not merge `master`.
2. Take a restorable backup of the staging source database and prove the restore.
3. Run the read-only pre-flight against that database. Record A1–A6, including duplicate versions and the applied migration names.
4. Reconcile migration history before applying anything. Apply 0069 through 0085 individually, in filename order, each in its own transaction. Do not use `supabase db push` or `db reset`.
5. Re-run pre-flight. Review D14, D16–D23, competency gaps, open agreements, and stored signed-PDF URLs.
6. Check data compatibility: uppercase appraisal statuses, cycle statuses, `app_users.roles`, and existing signed records.
7. Configure, without committing values: `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, Entra settings, `SESSION_MAX_AGE_HOURS`, Supabase URL and service role, Adobe integration key and API base, `ADOBE_SIGN_WEBHOOK_CLIENT_IDS`, `ADOBE_SIGN_WEBHOOK_URL_TOKEN`, `CRON_SECRET`, Graph mail settings if reminders are tested, and HRMIS credentials for read-only sync tests.
8. Leave policy switches unset unless a decision has been recorded: delegation, cancellation, agreement at submission, HR return, scheduled employee sync.
9. Keep `ENABLE_UAT_CREDENTIALS` and `ALLOW_APPRAISAL_TEST_BYPASS` off outside development.
10. Reconcile historical appraisals from pre-flight counts before any pilot user is invited.
11. Deploy only after 0082 and 0083 are applied. The current build cannot change status without 0082.
12. Rollback: restore the backup, or roll the application back before dropping 0082 functions. Do not delete superseded score rows.

## 13. Verification of the assessed tree

| Check | Result |
| --- | --- |
| TypeScript | `tsc --noEmit` passed |
| Lint | 0 errors, 13 existing warnings |
| Production build | `next build` passed. `/hr/operations`, `/department`, and `/history` are in the route list |
| Full suite, run 1 | 2,664 passed, 0 failed |
| Full suite, run 2 | 2,664 passed, 0 failed |
| Migration replay | 194 passed, inside the full suite |
| Pre-flight script tests | 17 passed |
| Annual workflow | 77 passed |
| Mid-year workflow | 4 passed |
| Score snapshot guards | 34 passed |
| Notification architecture | 28 passed |
| Employee sync runs | 29 passed |
| Report export | 7 passed |

HEAD at the time of the test was `0a98795f32688af254c63694d8d01715a9f764c9`. The files under test were the uncommitted working tree described in section 1.

## Verdict

**Conditionally ready for staging.**

Local workflow, scoring, authorisation, reporting, notification, and synchronisation tests pass on the assessed tree. The two intermittent failures were timeout failures of in-test dynamic imports, and those tests now finish in milliseconds. Staging is not yet a safe next action until the assessed tree is committed, the live database is backed up and pre-flighted, and migrations 0069–0085 are applied in order. Organisation-wide production remains blocked by those database steps, live integration verification, historical record reconciliation, dependency review, and the open HR decisions.
