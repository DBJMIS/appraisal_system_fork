# Batch 8C UAT and business acceptance package

Previous verified candidate: `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee` on `production-readiness`.

Proposed UI candidate: `f33452ceb9d0a1a938d27ac32ff8bcf8dd7b929d`. This proposal is not a production release and does not replace formal HR acceptance.

This package prepares formal HR acceptance. It does not record HR approval. Formal testers have not participated. No production record, schedule, switch, or signature agreement was changed.

Related documents: `docs/batch8c-handover.md`, `docs/batch8b-hr-uat-package.md`, `docs/hr-decisions.md`, `docs/batch8c-hr-decision-pack.md`, `docs/batch8c-user-guides.md`, `docs/outstanding-action-register.md`, `docs/batch8d-release-runbook.md`.

## 1. UAT environment details

Isolated Docker-free UAT is operational on this workstation. Formal HR testers have not yet recorded results.

| Item | Finding |
| --- | --- |
| Previous verified candidate | `64aad0a` |
| Proposed UI candidate | `f33452c` |
| Isolated UAT URL | `http://localhost:3000` |
| Isolated database | Local `127.0.0.1:54329/dbj_uat`, not the production Supabase host |
| Docker | Not required for this UAT path |
| Remote HR preview | Not available. The existing Vercel project is production-linked |
| Production writes | None |

### MIS activation action

The reusable startup and shutdown procedure is in `docs/batch8c-handover.md`:

```text
npm run uat:setup
npm run uat:start
npm run uat:verify
```

Do not start the application against production to rehearse UAT. Do not use the workstation `.env` file.

## 2. Synthetic user account specifications

All identities are synthetic. Do not map them to ordinary employees.

| Account | Role | Employee id | Department | Supervisor | Notes |
| --- | --- | --- | --- | --- | --- |
| `uat.employee` | Employee | `SYN-EMP-01` | SYN-FIN | `SYN-MGR-01` | Non-management lifecycle |
| `uat.employee.mgmt` | Employee | `SYN-EMP-02` | SYN-FIN | `SYN-MGR-01` | Management track; has direct report `SYN-EMP-03` |
| `uat.employee.report` | Employee | `SYN-EMP-03` | SYN-FIN | `SYN-EMP-02` | Direct report used to establish management track |
| `uat.supervisor` | Supervisor | `SYN-MGR-01` | SYN-FIN | `SYN-HOD-01` | Approves and assesses Finance employees |
| `uat.hod` | Head of department | `SYN-HOD-01` | SYN-FIN | none in UAT | Oversight and final signature |
| `uat.otherdept` | Employee | `SYN-EMP-OPS` | SYN-OPS | `SYN-MGR-OPS` | Cross-department confidentiality |
| `uat.hr` | HR | `SYN-HR-01` | SYN-HR | none | Cycles, exceptions, finalisation, reports |
| `uat.admin` | System administrator | `SYN-ADM-01` | SYN-ICT | none | Must not see appraisal content |
| `uat.joiner` | New employee | `SYN-EMP-NEW` | SYN-FIN | `SYN-MGR-01` | No appraisal until HR creates one |
| `uat.transfer` | Transferred employee | `SYN-EMP-XFER` | SYN-FIN | initially `SYN-MGR-01`, then `SYN-MGR-OPS` | Reassignment |
| `uat.inactive` | Inactive employee | `SYN-EMP-INACT` | SYN-FIN | `SYN-MGR-01` | Inactive, with an open synthetic appraisal |
| `uat.notech` | Employee | `SYN-EMP-NOTECH` | SYN-OPS | `SYN-MGR-OPS` | Incomplete technical competencies |
| `uat.nosup` | Employee | `SYN-EMP-NOSUP` | SYN-FIN | none | Missing supervisor exception |

Each account needs a matching `employees` row and `app_users` row. Label display names with `SYNTHETIC`. UAT passwords stay outside the repository.

## 3. Test data configuration

Use fiscal labels `UAT-2041` and `UAT-2040`. These are synthetic cycles, not the live DBJ cycle.

| Cycle | Purpose | Mid-Year | Records |
| --- | --- | --- | --- |
| `UAT-2041-MY` | Annual with scored Mid-Year | Required | Draft, pending approval, in progress, awaiting assessment, awaiting signature, awaiting HR finalisation |
| `UAT-2041-PLAIN` | Annual without Mid-Year | Not required | One non-management appraisal and one management-track appraisal |
| `UAT-2040` | Historical completed appraisal | Already complete | One completed synthetic appraisal with a stored official score |

Synthetic configuration only, not approved DBJ policy:

- Competency weights used in UAT must total 100 in each required section so the workflow can be completed. This is a test convenience. It does not approve B6-2.
- Scoring continues to use the current application rules in `docs/scoring-specification.md`. Those rules remain unapproved until HR decides.
- Do not copy production competency defaults, employee rows, signed PDFs, or scores.

Representative stage set for `UAT-2041-MY`:

- `SYN-EMP-01`: start in draft for the employee journey.
- A second Finance employee: workplan awaiting approval.
- A third: awaiting supervisor assessment.
- A fourth: awaiting signature, with a linked official score snapshot.
- A fifth: awaiting HR finalisation.
- `SYN-EMP-02`: management-track appraisal.
- `SYN-EMP-INACT`: inactive employee, open appraisal.
- `SYN-EMP-NOSUP`: open appraisal, no supervisor.
- `SYN-EMP-NOTECH`: missing technical competency.
- `UAT-2040`: completed historical record.

## 4. Technical UAT rehearsal results

The UI rebuild was rechecked on isolated UAT on 27 December 2026. Formal HR result columns below stay blank. The technical notes are in `docs/ui-build/phase-6/REPORT.md`. They are not HR acceptance.

These results are technical rehearsal only. Adobe Sign, HRMIS, and email were mocked. They are not formal HR results and not live integration results.

Rehearsal command evidence: 12 test files, 270 tests passed, on release candidate `ca0aecf`. Suites: annual workflow, Mid-Year workflow, Adobe webhook security, employee sync runs, workflow exceptions, oversight routes, evidence collection disabled, access guards, management track, management-track backfill preview, Mid-Year score, and score snapshots.

| Scenario | Technical result | Evidence | Formal HR result |
| --- | --- | --- | --- |
| 1 Non-management lifecycle | Passed in automated rehearsal. Official score 65.4, grade E, on the signed fixture. Completion keeps the FINAL snapshot | E2E-01, 03, 05, 16 | Not started |
| 2 Management appraisal | Management-track freeze and leadership scoring passed in unit and Mid-Year score tests. Viewing user does not choose the track | `tests/lib/management-track.test.ts`, Mid-Year score test | Not started |
| 3 Workplan return and reapproval | Passed. Return clears earlier approvals | E2E-02 | Not started |
| 4 Mid-Year review | Passed, including reopen, snapshot preservation, and the self-assessment gate. Carry-forward is covered by the employee UI test | E2E-07, E2E-08, carry-forward UI test | Not started |
| 5 Supervisor assessment | Passed for missing verification, explicit zero, and refusal of employee edits. Accept-all is covered by the assessment UI and scoring tests | E2E-05, E2E-06 | Not started |
| 6 Electronic signature | Passed with Adobe mocked. Missing or wrong snapshot link is refused at finalisation. Obsolete and unauthenticated webhooks are refused | E2E-15, E2E-16, webhook security tests | Not started. Live Adobe deferred |
| 7 HR finalisation and corrections | Passed. Open correction blocks completion. Return of a signed appraisal stays disabled while the switch is off. Admin cannot complete | E2E-16, E2E-16b, E2E-17 | Not started |
| 8 New employee onboarding | Passed with mocked directory data. Duplicate creation is refused. Missing supervisor is listed | E2E-13, E2E-14, sync run tests | Not started. Live HRMIS deferred |
| 9 Supervisor changes | Passed. Reassignment is audited and previous supervisor access ends | E2E-12 | Not started |
| 10 HR reporting and administration | Oversight and exception listing passed locally. Live report totals against a UAT database were not run | Oversight and exception tests | Not started |
| 11 Access and confidentiality | Application routes refuse cross-employee, cross-department, and administrator access in automated tests. Direct database protection beyond the Batch 8B isolated checks was not re-proven on a deployed UAT database | E2E-10, E2E-18, access guards | Not started. Residual database risks remain open |
| 12 Operational failure recovery | Passed for workflow-function absence, Adobe create/cancel failure, missing head of department, notification failure, concurrent actions, and interrupted sync handling in mocks | E2E-19, E2E-20, sync run tests | Not started |

No technical rehearsal defect was opened. No code change was made in Batch 8C.

## 5. Formal HR test scripts

Use these scripts only after the UAT environment is active. Testers record Actual outcome, Pass/Fail, Evidence, and Comments. Leave those columns blank until the tester completes the step.

Common starting condition: isolated UAT deployment, synthetic accounts, policy switches off, no production records.

| Id | Tester | Account | Test data | Steps | Expected outcome | Actual | Pass/Fail | Evidence | Comments | Decision | Defect |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HR-01 | Employee tester | `uat.employee` | `SYN-EMP-01` draft appraisal | Prepare workplan and competencies; submit; approve after supervisor review | Status moves only after both approvals | | | | | B6-1 off | |
| HR-02 | Supervisor tester | `uat.supervisor` | Submitted workplan | Return with a reason; employee amends; both approve again | Old approvals do not carry forward | | | | | W4 | |
| HR-03 | Employee and supervisor | `uat.employee`, `uat.supervisor` | `UAT-2041-MY` | Complete Mid-Year; HR reopens; complete again | Earlier Mid-Year snapshot remains | | | | | Q5 | |
| HR-04 | Employee | `uat.employee` | Completed Mid-Year | Start self-assessment; optionally carry forward; submit | Supervisor fields stay empty | | | | | B6-8 | |
| HR-05 | Supervisor | `uat.supervisor` | Submitted self-assessment | Accept one KPI, override one, accept remaining; enter a verified zero on a separate case | Official score uses supervisor results | | | | | B6-9, Q6 | |
| HR-06 | Supervisor | `uat.employee.mgmt` | Management-track appraisal | Complete leadership and send for signature | Score uses the frozen management track | | | | | W8 / Q10 | |
| HR-07 | Employee, supervisor, HOD | signer accounts | Agreement ready | Sign in order; try one wrong sequence on a separate test agreement | Only the complete stored chain reaches HR Review | | | | | W9 | |
| HR-08 | Employee | `uat.employee` | Agreement out for signature | Dispute | Appraisal returns for correction; old score is not current | | | | | B6-3 | |
| HR-09 | HR | `uat.hr` | HR Review appraisal | Record a correction; try to complete; resolve; complete | Open correction blocks completion. Signed return stays unavailable | | | | | B6-3, B6-4 | |
| HR-10 | HR | `uat.hr` | Signed appraisal with linked score | Complete | Status complete; stored score unchanged later | | | | | W10, B6-11 | |
| HR-11 | HR | `uat.hr` | `uat.joiner`, `uat.nosup` | Preview create missing; create; confirm no duplicate | Joiner appraisal created once; missing supervisor listed | | | | | W7, B6-7 | |
| HR-12 | HR | `uat.hr` | `uat.transfer` | Reassign supervisor with a reason | Audit row exists; old supervisor loses access | | | | | None | |
| HR-13 | HOD | `uat.hod` | Finance and Operations records | Open department view | Only Finance records in scope; own appraisal excluded | | | | | W6 | |
| HR-14 | Administrator | `uat.admin` | Same cycle | Open HR reports, appraisal lists, 360 | Access refused | | | | | W6 | |
| HR-15 | Inactive employee | `uat.inactive` | Open synthetic appraisal | Attempt sign-in and appraisal access | Employee access refused; history retained for HR | | | | | W2 / B7-2 | |
| HR-16 | HR | `uat.hr` | Mixed synthetic cycle | Compare report totals with the synthetic list | Totals reconcile; no ranking | | | | | B7-1 | |
| HR-17 | HR | `uat.hr` | Exceptions | Open exception queue | No supervisor, inactive open appraisal, and missing competency are listed | | | | | W7, Q2 | |
| HR-18 | HR | `uat.hr` | Notification case | Trigger one in-app notice; retry | One delivery; no mail to ordinary employees | | | | | B7-N1 | |
| HR-19 | Any | completed record | `UAT-2040` | Attempt ordinary edit | Edit refused; stored score shown | | | | | History | |
| HR-20 | HR | `uat.notech` | Missing technical competency | Attempt scored Mid-Year or sign-off | Action refused and exception listed | | | | | Q2 / W3 | |

Signature, HRMIS, and email steps that need an external system stay Deferred if the sandbox, read-only directory, or mail allow-list is not available. Deferred is not a pass.

## 6. HR policy decision pack

`docs/batch8c-hr-decision-pack.md`. No item is marked approved.

## 7. Business configuration register

Do not enable these in production during Batch 8C. Current setting for every row is off, except where noted.

| Switch | Current setting | Business purpose | Required approval | Expected behaviour when on | Activation | Regression | Rollback |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `WORKPLAN_SUBMIT_APPROVAL_ENABLED` | Off | Submitter may record explicit agreement at submission | B6-1 | Other party still approves the same revision | Set to `true` after the decision is recorded; restart | E2E-01b | Set off and restart |
| `NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED` | Off | Supervisor data-entry delegate | W1 | Delegate cannot approve, sign, or finalise | Set to `true` and rebuild | E2E-09 | Set off and rebuild |
| `HR_RETURN_FOR_CORRECTION_ENABLED` | Off | HR return of a signed appraisal | B6-3 | Assessment or signature correction can return to supervisor | Set to `true` after the decision; restart | E2E-16b | Set off and restart |
| `APPRAISAL_CANCELLATION_ENABLED` | Off | HR cancellation with a reason | W2 | HR can cancel up to Manager Review if no agreement is open | Set to `true` after the decision; restart | Cancellation tests | Set off and restart |
| `EMPLOYEE_SYNC_SCHEDULE_ENABLED` | Off | Scheduled employee sync | MIS and HR operations approval | Cron runs sync only with the scheduler secret | Set to `true` only in Batch 8D if approved | Sync run tests | Set off |
| `EVIDENCE_COLLECTION_ENABLED` | Off | Graph evidence collection | Privacy approval | Collection routes operate | Do not enable in 8C | Disabled-route tests | Leave unset |
| `ENABLE_UAT_CREDENTIALS` | Must stay off in production | Non-production UAT password sign-in | UAT environment approval | Test login form available outside production | Enable only on the isolated UAT deployment | Login tests | Disable after UAT |
| Reminder schedule | Listed in hosting schedule; live state unverified | Daily appraisal reminders | Batch 8D confirmation | Reminders run for the open cycle | Do not change during 8C | Reminder dry-run | Leave unchanged until 8D |

## 8. UAT issue register

No formal UAT issue has been raised, because formal testing has not started.

| Id | Class | Summary | Scenario | Status |
| --- | --- | --- | --- | --- |
| UAT-I-00 | External integration dependency | Local isolated UAT is operational. Remote HR access is not available | All | Local UAT can start. Remote HR remains blocked |
| UAT-I-01 | External integration dependency | Live Entra, HRMIS, Adobe, email, and AchieveIt are unverified | HR-07, HR-11, HR-18 | Open. Does not block script preparation |
| UAT-I-02 | Policy clarification | Mandatory HR decisions remain open | HR-06, HR-09, HR-20 | Open. Current behaviour stays in force |

New findings from HR testers should be added here. Suggestions that are not required for the approved process stay as enhancement requests and are not implemented automatically.

## 9. HR operational exception register

These are production counts from the earlier read-only inspection. They are not assumed to be separate employees. Batch 8C does not change them. Batch 8D may execute only an authorized list after HR decides.

| Exception | Count | Overlap | Review procedure | Decision needed | 8D execution list |
| --- | --- | --- | --- | --- | --- |
| Open appraisals without supervisors | 8 | Unknown | HR opens the exceptions report and confirms the correct supervisor. Preview only in 8C | W7 | Reassign only named records after HR confirmation |
| Inactive employees with open appraisals | 7 | Unknown | Confirm departure. Leave the appraisal open while cancellation is off | W2 / B7-2 | Cancel or otherwise close only if HR approves that action |
| Appraisal past planning with no frozen management track | 1 | Unknown | HR runs the read-only backfill preview | Q10 / W8 | Write a track only after preview approval |
| Stale employee synchronisation run | 1 | Not an employee count | Leave the log row. Do not start a production sync in 8C | Later authorized sync | Next authorized sync marks a stale run interrupted |
| Delegation record | 1 | Unknown | Leave the row. Delegation remains off | W1 | No action while the switch stays off |

## 10. Role-based user guides

`docs/batch8c-user-guides.md`.

## 11. External integration acceptance checklist

| Integration | Local evidence | Staging evidence | Remaining requirement | Credential or identity | Owner | Acceptance procedure |
| --- | --- | --- | --- | --- | --- | --- |
| Microsoft Entra ID | Session and role tests | None | Test-account sign-in and inactive-account check | Designated test accounts | MIS and identity administrator | Sign in each UAT role on the isolated deployment |
| Dynamics HRMIS | Sync, pagination, and failure tests with mocks | None | Read-only mapping of employee, supervisor, department, division | Read-only HRMIS credentials | MIS | Preview sync; confirm no write |
| Adobe Sign | Lifecycle and webhook tests with mocks | None | Sandbox send, sign, decline, cancel, and webhook authentication | Sandbox account | MIS and Adobe administrator | One sandbox agreement through completion and one cancel |
| Microsoft Graph email | Retry and duplicate tests with mocks | None | One message to an allow-listed mailbox | Test mailbox and allow-list | MIS | Send one notice; retry; confirm no duplicate |
| AchieveIt | Authorization tests | None | Rotated credential; do not use an old compromised secret | Rotated AchieveIt credential | MIS | Authorized read of the plan |
| Scheduled operations | Cron authentication and disabled-sync tests | None | Confirm production reminder schedule; keep unapproved jobs off | Hosting access | MIS | Inspect schedule; do not activate new jobs in 8C |
| Graph evidence collection | Routes return 404 while disabled | None | Privacy approval | None until approved | HR and privacy owner | Leave disabled |

No integration is live-accepted.

## 12. Updated release candidate

The previous verified candidate remains `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee`. The proposed UI candidate is `f33452ceb9d0a1a938d27ac32ff8bcf8dd7b929d`. Formal HR columns stay blank. Production was not deployed.

## 13. Updated outstanding action register

`docs/outstanding-action-register.md`.

## 14. Formal HR acceptance template

HR completes this only after formal testers have recorded results.

| Item | HR entry |
| --- | --- |
| Environment used | |
| Testers and dates | |
| Mandatory workflows completed | Yes / No |
| Official scores accepted | Yes / No |
| Permissions accepted | Yes / No |
| Exception handling accepted | Yes / No |
| Mandatory decisions recorded | Yes / No |
| Critical or high defects remaining | |
| Deferred integration scenarios | |
| Decision | Accept / Conditional accept / Reject |
| Conditions, if any | |
| Approver name and date | |

MIS must not complete the decision line on HR's behalf.

## 15. Remaining prerequisites for Batch 8D

Production execution still requires explicit authorization. Before production release:

- Formal HR acceptance, or a recorded conditional acceptance.
- Mandatory HR decisions recorded.
- Isolated UAT completed, with deferred integrations either verified or formally deferred by the owner.
- Production backup confirmed.
- 0079 change authorized.
- Residual security risks accepted.
- Production exception execution list approved.

## Human handover

The operational handover is `docs/batch8c-handover.md`.

1. MIS keeps the isolated Docker-free UAT environment available, or later provides an isolated remote database, then runs the reusable startup procedure.
2. HR leadership records the mandatory decisions.
3. HR testers execute the formal scripts and complete the acceptance template.
4. MIS updates the issue register only from recorded findings.

## Verdict

The Docker-free isolated UAT environment is operational at `http://localhost:3000`. Formal HR UAT remains pending: HR testers have not participated.

The reusable startup procedure, synthetic seed, decision pack, guides, and scripts are ready. Automated rehearsal and technical browser checks are not business acceptance.
