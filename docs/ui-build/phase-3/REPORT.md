# Phase 3 report: appraisal details

Phase 2 is committed as `108c62b`. This phase stayed on `production-readiness`. Nothing was pushed. The approved Phase 2 visibility change is treated as expected.

Isolated UAT only: app `http://localhost:3000`, database `127.0.0.1:54329` / `dbj_uat`, API `http://127.0.0.1:54321`. Before the browser session, `inet_server_addr()` was `127.0.0.1/32`. Accounts and people shown are synthetic.

## Screens

Appraisal details now use the page header, `AppraisalProgress`, and scrolling tabs. At 1440 the eight labels fit. At 768 and 390 the page shows “Step N of 8” and the next step. At 390 the tabs scroll and the right-edge cue is visible.

The draft bottom bar shows total weight, why Submit for Approval is disabled, Save, and the stage action. The blocker list opens from “Show 4 incomplete items” and includes “Add at least one objective”. Supervisor review keeps Accept all in the workplan code, rating controls, and supervisor comments without an extra click. At 1440 the 1–10 control stays on one row. At 768 and 390 the competency rows stack so the ratings are not clipped.

The historical summary shows 65.4 once as the official score, then the component table, then the grade definitions. The official note is unchanged: “The Final Score is the official appraisal result. The Mid-Year Score is a checkpoint and is not averaged into it.” The total row still shows 65.4% as the weighted actual. Pending Sign-off with no agreement shows “No sign-off agreement has been created for this appraisal.” A completed appraisal hides Generate PDF and shows supervisor comments read-only. HR Review keeps Record a correction and a disabled Mark as Complete.

On these screens the display word is Supervisor, including Supervisor Review. Roles, stored values, and code names were not renamed.

Images are in `docs/ui-build/phase-3/`.

## Tests changed because the design was meant to change

- `appraisal-page-shell`, `midyear-substatus`, `ui-foundations`, `ui-primitives`, `workplan-approval-panel`: Supervisor Review wording and the progress bar.
- `submit-for-approval-ux`: blockers stay closed until opened from the bar; empty draft says “Add at least one objective”.
- `summary-tab`: the official score is not repeated in the table footer.
- `signoffs-tab`: signer role Supervisor; completed sign-off is read-only.
- `competency-comment-display`, `competency-grid`, `competency-sections`, `competency-compact-ui`: Supervisor Rating, visible comments, compact 1–10 control, and stacked rows below 1024px. The weight column is 6% so the rating row fits.
- `team-hierarchy-rows`: nested status text is “supervisor review”.
- `tests/lib/workplan-groups.test.ts`: linked, unlinked, and mixed rows. Display grouping only.

Permissions, workflow, and scoring tests were not weakened.

## Checks

- Type check: passed
- Lint: 0 errors, 13 warnings, same as baseline
- Tests: 152 files, 2,779 passed
- Build: passed
- `lib/appraisal-access.ts`: unchanged

## Functionality compared with `64aad0a`

`64aad0a` was exported to a temporary folder outside the repo. This branch was not switched. The same isolated UAT calls were run on the current app and on that export.

Changed since `64aad0a` under `app/api/`, `lib/`, `middleware`, and `supabase/`:

- `app/api/admin/cycles/route.ts`, `app/api/cycles/route.ts`, `app/api/me/route.ts`, `app/api/reporting/direct-reports/route.ts` — earlier approved fixes, not Phase 3
- `lib/appraisal-completion.ts` — empty draft blocker text only
- `lib/appraisal-status-display.ts` — Supervisor Review label
- `lib/workplan-groups.ts` — new display helper
- `lib/auth.ts`, `lib/breadcrumb.ts`, `lib/department-head.ts`, `lib/design-tokens.ts`, `lib/display-date.ts`, `lib/midyear-config.ts`, `lib/midyear-display.ts`, `lib/nav-active.ts`, `lib/org-chart-access.ts`, `lib/org-chart-data.ts`, `lib/org-chart.ts`, `lib/role-display.ts` — earlier phases
- `middleware.ts`: unchanged
- `supabase/`: no migration or schema change. `supabase/.temp/` is untracked and was left uncommitted

23 recorded calls matched except the approved empty-workplan wording. Completion stayed 200. Submit stayed 422 with “Cannot submit for approval — not all sections are complete.” The employee draft save returned 200; afterwards the appraisal was still DRAFT and `workplan_items` was still 0. Historical summary `totalPoints` was 65.4 and the grade was E on both. PDF preview matched: 17,830 bytes, SHA-256 `db07e51489cc3a9274bf8ab413f605f6c19dc5a3c42f17877e105371a6ec1ede`. Excel export returned 404 “No workplan objectives to export” on both, because the UAT workplans are empty.

Access checks that were run: the employee opening the supervisor-review appraisal returned 403 on both; the administrator without the HR role opening the historical summary returned 403 on both; the employee PDF preview of the historical appraisal returned 403 on both. The department head GET of the employee draft summary returned 200 on both. That employee is in Finance, so this was not an outside-department denial.

## Not checked

- Successful submit, return, approve, self-assessment, accept or adjust, competency save, comment save, and sign-off send. Those would change workflow state or send a signature request.
- Live workplan grouping and Accept all. Isolated UAT has 0 `workplan_items` and 0 `department_objectives`, and no existing UAT script seeds them. Grouping is covered by the unit test. Accept all is covered by `tests/components/final-review-workplan.test.ts`.
- An existing competency comment shown without a click. The manager-review comments in UAT were empty. The comment fields themselves render without an extra click.
- Excel file bytes with objectives.
- Keyboard use of Save, and contrast remeasurement.
- Department-head denial for an appraisal outside the department. The compared draft belongs to Finance.

## Manager wording left unchanged

PDFs still say Manager, Mgr, and Manager Comments in `lib/pdf/appraisal-template.html`. Emails still say Manager review pending or overdue, Open Manager Review, and returned to Manager Review in `lib/email-templates.ts`. API and notification text still includes “manager rating(s) missing”, sign-off return messages, `lib/signoff-agreements.ts`, and `lib/signoff-reconciliation.ts`. Later-phase screens still say Manager, including check-ins, dashboard, performance history, and the profile “Line Manager”.
