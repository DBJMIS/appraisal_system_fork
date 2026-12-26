# Scoring specification

The definitive description of how DBJ Ascend calculates, stores and presents appraisal scores (Batch 5). Code comments cite the numbered sections below.

## How to read the status column

No business document defining the scoring rules was found in the repository. The only business artefacts are the rating labels seeded by migrations 0003 and 0054, the rating bands seeded by 0003, and a code comment saying the points curve reproduces an original Excel workbook. A rule therefore counts as confirmed only where this programme's own instructions state it. Every other rule is marked as needing HR confirmation, even though the application has always applied it.

| Status | Meaning |
| --- | --- |
| **Programme requirement** | Stated in the Batch 5 instructions (for example "a missing assessment gets no floor points"). Implemented as stated |
| **Technical** | Integrity or precision rule with no policy content (for example immutability or rounding arithmetic) |
| **HR to confirm** | Long-standing behaviour kept unchanged; no business documentation found. Listed in [HR questions](#hr-questions) |
| **HR decision required** | The rules do not cover the situation; the application refuses rather than guess |

## 1. One engine

| Item | Implementation |
| --- | --- |
| The only calculation | `calcSummary()` in `lib/summary-calc.ts`, engine version `summary-calc/v2` |
| KPI results | `calcKpiResult()` in `lib/metric-calc.ts`, one rule for employee and supervisor inputs |
| Annual inputs | `buildSummaryInput()` in `lib/appraisal-summary-input.ts` |
| Mid-Year inputs | `lib/midyear-summary-input.ts` |
| Stored results | `lib/appraisal-score-snapshot.ts` (the only module that touches `appraisal_score_snapshots`) |
| Displayed results | `lib/appraisal-score-view.ts` (Summary tab, sign-off status) |
| Reported results | `lib/official-scores.ts` (dashboards, history, HR review, analytics) |
| PDF | `lib/pdf/fetch-appraisal-pdf-data.ts`, from the same input object that is stored |

The static guard `tests/static/score-snapshot-guards.test.ts` fails if any other module derives points from ratings or reads the snapshot table directly, or if the retired engine returns. Legacy items are listed in [Legacy retired](#legacy-retired).

## 2. Tracks and section weights

| Section | Non-management | Management |
| --- | --- | --- |
| Core competencies (`cc`) | 10 | 10 |
| Productivity (`prod`) | 10 | 10 |
| Technical competency (`technical`) | 10 | 10 |
| Leadership (`leadership`) | none | 10 |
| Workplan (`workplan`) | 70 | 60 |

- The weights are configured only in `SECTION_WEIGHTS`. They are HR-owned, and the code does not change them (**HR to confirm** that they are current).
- The track is the appraisee's and is frozen when the workplan is approved (`appraisals.management_track`, 0082). It never depends on who is viewing the appraisal (matrix case M25), and it is never a client parameter. Every stored snapshot records the track it was calculated on (`is_management_track`), and storing fails if the input and the result disagree.
- Appraisals approved before 0082 have no frozen track. See [Management track backfill](#management-track-backfill).

## 3. Workplan KPI results

An objective's result is a percentage from 0 to 100. It is derived from type-specific inputs by `calcKpiResult()`, and the same rule applies to the employee's inputs and to the supervisor's.

| Type | Rule | Invalid or not scorable | Status |
| --- | --- | --- | --- |
| PERCENT | The figure itself, capped at 100 | A negative figure is refused ("Actual results cannot be negative."); a non-number is refused | HR to confirm the cap (Q6) |
| NUMBER | round(actual ÷ target × 100), capped at 100 | Negative figures are refused; a target of 0 or none gives no result | HR to confirm the cap and the no-target case (Q6) |
| DATE | 100 on or before the deadline; then 100 − round(days late ÷ 90 × 100), never below 20 | An impossible date (for example 30 February) is refused ("Enter a valid completion date."). Time and zone parts are ignored | HR to confirm the 90-day slope and the 20 minimum (Q6) |

- Before Batch 5, PERCENT silently turned a negative figure into 0, a supervisor's NUMBER with a target of 0 passed through, and DATE parsed dates with time zones, so the day count could move by one. All three now follow the single rule above.
- A DATE objective that was never completed cannot be given a result: the supervisor can only enter a completion date. This is HR question Q7.

## 4. Employee and supervisor results

| Rule | Status |
| --- | --- |
| The supervisor's result is the official one. The official score uses supervisor results and supervisor ratings only, and never falls back to the employee's | Programme requirement |
| The employee's own figures and ratings are kept unchanged and shown beside the official score as the self-assessment (`employeeView`); they never enter the official score | Programme requirement |
| The supervisor either **accepts** the employee's figure (a server-side copy, recorded as `mgr_assessment = ACCEPTED`) or enters a different one (`OVERRIDDEN`); who and when are stored too (0083). Accepting when the employee entered nothing is refused (`NOTHING_TO_ACCEPT`) | Programme requirement |
| **Zero is a valid result** and is assessed. **Null means not assessed**: the objective, its section and the total have no score | Programme requirement |
| Invalid values (negative, not a number, impossible date, a workplan result outside 0–100) are refused before anything is written | Programme requirement |

Before Batch 5, a missing supervisor rating fell back to the employee's rating, and a missing workplan result counted as 0 and then earned the floor (see section 6). Both are removed.

The row figures, footer totals, Summary tab and PDF all use the same helpers (`weightedContribution()`, `formatScore()`), so a footer total equals the sum of the rows shown above it.

## 5. Competency ratings

| Rule | Implementation | Status |
| --- | --- | --- |
| Scale 1–10; factor = code ÷ 10 | `RATING_FACTORS` | HR to confirm |
| Legacy letter codes A–E = 1.0, 0.8, 0.6, 0.4, 0.2 (migration 0003); only on old rows | `RATING_FACTORS` | HR to confirm (Q8) |
| Section % = Σ(weight × factor) ÷ Σweight × 100 over items with a weight above zero | `ratingSection()` | HR to confirm |
| Items with weight 0 are ignored when other items have weights. When no item has a weight (legacy rows), all items count equally | `ratingSection()` | HR to confirm (Q11) |
| Weights not totalling 100 are scored as a weighted average and flagged ("Core Competencies: weights total 90, not 100") | warning in the result; pre-flight D19 | HR to confirm (Q3) |
| Every counted item needs a valid supervisor rating; an unknown code (for example "11") counts as missing | `ratingSection()` | Programme requirement |
| A section with nothing to rate has no score, so there is no total. The completion check blocks sign-off ("Technical Skills: nothing to rate…"), and the exceptions report lists the appraisal (`ANNUAL_SCORE_NO_TECHNICAL`) | `lib/appraisal-completion.ts`, `lib/workflow-exceptions.ts` | **HR decision required (Q2)** |
| Rating labels (dropdowns, legends, PDF) come from one module, `lib/rating-scale.ts`, which equals the 0054 `rating_scale` rows | static test `tests/lib/rating-scale.test.ts` | Labels: HR to confirm (Q9) |

**Legend correction.** The rating legend in `RatingPillGroup` and the PDF footer previously said "1–4 = Below" and omitted "Far below". The 0054 labels, which are also what the dropdowns show, are: 1–2 Far below, 3–4 Below, 5 Approaching, 6 Meets, 7 Meets well, 8 Exceeds, 9 Highly exceeds, 10 Exceptional. The legends now use those labels; no rating scale or factor was changed.

**Technical competency exceptions.** The Batch 4 handling is unchanged: an annual review without a technical competency cannot be submitted, a scored Mid-Year cannot be created, and existing cases are listed with HR's recovery path. Its tests still pass. Batch 5 adds the annual-score consequence above.

## 6. Points, the 20% floor and the cap

Points for a section = section weight × min(100, max(20, section %)) ÷ 100, rounded to one decimal. This is `calcPoints()`, which equals the original Excel banded interpolation because all its bands lie on that line.

| Rule | Status |
| --- | --- |
| The floor applies only to an **assessed** section: a section with any missing assessment earns no points and leaves the total empty | Programme requirement |
| An assessed section below 20% earns 20% of its weight (the "20% floor") | **HR to confirm (Q1).** Neither removed nor extended |
| Above 100% nothing extra is earned (the cap) | HR to confirm (Q6) |
| An incomplete appraisal has no total, no grade and no grade band, and cannot be sent for signature (`SCORE_INCOMPLETE`) or stored (`IncompleteScoreError`) | Programme requirement |

Worked floor examples (matrix M05 and M12):

| Section | Weight | Section % | Points | Why |
| --- | --- | --- | --- | --- |
| Workplan, every objective verified at 0% | 70 | 0 | 14.0 | 70 × 20 ÷ 100: floor |
| Workplan | 70 | 19 | 14.0 | floor |
| Workplan | 70 | 21 | 14.7 | 70 × 21 ÷ 100 |
| Core, rating 1 | 10 | 10 | 2.0 | floor (ratings 1 and 2 therefore score the same) |
| Core, rating 2 | 10 | 20 | 2.0 | 10 × 20 ÷ 100 |
| Core, rating 3 | 10 | 30 | 3.0 | |
| Any section with an unrated item | any | none | none | no points and no total |

The lowest possible complete non-management score is therefore 20.0 (grade E). With the floor removed it would be 0.0; HR's answer to Q1 decides which.

## 7. Totals, rounding and grades

One approach everywhere (UI, API, PDF, snapshots, reports):

1. Section % is rounded half up to a whole percent.
2. Section points are rounded half up to one decimal.
3. The total is the sum of the rounded section points, rounded half up to one decimal.
4. The grade is derived from that rounded total.
5. Every score is displayed with one decimal (`formatScore()`); "—" means no score.

`roundHalfUp()` is decimal-exact: 2.45 becomes 2.5, 94.95 becomes 95.0, and 0.1 + 0.2 becomes 0.3. Version 1 of the engine used `Math.round(x × 10) / 10`, which binary floating point can push the wrong way.

| Grade | Total (one decimal) | Label |
| --- | --- | --- |
| A | 95.0–100 | Highly Exceeds Expectations |
| B | 90.0–94.9 | Exceeds Expectations |
| C | 80.0–89.9 | Meets Expectations |
| D | 70.0–79.9 | Below Expectations |
| E | below 70.0 | Far Below Expectations |

- The thresholds and labels are unchanged (**HR to confirm, Q4**).
- The displayed ranges previously read "90–95%", "80–90%" and "70–79%": they overlapped at 90 and 95 and left 79.x undefined. The `rating_bands` table seeded in 0003 has the same overlaps and gap. The ranges are now stated at the precision the total is graded at.
- `rating_bands` is not read by the application.

## 8. Snapshot lifecycle

| State | Where it lives |
| --- | --- |
| Draft (provisional) | Not stored. Calculated live before sign-off and shown as **Provisional** |
| Mid-Year | `MIDYEAR` snapshot rows; a revised Mid-Year adds a revision and supersedes the previous one (0075) |
| Final candidate | The `FINAL` revision written at the moment of sending for signature, linked to the agreement (`appraisal_agreements.score_snapshot_id`) |
| Current sign-off | The current `FINAL` row while the appraisal is in Pending Sign-off, HOD Review or HR Review |
| Superseded | `superseded_at`, `superseded_by` and `superseded_reason` set, once. The row is kept and never edited |
| Official | The current `FINAL` row of a `COMPLETE` appraisal |

Rules, enforced in the application and in the database (0083):

- **A failed mandatory snapshot blocks sign-off.** The snapshot is written after the PDF and before Adobe Sign is called. If it fails, nothing is sent, the appraisal returns to Manager Review, and `score_snapshot_not_stored` is audited (M18).
- **Every attempt has its own revision, tied to its agreement and PDF.** Revision = previous maximum + 1. The row stores the unsigned PDF's path and SHA-256, and the PDF prints the engine version and input fingerprint.
- **Inputs changed while preparing.** The inputs are re-read after the snapshot is written. If they changed, the attempt is abandoned (`INPUTS_CHANGED`, 409) and the snapshot superseded.
- **Adobe failure.** The snapshot is superseded (`SIGNOFF_NOT_SENT`) and the appraisal released.
- **Dispute, cancel, decline and expiry** move the appraisal back from Pending Sign-off. Trigger `supersede_final_score_on_reopen` supersedes the current FINAL in the same transaction as the status change (`SIGNOFF_WITHDRAWN`; any other backwards move gives `APPRAISAL_REOPENED`). No obsolete snapshot can stay current (M19, M20).
- **Superseded rows are kept.** Trigger `guard_final_score_snapshot` makes FINAL rows immutable except for being superseded once (replay-tested).
- **Obsolete agreement events cannot reactivate a snapshot.** Events for a non-current agreement are ignored or recorded as conflicts, and nothing un-supersedes a row (M22).
- **Completed appraisals read the finalised snapshot** and never recalculate (M23, M24, M27). `persistScoreSnapshot` refuses to write for a COMPLETE appraisal.
- **At most one active snapshot per type.** Unique index `idx_appraisal_score_snapshots_one_current` (one current row per appraisal and type) plus the unique (appraisal, type, revision) (replay-tested; M21).
- **Finalisation requires** the agreement to be SIGNED with the full stored signer chain, and `score_snapshot_id` must be the current FINAL. A missing or different link is refused (`SCORE_SNAPSHOT_MISMATCH`). See section 10.

### Concurrency (section 9 of the brief)

Adobe Sign calls cannot join a database transaction. The controls are:

1. **Claim first.** The move to Pending Sign-off is a compare-and-set through `transition_appraisal_status` (0082), so a second simultaneous request gets 409 before any PDF, snapshot or Adobe call (M21).
2. **Record before calling Adobe.** The snapshot is written before the agreement is created.
3. **Compensate on failure.** Every failure after the claim supersedes that attempt's snapshot and returns the appraisal to Manager Review. If the agreement was created in Adobe but its row could not be saved, the agreement is cancelled in Adobe and audited (or HR is told to cancel it).
4. **One open agreement per appraisal.** Partial unique index from 0079.

**Residual risk.** A server crash between Adobe creating the agreement and the agreement row being saved leaves the appraisal in Pending Sign-off with a current FINAL but no local agreement. Webhook events for that agreement answer `unknown_agreement`, so it can never complete the appraisal. The reconciliation report shows it as `claim_without_agreement`. Recovery: the supervisor cancels the sign-off (with no open local agreement, the cancel only returns the appraisal, and the trigger supersedes the snapshot), and HR cancels the orphaned agreement in Adobe Sign, finding it by its external id. See [Operations and recovery](operations-and-recovery.md#score-snapshot-recovery).

## 9. Official scores (the interface for Batch 7)

`lib/official-scores.ts`:

| Function | Returns |
| --- | --- |
| `loadScoreStandings(supabase, ids)` | For each appraisal, its `standing`: **OFFICIAL** (COMPLETE: the current FINAL, or for appraisals completed before snapshots existed the historical `appraisal_section_scores.total_score`, marked `LEGACY_SECTION_SCORES`), **AWAITING_FINALISATION** (Pending Sign-off, HOD Review or HR Review with a current FINAL; the score sent for signature, not yet official) or **IN_PROGRESS** (no stored score) |
| `loadOfficialScores(supabase, ids)` | OFFICIAL only, with a stored total |
| `loadOfficialScoreTotals(supabase, ids)` | The same, as a map of totals |

- Withdrawn and superseded results are excluded: only the current FINAL row is read, and cancelled appraisals are never OFFICIAL (M23).
- Provisional (in-progress) figures exist only per appraisal, through `loadAppraisalScoreView`, and are labelled Provisional.
- Dashboards, history, HR review, HR analytics and HR trends use these functions. Analytics and trends previously filtered on status values that no longer exist (`employee_acknowledged`, `hr_in_review`, `closed`) and so showed nothing; they now use `COMPLETE`.
- A record past sign-off with no FINAL snapshot (sent before snapshots existed) is shown as **Unverified**: a current-rules recalculation that is not the signed record (M27).

## 10. PDF and finalisation

- The PDF is generated from the same `buildSummaryInput` call whose input and result are stored in the snapshot. Its overall, workplan and competency figures, section percentages, objective rows, grade label and reference (engine version and input fingerprint) equal the snapshot, the Summary API and the sign-off status (M26). The stored `document_sha256` is the SHA-256 of the exact PDF sent.
- Historical signed PDFs are never regenerated. The signed document is downloaded from Adobe once and stored; scores for completed appraisals come only from their stored snapshot.
- **Signer verification.** A completion report is accepted only when:
  - every participant has completed;
  - the participants are exactly the stored `signer_chain`, in order, by email (count included);
  - the first signer is the appraisee's email.

  Three signatures from the wrong people, a missing signer or a reordered chain leave the appraisal in Pending Sign-off (M28).
- **At finalisation** HR completion requires all of the following:
  - the current agreement is SIGNED;
  - every column of the stored chain is signed;
  - the first signer is the appraisee;
  - a supervisor is in the chain (`SIGNER_CHAIN_INVALID`);
  - the agreement is linked to the current FINAL snapshot (`SCORE_SNAPSHOT_MISMATCH` if the link is missing or is not the current FINAL);
  - both workplan approvals exist (`APPROVALS_MISSING`).

  The number of signatures alone is never enough.
- Agreements sent before 0082 have no stored chain. They need the employee's and the final approver's signatures. Finalisation still requires a link to the current FINAL snapshot. Production currently has no signature agreements, so no historical exception is retained.

## 11. Mid-Year, annual and final determination

| Score | Inputs | Status |
| --- | --- | --- |
| Mid-Year | The supervisor's result **or, where missing, the employee's** (`midyearWorkplanItem`); ratings from the Mid-Year assessment rows | HR to confirm (Q5): annual scoring has no such fallback |
| Annual (provisional) | Supervisor results and ratings only; live until sent | Programme requirement |
| Final | The FINAL snapshot written when sent for signature; official once HR completes the appraisal | Programme requirement |

The difference matters: the same data gives a Mid-Year score of 68.6 but no annual score (M16).

## 12. Versioning and reproducibility

Each snapshot stores:

- the revision, track (`is_management_track`), engine version (`summary-calc/v2`) and `calculation_rules` (section weights, factors, floor, cap, grade thresholds and rounding at calculation time);
- the full scoring inputs (`inputs`, including weights, every result and rating, and both perspectives) and their SHA-256 (`inputs_sha256`);
- the section % and points, the components, the total, the grade and the grade label;
- for FINAL, the PDF path and SHA-256.

Any stored score can be recalculated from its own row. A source-hash test (`EXPECTED_SUMMARY_CALC_HASH`) fails when `lib/summary-calc.ts` changes without a deliberate re-pin, prompting a version bump when a rule changes. Snapshots from v1 keep their stored figures and are never recalculated (M27).

## Management track backfill

Appraisals approved before 0082 have `management_track` NULL and are still resolved live from HRMIS. The backfill is a **read-only preview**; nothing writes tracks:

- `GET /api/admin/management-track-backfill?cycleId=…[&includeHrmis=true]` (HR only).
- `lib/management-track-backfill.ts`.

For each annual appraisal past planning (not DRAFT, PENDING_APPROVAL or CANCELLED), it gathers evidence in this order of strength:

1. the current FINAL snapshot's track (**signed** when the appraisal is in HR Review or Complete, or its agreement is signed);
2. the current Mid-Year snapshot's track;
3. `is_management = true`;
4. leadership ratings recorded;
5. optionally, HRMIS today.

It then classifies each appraisal:

| Decision | Meaning |
| --- | --- |
| ALREADY_SET | A frozen track exists; reported for information |
| STORED_CONFLICT | A frozen track exists but a stored score used the other track; HR must review |
| PROPOSE | Evidence agrees, or a signed FINAL exists. A signed record is never re-tracked: its own track is proposed even when HRMIS now disagrees, and the disagreement is shown |
| AMBIGUOUS | Unsigned evidence disagrees; no proposal |
| NO_EVIDENCE | Nothing to go on (`is_management = false` and absent leadership ratings are not evidence) |

**Procedure (not run against production):**

1. Apply 0083.
2. Run pre-flight D17 to count the affected appraisals. A count above zero is a warning for HR review.
3. HR runs the preview per cycle, first without and then with HRMIS.
4. HR decides each AMBIGUOUS and NO_EVIDENCE case and the policy question Q10.
5. A separate, reviewed migration or script, not written yet, applies the approved list with one audit row per appraisal.

Signed history is never changed.

## Legacy retired

| Item | Before | Now |
| --- | --- | --- |
| `lib/score-engine.ts` | A second engine (supervisor rating, else self rating; its own averaging) writing `appraisal_section_scores` | Deleted (no importers; static guard) |
| `lib/recommendation-engine.ts` | Recommendations from that engine's scores | Deleted |
| `POST /api/appraisals/[id]/calculate-score`, `/recommendation` | Computed and wrote legacy scores | Answer 410; compute and write nothing (static guard) |
| `appraisal_section_scores` | Written by the legacy engine | **Kept, read-only**: the official score of appraisals completed before snapshots existed (`LEGACY_SECTION_SCORES`). No writer remains. Nothing is deleted |
| v1 snapshots | `summary-calc/v1` FINAL rows | Kept and shown as stored |
| Legacy summary page | `app/appraisals/[id]/summary/page.tsx` showed the second engine's `appraisal_section_scores` | Redirects to the appraisal, whose Summary tab shows the single authoritative score |

## Inconsistencies found and their resolution

| # | Inconsistency | Resolution | Status |
| --- | --- | --- | --- |
| 1 | Two engines with different averaging, fallbacks and storage | One engine; legacy retired | Resolved |
| 2 | A missing supervisor rating fell back to the self rating (both engines); Mid-Year and annual differed | Annual: no fallback. Mid-Year fallback kept as it was (Q5) | Resolved; Q5 open |
| 3 | A missing workplan result counted as 0 and then earned the 20% floor; an empty section earned the floor | Missing means no points and no total | Resolved (programme requirement) |
| 4 | v1 averaged unweighted ratings with a letter map (A = 97.5, B = 92.5…) different from the factor map (A = 100%, B = 80%…) | One factor map | Resolved; Q8 |
| 5 | KPI rules differed between employee (`calcMetricPercentage`) and supervisor (`calcMgrResult`): target 0, negative values, DATE parsing | One `calcKpiResult` | Resolved |
| 6 | Footer, summary and PDF totals used different rounding | One rounding and formatting path | Resolved |
| 7 | Grade ranges overlapped (90–95, 95–100) with a gap at 79.x; `Math.round` float errors | Ranges stated at one decimal; decimal-exact rounding | Resolved; Q4 |
| 8 | Legend "1–4 Below" against dropdown labels "1–2 Far below / 3–4 Below" | Legend from the 0054 labels | Resolved; Q9 |
| 9 | FINAL could not be revised (0075 single revision); a resubmission after a dispute overwrote or kept a stale FINAL; failure was only logged | Revisions, supersession trigger, blocking failure | Resolved (0083 live pending) |
| 10 | PDF and stored score could come from different loads; finalisation counted signatures only | Same input object; document hash; signer chain and snapshot link checked | Resolved |
| 11 | HR analytics and trends filtered on obsolete statuses; dashboards read the legacy table | Official-score interface | Resolved |
| 12 | Weights not totalling 100 (competency rows, older workplans) were silently normalised | Still normalised, now flagged in the result and pre-flight D19 | Q3 |
| 13 | An empty scored section (for example no technical competency) earned floor points | No score; sign-off refused; listed for HR | Q2 |

## Worked examples

**W1, non-management (matrix M01).**

| Section | Items (weight: supervisor rating or result) | Section % | Points |
| --- | --- | --- | --- |
| Core | 60: rating 8, 40: rating 9 | (60 × 0.8 + 40 × 0.9) ÷ 100 = 84 | 10 × 0.84 = 8.4 |
| Productivity | 100: rating 7 | 70 | 7.0 |
| Technical | 50: rating 6, 50: rating 9 | 75 | 7.5 |
| Workplan | 50: 90%, 30: 100%, 20: 65% | (4,500 + 3,000 + 1,300) ÷ 100 = 88 | 70 × 0.88 = 61.6 |
| **Total** | | | **84.5, grade C** |

The employee's self-assessment from their own figures is 86.4 C. It is shown beside the official score and never enters it.

**W2, management (M02).** W1 plus leadership rating 6 (60%, 6.0 points); the workplan weight is 60, so 60 × 0.88 = 52.8. Total 8.4 + 7.0 + 7.5 + 6.0 + 52.8 = **81.7, C**.

**W3, acceptance and override (M04).** The employee reported 80% and 70%. The supervisor accepts 80% and overrides 70% with 75%. Workplan (60 × 80 + 40 × 75) ÷ 100 = 78% → 54.6. With competencies 9.0 + 8.0 + 8.0 the total is **79.6, D**; the employee's view is 73.2 D. If the second result is 0 instead, the workplan is 48% → 33.6 and the total 58.6 E. If it is cleared, there is no total.

**W4, missing result (M07).** One of two objectives has no supervisor result, so the workplan has no points, the total and grade are empty, and sign-off is refused. The other sections still show 8.0 each.

**W5, grade boundary (M15).** All ratings 10 (30.0 points) with workplan 93% gives 65.1, so 95.1 is A. With 92% it gives 64.4, so 94.4 is B. A total of 94.95 would be 95.0, so A.

**W6, DATE KPI (M13).** The deadline is 30 June 2026. Results by completion date:

| Completion | Days late | Result |
| --- | --- | --- |
| 1 July | 1 | 100 − round(1.1) = 99 |
| 14 August | 45 | 100 − 50 = 50 |
| 9 September | 71 | 100 − round(78.9) = 21 |
| 10 September | 72 | 100 − 80 = 20, the minimum |

## Test matrix

All 28 cases are in `tests/scoring/`:

- `scoring-matrix-engine.test.ts` (calculation cases);
- `scoring-matrix-lifecycle.test.ts` (records and lifecycle through the real routes, with the real PDF data loader and mocked Adobe, HRMIS and notifications).

Expected values were calculated by hand and are written as literals, with the arithmetic in a comment beside each. No case compares the engine with itself. Each case records its inputs, expected and actual values; `SCORING_MATRIX_REPORT=<dir> npx vitest run tests/scoring` writes them to JSON. In the last run, every expected value equalled the actual.

| # | Case | Inputs (summary) | Expected (hand-calculated) | Actual |
| --- | --- | --- | --- | --- |
| M01 | Complete non-management | W1 | 84.5 C; employee 86.4 C | Same |
| M02 | Complete management | W2 | 81.7 C; employee 85.2 C | Same |
| M03 | Employee and supervisor differ | Employee 100%, supervisor 60%, ratings 8 | Official 66.0 E, employee 94.0 B; stored mapping keeps both | Same |
| M04 | Explicit acceptance | W3 through the route | ACCEPTED/OVERRIDDEN recorded; employee figures unchanged; 79.6 D; zero gives 58.6; cleared gives none; −1 refused (422) | Same |
| M05 | Explicit zero | Workplan 0% (weight 100) | Complete; workplan 14.0; total 38.0 E | Same |
| M06 | Missing employee result | 60: supervisor 80 / employee none; 40: 70 / 90 | Official 77.2 D; employee view incomplete | Same |
| M07 | Missing supervisor result | W4 | No total, grade or band; message names the objective count | Same |
| M08 | Missing mandatory competency | Core 1 of 2 rated; technical empty; code "11" | No total; both messages; "11" counted as missing | Same |
| M09 | Invalid workplan weights | 50: 100%, 30: 60% | 85% → 59.5; total 83.5 C; warning "weights total 80"; 120% or −5% gives no total | Same |
| M10 | Invalid competency weights | 70: 8, 20: 5 | 73% → 7.3, warning "total 90"; unweighted 8 and 6 give 70%; zero-weight unrated item ignored | Same |
| M11 | Values above target | NUMBER 130/100, 45/60, 1/3, target 0; PERCENT 130 | 100, 75, 33, none, 100; points capped at the weight | Same |
| M12 | Floor | See section 6 | 2.0, 2.0, 2.0, 2.5, 14.0, 14.7; lowest complete total 20.0; unassessed section none | Same |
| M13 | DATE boundaries | W6, plus early, on time, 200 days late, missing, 30 February | 100, 100, 99, 50, 21, 20, 20, none, refused | Same |
| M14 | PERCENT boundaries | 0, 100, 100.5, 87.5, −0.1, NaN, none | 0, 100, 100, 87.5, refused, refused, not assessed | Same |
| M15 | Grade and rounding boundaries | 95, 94.9 … 69.9; 94.95; 2.45; 1.005; 0.1 + 0.2 | A B B C C D D E; 95.0, 2.5, 1.01, 0.3; 95.1 A and 94.4 B | Same |
| M16 | Mid-Year scoring | 60: supervisor none / employee 80; 40: 50 / 90; ratings 7, 6, 8 | 68% → 47.6; 68.6 E; annual equivalent none (Q5) | Same |
| M17 | Revised Mid-Year | Objective 1 revised to 90 | Revision 1 68.6 kept and superseded; revision 2 72.8 D current | Same |
| M18 | Final snapshot failure | Snapshot insert fails once | 500 SNAPSHOT_FAILED; no Adobe call, no agreement; Manager Review; audited; the retry gives revision 1 79.6 | Same |
| M19 | Cancellation and supersession | Send, cancel, core → 10, resend | Awaiting finalisation 79.6 (not official); after cancel SIGNOFF_WITHDRAWN and Provisional; revision 2 80.6 C linked to the new agreement; revision 1 unchanged | Same |
| M20 | Dispute, revision and re-sign | Dispute; objective 2 → 100; resend; sign; complete | Official 86.6 C (revision 2); revision 1 79.6 kept | Same |
| M21 | Concurrent sign-off | Two simultaneous sends | One 200, one 409; one agreement; one current FINAL | Same |
| M22 | Obsolete agreement events | Late SIGNED and DECLINED for the withdrawn agreement | conflict, obsolete_agreement; status and snapshots unchanged; official 80.6 from revision 2 | Same |
| M23 | Completed score retrieval | Completed, cancelled, HR review and in-progress appraisals | OFFICIAL 79.6 D; cancelled and in-progress not official; HR review awaiting; API and sign-off status 79.6 | Same |
| M24 | Configuration change after completion | Weights, a new factor and a result changed afterwards | A live recalculation would give 44.6; the stored score stays 79.6 everywhere; rewrite refused; snapshot rows unchanged | Same |
| M25 | Track consistency across viewers | Management track; employee, supervisor, HR | 77.8 with leadership for all, before and after sending; a stale `is_management` on a non-management appraisal changes nothing (79.6); HRMIS never consulted | Same |
| M26 | UI, API, snapshot and PDF match | Sent appraisal | 79.6 everywhere; workplan 54.6, competencies 25.0; percentages; objective rows; reference; PDF hash | Same |
| M27 | Historical preservation | v1 FINAL of 72.0 with data that now scores 100; a pre-snapshot 68.5 | 72.0 D shown as stored (v1); 68.5 legacy official; pre-snapshot record Unverified; nothing rewritten | Same |
| M28 | Wrong or incomplete signer chain | Wrong supervisor, missing signer, reordered, three wrong people; tampered chain | Never leaves Pending Sign-off; completion refused SIGNER_CHAIN_INVALID ×3 | Same |

Related suites:

- snapshot rows, rules, fingerprint and the engine source hash (`tests/lib/appraisal-score-snapshot.test.ts`);
- PDF score source (`tests/lib/pdf-score-source.test.ts`) and rating labels (`tests/lib/rating-scale.test.ts`);
- the snapshot API (`tests/api/signoff-submit-score-snapshot.test.ts`);
- 0083 triggers on PGlite (`tests/db/migration-replay.test.ts`, "score integrity (0083)");
- pre-flight D14 and D18–D21 (`tests/db/preflight.test.ts`);
- the end-to-end workflow (`tests/e2e/workflow-annual.test.ts`).

## HR questions

| # | Question | Current behaviour (unchanged) |
| --- | --- | --- |
| Q1 | Is the 20% floor approved policy? Should it apply to competency sections, where it makes ratings 1 and 2 equal, or only to the workplan? | Assessed sections below 20% earn 20% of their weight |
| Q2 | How is an appraisal scored when a scored section has nothing to rate (most often no technical competency)? Exempt and reweight, exempt with fixed points, or must HR add one? Related to Batch 4 policy decision 3 | No official score; sign-off refused; listed as `ANNUAL_SCORE_NO_TECHNICAL` |
| Q3 | When weights do not total 100 (competency rows, older workplans), should the section be scored as a weighted average or refused? | Weighted average, flagged (pre-flight D19). New workplans must total 100 to be submitted |
| Q4 | Confirm the grade thresholds (A ≥ 95, B ≥ 90, C ≥ 80, D ≥ 70), inclusive lower bounds, grading the total rounded to one decimal, and the labels | As stated in section 7 |
| Q5 | At Mid-Year, should the employee's result stand in where the supervisor has not entered one? | Yes at Mid-Year, never at year end |
| Q6 | KPI rules: no credit above 100% (NUMBER, PERCENT); a NUMBER objective with no target cannot be scored; DATE loses 100 ÷ 90 points per day late, minimum 20 | As stated |
| Q7 | How should a DATE objective that was never completed be assessed? The supervisor can only enter a date, which earns at least 20 | No result until a date is entered, which blocks sign-off |
| Q8 | Legacy letter codes A–E (factors 1.0 to 0.2): may they still appear, and are those factors right? | Scored with the 0003 factors |
| Q9 | Confirm the rating labels (0054): 1–2 Far below, 3–4 Below, 5 Approaching, 6 Meets, 7 Meets well, 8 Exceeds, 9 Highly exceeds, 10 Exceptional | As listed |
| Q10 | Management track for appraisals approved before 0082: which evidence decides, who approves each ambiguous case, and confirm that signed records keep the track they were signed on | Preview only; nothing written |
| Q11 | Legacy competency rows with no weights: equal weighting? | Equal weighting |
| Q12 | Section achievement is rounded to a whole percent before points are calculated (from the Excel workbook). Confirm | As stated |
