# UI build plan

Phase 0 diagnostic. No UI or application code was changed.

## Release candidate

| Item | Value |
| --- | --- |
| Branch | `production-readiness` |
| HEAD | `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee` |
| Batch 8D closeout commit | Yes. Message: `Close Batch 8D and freeze the verified production-readiness candidate.` |
| Recovery rule | Do not amend, rebase, or squash `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee`. |

`docs/ui-audit/` and `docs/ui-diagnostic/` are not present. Design references read: `docs/ui-design/` HTML and PNG files, including `ascend-logo.png`. Mockup markup, scripts, and sample people are reference only. Where a mockup conflicts with the app, the app wins.

## Isolated UAT

Screenshots and read-only queries used the isolated UAT setup only.

- Database API host: `http://127.0.0.1:54321`
- `UAT_ENVIRONMENT=isolated`
- `UAT_ALLOWED_HOST=127.0.0.1`
- App: `http://localhost:3000`
- Accounts and people shown are synthetic (`SYNTHETIC …`, `@uat.invalid`)

The workstation production database was not used for screenshots or queries. `npm run build` loaded the project `.env` because that is the build default. The build compiled pages and did not write appraisal data.

Opening a Draft appraisal can create an empty workplan row. `GET /api/appraisals/[id]/workplan` inserts a draft workplan when none exists and the appraisal is still Draft (`app/api/appraisals/[id]/workplan/route.ts:45-71`). No save, submit, approve, return, dispute, or cycle change was submitted.

## Baseline

| Check | Result |
| --- | --- |
| Type check | Passed (`tsc --noEmit`) |
| Lint | 0 errors, 13 warnings. Same warnings as the Batch 8D record: hook dependency warnings and unused eslint-disable directives |
| Tests | 138 files, 2,694 passed, 0 failed |
| Build | Passed. Next.js 16.5.3. Warnings: React 18 deprecation, and `middleware` should become `proxy` |

Existing failures to keep separate from later UI work: none in these four checks. The 13 lint warnings are pre-existing.

## Design conflicts

- Dashboard mockup uses sample names and a separate account block in the top bar. The app keeps the current account block in the sidebar (`components/layout/sidebar.tsx:394-401`) and uses Review or View on the manager dashboard (`components/dashboard/dashboard-dbj-client.tsx:762`).
- Mockup status colours and sample scores are not copied. Stored statuses stay as listed below.
- The current logo is `public/brand/dbj-ascend-logo.png`, used by the sidebar (`components/layout/sidebar.tsx:288`). Copies are in `docs/ui-build/REVIEW-PACK/`.

## Screens by phase

Phases 1–6 remain a draft until Phase 0 is reviewed.

### Phase 1 — foundations

Shared primitives already present: `components/ui/button.tsx`, `input.tsx`, `card.tsx`, `table.tsx`, `dialog.tsx`, `alert-dialog.tsx`, `status-badge.tsx`, `tabs.tsx`, `select.tsx`, `checkbox.tsx`, `label.tsx`, `textarea` is not a separate shared file, `toast.tsx`, `tooltip.tsx`, `empty-state.tsx`, `progress.tsx`, `avatar.tsx`, `page-header.tsx`, `badge.tsx`. Missing shared pieces named for Phase 1: Textarea, field wrapper, RatingControl, Drawer, Skeleton.

### Phase 2 — shell and My Appraisals

| Surface | Route or component | Phase |
| --- | --- | --- |
| Sidebar | `components/layout/sidebar.tsx` | 2 |
| Top bar | `components/layout/top-nav.tsx` | 2 |
| Dashboard entry | `/` redirects to `/dashboard` | 2 for shell only; dashboard content is Phase 5 |
| My Appraisals | `/appraisals` | 2 |
| Team rows | `components/appraisal/TeamAppraisalRows.tsx` | 2 |
| Profile direct reports | `/profile`, `components/profile/DirectReports.tsx` | 2 |
| Login | `/login` | 5 |

### Phase 3 — appraisal details

| Surface | Where |
| --- | --- |
| Appraisal details | `/appraisals/[id]` |
| Tabs | Workplan, Reviews & Check-ins or Check-ins, Core Competencies, Technical, Productivity, Leadership, HR Actions, Summary, Sign-offs, Audit trail (`components/appraisal/AppraisalTabs.tsx:533-553`) |
| Workplan summary route | `/appraisals/[id]/summary` |
| Check-ins route | `/appraisals/[id]/checkins` |
| Self-assessment | `/self-assessment/[appraisalId]` |
| Workplan routes | `/workplans`, `/workplans/[appraisalId]` |
| Modals | Excel upload, evidence, unsaved changes, Request Changes, sign-off confirmation |

Leadership appears only for a management-track appraisal. HR Actions appears for HR or the appraisal manager in Manager Review, Pending Sign-off, HR Review, and Complete. The Delegation tab is rendered only when manager delegation is enabled (`AppraisalTabs.tsx:552`). That switch is off.

### Phase 4 — reviews and feedback

| Surface | Route |
| --- | --- |
| Check-ins and Mid-Year | appraisal check-ins tab and `/appraisals/[id]/checkins` |
| Manager reviews | `/manager/reviews`, `/manager/reviews/[appraisalId]` |
| Workplan approvals | `/workplan-approvals` |
| 360 list, cycle, form, report | `/feedback`, `/feedback/cycles/[id]`, `/feedback/cycles/[id]/review/[reviewerId]`, `/feedback/cycles/[id]/report` |
| Development Profile | `/development`, `/development-profile`, `/development/eq/take` |
| Performance History | `/history` |

### Phase 5 — dashboard, HR, and admin

| Surface | Route |
| --- | --- |
| Dashboard | `/dashboard` |
| Department overview | `/department` |
| HR operations, review, analytics, Mid-Year, trends | `/hr/operations`, `/hr/review`, `/hr/analytics`, `/hr/midyear`, `/hr/trends` |
| HR Administration | `/admin` |
| All Appraisals, create missing, exceptions | `/admin/appraisals`, `/admin/appraisals/create-missing`, `/admin/appraisals/exceptions` |
| All 360 Reviews and questions | `/admin/360`, `/admin/360/questions` |
| Operational Plan | `/hr/operational-plan`, `/admin/operational-plan` redirects to `/hr/operational-plan`, `/admin/operational-plan/[cycleId]` |
| User administration | `/admin/users` |
| Operational plan tool | `/achieveit` |
| Profile | `/profile` |
| Team appraisals | `/appraisals/team` |
| Error pages | Next.js default not-found. No `app/error.tsx` or `app/not-found.tsx` |

### Phase 6 — consistency

Remaining raw buttons, inline styles, `window.confirm`, `window.alert`, and `window.prompt` listed under risky components.

## Old component to shared component

| Current | Shared replacement |
| --- | --- |
| Raw `<button>` in `WorkplanSection.tsx`, dashboard, admin tabs | `components/ui/button.tsx` |
| Raw inputs and selects in workplan, admin, and 360 | `components/ui/input.tsx`, `select.tsx`, `checkbox.tsx`, `label.tsx` |
| Inline cards and admin `CardWrapper` | `components/ui/card.tsx` |
| Raw tables and admin tables | `components/ui/table.tsx` |
| `StatusBadge` in `components/ui/status-badge.tsx`, plus separate pills in admin, 360, check-ins, and dashboard | One `StatusBadge` using `lib/appraisal-status-display.ts` |
| `window.confirm`, `window.alert`, `window.prompt` | `AlertDialog` or the shared Dialog |
| Request Changes and unsaved-changes dialogs already use `components/ui/dialog.tsx` | Keep that Dialog and align spacing |
| Admin `SyncDetailDrawer` and `DeliveryDetailDrawer` | Shared Drawer |
| Rating `<select>` controls | Shared RatingControl, same stored values |
| Breadcrumb title `Page` on several HR screens | `components/ui/page-header.tsx` |

## Status map

Proposed labels keep the current visible names unless noted. Colour follows the Phase 0 brief: grey not started or draft, blue work under way, amber waiting, green complete. Colour is never the only signal.

### Appraisal status

Source: `lib/appraisal-status-display.ts:26-38`. Badge: `components/ui/status-badge.tsx:39-57`.

| Stored value | Current label | Proposed label | Colour |
| --- | --- | --- | --- |
| `DRAFT` | Draft | Draft | Grey |
| `PENDING_APPROVAL` | Pending Approval | Pending Approval | Amber |
| `IN_PROGRESS` | In progress | In progress | Blue |
| `SELF_ASSESSMENT` | Self Assessment | Self Assessment | Blue |
| `SUBMITTED` | Submitted | Submitted | Amber. Current tone is success/green. Proposed change is presentation only |
| `MANAGER_REVIEW` | Manager Review | Manager Review | Amber |
| `PENDING_SIGNOFF` | Pending Sign-off | Pending Sign-off | Amber |
| `HOD_REVIEW` | HOD Review (legacy) | HOD Review (legacy) | Amber |
| `HR_REVIEW` | HR Review | HR Review | Amber |
| `COMPLETE` | Complete | Complete | Green |
| `CANCELLED` | Cancelled | Cancelled | Grey |

Workflow stepper labels: Draft, Approval, In progress, Self Assessment, Manager Review, Sign-off, HR Review, Complete (`components/appraisal/AppraisalWorkflowSteps.tsx:3-12`).

Legacy badge keys in `components/ui/status-badge.tsx:26-37`: draft, pending, self_submitted, manager_in_review, manager_completed, employee_acknowledged, hr_in_review, complete, closed, open.

Team summary buckets (`lib/team-status-summary.ts:19-28`): Draft; Pending (`PENDING_APPROVAL`, `SUBMITTED`, `MANAGER_REVIEW`, `HOD_REVIEW`, `PENDING_SIGNOFF`, `HR_REVIEW`); In Progress (`IN_PROGRESS`, `SELF_ASSESSMENT`); Complete.

### Mid-Year substatus

`lib/midyear-display.ts:100-124`. Stored review statuses `OPEN`, `EMPLOYEE_SUBMITTED`, `MANAGER_REVIEWED`, `COMPLETE`, and cancelled or missing.

| Display state | Current label | Proposed label | Colour |
| --- | --- | --- | --- |
| `NOT_STARTED` | Not started | Not started | Grey |
| `EMPLOYEE_INPUT` | Employee input | Employee input | Amber |
| `MANAGER_REVIEW` | Manager review | Manager review | Blue |
| `COMPLETE` | Complete | Complete | Green |

Check-in objective statuses (`components/appraisal/checkins/ActiveCheckInCard.tsx:31-36`): On track, At risk, Behind, Complete.

### Cycle status

Stored: `draft`, `open`, `closed`, `archived` (`lib/cycle-lifecycle.ts:6-13`). Admin badge capitalises the stored word (`components/admin/admin-shared.tsx:249-253`, `418-437`). `archived` falls back to the draft style.

| Stored value | Current label | Proposed label | Colour |
| --- | --- | --- | --- |
| `draft` | draft | Draft | Grey |
| `open` | open | Open | Green |
| `closed` | closed | Closed | Grey |
| `archived` | archived | Archived | Grey |

### 360 status

Cycle labels observed in code: Active, Closed, and other stored cycle status text (`app/admin/360/page.tsx:797-804`). Participant aggregate: Completed, In Progress, Pending (`app/admin/360/page.tsx:133-148`). Reviewer and assignment pills also use Submitted, In progress, Pending, Not started (`app/admin/360/page.tsx:171-179`).

| Stored or aggregate value | Current label | Proposed label | Colour |
| --- | --- | --- | --- |
| Active | Active | Active | Green |
| Closed | Closed | Closed | Grey |
| Completed / Submitted | Completed or Submitted | Completed | Green |
| In Progress | In progress | In progress | Blue |
| Pending | Pending | Pending | Amber |
| Not started | Not started | Not started | Grey |

## Rating scales

| Scale | Stored values | Where used |
| --- | --- | --- |
| Competency and leadership | Integers 1–10. Labels in `lib/rating-scale.ts:7-18`. Scoring factor is code ÷ 10 (`lib/summary-calc.ts:87-90`) | Core, Technical, Productivity, Leadership |
| Legacy competency letters | A–E factors remain in `lib/summary-calc.ts:90` for legacy rows | Historical scoring only |
| Official grade | A ≥ 95, B ≥ 90, C ≥ 80, D ≥ 70, E otherwise (`lib/summary-calc.ts:97-102`). Engine `summary-calc/v2` | Summary, PDF, history, analytics |
| 360 | Integers 1–5: Strongly Disagree, Disagree, Neutral, Agree, Strongly Agree (`supabase/migrations/0036_feedback_questionnaire.sql:45-50`; isolated UAT table matches) | 360 form |
| EQ | Integers 1–5: Does not apply, Applies occasionally, About half the time, Applies often, Always applies (`lib/eq-questions.ts:17-23`) | `/development/eq/take` |

Section weights: management cc 10, productivity 10, technical 10, leadership 10, workplan 60. Non-management workplan 70 (`lib/summary-calc.ts:81-84`).

## Risky components

Restyle these without rewriting their logic.

- `components/appraisal/WorkplanSection.tsx`: large inline-styled table, save, import, export, and the dispute prompt.
- `components/appraisal/SignoffsTab.tsx`: signature state machine, PDF, and Adobe actions.
- `components/appraisal/AppraisalTabs.tsx`: tab permissions, dirty-state dialog, submit, and approvals.
- `components/dashboard/dashboard-dbj-client.tsx`: role-specific dashboard, charts, and inline styles.
- `components/admin/admin-panel.tsx` and admin tabs: cycle open/close, sync, and `window.confirm`.
- `app/admin/360/page.tsx`: separate status pills and hardcoded colours.
- `lib/appraisal-pdf.ts` and `lib/pdf/appraisal-template.html`: printed layout must stay aligned.
- `lib/summary-calc.ts`: scores must not change.

## Tests that depend on labels or structure

- `tests/components/ui-primitives.test.ts` expects status labels including Pending Approval and HOD Review (legacy).
- `tests/components/appraisal-page-shell.test.ts` expects Draft, Pending Approval, In progress, Self Assessment, Submitted, Manager Review, Pending Sign-off, HR Review, Complete, and the Submit for Approval button.
- `tests/components/submit-for-approval-ux.test.ts` finds the button by the text Submit for Approval.
- `tests/components/workplan-approval-panel.test.ts` expects Approve Workplan and Request Changes, and that Request Changes opens the dialog.
- `tests/components/appraisal-oversight-view.test.ts` asserts oversight text does not include Submit, Approve, Request Changes, Recall, Start Final Review, Reopen, or Sign.
- `tests/components/summary-tab.test.ts`, `tests/components/signoffs-tab.test.ts`, `tests/components/midyear-polish.test.ts`.
- `tests/e2e/workflow-annual.test.ts` and other e2e workflow tests.
- `tests/api/route-containment.test.ts`, `tests/api/admin-hr-separation.test.ts`, `tests/middleware.test.ts` if navigation changes.

## PDF, email, and print

These must stay aligned with on-screen labels, scores, and rating text:

- Appraisal PDF: `lib/appraisal-pdf.ts`, `lib/pdf/fetch-appraisal-pdf-data.ts`, `lib/pdf/appraisal-template.html`
- Workplan Excel: `lib/workplan-excel-export.ts`
- Email: `lib/email-templates.ts`, `lib/email-context.ts`, `lib/midyear-notifications.ts`
- Signed document download stays on the authorised download route

No separate print stylesheet was found.

## Answers

### FY FY

The extra `FY` is added in code. It can also be stored when cycle creation prefixes `FY` onto a fiscal year that already starts with `FY`.

Places that add or store the prefix:

- Cycle create stores `FY ${fiscal_year}` (`app/api/admin/cycles/route.ts:70` and `:123`; `app/api/cycles/route.ts:43`).
- `fiscalYearLabel` adds `FY` unless the value already starts with FY (`lib/midyear-config.ts:164-173`).
- Summary builds `FY ${cycle.fiscal_year}` and then collapses a repeated prefix (`components/appraisal/SummaryTabContent.tsx:82`; `lib/midyear-config.ts:176-188`).
- PDF prefixes `FY` on the fiscal year and also joins the cycle name with `FY ${fiscal_year}` (`lib/appraisal-pdf.ts:82`, `:169`).
- Check-ins API joins the cycle name with `FY ${fiscal_year}` (`app/api/appraisals/[id]/checkins/route.ts:222`).
- Excel title prefixes `FY` (`lib/workplan-excel-export.ts:171-180`). `formatFiscalYearLabel` leaves a value that already contains `fy` unchanged (`lib/workplan-excel-export.ts:166-168`).
- Mid-Year titles and cards collapse a repeated prefix (`lib/midyear-config.ts:176-188`; `components/appraisal/checkins/ActiveCheckInCard.tsx:738`).
- Email and Mid-Year notices use `fiscalYearLabel` (`lib/email-context.ts:130`; `lib/midyear-notifications.ts:56`).

Isolated UAT cycle names are `SYNTHETIC UAT-2040 Historical`, `SYNTHETIC UAT-2041 Mid-Year`, and `SYNTHETIC UAT-2041 Plain`. Fiscal years are `UAT-2040`, `UAT-2041`, and `UAT-2041P`. Summary showed `FY UAT-2041` and `FY UAT-2040`. The string `FY FY` did not appear in those UAT names. Production cycle names were not read.

Phase 2 may fix an extra `FY` that code adds. A stored production name needs a data-correction proposal first.

### Workplan grouping

Each objective stores `corporate_objective_id`, `divisional_objective_id`, and the text fields `corporate_objective` and `division_objective` (`lib/workplan-plan-fields.ts:12-16`; save payload `app/api/appraisals/[id]/workplan/route.ts:164-179`). GET loads the linked titles from `corporate_objectives` and `department_objectives` (`workplan/route.ts:93-119`).

GET and Excel export order rows by `created_at` (`workplan/route.ts:83-87`; `app/api/appraisals/[id]/workplan/export-excel/route.ts:44-50`). There is no sort-order column. The screen renders `items.map` in that order (`components/appraisal/WorkplanSection.tsx:1602`). Save writes plan fields by item id and does not store a new sequence (`workplan/route.ts:356-372`).

Display grouping is safe if it does not change saved fields, does not change the `created_at` order used by reload and Excel export, and does not change Excel import. Import writes mapped spreadsheet rows in sheet order and does not set objective ids (`import-excel/route.ts:38-97`, `:212-217`). A row with a null `divisional_objective_id` is unlinked, even if `division_objective` text is present. Those rows belong in “Not linked to an objective”.

The isolated UAT draft workplan had no objectives, so grouping was not observed on a populated plan.

### Submit for Approval and Save Workplan

Submit for Approval is shown while the appraisal is Draft and the user can submit the plan (`components/appraisal/AppraisalTabs.tsx:460-465`, `:1011-1026`). Readiness comes from `GET /api/appraisals/[id]/completion` (`hooks/useDraftSubmitReadiness.ts:12-29`). Blockers are built in `lib/appraisal-completion.ts:263-306`. The submit route refuses an incomplete plan (`app/api/appraisals/[id]/submit-for-approval/route.ts:60-68`).

On the empty UAT draft, the blockers were core weights, a technical competency required for the scored Mid-Year cycle, productivity weights, and one incomplete workplan objective. An empty workplan still counts as one incomplete objective because the minimum item count is 1 (`lib/appraisal-completion.ts:121-122`, `:295-296`).

Save Workplan is available while planning fields can be edited and at least one item exists (`WorkplanSection.tsx:466`, `:818-823`). It posts the current items, including objective ids and text (`WorkplanSection.tsx:828-843`). In Draft, the route saves plan fields. In Self Assessment, it saves employee results only (`workplan/route.ts:240-244`, `:311-335`).

The separate confirmation that records the submitter’s own approval is off unless `WORKPLAN_SUBMIT_APPROVAL_ENABLED` is exactly `true` (`lib/workplan-approval.ts:14-15`; `AppraisalTabs.tsx:1018-1028`).

### Closing a cycle

Allowed status changes: draft to open or closed; open to closed; closed to open or archived; archived is terminal (`lib/cycle-lifecycle.ts:9-13`). The Close button sets status to closed with no confirmation (`components/admin/tabs/CyclesTab.tsx:103`; `components/admin/admin-panel.tsx:214-218`). PATCH refuses an illegal change. PATCH also refuses a change to open, because opening must use the Open action (`app/api/admin/cycles/[cycleId]/route.ts:91-96`).

Closing locks Mid-Year and reminder edits (`lib/midyear-config.ts:36`; `app/api/admin/cycles/[cycleId]/route.ts:98-117`). Closed cycles drop out of outstanding actions and reminders (`lib/appraisal-outstanding-actions.ts:125`; reminder planner tests). A closed cycle can be opened again only through the Open action, which also creates appraisals (`admin-panel.tsx:196-213`; `app/api/cycles/[cycleId]/open/route.ts`). Archive is allowed from closed and is terminal. The cycles table does not show an Archive or Reopen button (`CyclesTab.tsx:102-103`).

### Returning a workplan

Managers and employees can return a plan while it is Pending Approval (`lib/appraisal-access.ts:125-128`). Request Changes opens a dialog (`components/appraisal/AppraisalTabs.tsx:798-799`, `:858-911`). POST `/api/appraisals/[id]/request-changes` returns the appraisal to Draft and clears both approvals (`app/api/appraisals/[id]/request-changes/route.ts:15-41`).

On isolated UAT the dialog opened for the supervisor. The dialog was cancelled. Nothing was returned. Screenshot: `16b-request-changes-dialog-1440.png`.

### Unsaved work

`useUnsavedChanges` sets `beforeunload` and returns `confirmNavigation`, but nothing calls `confirmNavigation` (`hooks/useUnsavedChanges.ts:5-29`). The sections that call the hook are Workplan, Core, Technical, Productivity, and Leadership.

Appraisal tabs use a dirty-tab dialog and `safeNavigate` (`components/appraisal/AppraisalTabs.tsx:293-320`, `:828-856`). Leaving the browser tab is covered by `beforeunload`. In-app navigation that does not go through `safeNavigate` is not covered by `confirmNavigation`.

### Org chart

Reporting lines come from HRMIS / Dynamics, not from a local reporting-lines table (`lib/reporting-structure.ts:155-163`; `lib/dynamics-org-service.ts:134-151`). The local `employees` table has no manager column.

Components:

- `ExpandableDirectReports` is not present.
- Profile loads the current user’s direct reports, then `DirectReports` loads a deeper team on expand (`app/profile/page.tsx:66-84`, `:127`; `components/profile/DirectReports.tsx:185-200`; `app/api/reporting/direct-reports/route.ts`).
- My Appraisals loads direct-report appraisals from the same Dynamics direct-report call (`lib/appraisals-list-data.ts:87-113`) and then preloads deeper teams up to `OVERSIGHT_MAX_DEPTH = 4` (`lib/appraisals-list-data.ts:127-169`; `lib/appraisal-oversight.ts:9`). Expanding a team row only reveals already loaded children (`components/appraisal/TeamAppraisalRows.tsx:70-72`, `:152`).
- The manager dashboard lists direct reports and uses Review or View (`components/dashboard/dashboard-dbj-client.tsx:762`).

The profile panel and the appraisals list use the same Dynamics direct-report source. A direct report can be missing from the appraisals list when there is no active appraisal, the HRMIS user id does not match `appraisals.employee_id`, or the appraisal is inactive (`lib/appraisals-list-data.ts:96-110`).

A manager can see the direct team plus deeper teams down to 4 levels (`OVERSIGHT_MAX_DEPTH`). Direct access is Open. A higher manager, or a viewer who is not the supervisor of record, gets View (`lib/appraisals-list-data.ts:134-137`; `TeamAppraisalRows.tsx:130-148`).

Real organisation counts: **NOT DETERMINED**. Isolated UAT is synthetic and does not represent the bank. Local employee rows can answer job-title counts only. Manager, depth, and circular lines need a read-only HRMIS query.

Read-only SQL for the local employee table:

```sql
select
  count(*) filter (where is_active) as active_employees,
  count(*) filter (
    where is_active and (job_title is null or btrim(job_title) = '')
  ) as active_missing_job_title
from employees;
```

The local `employees` table cannot answer manager counts. Run the organisation counts against HRMIS, using `_xrm1_manager_employee_id_value` and `xrm1_job_title`, and return counts only.

Isolated UAT fixture counts, not the real organisation, from `scripts/uat/local/fixtures.mjs:10-30` and a local title query:

| Count | Synthetic UAT |
| --- | --- |
| Active employees in the local table | 18 |
| Active employees with no job title | 0 |
| Largest direct-report list | 10 on the Finance supervisor, including 1 inactive person |
| Deepest chain | Head of Department → Finance supervisor → management-track employee → direct report |
| Active people with no manager | 5 |
| Circular reporting lines | 0 |

## Review pack

Screenshots are in `docs/ui-build/REVIEW-PACK/`. `source.md` contains the Tailwind config, `globals.css`, token file, shared Button, Input, Card, Table, StatusBadge, Dialog, and the status maps. Logos: `dbj-ascend-logo.png` and `ascend-logo.png`.

| File | Screen |
| --- | --- |
| `02-dashboard-employee-1440.png` | Employee dashboard |
| `03-workplan-employee-draft-1440.png` | Draft workplan |
| `04-competencies-employee-1440.png` | Core competencies |
| `05-summary-employee-draft-1440.png` | Draft summary |
| `06-history-employee-1440.png` | Employee performance history, empty |
| `07-360-employee-1440.png` | Employee 360, no cycles |
| `08-profile-employee-1440.png` | Employee profile |
| `09-dashboard-employee-390.png` | Employee dashboard at 390px |
| `10-workplan-employee-390.png` | Draft workplan at 390px |
| `11-leadership-management-1440.png` | Leadership tab |
| `12-checkins-management-1440.png` | Check-ins, none recorded |
| `13-midyear-management-1440.png` | Mid-Year not started. The review window is 1–31 Oct 2041 |
| `14-dashboard-manager-1440.png` | Supervisor dashboard |
| `15-manager-review-1440.png` | Manager review |
| `16-workplan-return-pending-1440.png` | Pending approval, Request Changes visible |
| `16b-request-changes-dialog-1440.png` | Return dialog, cancelled |
| `17-signoffs-supervisor-1440.png` | Pending sign-off tab, body blank |
| `18-department-hod-1440.png` | Department overview |
| `19-appraisals-manager-1440.png` | Supervisor My Appraisals |
| `20-dashboard-hr-1440.png` | HR dashboard |
| `21-analytics-hr-1440.png` | Performance analytics |
| `22-operational-plan-hr-1440.png` | HR Operational Plan |
| `23-hr-administration-1440.png` | HR Administration cycles |
| `24-history-hr-historical-1440.png` | Historical performance history, 65.4 / E |
| `25-summary-historical-1440.png` | Historical summary, official 65.4 / E |
| `26-signoffs-historical-1440.png` | Historical sign-offs, 65.4 |
| `27-360-admin-hr-1440.png` | All 360 Reviews, no cycles |
| `29-operational-plan-admin-1440.png` | Administrator Operational Plan, redirected to the HR page |

### Screens not captured

- Login: withheld. The email field placeholder is a staff-style address in `app/login/page.tsx:138`.
- Dispute option: the only Pending Sign-off appraisal belongs to `SYN-EMP-06`, and that person has no UAT login. Raise Dispute is shown only to the employee at Pending Sign-off (`components/appraisal/WorkplanSection.tsx:491`, `:1125-1156`). No login was created.
- 360 form and 360 report: isolated UAT has no feedback cycles.
- User Administration: withheld. The page listed 5 accounts whose email is not `@uat.invalid`.
- Mid-Year review workspace: the Mid-Year review is not started, so the check-ins tab is the available view.

UAT ran `next dev`, so the Next.js badge appears on the screenshots.

## Bugs found, not fixed

- `/api/me` returns `app_users.roles` only (`app/api/me/route.ts:22-35`). Supervisor and department-head UAT rows have an empty `roles` array and `role = manager`. Server auth falls back to `role` (`lib/auth.ts:119-128`). The sidebar label falls back to Employee (`components/layout/sidebar.tsx:400`), and Department overview is shown only when client roles include `manager` or `gm` (`sidebar.tsx:247-248`). The department page itself still opened for the department head.
- Pending Sign-off with no agreement row renders an empty Sign-offs tab. `PENDING_SIGNOFF` becomes `IN_PROGRESS`, and that body renders only when `agreement` is present (`components/appraisal/SignoffsTab.tsx:311-315`, `:603`).
- An empty draft workplan reports “1 objective(s) incomplete” because the completion minimum is 1 (`lib/appraisal-completion.ts:121-122`).
- Leadership weights on the management-track UAT appraisal total 135%.
- Supervisor dashboard shows “Draft / Stage 1 of 8” and also “No appraisal has been created for you yet”.
- Historical completed sign-off still shows Generate PDF & send via Adobe Sign and an editable manager-comments box.
- HR dashboard shows the AI insights panel.
- Several HR pages use the breadcrumb title `Page`.
- Login placeholder is a staff-style email (`app/login/page.tsx:138`).
- Department overview lists an inactive employee with an Open action, and the historical employee as “No appraisal yet” on the open Mid-Year cycle.
- Profile for the synthetic employee shows division “Not assigned”.
- `window.confirm`, `window.alert`, and `window.prompt` remain, including dispute, cycle open, sync, Excel import errors, and approval errors.

## Decisions needed

1. Production cycle names were not read. If any stored name already contains `FY FY`, correcting that stored text needs a separate authorised data review. Display fixes for an extra `FY` added in code can proceed in Phase 2 without that review.
2. Capturing the dispute option, the 360 form and report, and User Administration needs isolated UAT data that Phase 0 did not create: a synthetic login for the pending-signature employee, a synthetic 360 cycle, and a user list that contains only synthetic accounts.

## Release impact

If later UI work changes labels, layout, navigation, or screen structure, repeat or update:

- Type check, lint, tests, and build.
- Label and structure tests listed above, plus annual and Mid-Year e2e tests.
- Formal scripts HR-01 to HR-20 in `docs/batch8c-uat-package.md`.
- `docs/batch8c-user-guides.md` and `docs/batch8c-handover.md` where they describe navigation.
- `docs/batch8d-final-production-readiness.md`, `docs/batch8d-release-runbook.md`, `docs/outstanding-action-register.md`, and `docs/batch8c-uat-package.md`.

The Batch 8D closeout commit remains the recoverable release candidate until a later authorised candidate is recorded.

## Files changed

Only `docs/ui-build/` and `docs/ui-design/` are part of this Phase 0 record. `AGENTS.md`, `supabase/.temp/`, `docs/batch6-screenshots.zip`, and `tsconfig.tsbuildinfo` stay uncommitted. The stash stays untouched.

## Phase status

- Phase 0: complete
- Phase 1: not started
