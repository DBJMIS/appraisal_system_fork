# Phase 6 report: consistency and release evidence

Phase 6 stayed on `production-readiness`. Nothing was pushed. The design-system commit is `f33452c`. Phase 5 remains `8f54be1`.

Isolated UAT only: app `http://localhost:3000`, database `127.0.0.1:54329` / `dbj_uat`. Before the checks, `inet_server_addr()` was `127.0.0.1/32`. Adobe Sign, Azure mail, and `CRON_SECRET` stayed unset. No email and no signature request was sent.

## What changed

Remaining hardcoded screen colours now use `--ds-*` tokens. Login uses the shared Input and Button. The confirmation dialog uses the shared Textarea and Button. Unused `alert` and `separator` components were removed. `DESIGN.md` records the tokens, components, rules and exceptions. ESLint rule `design-system/no-raw-controls-or-hex` blocks a raw control or a hardcoded colour outside `components/ui/`.

Justified exceptions:

- Microsoft sign-in mark colours on `/login`
- Chart.js colours in `ScoreDistributionChart.tsx` and `lib/dashboard-hr-stats.ts`
- File-type colours in `evidence-icons.ts`
- Native controls that still keep existing handlers, listed in `eslint.config.mjs`
- Dynamic inline styles for widths, hover borders, chart sizes and the login background

Impeccable is not installed, so its audit and polish were not run.

## Screenshots

After images at 1440 and 390: `after-login`, `after-dashboard-employee`, `after-draft-workplan`, `after-dashboard-supervisor`, `after-review-workplan`, `after-department`, `after-dashboard-hr`, `after-admin-cycles`. The Next.js badge was hidden. Measured page overflow was 0 on each captured screen.

The supervisor review workplan for SYNTHETIC Awaiting Assessment has no objectives in the prepared data, so that screen shows the empty state. The draft workplan shows the six prepared objectives.

## Checks

- Type check: passed
- Lint: 0 errors, 13 warnings
- Tests: 154 files, 2,791 passed. Two earlier full runs failed the dialog focus test under load; the file passed alone and the next full run passed.
- Build: passed with UAT settings. The build output contains `http://127.0.0.1:54321`
- Keyboard: Tab reached Sign in with Microsoft, dashboard Continue, and the draft workplan Save. Focus was visible.
- Contrast: login heading 19.44:1, login secondary text 5.13:1, login field border 3.08:1, dashboard heading 18.28:1, dashboard secondary text 5.13:1, workplan field border 3.08:1

## Technical HR-01 to HR-20

Formal HR result columns were left blank. These are technical results only.

| Id | Technical result |
| --- | --- |
| HR-01 | Employee sign-in succeeded. The draft appraisal opened and submission moved it to Pending Approval. Approval while still Draft returned 409. The employee with no supervisor was refused with 422, and the blockers included that no supervisor is assigned. |
| HR-02 | Supervisor approval was recorded, then return cleared the approval and set the appraisal back to Draft. The pending employee has no UAT login, so amend and second approval were not repeated live. |
| HR-03 | Covered by the Mid-Year workflow tests in the full suite. A live reopen was not run. |
| HR-04 | Covered by the annual workflow and carry-forward tests in the full suite. |
| HR-05 | Covered by the annual workflow tests in the full suite. |
| HR-06 | Management-track summary reported `isManagementTrack` true. Another employee received 403. |
| HR-07 | Sign-off was refused because required ratings and one objective were incomplete. Unconfigured Adobe was not reached. Live Adobe stayed deferred. |
| HR-08 | The signed-in employee cannot open another employee's sign-off appraisal. Live dispute was not run. Dispute remains covered by the automated sign-off lifecycle. |
| HR-09 | An open correction blocked completion with `CORRECTION_OPEN`. Signed return stayed disabled. |
| HR-10 | Completion without a signed agreement returned 409 `SIGNATURES_INCOMPLETE`. |
| HR-11 | Create missing listed the joiner, created the appraisal once, and skipped the duplicate. |
| HR-12 | Reassignment was audited. The previous supervisor's manager-rating write returned 403. The previous supervisor could still open the appraisal. |
| HR-13 | Department overview listed Finance records only, excluded Operations, and excluded the department head's own appraisal. |
| HR-14 | Administrator requests for All Appraisals and analytics landed on the dashboard. User Administration opened. Appraisal content returned 403. |
| HR-15 | Inactive browser sign-in stayed on login with the failure message. API sign-in returned 401. HR history opened. |
| HR-16 | Analytics returned 200 and states that divisions are not ranked. |
| HR-17 | Exceptions listed no supervisor, inactive, and missing technical competency. |
| HR-18 | Notifications returned 200. Cron without the secret returned 401. No mail was sent. |
| HR-19 | Historical write returned 409 `WORKPLAN_LOCKED`. Summary showed 65.4 / E. |
| HR-20 | Summary stayed incomplete. The missing-competency appraisal is on the Plain cycle, so scored Mid-Year was refused because formal Mid-Year is not enabled. Sign-off was refused at In progress. The exception list includes the missing competency. |

## Tests changed

`appraisal-page-shell` now expects the accent token on the primary workflow buttons, because those inline colours now use `var(--ds-accent)`. Permission, workflow and scoring assertions were not weakened.

## Not checked

- Impeccable audit and polish
- User Administration screenshots, because the list includes addresses that are not synthetic UAT accounts
- 768px screenshots. Overflow was measured at 1440 and 390
- Live Adobe, live email, and a live Mid-Year reopen
- Replacement of every remaining native control. Those files stay as listed exceptions

## Open notes

- Stored 360 questions and some email wording can still say manager
- `confirmNavigation` in `hooks/useUnsavedChanges.ts` is unused
- The non-supervisor Actual YTD path still shows EMP and MGR labels
- The profile View button beside the supervisor still has no action
- `/admin/users` stays limited to the administrator role
