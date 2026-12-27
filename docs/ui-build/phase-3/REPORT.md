# Phase 3 report: appraisal details

Phase 3 stayed on `production-readiness`. The Phase 3 screen commit is `a43e86d`. This proof did not start Phase 4, did not push, and did not amend `64aad0a`.

Isolated UAT only: app `http://localhost:3000`, database `127.0.0.1:54329` / `dbj_uat`, API `http://127.0.0.1:54321`. Before restore and before the server work, `inet_server_addr()` was `127.0.0.1/32` and `current_database()` was `dbj_uat`. Adobe Sign, Azure mail, and `CRON_SECRET` stayed unset. No email and no signature request was sent.

## Backup

A full JSON copy of the local UAT database was saved outside the repo at `C:\Users\dwalters\AppData\Local\Temp\uat-backups\original`. `pg_dump` is not in the portable Postgres bin, so the copy is a table dump. The copy was restored onto `dbj_uat_restore_check`, counts matched, and that scratch database was dropped. The live database still had 13 appraisals and 0 `workplan_items`.

The prepared state was saved at `C:\Users\dwalters\AppData\Local\Temp\uat-backups\prepared` and restored before each process run, with 0 count mismatches.

When this proof finished, the original copy was restored onto `dbj_uat`. `inet_server_addr()` was `127.0.0.1/32`, all 64 table counts matched the original copy, `workplan_items` was 0, and SYN-EMP-01 was DRAFT again.

## Prepared content

Signed in as synthetic users, the app created the test content. Nothing was written to the database directly, and no seed script was added to the repo.

HR uploaded a synthetic operational plan through `/api/operational-plan/upload`. That created 1 corporate objective and 2 divisional objectives. The employee then saved 6 objectives on the draft appraisal: 3 linked to a divisional objective and 3 not linked. Each objective used long text. Weights were 20, 20, 15, 15, 15 and 15, total 100%. Core and productivity weights were saved so each category totalled 100%. One technical competency was added with weight 100%. Completion then returned `canSubmit: true`.

These items could not be created through the app:

- A manager with exactly 4 direct reports. Reporting lines come from the synthetic HRMIS fixture. The app has no screen that adds a reporting line. SYN-HOD-01 has 1 report, SYN-MGR-01 has 10, and SYN-EMP-02 has 1.
- A draft Leadership tab. SYN-EMP-01 is not on the management track. SYN-EMP-02 is already IN_PROGRESS and has 0 leadership rating rows.
- A sign-off agreement. Isolated UAT has 0 `appraisal_signoffs` and 0 `appraisal_agreements`. Creating one would send a signature request, which stayed off.

## Process comparison

`64aad0a` was exported to `C:\Users\dwalters\AppData\Local\Temp\ams-64aad0a`. This branch was not switched. The prepared backup was restored before the `64aad0a` run and before the HEAD run. IDs and times were ignored. Every recorded step matched.

| Step | Data sent | Response | Records saved | Same or different |
| --- | --- | --- | --- | --- |
| Refuse weights not 100%: save | Weights 10, 20, 15, 15, 15, 15 | 200 | Still DRAFT. Six items saved with those weights. 3 linked, 3 not linked | Same |
| Refuse weights not 100%: submit | Empty submit | 422. Cannot submit for approval — not all sections are complete. Workplan weights total 90% | Still DRAFT. Weights unchanged | Same |
| Save workplan | 6 items, weights 20, 20, 15, 15, 15, 15 | 200 | Still DRAFT. Weights saved as sent | Same |
| Submit | Empty submit | 200 | PENDING_APPROVAL | Same |
| Refuse submitting twice | Empty submit | 409. Cannot submit while Pending Approval | Still PENDING_APPROVAL | Same |
| Refuse wrong role | Employee approve as MANAGER | 403. Not allowed to approve as the supervisor | Still PENDING_APPROVAL. No new approval | Same |
| Return with a reason | Please clarify the second objective before approval. | 200 | DRAFT | Same |
| Amend | Second objective major task changed | 200 | DRAFT. Amended text saved | Same |
| Resubmit | Empty submit | 200 | PENDING_APPROVAL | Same |
| Approve employee | Role EMPLOYEE | 200 | Still PENDING_APPROVAL. 1 approval | Same |
| Approve supervisor | Role MANAGER | 200 | IN_PROGRESS. 2 approvals | Same |
| Check-in create | SYNTHETIC quarterly check-in, QUARTERLY | 200 | IN_PROGRESS. 1 check-in | Same |
| Check-in save | 6 responses | 200 | IN_PROGRESS. 1 check-in | Same |
| Mid-Year start | MIDYEAR | 200 | IN_PROGRESS. 2 check-ins | Same |
| Mid-Year employee submit | 6 results and 11 ratings | 200 | IN_PROGRESS | Same |
| Mid-Year supervisor review | 11 ratings | 200 | IN_PROGRESS | Same |
| Mid-Year complete | COMPLETE | 200 | IN_PROGRESS | Same |
| Start self-assessment | Empty | 200 | SELF_ASSESSMENT | Same |
| Save results with one missing | First objective left blank; the other five set to 80 | 200 | SELF_ASSESSMENT. First actual still empty | Same |
| Refuse missing result | Empty submit | 422. Workplan: 1 objective incomplete, plus the competency ratings still missing at that point | Still SELF_ASSESSMENT | Same |
| Save self-assessment results | Actual 80 on all 6 | 200 | SELF_ASSESSMENT | Same |
| Save employee competency ratings | Rating 7 on 10 factors | 200 | SELF_ASSESSMENT | Same |
| Save employee technical rating | Rating 7 | 200 | SELF_ASSESSMENT | Same |
| Self-assessment submit | Empty | 200 | MANAGER_REVIEW | Same |
| Accept one result | Accept task 1 | 200 | Task 1 ACCEPTED, manager result 80 | Same |
| Adjust one result | Manager actual 60 on task 2 | 200 | Task 2 OVERRIDDEN, manager result 60 | Same |
| Enter a zero | Manager actual 0 on task 3 | 200 | Task 3 OVERRIDDEN, manager result 0 | Same |
| Accept remaining results | Accept tasks 4, 5 and 6 | 200 | Those three ACCEPTED at 80 | Same |
| Rate competencies and add comments | Rating 8 on 10 factors, with comments | 200 | MANAGER_REVIEW | Same |
| Rate technical competency | Rating 8 | 200 | MANAGER_REVIEW | Same |
| Summary | Read | 200. Final score 68.8, grade E, complete | Still MANAGER_REVIEW. Sign-off was not sent | Same |
| Excel export | Read | 200. 27,388 bytes | No further status change | Same |
| PDF preview | Read | 200. 31,769 bytes | No further status change | Same |

Final scores matched: `totalPoints` 68.8, `overallGrade` E, `overallPct` 68.8, `complete` true. The employee self-assessment view on the same summary was 77 and grade D on both runs. Excel cell contents matched. PDF preview matched after IDs and ISO times were ignored: SHA-256 `26cec41cd9af620d03105e9d7150406d70968caa3b14aa6f31a13a22edc76628`.

No difference needed approval.

## Bottom bar

Live checks used the prepared draft, signed in as the synthetic employee.

- Workplan: the first major task was changed and the bottom Save was double-clicked. One POST to `/workplan` was sent. After reload, only that marker remained.
- Core: Professionalism 21 and Communication 19 were saved once. Reload kept those weights and left the other tabs unchanged.
- Technical: the competency name was changed and saved once. Other tabs were unchanged.
- Productivity: Planning 22 and Effective Time Management 18 were saved once. Other tabs were unchanged.
- Leadership live save was not checked. See Not checked.
- Changing the workplan and opening Core opened the existing Unsaved changes dialog. The typed text stayed in the field. `64aad0a` already has that dialog, so this is not worse.
- A forced workplan save failure showed the error. The typed text stayed, and it was not written.
- Draft Summary and Audit trail hid Save. Historical Complete tabs hid Save. Manager-review HR Actions, Summary and Sign-offs hid Save.

Automated tests cover each editable tab, including Leadership, the unsaved-tab warning, double Save, double Submit, a failed save, and a read-only tab with no Save.

After the display fixes, the prepared backup was restored and save plus a concurrent double submit were repeated on HEAD. Save returned 200. The two submits returned 200 and 409. One audit row said Submitted for approval. Weights stayed 20, 20, 15, 15, 15 and 15.

## Display fixes

- Sign-offs and the other appraisal tabs stay inside the page at 1440. The pending Sign-offs page has no sideways scroll and no empty strip under the tab.
- An expanded team stays under its own manager. Nested cards keep the 260px width when the chart is in the row layout, and the connector stops at the card edge.
- The draft workplan has no Save at the top. Both Add Objective buttons are outlined. The bottom Save is outlined. Submit for Approval is the black button.
- On a completed appraisal, all 8 progress bars are green.

## Screenshots

Full-page images with the prepared content are in `docs/ui-build/phase-3/`. The 390px files are 390px wide.

| File | Size |
| --- | --- |
| `employee-workplan-1440.png` | 1440×1531 |
| `employee-workplan-390.png` | 390×1750 |
| `supervisor-result-review-1440.png` | 1440×4184 |
| `supervisor-result-review-390.png` | 390×4683 |
| `supervisor-competencies-1440.png` | 1440×1290 |
| `supervisor-competencies-390.png` | 390×3105 |
| `summary-1440.png` | 1440×1535 |
| `summary-390.png` | 390×1909 |
| `signoffs-1440.png` | 1440×900 |
| `signoffs-390.png` | 390×844 |
| `expanded-team-1440.png` | 1440×2591 |
| `expanded-team-390.png` | 390×2892 |

The competency images were taken in Supervisor Review before the supervisor ratings were saved, so the employee ratings and comments are visible and the supervisor ratings are still unselected. Summary shows 68.8 and grade E. Sign-offs shows the pending appraisal with no agreement, because no agreement exists and a signature request was not sent.

The expanded-team images show the department head chart. That manager has 1 direct report. Expanding that report shows 10 people, and expanding SYNTHETIC Manager Track shows 1 report. A 4-person team was not available.

At 390 the workplan table scrolls sideways so the weight and action columns can be reached. The page itself does not scroll sideways.

## Checks

- Type check: passed
- Lint: 0 errors, 13 warnings, same as baseline
- Tests: 154 files, 2,792 passed
- Build: passed, with UAT settings. The build output contains `http://127.0.0.1:54321`
- Build warnings already present: React 18 deprecation, and `middleware` should become `proxy`

## Not checked

- Leadership live save, reload, and “only that tab” on a real Leadership form. No management-track draft exists, and one cannot be created through the app.
- An expanded team of exactly 4 reports, in the 260px row layout, on a live chart. No synthetic manager has 4 reports, and a reporting line cannot be added through the app. The row-layout case is covered by `tests/components/org-chart.test.ts`.
- A populated Sign-offs agreement, signature, or Adobe send.
- Keyboard use of the bottom Save, and contrast remeasurement.
- Browser Cancel on the unsaved dialog. Cancel changed the dialog text from switching tabs to leaving. Escape closed it and kept the typed text.

## Earlier Phase 3 notes

The screens, Supervisor wording, and the first empty-UAT comparison are unchanged from the `a43e86d` report, except where this proof replaced them. PDFs still say Manager. Email and API text still say manager where they did before. `lib/appraisal-access.ts` was not changed in this proof.

## Part A layout rebuild

The workplan, supervisor results, competencies, summary and bottom bar were rebuilt to the layout requested for this run. Fields, actions, handlers, validation and saved values stayed the same. The prepared backup with 6 objectives was restored first. `inet_server_addr()` was `127.0.0.1/32`.

### Process comparison

The full comparison from this report was run again after the layout change. The prepared backup was restored before the HEAD run and before the `64aad0a` run. Every step matched, including saved records, summary 68.8 and grade E, Excel cell contents, and PDF preview bytes.

### Scores before the supervisor rates

On supervisor review, before any supervisor rating, each competency row shows a score and the section total shows 70.0. The row score uses the supervisor rating when one exists, and otherwise the employee rating: `manager_rating_code ?? self_rating_code`, then the rating-scale value times the weight. `64aad0a` uses the same fallback in `CoreCompetenciesSection`, `ProductivitySection` and `LeadershipSection`.

The workplan Result column shows points before the supervisor has verified a result. The displayed result stays blank until a supervisor result exists. The points use `row.mgr_result ?? calcMgrResult(row) ?? row.actual_result`. `calcMgrResult` uses only the supervisor's entered figure. When that is empty, the points fall back to the employee's `actual_result`. `64aad0a` also showed the employee's points in the Points column when no supervisor result existed. The official Summary does not use that fallback: before supervisor ratings it says scores will appear once ratings are entered, and the component rows say 0 assessed.

### Mockup differences

| Screen | Remaining difference | Reason |
| --- | --- | --- |
| Workplan | Group titles are the synthetic divisional objectives, and each task still has link, change and remove controls under the major task | The mockup sample plan is grouped by named objectives. The live plan is grouped by the saved links. The controls stay because linking is an existing action, and the repeated Corporate and Divisional columns were removed. |
| Workplan | Target still has the unit and "change type" | Those are existing fields, not part of the mockup sample. |
| Workplan | Import from Excel and Download Excel are plain outline buttons, and Add objective appears once | Matches the requested layout. The mockup also shows a filled Add objective; the app keeps one outline Add objective so Submit for Approval stays the only black button. |
| Workplan | Bottom bar says Save and Submit for Approval, and shows total weight | The bottom Save replaced the section save. The mockup label "Save workplan" was not copied. |
| Workplan | Progress bar, tabs and page header follow the Phase 3 shell, not the mockup header | The shell was already built. This run changed the table layout. |
| Supervisor results | Status says Supervisor Review, and the result column also shows points | On-screen wording for this run is Supervisor. Points were kept because they are an existing value. |
| Supervisor results | "Your result" starts empty, with Accept beside it and "Not verified yet" beneath | The saved supervisor figure stays empty until Accept or an entered value. The mockup sample shows a filled 80%. |
| Supervisor results | Show more, evidence, Mid-Year, Go to next outstanding, and Accept all stay | Those actions were already on the screen and were kept. |
| Supervisor results | Progress reads 0 / 17 fields | That count comes from the existing completion check, not the mockup's 1 of 3. |
| Competencies | Supervisor rating uses the 1-10 control, and the comment field stays visible under it | The comment must stay visible. The mockup uses a compact "Add comment" and a selected black rating. The employee comment now sits under the employee rating, so the two no longer share one line. |
| Competencies | Score shows 14.0 before the supervisor rates | Same fallback as `64aad0a`. See Scores before the supervisor rates. |
| All tabs | Only the bottom Save remains. Summary has no Save | Summary is read-only. |
| Below 768px | Workplan, results and Summary stack as labelled cards. Ratings use two rows of five. The bottom bar puts the message on its own line | Matches the requested small-screen layout. Tabs still scroll sideways, with the existing cue, so every tab can be reached. |

### Screenshots

`draft-workplan-1440.png`, `draft-workplan-390.png`, `draft-core-competencies-1440.png`, `draft-core-competencies-390.png`, `review-workplan-1440.png`, `review-workplan-390.png`, `review-core-competencies-1440.png`, `review-core-competencies-390.png`, `review-summary-1440.png`, `review-summary-390.png`.

At 1440 and 390 the measured page overflow was 0. After scrolling, Your result stayed above the bottom bar. The result input and Accept sit side by side, with the status beneath.

### Checks

- Type check: passed
- Lint: 0 errors, 13 warnings
- Tests: 154 files, 2,791 passed
- Build: passed, with UAT settings. The build output contains `http://127.0.0.1:54321`
- Keyboard: Tab reached the bottom Save on supervisor review. Focus used the browser outline.
- Contrast: header text 4.63:1, "Not verified yet" 5.93:1, Save text 19.44:1. The supervisor result input border measured 1.32:1 and the Save border measured 1.49:1, both below 3:1. Those borders were already on the screen.

### Tests changed

Visible layout changed, so these tests now look for the new headers, one Add objective, the bottom Save, and no section Save button: `workplan-draft-actions`, `submit-for-approval-ux`, `appraisal-page-shell`, `final-review-workplan`, `actual-ytd-input`, `competency-grid`, `competency-compact-ui`, `competency-comment-display`. Permission, workflow and scoring assertions were not weakened.
