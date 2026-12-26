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
