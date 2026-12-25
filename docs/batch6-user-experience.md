# Batch 6: business process simplification and user experience

Batch 6 reduced effort and confusion in the appraisal journeys without removing any approval, audit record, consent or review introduced in Batches 1-5. Every change was tested in a local browser with synthetic employees, a local database and mocked Adobe Sign, HRMIS and email. Nothing was deployed, no live migration was run, and no live email, Adobe agreement, HRMIS write or paid AI request was made.

Related documents:
- [HR decision register](hr-decisions.md): every policy question, including the two Batch 6 switches.
- [HR correction workflow](hr-correction-workflow.md): the controlled return from HR Review (R-B5-2).
- [Database deployment](database-deployment.md#migration-0084-hr-corrections): migration 0084.

## 1. Method

**Environment:**
- local Postgres with the full migration chain to 0084, PostgREST and the Next.js development server;
- mocked Adobe Sign, with a control endpoint that marks an agreement signed;
- the UAT credentials sign-in, with synthetic people:

| Person | Role in the journeys |
| --- | --- |
| Dan Draft, Ravi Returned, Erin Employee, Pia Signoff, Hugo Finalise, Mia Midyear | Employees |
| Sam Supervisor | Supervisor of 10 |
| Tara Teamlead | Supervisor |
| Hana Head | Head of department |
| Harper Hall | HR |
| Nia Newjoiner | Joiner |
| Owen | Has no supervisor |

**Before:** the journeys were walked through by hand in the browser on the Batch 5 code (commit `a9a21ea`), and every interaction was counted. Results are in section 4, marked "counted by hand". Where a figure is extrapolated, for example to three objectives, it is marked **estimate**.

**After:** a scripted headless browser (Microsoft Edge through the DevTools protocol) ran each journey on the Batch 6 code. It recorded:
- **clicks:** buttons, links, tabs and checkboxes;
- **entries:** typed fields and selected ratings;
- **page loads:** full navigations.

Sign-in is excluded from both. A script that failed for a test-data or timing reason was fixed and re-run; the reasons are in section 9. The after figures are **measured**.

**What the figures are not:**
- They are not timings. No figure is a percentage.
- One person ran each journey on one data set, so the figures show the shape of each journey, not a statistical result.

## 2. Journey assessment

### J1. Employee annual appraisal (Dan, Erin, Pia)

| | Before (Batch 5) | After (Batch 6) |
| --- | --- | --- |
| Finding the work | Dashboard → "Go to my appraisal" → list → Open (2 clicks, 2 loads) | "Action required" names the next step and opens it (1 click) |
| Planning | About 10 interactions per objective. Core weights all start at 0; productivity at 70 "points". 5 separate saves | Unchanged. Default weights await HR decision B6-2; no defaults were invented |
| Submission | Submit (no confirmation, full reload), then a second "Approve" click by the same person | One confirmation that names the supervisor, with an explicit "I agree with this plan" checkbox (switch B6-1). Without the switch: submit with confirmation, approval separate as before |
| Year-round | Only Workplan and Check-ins tabs in progress; competencies and weights invisible all year; "Reference only" above "Enter actual results" | Read-only agreed plan with "agreed by ⟨employee⟩ on ⟨date⟩ and by ⟨supervisor⟩ on ⟨date⟩"; competency tabs read-only for reference |
| Start Final Review | Available above an unfinished Mid-Year; no confirmation; a 409 if the Mid-Year was incomplete | Confirmation; disabled with the reason shown when the Mid-Year is not complete |
| Final self-assessment | Every annual figure blank; 12 ratings re-entered; 4 saves; no confirmation on submit | Optional copy of the employee's own Mid-Year figures and ratings: preview, blanks only, labelled "not verified annual results", editable. Submit has a confirmation |
| After submission | Progress bar "0% complete, 0/15 fields" (the supervisor's fields) | Bar hidden from the employee in Manager Review, Pending Sign-off and HR Review |
| Dates | Deadline 31 Dec shown as "30 Dec" (time-zone shift) | Shown as entered |
| Confusion | "Request Changes" offered on own plan; stacked validation banners; inputs announced only "Required" | Accessible names on objective fields and icon buttons; stacked banners remain (gap G-07) |
| Outcome | Completed with effort and a misleading 409 | Completed; measured in section 4 |

### J2. Returned workplan (Ravi)

| | Before | After |
| --- | --- | --- |
| Dashboard | "Draft", with no sign of a return | "Your workplan was returned — read the reason and resubmit" |
| Appraisal page | No notice; the reason was stored but never shown; Submit disabled with no explanation | Notice naming who returned it, when, and the reason |
| Resubmission | Submit, then approve again | One confirmation naming the supervisor (switch B6-1) |
| Outcome | Stalled unless someone explained the return | Completed in 4 clicks, 0 entries |

### J3. Supervisor of ten (Sam)

| | Before | After |
| --- | --- | --- |
| Dashboard | "Pending reviews 0" while two workplans awaited him; 13-14 unread notifications; a returned plan and a joiner without an appraisal both showed "Draft" | "Action required" lists each approval, assessment, check-in and HR return by person; "Pending reviews" counts the same items |
| Workplan approval | View → Approve; weights only visible on three other tabs | Dashboard item → Approve (2 clicks). The panel shows who has agreed |
| KPI verification | Accept per objective copied the figure locally only; Save Assessment was still needed; the unsaved-changes dialog had no Discard; Accept overlapped the result cell | Accept saves at once and counts as the decision. "Accept all eligible" previews every figure first. A summary shows "n of m verified"; "Go to next outstanding" helps. The dialog offers Save, Discard or Cancel |
| Sign-off | "Proceed to Sign-off" visible at 0/15 fields; one click sent the agreement with no preview; the title said "Annual Appraisal Annual Appraisal" | A readiness check lists what is missing; the send confirmation previews the signers and contents; the title is de-duplicated |
| After signing | "Advancing to HOD Review", but the status became HR Review | "All signatures collected · Next: HR review and completion"; the third signer is labelled HOD |
| HR return | Not possible | A dashboard item and HR's reason on the appraisal |

### J4. Head of department (Hana)

The HOD signs third, reads their department's appraisals, and never edits.

| | Before | After |
| --- | --- | --- |
| Dashboard | Direct reports only; "Pending reviews 0" | "Action required" covers their own appraisal and their direct reports. The department view is under My Appraisals (screenshot 48) |
| Department view | My Appraisals → "My Team's Appraisals" expands per supervisor (Sam 9, Tara 2) | Unchanged |
| Signing | Through Adobe Sign | Unchanged; the HOD is named as the third signer before sending |

There is still no department summary on the HOD dashboard (gap G-05). Building one is new functionality; it was not added.

### J5. HR administrator (Harper)

| | Before | After |
| --- | --- | --- |
| Dashboard | "MY APPRAISAL Harper Hall DRAFT" for an HR officer with no appraisal; the pipeline "Click to filter" did nothing | "Action required": appraisals awaiting finalisation, open corrections, and a link to workflow exceptions. "No appraisal has been created for you yet". The pipeline is unchanged (G-15) |
| Workflow exceptions | Always "There is no open appraisal cycle". The query used cycle statuses that do not exist (PostgREST error 22P02, read as "no cycle"). The same defect broke create-missing, the new-joiner banner and sync recording | Fixed in all four places. Each exception names **who resolves it**: HR; HR and the HRMIS owner; HR and MIS; or a pending HR decision |
| All Appraisals filter | No "In progress"; legacy Submitted and HOD Review shown as current | "In progress" and "Cancelled" added; legacy values labelled "(legacy)" |
| HR Review | "Mark as Complete" only: one click, no confirmation, no return path | The panel lists the finalisation checks. Completion needs a confirmation and takes an optional note. HR can record a correction (four types), which blocks completion until resolved. Return to the supervisor sits behind switch B6-3 |
| Errors | Raw database messages possible | Controlled messages; "nothing was changed" when a step fails |

### J6. Mid-cycle new joiner (Nia)

| | Before | After |
| --- | --- | --- |
| Detection | Broken (the cycle-status defect above): the banner never appeared, create-missing answered "No active cycle", and sync never recorded joiners | Banner on All Appraisals: "1 employee added since cycle started without an appraisal" |
| Creation | One button created appraisals for unnamed IDs and reported raw IDs | The page lists each person (name, job title, division) and the cycle before anything is created; results are reported by name (supervisor missing, not eligible, failed) |
| Joiner | — | Lands on "Action required: complete and submit your workplan", with the supervisor resolved from HRMIS |
| Not done | Proration, eligibility cut-off and joiner notification are policy (B6-7) | Unchanged |

Measured: HR used 2 clicks and 0 entries from the banner to the created appraisal.

## 3. Simplification register

Status values:
- **Implemented:** live in the code, with no switch.
- **Switched:** implemented and tested, but off until HR decides.
- **Not done:** documented only.

| Ref | Problem (before) | Change | Controls kept | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| S-01 | No single place says what to do next | Dashboard "Action required" for employee, supervisor and HR roles (`lib/action-items.ts`, `ActionRequiredPanel`); "Pending reviews" counts the same items | Reads only; every link opens a page that re-checks access | `tests/lib/action-items.test.ts`; screenshots 01, 05, 09, 32, 42, 52 | Implemented |
| S-02 | The submitter needed a second approval step | Explicit agreement at submission, recorded as their approval of that exact plan revision | Never implied by drafting; the other party still approves; a return clears both | E2E-01b (5 tests); screenshots 03, 04, 11 | Switched (B6-1) |
| S-03 | Return reason never shown | Return notice with who, when and why; dashboard item | Return still clears approvals | `tests/components/final-review-workplan.test.ts`; screenshots 09, 10 | Implemented |
| S-04 | Approval state unclear | "Agreed by … on … and by … on …" line; approval panel shows each party's state | Same approval records | Screenshots 06, 12 | Implemented |
| S-05 | Competencies and weights invisible all year | Read-only reference tabs in progress; consistent lock wording | Stage locks unchanged (refused by the API) | `competency-sections.test.ts`; screenshots 12, 13 | Implemented |
| S-06 | Start Final Review offered when it would fail | Disabled with the Mid-Year reason; confirmation otherwise | The route still enforces the same rule (same function) | `appraisal-page-shell.test.ts`; screenshots 14, 46 | Implemented |
| S-07 | Annual figures and ratings re-typed from Mid-Year | Copy the employee's own Mid-Year figures and ratings into blank self-assessment fields, after a preview | Blanks only; never automatic; never into supervisor fields; labelled unverified; editable; nothing saved until the employee saves | `midyear-carry-forward-route.test.ts`, `final-review-workplan.test.ts`; screenshots 16-19 | Implemented (HR to confirm, B6-8) |
| S-08 | Check-in "Apply to annual appraisal" for DATE objectives did not work and could have overwritten the annual result | Removed. Informal check-in figures and dates are saved with the check-in only; a note says the annual result is entered in the self-assessment. Fixed a PERCENT/PERCENTAGE mismatch | Annual results come only from the self-assessment and the supervisor | `checkins-midyear-inputs.test.ts`, `informal-checkin-inputs.test.ts` | Implemented |
| S-09 | Accept did not save; per-row only | Accept saves at once; "Accept all eligible" with a preview; verification summary; "Go to next outstanding" | Identical ACCEPTED record per objective; overrides and objectives without a usable figure are left alone and listed; supervisor result still required | `final-review-workplan.test.ts`; screenshots 22-24, 27, 28 | Implemented (HR to confirm, B6-9) |
| S-10 | Unsaved-changes dialog without Discard | Save, Discard or Cancel, in plain words | Unsaved work is never discarded silently | `appraisal-page-shell.test.ts` | Implemented |
| S-11 | Sign-off sent at once, with no readiness check or preview | Readiness check; send confirmation previewing signers and contents; de-duplicated title; correct wording after signing | All Batch 4 and 5 sign-off checks unchanged | `signoffs-tab.test.ts`; screenshots 26, 29-31 | Implemented |
| S-12 | Misleading progress bar | Hidden where it described someone else's fields | None affected | `appraisal-page-shell.test.ts` | Implemented |
| S-13 | HR Review: complete only, no return | Finalisation checks; confirmation with note; corrections (0084); return behind a switch | Only HR, never own; reason; audit; one open correction; signed documents and snapshots kept | E2E-16b; screenshots 34-45 | Implemented; return Switched (B6-3) |
| S-14 | Exceptions, create-missing, joiner banner and sync broken by the cycle-status query | Query uses the real statuses | None affected | `tests/e2e` scenarios 13-14; screenshots 33, 49 | Implemented |
| S-15 | Exceptions did not say who acts | "Who resolves it" column (`WORKFLOW_EXCEPTION_OWNER`) | Read-only report | Screenshot 33 | Implemented |
| S-16 | Bulk creation for unnamed people | Names, job title, division and cycle shown before creating; results by name | Same eligibility, supervisor and no-duplicate rules | `create-missing-appraisals.test.ts`; screenshots 50, 51 | Implemented |
| S-17 | Status filter wrong | "In progress" and "Cancelled" added; legacy values labelled | — | — | Implemented |
| S-18 | Current draft listed under past scores | Only completed appraisals in "Recent appraisal scores" | — | — | Implemented |
| S-19 | Dates shown a day early | One date formatter (no time-zone shift) for objective dates and agreement dates | — | Screenshot 27 (deadline 31 Dec 2026) | Implemented |
| S-20 | Excel import silently replaced saved objectives | Warning naming how many saved objectives will be replaced; button reads "Replace workplan with import" | The import route is unchanged | — | Implemented |
| S-21 | Fields announced only as "Required"; unnamed icon buttons | Accessible names on objective fields, Accept buttons, delete and rating controls | — | `competency-sections.test.ts` | Implemented |
| S-22 | Raw path segments in the breadcrumb; duplicate React key | Labels for Workflow exceptions and Create missing appraisals; unique keys | — | — | Implemented |
| S-23 | Supervisor named only from Manager Review | Supervisor named at every stage | — | `appraisal-page-shell.test.ts`; screenshot 46 | Implemented |
| S-24 | Every employee types core and productivity weights | Mechanism exists (HR Administration factor defaults); values await HR | — | — | Not done (B6-2) |

## 4. Before and after, by journey

"Interactions" are clicks plus entries. Sign-in and the click that opens the journey from a link outside the application are excluded.

### 4.1 Planning to submission (employee)

| | Before (counted by hand) | After (measured) |
| --- | --- | --- |
| Drafting one objective and setting weights | About 37 interactions, 5 saves | Not re-measured: unchanged until B6-2 |
| Navigating from the dashboard to the draft | 2 clicks, 2 page loads | 1 click, 1 page load |
| Submitting | 1 click, no confirmation, 1 page load | 3 clicks (Submit, agree, confirm), 1 page load |
| Submitter's own approval | 1 more click and a page load, often on a later visit | Included in submission (switch B6-1) |
| **Total from dashboard to "awaiting supervisor"** | **4 clicks, 0 entries, 3 page loads; 2 separate actions** | **4 clicks, 0 entries, 2 page loads; 1 action, with explicit agreement and the supervisor named** |

**Estimate (not measured):** with three objectives, drafting takes about 57 interactions before. After, it is the same until HR sets default weights. With defaults totalling 100, the 10 weight entries for core and productivity would drop to 2 Save clicks.

### 4.2 Workplan agreement (supervisor) and the returned plan

| | Before (counted by hand) | After (measured) |
| --- | --- | --- |
| Supervisor finds and approves (Sam) | Not discoverable from the dashboard ("Pending reviews 0"); View → Approve = 2 clicks once found | 2 clicks, 0 entries, 1 page load from the dashboard |
| Returned plan (Ravi) | Reason not visible anywhere; Submit disabled without explanation | 4 clicks, 0 entries, 2 page loads; reason, who and when shown |

### 4.3 Mid-Year to final self-assessment (employee, 12 competencies)

The data sets differ in size:
- **Before:** Mia, 3 objectives.
- **After:** Erin, 1 objective; Pia, the same planning data as Dan.

The after click count does not depend on the number of objectives: one preview copies every blank figure.

| | Before (counted by hand, Mia) | After (measured, Erin and Pia) |
| --- | --- | --- |
| Start Final Review | 1 click, no confirmation | 2 clicks (start, confirm) |
| Annual figures | One typed per objective (3) | 0 typed: one preview and copy for all objectives (2 clicks) |
| Competency ratings | 12 selected | 0 selected: preview and copy per section (2 clicks × 3) |
| Saves | 4 | 4 |
| Tab switches | 3, plus 1 back to the workplan | 3, plus 1 back to the workplan |
| Submit | 1 click, no confirmation | 2 clicks (submit, confirm) |
| **Total** | **about 23 interactions: about 8 clicks, 15 entries** | **Pia: 20 clicks, 0 entries, 2 page loads. Erin: 19 clicks, 0 entries (over two runs, excluding one no-op save)** |

Clicks rose and entries fell to zero. Each copy is deliberately explicit, with a preview and a confirmation per section, so nothing is filled without the employee's consent (§9 of the brief). An employee who does not want to copy types as before. **Estimate:** with more objectives, before grows by one entry per objective; after stays the same.

### 4.4 Supervisor KPI assessment (12 competencies)

The data sets differ in size:
- **Before:** Sam on Mia, 3 objectives.
- **After:** Sam on Erin, 1 objective. Accept all on 3 objectives of mixed types (percent, number, date) was also run on Hugo (screenshots 27 and 28); it took 2 clicks.

| | Before (counted by hand, 3 objectives) | After (measured) |
| --- | --- | --- |
| KPI verification | One Accept per objective plus Save Assessment: 4 clicks for 3. Accepted figures were lost if the supervisor left before saving | Accept all eligible + confirm: 2 clicks for 1 objective (Erin) and for 3 (Hugo); saved at once |
| Competency ratings | 12 entries, 3 tab switches, 3 Save Ratings | Same: the supervisor's own judgement, not automated |
| To sign-off | Proceed (visible even when incomplete) | Back to the Workplan tab, then Proceed, which opens the readiness check |
| **Total** | **about 23 interactions (about 11 clicks, 12 entries) for 3 objectives** | **Erin, 1 objective: 23 interactions (11 clicks including the dashboard item, 12 entries), 2 page loads** |

For one objective the effort is about the same as before: one more tab click, and one fewer Save. With three objectives, verification takes 2 clicks instead of 4; beyond that this is an **estimate**, as it falls further with each objective. The bigger change is reliability: before, accepted figures were lost without a Save.

### 4.5 Sign-off preparation

| | Before (counted by hand) | After (measured) |
| --- | --- | --- |
| Sending | 1 click; no readiness check, preview or confirmation | 2 clicks (send, confirm), after a readiness check listing anything missing |
| Following signatures | Manual refresh; wrong wording afterwards | The page polls and moves to "All signatures collected · Next: HR review and completion" by itself (0 clicks) |

One click was added on purpose: an external e-signature request needs a review step (§3 of the brief).

### 4.6 HR exception resolution

| | Before (counted by hand) | After (measured) |
| --- | --- | --- |
| Find workflow exceptions | Page always empty (defect) | 1 click from the dashboard; each item names who resolves it |
| Complete an appraisal | 1 click, no confirmation | 2 clicks (complete, confirm), optional note |
| Record, resolve and complete a correction (Erin) | Not possible | 9 clicks, 2 entries (reason, resolution note), 3 page loads |
| Return to supervisor, correct, re-sign, resolve, complete | Not possible | Verified end to end with the switch on (screenshots 40-45); not timed |
| New joiner (Nia) | Not possible (defect) | 2 clicks, 0 entries, 1 page load |

## 5. Experience by role

**Employee:**
- One place says what to do next.
- Planning ends in a single submission, with explicit agreement once B6-1 is approved.
- A returned plan says why.
- The agreed plan and competencies stay visible all year.
- The final review cannot be started when it would fail, and says why.
- Mid-Year figures and ratings can be copied, never imposed.
- Status lines describe the employee's own position, not the supervisor's fields.
- Still heavy: drafting objectives and weights (B6-2) and typing technical competencies (B6-14).

**Supervisor:**
- Approvals, assessments, check-ins and HR returns appear by person on the dashboard.
- Accept saves; Accept all previews first.
- Sign-off cannot be sent incomplete and is reviewed before sending.
- An HR return arrives with the reason.
- Ratings still need the supervisor's own judgement, one by one; that is intended.

**Head of department:**
- Their own appraisal and direct reports appear under "Action required".
- The department rollup under My Appraisals is unchanged.
- They are named as the third signer before the agreement is sent.
- There is no department dashboard summary (G-05).

**HR:**
- Exceptions and new joiners work again, and say who acts.
- Bulk creation names the people first.
- HR Review lists the checks.
- Completion is confirmed and can carry a note.
- A correction can be recorded and blocks completion until resolved.
- Returning a signed appraisal is ready but waits for B6-3.
- Database errors are no longer shown raw.

## 6. Development, 360 and AI (§17)

- No 360 result reaches any score.
- Development and 360 keep their own menus.
- No AI feature was added or called.
- The existing AI achievement summary path is recorded as unread (B6-15).

## 7. Accessibility, responsiveness and performance (§18)

- **Accessible names** on objective fields, Accept and Accept-all buttons, delete, rating and date controls.
- **Dialogs:** confirmations use one component (`ConfirmActionDialog`, built on the shared alert dialog, which keeps focus inside it), with a title, a description, an error region (`role="alert"`) and a busy state.
- **Status changes** are announced through `role="status"` and `role="alert"` regions.
- **Not measured:** no automated accessibility audit, mobile-width run or load-time measurement was carried out in this batch (gap G-08).
- **Server work added:** the action-required panel adds a few queries to the dashboard, scoped to the user's own appraisals and direct reports. HR's queries count only appraisals awaiting finalisation and open corrections.

## 8. Screenshots

All are in `docs/batch6-screenshots`:
- `b6-before-01` to `b6-before-15`: the Batch 5 code.
- `b6-after-01` to `b6-after-52`: the Batch 6 code. Numbers 07, 08 and 15 were removed because they were captured before the page had loaded.

Two captures predate late fixes:
- **06:** no supervisor name in the header. The fix is shown in 46.
- **26:** the development-mode "1 Issue" badge after Accept all. The React warning was fixed and a re-run showed no console errors.

| Area | Before | After |
| --- | --- | --- |
| Employee dashboard and draft | 01, 02 | 01, 02 |
| Planning screens | 03-07 | — (unchanged) |
| Submission and agreement | 08 | 03, 04, 11 |
| Supervisor dashboard and approval | 09 | 05, 06 |
| In progress | 10 | 12, 13, 46 |
| Returned plan | — | 09, 10 |
| Final self-assessment | 11 | 14, 16-21 |
| Supervisor verification | 12, 13 | 22-25, 27, 28 |
| Sign-off | 14 | 26, 29-31 |
| HR review and corrections | 15 | 32-45 |
| HOD | — | 47, 48 |
| New joiner | — | 49-52 |

## 9. Harness issues (not product defects)

These were found and fixed in the test scripts. No product change was made for them:
- **Sign-in before the page was ready:** fields were filled before hydration. The script now waits for the page and retries.
- **Mid-Year never completed:** test data lacked the "complete" step. This also led to the real fix S-06.
- **Elements not ready in development mode:** a button was not ready during development-mode compilation. The script now waits for it.
- **Unsaved-changes prompt:** it appeared after switching tabs while a save was still running. That is correct behaviour.
- **Edge profile locking:** each run now uses its own profile.

One product defect was found by the harness: a React state update during render after Accept all. It was fixed with no change in behaviour.

## 10. Remaining gaps

| Ref | Gap | Why not done | Next step |
| --- | --- | --- | --- |
| G-01 | Planning effort (weights, technical competencies) | Needs HR decisions B6-2 and B6-14 | HR decides, then HR Administration data; library only if approved |
| G-02 | Return of signed appraisals off | Policy (B6-3) | Decision, then switch |
| G-03 | Submit-with-agreement off | Policy (B6-1) | Decision, then switch |
| G-04 | New-joiner proration, cut-off and notification | Policy (B6-7) | Decision |
| G-05 | No HOD department summary on the dashboard | New functionality; rollup exists under My Appraisals | Batch 7 reporting, if wanted |
| G-06 | No PDF preview before sending | Priority, not policy (B6-10) | Batch 7 candidate |
| G-07 | Stacked validation banners in planning; "ratings copied … then Save Ratings" note stays after saving | Low impact; not reached | Small follow-up |
| G-08 | No automated accessibility, mobile-width or performance measurement | Not in the local harness | Batch 7 with CI |
| G-09 | HR viewing someone else's appraisal sees the breadcrumb "My Appraisals" | Low impact | Small follow-up |
| G-10 | Signer progress (who has signed) is not stored between polls | Needs Adobe event history design | Batch 7 |
| G-11 | `/hr/review`, `/hr/analytics`, `/hr/trends`, `/history` unresolved | Reporting decision R-24 | Batch 7 |
| G-12 | Supervisor search when reassigning | Usability (B6-12) | Small follow-up |
| G-13 | AI achievement summary written but never read | Decision B6-15 | Retire or define its use |
| G-14 | In the assessment table, column headers still overlap (Weighting with Mid-Year Result, Objective with Major Tasks), and the Accept button overlaps the "pending" label (screenshots 24, 27) | Layout work across a wide table; not reached | Small follow-up with a mobile-width check (G-08) |
| G-15 | The HR dashboard pipeline says "Click to filter" but does nothing | Not reached | Link each stage to All Appraisals filtered by status |
