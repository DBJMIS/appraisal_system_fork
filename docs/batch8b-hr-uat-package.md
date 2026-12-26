# Batch 8C HR UAT package

This programme uses synthetic identities and synthetic appraisal records. Initial UAT does not require actual employee appraisal records. Policy switches stay off unless HR has recorded the decision in `docs/hr-decisions.md`.

UAT is formal HR business acceptance. Local automated tests are supporting evidence only. They are not a substitute for these scenarios.

## Synthetic identities

| Identity | Role | Purpose |
| --- | --- | --- |
| `uat.employee` | Employee | Planning, self-assessment, signature, dispute |
| `uat.supervisor` | Supervisor | Workplan agreement, assessment, KPI acceptance, sign-off send |
| `uat.hod` | Head of department | Oversight and final signature where the signer chain requires it |
| `uat.hr` | HR | Cycle administration, exceptions, corrections, finalisation, reports |
| `uat.hr2` | Second HR officer | Four-eyes checks if HR later requires them. Not required while B6-4 is open |
| `uat.admin` | System administrator | Confirm appraisal content is refused |
| `uat.inactive` | Inactive employee | Confirm access ends and history remains |
| `uat.nonsupervisor` | Employee with no supervisor | Exception handling |

Create these as test accounts in the UAT tenant. Do not modify ordinary employee identities. Use a synthetic cycle, for example fiscal year `UAT-2041`.

## Common prerequisites

- Isolated UAT application and database, not the production employee records.
- Entra test accounts mapped to the synthetic identities, or another approved UAT sign-in method.
- Policy switches off: workplan submit approval, HR return, cancellation, delegation, scheduled employee sync, evidence collection.
- Adobe sandbox, or a recorded decision that signature scenarios wait for that sandbox.
- Notification tests use an approved test mailbox and recipient allow-list, or remain in-app only.

## Scenarios

| Id | User role | Required test data | Prerequisites | Actions | Expected result | Evidence | HR policy | Pass criteria |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UAT-01 | Employee | One draft appraisal with competencies | Cycle open; employee signed in | Enter objectives and weights; save; submit workplan | Status becomes pending approval. No approval is recorded by submit alone | Screenshot of status and audit | B6-1 remains off | Plan cannot proceed without both approvals |
| UAT-02 | Employee and supervisor | Submitted workplan | UAT-01 passed | Each party approves the same revision | Appraisal moves to in progress. Management track freezes | Approval records and status | W8 / Q10 | Both approvals exist for the same revision |
| UAT-03 | Supervisor | Submitted workplan | UAT-01 | Return the workplan with a reason; employee amends and resubmits | Approvals clear. A new revision must be approved again | Return reason and new revision | W4 | Old approvals do not carry forward |
| UAT-04 | Employee and supervisor | Approved workplan; Mid-Year required | Mid-Year window open | Complete Mid-Year ratings and results | Mid-Year snapshot is stored and not recalculated later | Snapshot identifier and displayed score | Q5 | Snapshot remains after later edits are refused |
| UAT-05 | HR or supervisor | Completed Mid-Year | UAT-04 | Reopen the Mid-Year review with a reason | Previous Mid-Year revision is kept. A new review can be completed | Revision history | None beyond existing Mid-Year rules | Earlier revision remains readable |
| UAT-06 | Employee | Appraisal in progress after Mid-Year | UAT-04 | Complete self-assessment and submit | Supervisor assessment can start. Employee cannot edit supervisor fields | Submitted assessment | B6-5, B6-8 | Submit refused if required ratings are missing |
| UAT-07 | Supervisor | Submitted self-assessment | UAT-06 | Enter or accept KPI results; complete ratings | Each accepted or overridden objective is recorded. Employee figures stay unchanged | KPI acceptance rows | B6-9 | Assessment cannot finish with unverified objectives |
| UAT-08 | Supervisor | Non-management appraisal ready for score | UAT-07 | Review provisional score; send for signature | FINAL snapshot is written and linked to the agreement | Snapshot id on the agreement | Q1-Q4, Q12 | Send refused if the official score cannot be stored |
| UAT-09 | Supervisor | Management-track appraisal | Direct reports exist in the test directory | Complete leadership ratings and send for signature | Score uses the frozen management track | Track flag and score breakdown | W8 / Q10 | Non-management weights are not used |
| UAT-10 | Employee, supervisor, HOD | Agreement out for signature | Adobe sandbox or approved substitute | Sign in chain order | Appraisal reaches HR Review only after the stored chain is signed | Agreement status and signer timestamps | W9 | Wrong signer or incomplete chain does not advance the appraisal |
| UAT-11 | Employee | Agreement out for signature | UAT-08 | Dispute with a comment | Agreement is withdrawn. Appraisal returns for correction. FINAL snapshot is superseded | Dispute comment and status | B6-3 for later HR return | Signed document is not treated as current |
| UAT-12 | HR | Appraisal in HR Review with a defect | Signed agreement | Record a correction; attempt completion | Completion is refused while the correction is open | Correction record | B6-3, B6-4 | Appraisal remains in HR Review |
| UAT-13 | HR | Signed appraisal with linked FINAL snapshot | No open correction | Complete the appraisal | Status becomes complete. Stored score is the linked FINAL | Completion note and official score | W10, B6-11 | Completion refused if the snapshot link is missing or different |
| UAT-14 | Head of department | Completed and open appraisals in the department | HOD mapped in the test directory | Open department oversight | Head sees department progress. Grades appear only after completion. Own appraisal is excluded | Oversight page | W6 | No 360 detail and no other department's records |
| UAT-15 | HR and employee | One completed synthetic appraisal | UAT-13 | Reopen the historical record | Completed record is read-only. Official score is the stored FINAL | Historical view | None | Later configuration does not recalculate the stored score |
| UAT-16 | HR | Synthetic cycle with mixed statuses | Reports available | Run HR reports and analytics | Counts match the synthetic records. No ranking list appears | Report export or screenshots | B7-1 | Administrator without HR cannot open the reports |
| UAT-17 | HR | Synthetic directory extract | Read-only HRMIS or a synthetic file | Preview employee sync; do not run a production sync | Preview shows identity, supervisor, department, and division mapping | Preview output | None | No production HRMIS write. Pagination and a failed page do not deactivate employees |
| UAT-18 | HR | Appraisal that should notify the supervisor | Test mailbox or in-app only | Trigger one reminder or workflow notice | One notice is created for the resolved recipient. A retry does not create a second delivery | Delivery row | B7-N1 | No mail to ordinary employees |
| UAT-19 | HR | Employee with no supervisor; inactive employee with an open appraisal | Synthetic exceptions | Open the exceptions report; reassign a supervisor on the synthetic record | Exception is listed. Reassignment is audited. Inactive history remains | Exception report and audit | W7, W2, B7-2 | Production exception rows are not used |
| UAT-20 | Administrator | Same synthetic cycle | Admin signed in | Attempt to open HR reports, appraisal lists, and 360 results | Access is refused | Refusal screenshot | W6 | Administrator role does not reveal appraisal content |

## Acceptance

A scenario passes only when the expected result, evidence, and pass criteria are all met. A failed control, a missing audit row, or a live production write is a fail.

HR records pass or fail for each scenario. Open policy items do not fail a scenario that correctly keeps the related switch off.
