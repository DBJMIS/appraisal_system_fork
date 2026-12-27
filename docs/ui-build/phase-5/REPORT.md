# Phase 5 report: dashboards, HR and admin

Phase 5 stayed on `production-readiness`. Nothing was pushed. Phase 4 remains `16954de`.

Isolated UAT only: app `http://localhost:3000`, database `127.0.0.1:54329` / `dbj_uat`. Before the figure comparison, `inet_server_addr()` was `127.0.0.1/32`. Adobe Sign, Azure mail, and `CRON_SECRET` stayed unset. No email and no signature request was sent.

## Screens

Before images are in `docs/ui-build/phase-5/`. After images at 1440 and 390 cover the dashboard for employee, supervisor and HR, department overview, HR Administration tabs, HR operations, HR review, Mid-Year, analytics, trends, All appraisals, workflow exceptions, create missing, All 360 Reviews, 360 questions, Operational Plan, the operational plan cycle detail, profile and login. HR operations due dates show as 31 Oct 2041 and 31 Mar 2042.

| Screen | What changed |
| --- | --- |
| Dashboard | Title first, then Needs your action with a button on each item, then the person's appraisal, then the team. Quick actions were removed. My Appraisals, 360 Feedback and Development Profile are in the menu. My Workplan opened the current appraisal, which My Appraisals already reaches. Recent scores appear only when there are scores. Team rows are a table. |
| HR dashboard | Action items, then the stage pipeline, then Total employees, In progress, Average official score and 360 reviews active. Completed and pending supervisor-review counts stay in the pipeline and are not repeated as cards. Grade bars use one colour; the legend names each grade. |
| Department overview | Read-only. Grades only after completion. Cycle picker and Apply sit in one row on a wide screen. |
| HR Administration | Page title, sentence-case headers, Phase or Not set, shared status badge. Close cycle asks for confirmation. Cancel leaves the cycle open. Confirm closes it. The same database was restored afterwards. Other tabs lost the icon tiles. Tables stack below 768px. |
| HR operations, analytics, Mid-Year, exceptions, All appraisals, HR review | Cycle picker and Apply stay together where the page has one. Wide tables stack into labelled cards below 768px. Exception text wraps. Cycle and type are plain text. |
| Operational Plan | Page title first. Upload, sync and uploaded cycles are separate panels without icon tiles or grey header bars. The active-cycle switch stays inside its track. The cycle detail page uses the same layout, and the objectives table stacks below 768px. |
| User administration | The list stacks into labelled cards below 768px. No screenshot was kept, because the list includes addresses that are not synthetic UAT accounts. Layout was checked in the browser: overflow 0 at 1440 and 390, and each row still has its Save button. |
| All 360 Reviews | The participant search field is wide enough for its placeholder. |
| Profile, login, error pages | Supervisor wording. Login placeholder is Email address. `error.tsx` and `not-found.tsx` use the shared style and show no technical details. |
| Remaining dialogs | `alert` and `confirm` on the screens touched here now use the shared dialog, with the same wording and the same outcome. |

On-screen role wording says Supervisor. Stored 360 questions can still say "manager". Email kind labels were left as email wording.

## Figures

The prepared backup was restored, then the same pages were opened on this build and on `64aad0a`.

- HR dashboard: 10 employees, pipeline 3, 1, 3, 0, 1, 1, 1, 0, in progress 7, division 10 employees, 0 completed, 7 in progress. `64aad0a` also showed completed 0 and pending manager reviews 1; those counts are the Complete and Supervisor review pipeline boxes on this build.
- Supervisor dashboard: pending reviews 2, team in progress 6, historical score 65.4%.
- HR operations: counted 10, stage counts 3, 1, 3, 0, 1, 1, 1, 0, supervisor workload 8 and 1.
- Analytics: counted 10, completed 0, awaiting finalisation 2, in progress 8.
- Mid-Year: 10 not started.
- Department: 10 appraisals, 0 completed, 3 with no appraisal, 1 department, 13 people.

## Close cycle

On Appraisal cycles, Close cycle for SYNTHETIC UAT-2041 Plain opened the confirmation. The dialog says Mid-Year and reminder settings lock, reminders stop, and reopening uses the Open action. Cancel left the cycle open. Confirm set it to closed. The prepared backup was restored and the cycle was open again. SYN-EMP-01 was DRAFT after that restore.

## Checks

- Type check: passed
- Lint: 0 errors, 13 warnings
- Tests: 154 files, 2,791 passed. One full run failed the dialog focus test under load; the file passed alone and the next full run passed.
- Build: passed with UAT settings. The build output contains `http://127.0.0.1:54321`
- Overflow: measured 0 at 1440 and 390 on the captured screens
- Keyboard: Tab reached Create cycle, Apply, Download CSV, department Apply, the dashboard Continue button, and Sync from API on Operational Plan. Focus was visible.
- Contrast: heading 18.28:1, secondary text 5.13:1, cycle control border 3.08:1

## Tests changed

- Mid-Year and check-in failure messages now appear in the notice dialog, so those tests look for the same message in the page.
- Reminder preview role text is Supervisor.

Permission, workflow and scoring assertions were not weakened.

## Not checked

- User Administration screenshots. The page opened as the synthetic administrator. The list includes addresses that are not synthetic UAT accounts, so no screenshot was kept.
- 768px screenshots. Overflow was the check used at 390 and 1440.
- A 360 cycle with participants. The prepared data has no 360 cycle.
- `confirmNavigation` in `hooks/useUnsavedChanges.ts` is unused. The browser leave prompt is unchanged.

## Open notes

- `/admin/users` stays limited to the administrator role. HR is sent to the dashboard.
- The profile View button beside the supervisor still has no action, as before.
- Operational Plan dates now use the shared on-screen date. The cycle detail page shows "by —" when the stored uploader name is empty.
