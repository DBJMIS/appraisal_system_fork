# UI build final report

This run stayed on `production-readiness`. Nothing was pushed. The previous verified candidate remains `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee`.

## Proposed release candidate

Proposed application candidate: `f33452ceb9d0a1a938d27ac32ff8bcf8dd7b929d` (`chore(ui): enforce design system`).

That proposal is not a production release and not HR acceptance. The later documentation commit records the evidence and is not itself the application candidate.

## What changed

| Step | Commit | Result |
| --- | --- | --- |
| Phase 3 proof | `1e147f6` | Appraisal details proved against `64aad0a` |
| Part A layouts | `7ca5667` | Workplan, supervisor results and competencies rebuilt. Process comparison matched |
| Phase 4 | `16954de` | Reviews and feedback. Check-in and Mid-Year comparison matched |
| Phase 5 | `8f54be1` | Dashboards, HR and admin. Figures matched `64aad0a`. Close cycle Cancel and Confirm were tested, then the prepared database was restored |
| Phase 6 | `f33452c` | Design tokens, shared login and confirmation controls, ESLint enforcement, `DESIGN.md` |

On-screen role wording says Supervisor. PDF, email and API text were left as they were for the process comparison.

Scores and points can appear before the supervisor has rated. The competency row uses the supervisor rating when one exists, otherwise the employee rating. Workplan points fall back to the employee result when no supervisor result exists. `64aad0a` does the same. The official Summary does not use that fallback.

## Checks

Phase 6 type check passed. Lint stayed at 0 errors and 13 warnings. The full suite passed: 154 files, 2,791 tests. The UAT build passed and contains `http://127.0.0.1:54321`. Technical HR-01 to HR-20 were rerun. Formal HR result columns were left blank.

The original UAT database was restored and confirmed on `127.0.0.1`. Table counts matched the original backup. SYN-EMP-01 is DRAFT and the workplan is empty.

## What was not checked

- Formal HR acceptance
- Live Entra, HRMIS, Adobe Sign, Graph email and AchieveIt
- Impeccable audit and polish
- User Administration screenshots
- 768px screenshots
- A live Mid-Year reopen and a live dispute
- Adobe refusal on a fully rated appraisal, because the prepared supervisor-review record is incomplete

## Open bugs and notes

- Scores can show before the supervisor rates, matching `64aad0a`
- The non-supervisor Actual YTD path still shows EMP and MGR labels
- Stored 360 questions can still say manager
- The profile View button beside the supervisor has no action
- `confirmNavigation` is unused
- `/admin/users` stays administrator-only
- Cycle creation can still store a doubled `FY` prefix. That change was not approved
- Department overview stays hidden from department heads when `/api/me` returns roles only. That change was not approved
- Leadership weights still total 135. That is HR decision B6-2
- Summary grade columns still differ from the official grade bands. That is reported only

## Decisions needed

- Whether to accept `f33452c` as the proposed UI candidate
- The open HR decisions already listed in the release documents
- Whether remaining native controls should be replaced later
- Whether PDF and email wording should say Supervisor
