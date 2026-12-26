# Phase 1 report: shared foundations

Phase 1 is committed locally on `production-readiness` as `c9f26d9` (`feat(ui): shared foundations`). Nothing was pushed.

Screens were not migrated. Shared tokens and `Button` changed the screens below. Each was opened on isolated UAT (`http://127.0.0.1:54321`) at 1440, 768 and 390 for the roles that can open it.

| Role | Screens |
| --- | --- |
| Employee | Dashboard, My Appraisals, draft appraisal |
| Supervisor | Dashboard, My Appraisals, pending-approval appraisal, Request Changes |
| Department head | Dashboard, Department overview |
| HR | Dashboard, HR Administration |
| Administrator | Dashboard, HR Administration |

Visible after Phase 1: canvas page background, black default buttons, Request Changes **OK** was black, page and section titles were heavier. The numbered stepper, raw tables, login, and other badge maps were unchanged at the end of Phase 1.

Before and after images are in `docs/ui-build/phase-1/`. Login and User Administration were not captured. Login still shows a staff-style email placeholder. Local User Administration lists accounts that are not `@uat.invalid`.

## Tests changed because the design was meant to change

- `tests/lib/design-tokens.test.ts`: canvas, 8px/12px radii, page/section/group type
- `tests/components/ui-primitives.test.ts`: default button uses accent; Submitted uses warning
- `tests/components/midyear-substatus.test.ts` and `tests/components/midyear-review-layout.test.ts`: Mid-Year employee input is lavender, manager review is warning

## Tests added

- `tests/components/ui-foundations.test.ts`: every stored status, RatingControl keyboard and stored values, dialog focus and Escape, including a dialog with no trigger
- `tests/lib/display-date.test.ts`: `25 Dec 2026`, date-only values, timestamps near midnight

## Checks

- Type check: passed
- Lint: 0 errors, 13 warnings, same as baseline
- Tests: 140 files, 2,705 passed. One earlier full run timed out in `team-status-summary`; that file passed alone, and the clean full rerun passed
- Build: passed. Same pre-existing warnings: React 18 deprecation, `middleware` → `proxy`
- No page-wide sideways scroll on the 36 viewed widths
- Keyboard: Tab reaches Add Objective and Request Changes, with a visible focus ring on Request Changes. Escape closes Request Changes and returns focus to that button
- Contrast: secondary text 5.13:1 on white and 4.83:1 on canvas. Focus ring 19.31:1. `--ds-border-control` is 3.08:1 on white and 2.89:1 on canvas

## Completion check on the Phase 1 after image

`docs/ui-build/phase-1/after/employee-appraisal-1440.png` shows “Could not check whether the plan is complete”. Submit for Approval is disabled in that image.

The failed response itself was not recorded, so the HTTP status of that one load is **NOT DETERMINED**. The completion route returns 503 when the management-track lookup fails, and the page treats any non-OK response as a failed check. Phase 1 did not change that route or the submit readiness code.

Evidence that the failure followed machine load, not Phase 1:

- The failing 1440 image was written at 1:43:55 pm on 26/12/2026, while lint was still running. Lint finished at about 1:45 pm.
- The 768 image written 14 seconds later showed the blocker list.
- The before 1440 image, written at 12:57:12 pm, showed the blocker list.
- The page was then loaded 10 times at 1440px with no tests or builds running. All 10 loads succeeded. Each load made 4 completion requests. Every request returned status 200, `canSubmit: false`, and 4 blockers. The page showed “Appraisal incomplete”, not the failure message. Submit stayed disabled on every load.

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

No code change was made for this check. Submit stays blocked unless the completion response says `canSubmit` is true.

## Not verified

- Saved payloads were not compared. No save, submit, approve, or return was sent. Request Changes was opened and cancelled with Escape
- Read-only and permission behaviour was checked only by leaving those actions unused and by the existing tests
- Screens not opened in this phase include 360, check-ins, profile, history, login, and User Administration
- Before images are incomplete for several 768 and 390 views. Those earlier screens cannot be recaptured
- RatingControl, Drawer, Skeleton, AppraisalProgress, Field, Textarea, and the date helper were in place and unused on screens, as Phase 1 requires

## Seen, not introduced by screen migration

- Numbered stepper text overlaps at 768 and 390
- My Appraisals, Department overview, and HR Administration clip columns at 390; HR Administration also clips at 768
- Department breadcrumb still said Page
- Empty workplan still says `1 objective(s) incomplete`
- Supervisor dashboard still shows Draft / Stage 1 of 8 with “No appraisal has been created for you yet”
- Supervisor sidebar still said Employee
- Request Changes still said OK at the end of Phase 1
- Approve Workplan, Request Changes, and Submit for Approval stay 36px because those screens still use the compact size
- Submit for Approval stays disabled on the incomplete draft

## Decisions needed

1. Keep `--ds-border-control` as specified, even though it is 2.89:1 on the new canvas.
2. User Administration screenshots need a local user list that contains only synthetic accounts.
