# Batch 7: HR operations, reporting and operational automation

Local work on `production-readiness`. Nothing in this batch was pushed, deployed, or applied to a live database. No live email, Adobe Sign, HRMIS write or paid AI request was made. Live verification stays in the Batch 8 deployment programme.

Status words used below: **locally verified** (tests or a local run), **policy-dependent** (waiting on an HR decision), **disabled** (present but switched off), **externally unverified** (needs the live database, HRMIS, Adobe or email).

## Reporting architecture

Four areas, one cycle at a time. No figure mixes cycles in a denominator.

| Area | Page | Who |
| --- | --- | --- |
| Operational monitoring | `/hr/operations` | HR |
| Performance analytics | `/hr/analytics` | HR |
| Departmental oversight | `/department` | The Head of Department recorded in HRMIS |
| Historical records | `/history` | The employee; HR may open another employee's history |

`/hr/trends` now redirects to `/hr/analytics`, which holds the per-cycle trend. `/hr/midyear` is the Mid-Year report and now always uses one cycle. `/hr/review` is kept: it is the only screen for HR recommendation decisions, and those decisions are policy-dependent. It is not linked from the menu.

Every report page requires the HR role. A system administrator role alone does not grant appraisal reports, matching `/admin/appraisals`.

### Who the figures count

Defined once in `lib/reporting/population.ts` and shown on the operations and analytics pages.

- Counted: the cycle's annual appraisals that are not cancelled.
- Cancelled: excluded from every denominator, shown separately.
- Leavers: an appraisal whose employee is no longer active stays in the figures until HR decides. Nothing is cancelled automatically. Shown separately.
- Not created: active employees with no appraisal, for the open cycle only. Not in the denominator. A closed cycle shows no such count, because today's HRMIS record cannot say who was employed then.
- Joiners appear as not created until HR uses Create missing appraisals.

## Operations dashboard

`/hr/operations` shows, for one cycle: stage counts, completion (completed ÷ counted), overdue steps, supervisor workload, the cycle's deadlines, and a link to workflow exceptions. Every figure opens the records it counts. Overdue uses the same rules as reminders, and only an open cycle has outstanding steps. The only due dates are the Mid-Year due date and the cycle end date.

Locally verified with a synthetic cycle whose expected figures were calculated by hand (`tests/lib/batch7-reporting.test.ts`).

## Analytics

`/hr/analytics` reads Batch 5 score standings only. Scores are not recalculated.

- Official: completed appraisals. The grade is the stored grade. A legacy score with no letter is graded from the stored total at one decimal, using the official thresholds.
- Awaiting finalisation is shown separately and is not official.
- A completed appraisal with no stored score is missing, never zero.
- A stored grade that disagrees with its total is reported as stored and flagged.
- Divisions are listed alphabetically with grade counts, not ranked.
- The trend is one row per cycle, each from that cycle's own appraisals. A cycle with no official score shows "—".

No ranking, forced distribution, pay or promotion figure is shown. The previous analytics rankings and the trends page's promotion-readiness list were removed. That removal is a reporting choice for this batch, not an HR policy decision; HR can ask for a different view later (B7-1).

The HR dashboard now uses the same cycle and the same official grades. Its pipeline opens the matching operations list.

## Department overview

`/department` is read-only. The people listed are those whose Head of Department, resolved the Batch 4 way (employee, HRMIS department, department manager), is the signed-in user. The head's own appraisal is excluded. A grade is shown only after the appraisal is complete. No 360 data is read. HRMIS availability is externally unverified.

## History

`/history` shows completed appraisals as stored. It flags a legacy score, earlier superseded revisions, and a record that cannot be reconciled (no stored score, no sign-off record, or a grade that does not match the total). The signed document is downloaded through the authorised download route, by agreement id, and only when a PDF is stored. HR may open another employee's history with `?employee=`. Anyone else is refused.

## Employee synchronisation

One path: `lib/employee-sync.ts`, used by the HR manual run (`POST /api/sync/employees`) and by `GET /api/cron/employee-sync`.

- The whole Dynamics result is read before anything is written. A partial or failed read writes nothing and deactivates nobody.
- A run is claimed so two runs cannot overlap. A run with no heartbeat for 30 minutes is marked interrupted.
- Unchanged employees are not rewritten. An incomplete response never deletes employees.
- Deactivations above the guard are held until HR confirms.
- Missing supervisor, division or department is a warning, not an automatic reassignment.
- No Frappe.

The scheduled route answers only a valid cron secret, and does nothing unless `EMPLOYEE_SYNC_SCHEDULE_ENABLED` is `true`. It is not in `vercel.json`. **Disabled** until Batch 8. The Create missing appraisals preview is unchanged.

The older Edge Function `supabase/functions/sync-employees` is unused and unreachable through the middleware. Whether it is still deployed is externally unverified. Batch 8 should list functions and delete it if present.

Manual runs and the schedule are locally verified with mocked Dynamics (`tests/api/employee-sync-runs.test.ts`).

## Notifications

In-app notifications are addressed to the employee id, so an employee without an `app_users` row still receives them. See [Notification matrix](notification-matrix.md).

Delivery reuses the reminder ledger. A failed send does not reverse the status change. Failures are visible on the exceptions page and can be retried. Dry runs, retries, per-cycle reminder settings and the Jamaica date stay as they were.

Not activated: no live email was sent. Externally unverified.

## Cycle administration

Opening a draft cycle first checks dates, Mid-Year dates when the review is on, and the competency set. A blocker stops the open. A warning (another cycle already open, or no active employees) asks HR to confirm. Status changes follow the pairs in migration 0085. The dead Phase column was removed. The retired open-assessment route still returns 410 and is not offered.

Cycle dates cannot be changed after creation. Extending a cycle was not confirmed by HR, so no extension control was added. Approvals are therefore not affected by a date change.

Competency validation does not invent weights. A missing weight is allowed; a weight that is not a positive number is reported.

## Exceptions and exports

`/admin/appraisals/exceptions` lists, for one cycle: missing appraisals, supervisors, synchronisation, organisation mappings, management track, competency set-up, overdue steps, e-signature, missing historical approvals, open corrections and failed notifications. Each row names the record, the problem, who resolves it, what to do, whether HR can resolve it, and whether MIS is needed. Filters, search and a cycle picker are on the page. There is no bulk action.

CSV exports (`/api/hr/reports/export`) use the same HR check and the same figures as the page. The cycle and filters are written above the columns. Email addresses, scores and comments are not exported. A cell a spreadsheet would treat as a formula is prefixed with an apostrophe. The export is written to `audit_log` first; if that write fails, nothing is exported.

Only CSV is offered. The project already depends on `xlsx`, but an `.xlsx` writer can store a cell as a formula and bypass the CSV escaping, so these reports are not exported as workbooks.

## Batch 6 gaps addressed

- G-05: department overview.
- G-06: Preview PDF before sending. The preview is generated from the current assessment, refused if the inputs change while it is built, and is not stored or sent.
- G-09: the breadcrumb no longer says "My Appraisals" when someone opens another person's appraisal.
- G-11 / R-24: reporting pages resolved as above. `/hr/review` stays, unlinked.
- G-14: assessment column headers wrap, the table scrolls sideways instead of clipping, and Accept no longer sits on the pending label.
- G-15: each dashboard pipeline stage opens the operations list for that stage and cycle.

Signer progress was already taken from the stored signer chain in this batch's earlier work.

## Not done in this batch

- Live database, live HRMIS, live email, Adobe: externally unverified.
- Scheduled sync: disabled.
- Accessibility audit, narrow-screen measurement and load timing: prepared as checks for Batch 8, not measured here.
- Browser screenshots of the new pages: not taken in this pass if the local app was not started. See the implementation report.
