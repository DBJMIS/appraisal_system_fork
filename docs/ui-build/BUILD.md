# DBJ Ascend UI build: final instructions

This replaces Phases 1-6 of the earlier prompt. `PLAN.md` holds the evidence. Where this file and `PLAN.md` differ on presentation, this file wins. Where a mockup and the app differ on behaviour, the app wins.

## Goal

Every screen looks like one product: clear, calm and predictable. Refine the current identity (dark sidebar, Inter, black main buttons, `--ds-*` tokens). This is not a rebrand.

References in `docs/ui-design/`: `dashboard`, `my-appraisals`, `team-org-chart`, `workplan`, `manager-review-results`, `manager-review-competencies`, `hr-administration`, `shared-components`, `sidebar`. The PNGs show the target. The HTML uses a mockup runtime: read values from it, never copy its markup, scripts or sample people.

## Rules

1. Stay on `production-readiness`. No new branches or worktrees. Never touch the stash. Never amend, rebase or squash `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee`.
2. One phase at a time. After each: run the checks, commit locally, report, and STOP until told "continue". Never push or deploy.
3. Presentation only. Do not change schema, stored data, API behaviour, permissions, workflow transitions, scoring, autosave, signing, notifications, emails, PDF or Excel output. The only exceptions are the items in "Approved small fixes".
4. Keep every action, field, validation message, permission check and confirmation. Restyle the risky components listed in `PLAN.md`; do not rewrite their logic.
5. Do not show or imply a switched-off feature. That includes delegation, returning a signed appraisal, and submit-time approval.
6. Never rank or sort people by score.
7. Use isolated UAT and synthetic accounts only. Confirm the database host is local before each session.
8. No new dependencies without asking.
9. Leave `AGENTS.md`, `supabase/.temp/`, `docs/batch6-screenshots.zip` and `tsconfig.tsbuildinfo` uncommitted.
10. Do not guess. Write "NOT DETERMINED" and say what is needed.

## Design decisions

### Tokens (edit `app/globals.css` and `lib/design-tokens.ts`, not individual screens)

| Token | Now | Change |
| --- | --- | --- |
| `--ds-canvas` | does not exist | Add `#f7f8f9`. Page background behind white panels |
| `--ds-radius-button`, `--ds-radius-control` | 6px | 8px |
| `--ds-radius-panel` | 8px | 12px |
| `ds-page-title` | 28px / 500 | 28px / 600, letter-spacing -0.02em |
| `ds-section` | 18px / 500 | 18px / 600, letter-spacing -0.01em |
| `ds-group` | does not exist | Add 15px / 600 for panel and row titles |
| `--ds-text-muted` `#8b949e` | placeholders | Keep for disabled text and decoration only. It is 3.1:1 on white, so placeholders and any readable text use `--ds-text-secondary` |

Keep the other `--ds-*` values, including the black focus ring, `--ds-border-control`, and the success, warning, error and lavender families. Do not add a second palette. Retire `ms-*` colours, legacy aliases and hardcoded hex as screens are migrated.

### Buttons

The shared `Button` default is slate grey, which is why screens hand-write black buttons and why the Request Changes dialog has a grey "OK". Fix the cause:

- `default`: `bg-ds-accent`, `hover:bg-ds-accent-hover`. Do not change `--ds-primary` itself.
- Heights: 40px on desktop, 44px below 768px. Compact 36px only inside dense tables.
- One black button per view, for the main action. Everything else is `outline` or `ghost`.
- `destructive` only confirms something destructive. "Recall submission" is `outline`, not red.
- A button says what it does. "OK" becomes "Request changes".

### Status

- One `StatusBadge`, one map: `lib/appraisal-status-display.ts`. Remove the other badge maps by pointing them at it.
- Tones: neutral for Draft, Cancelled, Closed, Archived, Not started. Lavender for In progress and Self Assessment (the app's existing colour; this replaces blue in `PLAN.md`). Warning for Pending Approval, Submitted, Manager Review, Pending Sign-off, HOD Review and HR Review. Success for Complete, Open and Active.
- Mid-Year: employee input is lavender, manager review is warning, complete is success.
- The same status has the same label and capitalisation on every screen. Dashboard badges are not uppercase.
- Cycle, type and weight are plain text, not badges. No black weight chips.

### Layout

- Content starts on the same left edge as the breadcrumb. Page padding 32px, 16px below 768px. Max width 1280px; workplan and wide tables use the full width.
- White panels on the canvas, 1px border, no shadow. No grey panel header bars. Never a card inside a card.
- `PageHeader` on every page: title, one line of description at body size, actions on the right. The title comes before any panel. No icon tile beside the title and no uppercase line above it.
- Tables: sentence-case headers at 13px / 500 in secondary text, numbers right-aligned with tabular figures, hairline row borders. Headers never overlap and columns never clip. Use a labelled scroll area only as a last resort.
- Menu icons and avatars are neutral grey. Only the selected menu item is coloured.
- No coloured bar down one side of a card or row.

### Fields

Visible label, message directly beneath, control border `--ds-border-control`. Textareas grow to show all their text. No clipped values.

### Ratings

One `RatingControl`: equal buttons built on native radio inputs, selected one black, label shown beneath, usable by arrow keys. It takes the scale as input: 1-10 for competencies and leadership, 1-5 for 360 and EQ. Stored values do not change.

### Appraisal progress

Replace the numbered stepper with the 8-part bar in `workplan.png`: completed parts green, current part black, the rest grey, with labels beneath. Below 768px show only "Step 1 of 8: Draft" and "Next: Approval" with the bar. The current stepper text overlaps at 390px.

### Dates

"25 Dec 2026" on screen, without shifting the day by time zone. Stored formats, inputs, PDF and Excel stay as they are.

### States and motion

Every control: hover, focus, disabled, loading. Every screen: skeleton, empty (what happens next), error (what happened and what to do), read-only. Transitions 100-200ms, only to show a change. Respect reduced motion.

## Approved small fixes

Presentation bugs. Commit separately from restyling, as `fix(ui): ...`, each with a test.

1. Breadcrumb shows "Page", "exceptions" or "create-missing": use the page's real title.
2. Role shown as "hr" or "manager": show "HR", "Supervisor", "Department head" or "Administrator", using only roles the app already knows. If it cannot tell two apart, say so.
3. Sign-offs tab is blank at Pending Sign-off when no agreement exists: show a plain message. Do not create or infer an agreement.
4. A completed appraisal still shows "Generate PDF & send via Adobe Sign" and an editable comments box: hide the action and show comments read-only. Do not change server rules.
5. Supervisor dashboard shows "Draft / Stage 1 of 8" and "No appraisal has been created for you yet" together: show only what is true.
6. Close cycle has no confirmation: add an `AlertDialog`. State that Mid-Year and reminder settings lock, reminders stop, and reopening uses the Open action, which also creates appraisals.
7. Repeated "FY" on screen: use the existing `fiscalYearLabel` and collapse helpers everywhere a cycle is displayed.
8. An empty workplan says "1 objective(s) incomplete": say "Add at least one objective". Keep the rule.
9. `window.confirm`, `alert` and `prompt`: replace with shared dialogs, same wording and same outcome. Any text the prompt collected is still collected and sent identically.

## Not approved: report only

- **Cycle creation stores a doubled prefix.** `app/api/admin/cycles/route.ts:70,123` and `app/api/cycles/route.ts:43` store `FY ${fiscal_year}` even when the entry already starts with "FY". Propose the smallest fix and wait.
- **Department overview link is hidden** from department heads because `/api/me` returns `roles` only. Propose a fix that shows it to department heads and not to every supervisor. Wait.
- **Leadership weights total 135.** This is HR decision B6-2, not a bug. Show totals honestly. Change no default.
- **Summary grade columns** show A ×1.0, B ×0.8, C ×0.6, D ×0.4, E ×0.2, while official grades start at 95, 90, 80 and 70. Explain where the columns come from, whether they mislead staff, and how this relates to HR decisions Q4 and Q8. Change nothing.
- **"Manager" or "supervisor".** List every on-screen, PDF and email use. Keep current wording until told otherwise.

## Phase 1: Foundations

- Apply the token changes. Fix `Button`. Update Input, Select, Checkbox, Label, Card, Table, Tabs, Badge, StatusBadge, Dialog, AlertDialog, Toast, Tooltip, EmptyState, Progress, Avatar, PageHeader.
- Bring the existing unused `Textarea` into use if it is still there; `PLAN.md` says it is missing and the earlier audit says it exists, so check. Add field wrapper, `RatingControl`, `Drawer`, `Skeleton`, `AppraisalProgress`, and a date display helper.
- Do not migrate screens yet. Because `Button` and tokens are shared, some screens will change now: list them and check that none is broken.
- Tests: StatusBadge covers every stored status; RatingControl keyboard use and unchanged values; dates near midnight; dialog focus and Escape.
- Commit `feat(ui): shared foundations`. STOP.

## Phase 2: Shell, My Appraisals, org chart

- Sidebar and top bar per `sidebar` and `my-appraisals`. Use `public/brand/dbj-ascend-logo.png`. Keep collapse, the mobile menu and role-based items. One account control, in the top bar, with name and role; first move every action from the sidebar account block to it.
- My Appraisals: own appraisal first with current and next step, then the team. If there is none, say so in one line, not a large empty panel.
- Org chart per `team-org-chart`:
  - One `OrgChart` used by My Appraisals and the profile's "People reporting to you".
  - Same HRMIS source, 4-level limit and Open/View rules as now. Profile keeps loading deeper teams on demand; My Appraisals keeps using what it already loaded.
  - Up to 4 direct reports: a row. 5 or more: a stacked list with a side line. The largest synthetic team is 10, so test that.
  - Card: name, job title or "Job title not set", status, action. Mark inactive people. Show "No appraisal this cycle" where that is true.
  - Stop safely on circular reporting lines.
  - Chart / List switch on My Appraisals: List by default when there are 5 or more direct reports or below 768px, otherwise Chart.
  - A nested list in the markup, so screen readers get the hierarchy. Expand buttons announce their state.
- Small fixes 1, 2 and 7.
- Commit `feat(ui): shell, appraisals and org chart`. STOP.

## Phase 3: Appraisal details

- Header, `AppraisalProgress` and tabs. Tabs scroll on small screens with a visible cue.
- Workplan per `workplan`: group by `divisional_objective_id` for display only. Null goes under "Not linked to an objective". Keep `created_at` order inside each group, and leave save, reload, import and export order unchanged. Test on synthetic plans with linked, unlinked and mixed rows. The UAT draft plan is empty, so add synthetic data through the existing UAT scripts only.
- Bottom bar: total weight, link to what is incomplete, Save, and the stage's main action. Say why it is disabled. The full list of blockers opens from the bar instead of a large banner.
- Supervisor results per `manager-review-results`. Keep "Accept all" with its preview, evidence, Mid-Year figures, and calculated results from existing code.
- Core, Technical, Productivity and Leadership per `manager-review-competencies`. Keep the comment fields; show an existing comment without a click.
- Summary: show the official score once, not twice. Then components, then grade definitions. Keep the provisional and official wording exactly.
- Sign-offs, HR actions, HR review panel, corrections, Audit trail and evidence follow the same patterns.
- Small fixes 3, 4, 8 and the workplan part of 9.
- Commit `feat(ui): appraisal details`. STOP.

## Phase 4: Reviews and feedback

Check-ins, Mid-Year, `/manager/reviews`, `/workplan-approvals`, 360 list, form and report, Development Profile, EQ, Performance History. Remove the grey page background on 360 Feedback.

The 360 form and report have never been seen with data. Create a synthetic 360 cycle in isolated UAT using existing scripts or screens, capture both before changing them, and include before and after images in the report.

Commit `feat(ui): reviews and feedback`. STOP.

## Phase 5: Dashboards, HR and admin

- Dashboard per `dashboard`: title, then "Needs your action" with a button on each item, own appraisal, team. Remove Quick actions, because every link is in the menu; confirm that first. Keep Recent scores only when there are scores. The employee version is the same page without the team.
- HR dashboard: action items, then the stage pipeline, then figures the pipeline does not already show. No repeated counts.
- Department overview: keep it read-only, with grades only after completion. Put the cycle picker and Apply in one row.
- HR Administration per `hr-administration`, all tabs, with small fix 6.
- HR operations, HR review, Mid-Year, trends, analytics, All Appraisals, create missing, exceptions, All 360 Reviews, questions, Operational Plan, User Administration, profile, login. The Operational Plan switches currently overflow their track.
- Add `app/error.tsx` and `app/not-found.tsx` in the shared style, with no technical details.
- Charts: one style, colours that work without relying on hue. Do not replace a chart library.
- Small fix 5 and the rest of 9.
- Commit `feat(ui): dashboards, HR and admin`. STOP.

## Phase 6: Consistency and release evidence

- Replace remaining raw controls, hex colours and avoidable inline styles. List justified exceptions.
- Add ESLint rules with the current setup to block raw controls and hardcoded colours outside shared components.
- Remove UI components only when nothing imports them.
- Write `DESIGN.md`: tokens, components, rules. If one exists, ask first.
- If Impeccable is installed, run its `audit` and `polish` on the dashboard, workplan, manager review and one admin page, in product mode. Do not use `bolder`, `overdrive` or `delight`.
- Rerun the technical HR-01 to HR-20 checks on isolated UAT. Leave the formal HR result columns blank.
- Update user guides, the UAT package and navigation references. In the release documents, record the new candidate SHA as a proposal and keep `64aad0a` as the previous verified candidate.
- Commit `chore(ui): enforce design system` and `docs: update UAT and release evidence`. STOP.

## Checks after every phase

- Type check, lint (no new warnings beyond the 13), full tests and build. Baseline: 138 files, 2,694 tests.
- Update a test only when visible design was meant to change. List each one with the reason. Never weaken tests for permissions, workflow or scoring.
- View every changed screen at 1440, 768 and 390px, for each role that can open it. No clipping, overlap or page-wide sideways scroll.
- Keyboard: reach and use the main action, with visible focus. Text at least 4.5:1; field borders and focus at least 3:1.
- Compare saved payloads, permissions and read-only behaviour with the baseline.
- If something was not checked, say so. Never report it as passed.

## Report after every phase

Screens done, before and after images in `docs/ui-build/phase-N/`, tests changed and why, check results, what was not verified, new bugs, decisions needed.
