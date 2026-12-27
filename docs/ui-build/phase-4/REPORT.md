# Phase 4 report: reviews and feedback

Phase 4 stayed on `production-readiness`. Nothing was pushed. Phase 3 remains `7ca5667`.

Isolated UAT only: app `http://localhost:3000`, database `127.0.0.1:54329` / `dbj_uat`. Before the process runs, `inet_server_addr()` was `127.0.0.1/32`. Adobe Sign, Azure mail, and `CRON_SECRET` stayed unset. No email and no signature request was sent.

## Screens

Before images for the empty 360 list, check-ins, development and history are in `docs/ui-build/phase-4/`. The 360 form, cycle and report were captured after a synthetic cycle existed, then again after the layout change.

A synthetic cycle was created through the app. HR created appraisal cycle `UAT-2042 Leadership Feedback`, which also created the feedback cycle `427bd3a2-de8b-4040-981d-3834ad7ac41c`. Initialize on All 360 Reviews assigned reviewers. Notifications were not sent. The form used reviewer row `4c028c69-a69b-49af-ba82-036b49e7cc0d`, SYN-EMP-01 reviewing SYN-MGR-01 as a direct report. Stored questions were not rewritten. Several still say "your manager".

| Screen | What changed |
| --- | --- |
| 360 list | Canvas background. Sentence-case headers. Tables stack into labelled cards below 768px. Relationship `MANAGER` shows as Supervisor. Team copy says "People you supervise". Dates use `formatDisplayDate`. |
| 360 cycle and report | Grey header bars removed. Dates show `1 Apr 2042 – 31 Mar 2043`. Supervisor average and Supervisor feedback. Reviewer table stacks on a small screen. |
| 360 form | Rating and comment stack below `md`. The sticky footer stacks. Padding keeps the last question above the bar after scroll. |
| Development Profile | Fields stack below `md`. Grey panel headers removed. Supervisor wording. Skills table stacks. Sticky save stacks on a small screen. |
| EQ | Rating buttons wrap. Below `md`, Previous and Next sit on one row and the page dots sit beneath. |
| Performance History | Supervisor comments. The table stacks with labels below 768px. |
| Check-ins and Mid-Year | Remaining on-screen Manager strings say Supervisor, including "Submit supervisor review", "Awaiting supervisor review", and "Note from your supervisor". The Mid-Year substatus label is "Supervisor review". The informal history grid stacks below `md`. |

`/manager/reviews` and `/workplan-approvals` still redirect to My Appraisals. Those screens were captured before the change and were not rebuilt, because the routes do not render their old pages.

## Process comparison

The prepared backup was restored before the `64aad0a` run and before the HEAD run. The full comparison from the Phase 3 report was repeated. Every step matched, including check-in create and save, and Mid-Year start, employee submit, supervisor review and complete. Sent payloads, responses and saved records were the same. Final scores matched: `totalPoints` 68.8, `overallGrade` E, `overallPct` 68.8, `complete` true. Excel cell contents matched. PDF preview was 31,769 bytes on both runs. Diffs were empty.

After that HEAD run, SYN-EMP-01 was left in MANAGER_REVIEW. The original UAT copy was not restored yet. That restore is part of the finish step.

## Screenshots

After images at 1440 and 390: `after-feedback-list`, `after-feedback-cycle`, `after-feedback-form`, `after-feedback-report`, `after-feedback-supervisor`, `after-development`, `after-eq`, `after-history`, `after-history-hr`, `after-checkins`. Bottom checks: `after-development-390-bottom.png`, `after-eq-390-bottom.png`, `after-feedback-form-390-bottom.png`. The Next.js badge was hidden.

Measured page overflow was 0 at 1440, 768 and 390 on the feedback list, cycle, form, report, development, EQ, employee history, supervisor 360, check-ins, and HR historical history. Full-page images make the sticky bars look as if they cover a field. After scrolling, the last development field and the last 360 rating sat above the bar.

## Checks

- Type check: passed
- Lint: 0 errors, 13 warnings
- Tests: 154 files, 2,791 passed
- Build: passed, with UAT settings. The build output contains `http://127.0.0.1:54321`
- Keyboard: Tab reached Save Development Profile. Focus used the browser outline.
- Contrast: L&D label 5.13:1, input border 3.08:1, Save text 19.31:1

## Tests changed

Visible Mid-Year labels changed from Manager to Supervisor, so these tests now look for the Supervisor wording: `midyear-review-layout`, `midyear-draft-save`, `midyear-submit-gating`, `midyear-substatus`, `midyear-polish`, `midyear-banner-ui`, `midyear-reopen-action`, `midyear-assessment-ui`. Permission, workflow and scoring assertions were not weakened.

## Not checked

- A submitted 360 review, a closed-cycle report with scores, and the HR All 360 Reviews screen after this layout change. The report page was opened while the cycle was still Active, so the consolidated report was not generated.
- Saving a 360 draft or submitting the form. That would change review records. The appraisal check-in and Mid-Year saves were compared with `64aad0a`.
- Employee history with a completed cycle. SYN-EMP-01 has no completed appraisal. HR historical history showed 65.4 / E.
- The employee cycle page has no Start control for SYN-EMP-01, because that person has no participant reviewer row. The before image was the same. Self-assessment is opened from View self-assessment on the list.
- Mid-Year workspace with ratings entered, after the Supervisor wording change. The check-in screenshots show the review not started. The save and submit steps were compared through the process run.
- PDF, email and API text. Those still say manager where they did before.
- 768px screenshots. Overflow was measured at 768. Full-page images were taken at 1440 and 390.

## Open notes

- Stored 360 question text still says "your manager". That is question content, not screen chrome.
- The 360 cycle is not in the prepared backup. A later restore removes it.
- EQ still renders two Next buttons. The desktop button is hidden below `md`.
