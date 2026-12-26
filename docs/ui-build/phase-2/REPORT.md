# Phase 2 report: shell, My Appraisals, org chart

Phase 1 was approved. This phase stayed on `production-readiness`. Nothing was pushed. Phase 3 was not started.

Isolated UAT only: app `http://localhost:3000`, database API `http://127.0.0.1:54321`, `UAT_ENVIRONMENT=isolated`, `UAT_ALLOWED_HOST=127.0.0.1`. Accounts and people shown are synthetic.

## Checks made before the Phase 2 commit

These were done first, each as its own commit where a code change was required.

### 1. Completion check on the Phase 1 after image

`docs/ui-build/phase-1/after/employee-appraisal-1440.png` shows “Could not check whether the plan is complete”. Submit for Approval is disabled in that image.

The failed response itself was not recorded, so the HTTP status of that one load is **NOT DETERMINED**. Phase 1 did not change `/api/appraisals/[id]/completion` or the submit readiness code. No Phase 2 code change was made for this item.

The page was loaded 10 times at 1440px with no tests or builds running. All 10 loads succeeded.

| Load | Duration (ms) | Completion requests | UI | Submit |
| --- | --- | --- | --- | --- |
| 1 | 11658 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 2 | 19296 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 3 | 7240 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 4 | 8894 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 5 | 19397 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 6 | 8590 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 7 | 29561 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 8 | 8524 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 9 | 8118 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |
| 10 | 12322 | 4 × 200, `canSubmit: false`, 4 blockers | Appraisal incomplete | Disabled |

The failing image was written at 1:43:55 pm on 26/12/2026 while lint was still running. The 768 image 14 seconds later showed the blockers. The quiet reloads did not reproduce the failure. Submit stays blocked unless the completion response says `canSubmit` is true.

### 2. Shared dialog below 768px

Commit `8e62298` (`fix(ui): inset shared dialogs on small screens`).

At 390px, after the open animation, the Request Changes dialog measured 16px from the left edge and 16px from the right edge. Stacked buttons were 8px apart. `tests/components/ui-foundations.test.ts` covers the 16px margin class and the 8px gap class.

### 3. Request Changes button

Commit `c79eb0d` (`fix(ui): label the Request Changes confirm button`). The confirm button says “Request changes”. `tests/components/request-changes-dialog.test.ts` covers the label. The dialog was opened and cancelled. Nothing was returned.

### Approved: cycle names

Commit `e724ee7` (`fix(ui): stop storing a doubled FY prefix on new cycles`).

A new cycle keeps a fiscal-year entry that already starts with `FY`. Otherwise the stored name is prefixed with `FY `. Existing records were not rewritten. `tests/lib/cycle-name.test.ts` covers `FY 2026`, `FY2026`, and a value that does not start with `FY`.

### Approved: department overview link

Commit `bc95fe4` (`fix(ui): show the department overview link to department heads`).

The link uses the same HRMIS rule as the page content: the user heads at least one department. It is not shown from a manager or gm role alone. Page access is unchanged: any signed-in user can still open `/department`.

Tests cover employee, manager, gm, hr, admin, individual, and super_admin, both when the person heads a department and when they do not.

On isolated UAT:

- The Finance department head sees Department overview and the label Department head.
- The Finance supervisor does not see the link. Opening `/department` still works and says HRMIS does not record that person as Head of Department.
- The HR and Administrator synthetic accounts head the synthetic HR and ICT departments, so they see the link and the label Department head. That follows the approved department-head rule.

## Screens

After images are in `docs/ui-build/phase-2/after/`. The Next.js badge was hidden for these captures. Phase 2 before images were not captured. The Phase 1 after images show the shell and My Appraisals before this phase.

| Role | Screens opened at 1440, 768 and 390 |
| --- | --- |
| Employee | Dashboard, My Appraisals, profile, draft appraisal |
| Supervisor | Dashboard, My Appraisals, profile, Department overview |
| Department head | Dashboard, My Appraisals, Department overview, profile |
| HR | Dashboard, My Appraisals, All Appraisals, Workflow exceptions, Create missing appraisals, Mid-Year |
| Administrator | Dashboard, My Appraisals, HR Administration |

Also captured: supervisor and department-head Chart view, expanded teams, and the profile chart expanded at 390px.

What changed:

- Sidebar uses `public/brand/dbj-ascend-logo.png`. Collapse and the mobile menu remain. The account block moved to the top bar, with name and role.
- Breadcrumbs use the page title, including Workflow exceptions and Create missing appraisals.
- Role labels are Employee, Supervisor, Department head, HR, or Administrator.
- Cycle names on screen use `formatCycleLabel`. PDF, email, and Excel were not changed.
- My Appraisals shows the person’s own appraisal first, with the current and next step. If there is none, it says so in one line.
- One `OrgChart` is used on My Appraisals and on the profile. Up to 4 direct reports use a row. 5 or more use a stacked list with a side line. Below 768px the chart stacks. List is the default for 5 or more direct reports or below 768px. Below 768px the list is stacked cards, not a squeezed table.
- Cards show the full name, the job title or “Job title not set”, status, and Open or View. Inactive people are marked. A person with no appraisal shows “No appraisal this cycle”.
- My Appraisals preloads 4 levels and stops if a reporting line repeats. The profile shows direct reports and loads one deeper team on demand, which is the lookup the existing direct-reports route already allows.

## Org chart cases

| Case | How it was checked | Result |
| --- | --- | --- |
| 0 direct reports | Employee My Appraisals and profile on isolated UAT | “No direct reports.” No team section on My Appraisals |
| 1 direct report | Department head on isolated UAT | Chart by default at 1440. At 390 the list shows the supervisor’s full name |
| 4 direct reports | Component test | Row layout |
| 5 direct reports | Component test | Stacked list |
| 10 direct reports | Finance supervisor on isolated UAT | Default List at 1440 and 390. Chart is a stacked list with a side line. All 10 names are visible |
| 4 levels deep | Component test nests 4 levels. Isolated UAT’s deepest chain is 3 levels: department head, supervisor, manager-track employee, direct report | Test passed. Live depth 4 was not available in the synthetic directory |
| Long name | Component test | Full name remains in the card |
| Missing job title | Component test | “Job title not set”. Every synthetic UAT person has a job title |
| Inactive person | Finance supervisor on isolated UAT. Local `employees.is_active` is false for `SYN-EMP-INACT` | Chart, list, and profile show “Inactive” |
| Circular reporting line | Unit test | The repeated person is not attached again. Isolated UAT has no circular line |

At 390px, My Appraisals and the org chart showed full names. No page-wide sideways scroll was recorded on the captured widths. Names wrap instead of clipping.

Open and View stayed the same: a supervisor opens a direct report and views a deeper report. The department head views the deeper team.

## Tests changed and why

- `tests/components/team-hierarchy-rows.test.ts` and `tests/components/team-status-summary.test.ts`: My Appraisals now shows the own appraisal as a panel, and the default team view is Chart when there are fewer than 5 direct reports. The org-chart loader is mocked empty, so these page tests use the fallback tree built from the existing team rows.
- Added `tests/lib/role-display.test.ts`, `tests/lib/breadcrumb.test.ts`, `tests/lib/org-chart.test.ts`, and `tests/components/org-chart.test.ts`.

Permission, workflow, and scoring tests were not weakened.

## Checks

- Type check: passed
- Lint: 0 errors, 13 warnings, same as baseline
- Tests: 148 files, 2,759 passed
- Build: passed. Warnings unchanged: React 18 deprecation, `middleware` should become `proxy`, and browserslist data 10 months old
- Keyboard: on My Appraisals, the Chart tab took focus and the expand button announced its expanded state. The profile expand loaded the deeper team
- Dialog at 390px: 16px side margins and 8px stacked gap, measured after the open animation

## Not verified

- Saved payloads were not compared. No save, submit, approve, return, or cycle create was sent
- A live chart with exactly 4 or 5 direct reports, a missing job title, a long name, a fourth reporting level, or a circular line was not available in isolated UAT
- Contrast was not remeasured in this phase
- Screens whose only Phase 2 change is a cycle label or the shared shell were not all opened. History, analytics, development profile, and the appraisal summary tab were not captured
- Login and User Administration were not captured
- The HTTP status of the original failed completion request is **NOT DETERMINED**

## New bugs

Found and fixed during this phase, before the Phase 2 commit:

- Choosing Chart was undone when the window reported a resize. The chosen view now stays until the person changes it. The default is still List for 5 or more direct reports or below 768px.
- At 390px the department head’s list was empty, because the only direct report has no appraisal. The list now shows people from the org chart, including “No appraisal this cycle”.
- Deeper org-chart cards said “No appraisal this cycle” when the manager had no appraisal of their own. The chart now loads each person’s active appraisal. The department head then sees View on those appraisals.

Still present, and not part of this phase:

- The numbered stepper still overlaps on the draft appraisal at smaller widths. That is Phase 3.
- The supervisor and department-head dashboards still show Draft / Stage 1 of 8 together with “No appraisal has been created for you yet”. That is Phase 5.
- Profile cards outside the org chart still use the previous profile styling.
- The synthetic supervisor’s team still includes the historical employee’s completed appraisal from the earlier cycle.

## Decisions needed

1. The HR and Administrator synthetic accounts head departments, so they now see Department overview. Confirm that a department head who is also HR or an administrator should see the link.
2. Production cycle names were not read. Existing stored names were left unchanged.
3. User Administration screenshots still need a local user list that contains only synthetic accounts.

## Phase 2 fixes

These fixes stayed on `production-readiness`. Nothing was pushed. `lib/appraisal-access.ts` was not changed.

Isolated UAT only: app `http://localhost:3000`, database API `http://127.0.0.1:54321`, `UAT_ENVIRONMENT=isolated`, `UAT_ALLOWED_HOST=127.0.0.1`. Accounts and people shown are synthetic.

### Approved change: names, statuses and View links

Approved for supervisors and department heads on My Appraisals and on their own profile, on these conditions:

- A status and an Open or View link are sent only when the server decides this viewer may open that appraisal, using `resolveAppraisalRelation` and `decideAppraisalAction("view")` from `lib/appraisal-access.ts`.
- A withheld appraisal is sent with no appraisal id and no status. The chart then shows the name only. It does not say “No appraisal this cycle”.
- Showing a link does not change who may open an appraisal. An unauthorised open still returns the not-found page.

This approval does not apply to another person’s profile. There is no other-person profile page: `/profile/SYN-MGR-01` and the other checked ids return 404 for every signed-in role.

### Other people’s profiles, now and at `64aad0a`

An employee cannot open a supervisor’s profile or a colleague’s profile. Both return 404 now. The same route did not exist at `64aad0a`.

What the employee sees on their own profile:

| | At `64aad0a` | Now |
| --- | --- | --- |
| Own name, email, employee id, job title | Yes | Yes |
| Division head name | Yes, SYNTHETIC Head Finance on isolated UAT | Same name |
| Line manager name and email | Yes, SYNTHETIC Supervisor Finance | Same name and email |
| View button beside the line manager | Present, and it did not open a profile | Same button, still not a profile link |
| Own annual status | Yes | Yes, Draft |
| Direct-report names, titles and emails | Only if the person has direct reports | Same people. The employee has none |
| Team status or an appraisal Open/View link | No | No |

Lookups of another person’s team, which the old profile used when expanding a direct report:

- Employee looking up the supervisor, a colleague, the department head, or the operations supervisor: 403 now. The same lookup rule was already 403 at `64aad0a`.
- Supervisor looking up another supervisor or the department head: 403.
- Department head looking up someone outside the department line, including SYN-EMP-01 and SYN-MGR-OPS: 403.
- HR or an administrator without the HR role may still look up another team. The response contains the same names as before, and no status and no appraisal id.

The employee’s own profile HTML did not contain a colleague’s name or another person’s appraisal id. Opening a colleague’s appraisal still returns the not-found page.

### What each checked role can open

- Supervisor, own profile and My Appraisals: the 10 direct-report names, status, and Open. Expanding Manager Track shows Direct Report with View. New Joiner shows “No appraisal this cycle”. Opening Direct Report succeeds as read-only oversight.
- Department head, own profile: Supervisor Finance, “No appraisal this cycle”, and Show 10 reports. Expanding shows the finance team with status and View. Opening Direct Report succeeds as oversight.
- HR can open Employee One.
- Administrator without the HR role cannot open Direct Report. The page is the not-found page.

### Tests added

- `tests/api/profile-visibility.test.ts`: employee blocked from a supervisor or colleague lookup; supervisor blocked from another supervisor; department head blocked from someone outside the department line; supervisor keeps status on their own team; administrator without the HR role and HR receive names only.
- `tests/lib/org-chart-access.test.ts`: status and id stay only when the view rule allows them; an administrator without HR receives neither; a withheld payload does not contain the id or the status.

### Layout, My Appraisals and the shell

- 1 to 4 direct reports use a row of 260px cards at 1024px and wider. From 768 to 1023 the chart is one column with a side line. Below 768 the cards stack. 5 or more reports use two wings at 1024px and wider when the chart itself is at least 1024px wide, otherwise one column. The left wing is filled first.
- Compact cards put the avatar, name, job title, status and action on one row. A cycle name appears only when it differs from the page cycle.
- The profile chart uses the same component and sizes itself to its container.
- My Appraisals shows “Step 1 of 8: Draft” and “Next: Approval”. At 1440px the 8 labels are fully visible and not cut off. At 1024, 768 and 390 they stay hidden because they do not fit. The list shows cycle and type as plain text, and it includes a person with no appraisal.
- Workflow exceptions selects only that menu item. The selected menu icon uses the coral accent.
- Role labels stay Administrator, HR, Department head, Supervisor, Employee. HR and administrators who also head a department keep the Department overview link, which was already approved.

Screenshots of the corrected charts are in `docs/ui-build/phase-2/after/`, named `fix-hod-1-*`, `fix-supervisor-10-*`, `fix-preview-4-*`, `fix-preview-5-*`, and `fix-employee-appraisals-*`. Isolated UAT has 1 and 10 direct reports. The 4-report and 5-report charts were rendered with synthetic preview data. A 1024px preview page is narrower than 1024px inside the chart, so the 4-report preview wraps onto a second row and the 5-report preview uses one column. The live 1024px chart also uses one column, because the sidebar leaves the chart narrower than 1024px.

### Speed, report only

The earlier development loads took 7 to 30 seconds and called `/completion` four times. On a production build of this working tree, against the local UAT API, the employee draft appraisal was loaded 10 times:

| Load | Duration (ms) | Completion requests |
| --- | --- | --- |
| 1 | 3967 | 2 × 200 |
| 2 | 3099 | 2 × 200 |
| 3 | 3133 | 2 × 200 |
| 4 | 2917 | 2 × 200 |
| 5 | 3004 | 2 × 200 |
| 6 | 2977 | 2 × 200 |
| 7 | 2904 | 2 × 200 |
| 8 | 2950 | 2 × 200 |
| 9 | 2904 | 2 × 200 |
| 10 | 2972 | 2 × 200 |

Submit for Approval stayed disabled. Each production load called completion twice: once from `useDraftSubmitReadiness` and once from `CompletionBarWrapper`. The development count of four is those two callers, each run twice by React Strict Mode. Sign-offs and the self-assessment or manager-review effects do not run on this draft page.

Smallest safe fix, not applied: let those two callers share one in-flight completion request for the same appraisal id. Do not change the completion rule or the submit check.

A first production start used a build compiled from the workstation `.env`. That build addressed the non-UAT database host. The local interceptor refused those `app_users` requests, and the server was stopped. The measurement above used a rebuild whose compiled database host is `127.0.0.1:54321`.

### Checks

- Type check: passed
- Lint: 0 errors, 13 warnings, same as baseline
- Tests: 151 files, 2,774 passed
- Build: passed
- `lib/appraisal-access.ts`: unchanged

### Not verified

- Saved payloads were not compared in this fix pass. No save, submit, approve or return was sent.
- Contrast was not remeasured.
- A live chart with exactly 4 or 5 direct reports was not available in isolated UAT. Those sizes were checked with preview data.
- On-screen “Supervisor” wording is a Phase 3 display change and was not applied here.
