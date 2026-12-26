# Production-readiness remediation register

Cumulative status of the consolidated findings (R-01 to R-26) after Batches 1-6. Statuses:

- **Resolved**: fixed and verified locally.
- **Resolved locally, live pending**: code or migration ready; it needs deployment or live verification (E).
- **Partial**: some of the finding is fixed; the rest is named.
- **Open**: not yet addressed; the planned batch is shown.
- **Decision**: waits on a business or policy decision (P).
- **Disabled**: implemented and tested, but switched off until a decision or verification allows it.

Nothing has been deployed or applied to a live database. All Adobe Sign, HRMIS (Dataverse) and notification behaviour was tested with mocks and synthetic people. A local replay or test passing never resolves a live dependency; those stay marked (E).

| Ref | Finding (short) | Status | Batch | Remaining work and evidence |
| --- | --- | --- | --- | --- |
| R-01 | Public AchieveIt tester and unguarded AchieveIt endpoints | Resolved | 1 | Batch 3 also removed the dead sidebar link to the tester and the unused single-plan proxy |
| R-02 | 360 results access and anonymity | Resolved | 1 | |
| R-03 | HR could grant admin and rebind identities; no audit | Resolved | 1, 3 | Batch 3 made each change and its audit row one transaction (0081), with the last-admin rule under a lock. **Needs 0080 and 0081 applied live (E)** |
| R-04 | Authentication failed open | Resolved | 1, 2 | Batch 2 closed the deactivation and session refresh gaps. Batch 3 removed the unauthenticated `/reporting-test` bypass |
| R-05 | Unscoped endpoints | Resolved | 1 | Batch 3 retired five more caller-less routes |
| R-06 | Evidence upload MIME types and `javascript:` links | Resolved | 1 | |
| R-07 | 0074 and 0077 (anon access removal) possibly unapplied | Resolved locally, live pending | 3 | The live snapshot shows 0069-0078 unapplied. Deployment order, the anon-key caveat and pre-flight C1-C6 are in [Database deployment](database-deployment.md) (E) |
| R-08 | Adobe webhook sender authentication | Resolved | 2 | Live checklist in [Operations and recovery](operations-and-recovery.md#webhook-authentication-and-live-verification) (E) |
| R-09 | Destructive 0049_5 in the chain; duplicate prefixes; replay failed at 0042; schema drift | Resolved locally, live pending | 3 | 0049_5 is now a no-op, with a guarded admin copy. 0041 casts the role to text. 0080 brings `app_users.roles` into the chain. Clean replay passes; the pre-flight script exists. **Duplicate versions 0049 and 0063 are deliberately not renumbered** until pre-flight A5 shows what live recorded (E) |
| R-10 | Anon-key fallback in about 20 server modules; browser files querying Supabase | Resolved | 3 | The service-role factory fails closed with a named configuration error. No file uses the anon key; the browser client was removed. Static guard: `tests/static/supabase-client-boundaries.test.ts` |
| R-11 | Legacy sign-off and workplan paths | Resolved locally, live pending | 2, 3, 4 | Batch 4 retired `workplan/approve` and `/reject` (410), the `/workplan-approvals` page (redirect) and `WorkplanApprovalList`; the `/signoff` route only finishes legacy `HOD_REVIEW` records. 0082 revokes the RPC functions from anon and authenticated (E) |
| R-12 | Second scoring engine | Resolved | 4, 5 | Batch 5: `lib/score-engine.ts` and `lib/recommendation-engine.ts` deleted; `calculate-score` and `recommendation` answer 410 and write nothing; the legacy summary page redirects. `calcSummary` is the only calculation (static guard). `appraisal_section_scores` is kept read-only as the official score of appraisals completed before snapshots. See [Scoring specification](scoring-specification.md#legacy-retired) |
| R-13 | Improper status changes | Resolved locally, live pending | 2, 4 | 0082 `transition_appraisal_status` is the only status writer: compare-and-set, transition table and audit in one transaction; static guard against direct writes. `CANCELLED` exists but is disabled (P). **Needs 0082 live (E)**. `workplans.status` is not maintained (documented) |
| R-14 | Obsolete agreements and broken sign-off workflow | Partial | 2, 3, 4 | Batch 4: dispute, cancel and decline withdraw first; an obsolete agreement cannot advance (E2E-15); dispute notifies the supervisor; reconciliation wording says "suspected". Batch 5: withdrawal supersedes the FINAL snapshot in the same transaction (0083 trigger); finalisation checks the signer chain and the snapshot link (M19, M20, M22, M28). Open: 0079 and 0083 live (E) |
| R-15 | Manager KPI result not required before sign-off | Resolved locally | 4 | Every objective needs an explicit supervisor result (enter, or Accept the employee's figure); zero is valid; employee and supervisor results stay separate (E2E-05/06) |
| R-16 | PDF, snapshot and approved-score inconsistency; FINAL not superseded | Resolved locally, live pending | 4, 5 | Batch 5:<ul><li>FINAL revisions with supersession reasons; FINAL rows immutable (0083)</li><li>a failed snapshot blocks sign-off (M18); every attempt is linked to its revision and PDF hash</li><li>the PDF is printed from the stored input object (M26)</li><li>completed appraisals read only their snapshot (M23, M24, M27)</li><li>pre-flight D14 and D21</li></ul>**Needs 0083 applied before the build (E).** Agreements sent by the old build need cancelling and re-sending (D21) |
| R-17 | Zero technical competencies, then mid-year deadlock | Resolved locally, Decision | 4 | Batch 4: submission and scored Mid-Year creation refuse an appraisal without technical competencies; affected appraisals are listed; recovery by HR reopening planning (E2E-08). No exemption and no weight redistribution: whether some roles are exempt is policy decision 3 (P). Batch 5: an annual appraisal with an empty scored section has no official score; sign-off is refused, the completion check names the section, and the appraisal is listed as `ANNUAL_SCORE_NO_TECHNICAL` (pre-flight D20). Scoring question Q2 (P) |
| R-18 | Management track: viewer email, client parameter, trigger resets `is_management` | Partial | 4, 5 | Batch 4: track of the appraisee only, no client parameter, frozen at approval and used by completion, summary, sign-off, Mid-Year and PDF. Batch 5: the track is identical for every viewer and every output (M25); each snapshot records its track and refuses a mismatch; read-only backfill preview (`/api/admin/management-track-backfill`) that keeps signed history and flags ambiguous records. Open: running a reviewed backfill (deployment requirement), the 0002 trigger, and the classification rule (scoring question Q10, P) |
| R-19 | Stage-lock gaps (workplan, technical competencies, evidence) | Resolved locally | 4 | Field and stage locks per the matrix, validated before writing; completed appraisals refuse every write (E2E-17) |
| R-20 | Create-missing appraisals have no manager | Resolved locally | 4 | Generator resolution; managerless joiners reported separately, listed as exceptions and unable to submit until HR assigns a supervisor (E2E-13/14). Live HRMIS data quality (E); pre-flight D6 |
| R-21 | Delegation | Partial, Disabled | 1, 4 | **Not withdrawn.** Repaired across listing, workplan, competencies, supervisor results, completion, summary, Mid-Year, audit and history, with expiry and revocation (E2E-09). Still behind `NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED` (off). A delegate never signs; approving as supervisor, sending or cancelling e-signature and HR recommendations are withheld pending policy decision 1 (P). Needs 0082 live (E) |
| R-22 | HOD access; middleware traps admin-only and HR-only users | Resolved locally, live pending | 4 | HOD of the appraisee reads and signs, never edits; no null-division match; oversight read-only; middleware aligned. HOD resolution depends on live HRMIS (E) |
| R-23 | Notifications | Resolved locally, live pending | 4, 5, 7 | Batch 7: in-app notifications addressed to the employee id (no `app_users` row required); workflow emails go through the delivery ledger and carry no confidential content. Live email is externally unverified. See [Batch 7](batch7-operations.md) |
| R-24 | Reporting | Resolved locally | 5, 7 | Batch 7: `/hr/operations`, `/hr/analytics` (trends redirected there), `/department`, `/history`. One cycle per report. Official and provisional scores kept apart. `/hr/review` kept because its recommendation decisions exist nowhere else (B7-4). See [Batch 7](batch7-operations.md) |
| R-25 | Master data (sync, reporting lines, leavers) | Resolved locally, schedule disabled | 5, 7 | Batch 7: one Dynamics sync, idempotent, no deactivation on a partial read, overlap lock, warnings for missing supervisor or organisation data. The schedule is prepared and off (`EMPLOYEE_SYNC_SCHEDULE_ENABLED`). Live HRMIS is externally unverified |
| R-26 | Usability and operations | Partial | 3, 4, 6 | Batch 4: readiness equals submission validation, `IN_PROGRESS` dashboard stage, labels from one source, cycle names from the cycle record, dead approval buttons removed, HR actions and exceptions report. Batch 6: simplification register S-01 to S-23 in [Batch 6 user experience](batch6-user-experience.md). Open: `/api/health` behind login (E), CI, gaps G-01 to G-15 |

## Batch 3 additions

| Ref | Item | Status |
| --- | --- | --- |
| R-F08-1 | Migration history inferred, not read | Pre-flight A1-A6 read it directly; must be run live (E) |
| R-F08-2 | Duplicate versions 0049 and 0063 | Deferred. Options once A5 is known: leave as is and keep manual application (recommended), or record the second file under a new version through a forward-only no-op migration. Never rename an applied file |
| R-F08-3 | Database objects with no caller (functions, views, tables) | Retirement plan written; nothing dropped |
| R-QA-1 | `npm run lint` broken since Next.js 16 | Resolved: `eslint.config.mjs`, 0 errors. The warnings left are intentional (see the Batch 3 report) |
| R-QA-2 | Live identity lookup on every session refresh | Open; [HRMIS readiness](hrmis-readiness.md) step 2 |

## Batch 4: original findings

Each finding is classified separately for the local codebase and the live environment. **Fully resolved** means the defect is fixed and covered by tests locally; **partially resolved** names what is left; **disabled** means implemented but switched off; **externally unverified** means it depends on something outside the repository (live database, HRMIS, Adobe Sign). Tests named E2E-nn are in `tests/e2e/` (see [the workflow control matrix](workflow-control-matrix.md#15-end-to-end-scenarios)).

| Ref | Finding | Local | Live | Evidence and what remains |
| --- | --- | --- | --- | --- |
| F-05 | Dispute and sign-off deadlock | Fully resolved | Externally unverified (0082, Adobe) | Dispute, cancel and decline return to Manager Review after withdrawal; resubmission creates a new agreement; obsolete agreements cannot advance (E2E-15, E2E-20). FINAL snapshot coordination is F-06/R-16 |
| F-06 | `calcCompletion` ignores `mgr_result`; weight rules; footers | Fully resolved (Batch 5) | Externally unverified (0083) | Explicit supervisor result per objective and weight totals are in `calcCompletion`; readiness equals validation (E2E-01, 05). Batch 5: the supervisor result is official, with ACCEPTED/OVERRIDDEN recorded and employee figures kept; zero is valid, null is incomplete, invalid input is refused; footers, Summary and PDF use one rounding path (M03-M07, M26) |
| F-07 | Create-missing and supervisor reassignment | Fully resolved | Externally unverified (0082, HRMIS data) | Generator resolution, no duplicates, HRMIS failure creates nothing, managerless reported; HR reassignment with reason, compare-and-set, refusal while signing, delegation revocation, audit (E2E-12, 13, 14) |
| F-08 | Migrations and drift | Partially resolved | Externally unverified | 0082 replays cleanly; pre-flight extended to 0082 (A6-0082, D16, D17). Live history still unread (A1-A6); duplicate versions deferred |
| F-09 | Management track | Partially resolved | Externally unverified | Appraisee only, never a client parameter, frozen at approval. Batch 5: same track for every viewer and output (M25); read-only backfill preview. Open: applying a reviewed backfill, the `is_management` trigger, classification rule (P, Q10) |
| F-10 | Stage locks and legacy RPCs | Fully resolved | Externally unverified (0082) | Locks per the matrix, validation before persistence, RPC routes retired, static guards (E2E-01, 03, 17). The RPC functions remain in the database, revoked from anon/authenticated, until dropped |
| F-11 | Technical competency Mid-Year deadlock | Fully resolved (prevention and recovery); annual scoring **policy-dependent** | n/a | Cannot occur for new reviews; existing broken reviews are listed with a recovery path (E2E-08). Batch 5: the annual consequence is explicit: no official score, sign-off refused, `ANNUAL_SCORE_NO_TECHNICAL` and pre-flight D20. Exemption policy not invented: decision 3 and Q2 (P) |
| F-12 | Authorisation, IDOR and validation | Fully resolved | Externally unverified (0082) | One model for routes and page; foreign objective ids refused; admin alone sees nothing; input validated before writing (E2E-18 including API/page parity) |
| F-13 | `manager_employee_id` checks, delegated items, live Dynamics manager | Fully resolved; delegation **disabled** | Externally unverified | Stored supervisor or active delegate only; no live-HRMIS manager fallback. Delegation repaired but off (R-21) |
| F-14 | GM, HOD 404, oversight, middleware | Fully resolved | Externally unverified (HRMIS) | HOD and same-division GM read-only, oversight read-only, no null-division match, middleware aligned (E2E-10, 11, 18) |
| F-15 | Notifications, webhooks and audit | Resolved locally | Externally unverified (live email, webhook URL) | Batch 7: one delivery ledger, in-app notifications without `app_users`, failures visible and retryable, exports audited. See [Batch 7](batch7-operations.md) |

## Batch 4 additions

| Ref | Item | Status |
| --- | --- | --- |
| R-B4-1 | Simultaneous approvals by both parties left the workplan stuck in `PENDING_APPROVAL` (found by E2E-19) | Resolved locally: approvals are read back after recording; the move happens once |
| R-B4-2 | A managerless workplan could be submitted and approved by the employee, then stall | Resolved locally: completion blocker until HR assigns a supervisor |
| R-B4-3 | HR could finalise without workplan approval records | Resolved locally (`APPROVALS_MISSING`); legacy RPC-approved workplans still finalise. Pre-flight D16 counts affected appraisals (E) |
| R-B4-4 | `create-missing` answered 401 to signed-in non-HR users | Resolved locally (403) |
| R-B4-5 | Frozen management track for appraisals approved before 0082 | Deployment requirement: HR-reviewed backfill; pre-flight D17 counts them (E) |
| R-B4-6 | Appraisals in `PENDING_APPROVAL` with one pre-0082 approval (no fingerprint) | Expected after deployment: the parties are asked to return and approve again (`STALE_APPROVAL`). Communicate before go-live (E) |
| R-B4-7 | `signer_chain` recorded but not re-checked at finalisation | Resolved locally (Batch 5): provider completion must match the stored chain (count, order and email), and HR completion needs every chain column signed, the appraisee first and a supervisor present (`SIGNER_CHAIN_INVALID`; M28). Agreements from before 0082 have no chain and fall back to the employee and final-approver check |

## Batch 5: scoring integrity

**Locally resolved** means fixed and covered by tests locally. **Policy-dependent** means the application refuses or keeps the existing rule until HR decides (questions Q1-Q12 in the [Scoring specification](scoring-specification.md#hr-questions)). **Externally unverified** means it depends on the live database or Adobe Sign.

| Ref | Finding | Local | Policy | Live |
| --- | --- | --- | --- | --- |
| F-06 | KPI ownership, acceptance, override, zero and null, footers | Locally resolved | KPI caps, DATE slope and the never-completed DATE objective (Q6, Q7) | 0083 (E) |
| F-09 | Management track | Viewer independence locally resolved; backfill preview only | Classification and backfill (Q10) | Pre-0082 tracks (D17) (E) |
| F-11 | Technical competency gaps | Prevention and blocking locally resolved | Exemption or reweighting (Q2) | D20 counts (E) |
| F-16 | PDF, snapshot and finalisation accuracy | Locally resolved: same inputs, document hash, chain and snapshot link checks, immutable revisions (M18-M28) | None | 0083; agreements sent by the old build (D21); live Adobe signer emails (E) |
| R-12 | Second engine | Locally resolved | None | None |
| R-16 | FINAL lifecycle | Locally resolved | None | 0083 (E) |
| R-18 | Track | As F-09 | Q10 | (E) |

| Ref | Item | Status |
| --- | --- | --- |
| R-B5-1 | The 20% floor is applied but not documented as HR policy | Policy-dependent (Q1); kept unchanged, and applied only to assessed sections |
| R-B5-2 | `HR_REVIEW` can only move to `COMPLETE`. An appraisal that HR cannot finalise (`SIGNER_CHAIN_INVALID`, `SCORE_SNAPSHOT_MISMATCH`, `APPROVALS_MISSING`) has no route back | **Resolved locally, Disabled (Batch 6).** HR corrections (0084): HR records a typed correction with a reason, which blocks completion until resolved. The return to the supervisor is implemented and tested (E2E-16b, replay suite "HR corrections (0084)"), keeps the signed agreement and supersedes the FINAL, but stays behind `HR_RETURN_FOR_CORRECTION_ENABLED` until HR decision B6-3. Until then, affected records can be held but not corrected in the system: still a **production blocker for those records**. A return does not cure `APPROVALS_MISSING`, because the missing approvals are a planning record; those stay as described for pre-flight D16 (investigate each with HR; never insert approvals by hand). Needs 0084 live (E). Pre-flight D16, D21 and D22 count the candidates. See [HR correction workflow](hr-correction-workflow.md) |
| R-B5-3 | A crash between Adobe creating an agreement and its row being saved | Residual risk, recoverable: `claim_without_agreement` in the reconciliation report; cancel locally (the snapshot is superseded) and cancel in Adobe by external id |
| R-B5-4 | Agreements and records from before snapshots or signer chains | Shown as **Unverified** (current-rules recalculation, not the signed record) or as the legacy stored total; never recalculated into an official score |
| R-B5-5 | Rating legend said "1-4 Below" | Resolved: legends use the 0054 labels (Q9 confirms the labels themselves) |
| R-B5-6 | Grade range text overlapped (90-95, 95-100) and left 79.x undefined; `rating_bands` has the same overlaps | Display resolved; thresholds unchanged (Q4); `rating_bands` unread |

## Batch 6: process simplification and user experience

Full detail is in [Batch 6 user experience](batch6-user-experience.md): the journey assessment, the simplification register (S-01 to S-24), measured before/after figures, and gaps G-01 to G-15. Decisions are in the [HR decision register](hr-decisions.md). No control from Batches 1-5 was removed; the full suite, the replay and the e2e scenarios still pass.

| Ref | Item | Status |
| --- | --- | --- |
| R-B6-1 | Workflow exceptions, create-missing, the joiner banner and sync recording queried cycle statuses that do not exist (`active`). PostgREST error 22P02 was read as "no open cycle", so the joiner journey was broken end to end | Resolved locally (S-14); browser-verified with a synthetic joiner |
| R-B6-2 | Supervisor "Accept" did not save; accepted figures were lost without a separate Save | Resolved locally (S-09) |
| R-B6-3 | Check-in "Apply to annual appraisal" for DATE objectives did nothing and risked overwriting annual results; PERCENT/PERCENTAGE mismatch | Resolved locally: removed; informal check-in figures stay with the check-in (S-08) |
| R-B6-4 | Start Final Review offered when the Mid-Year rule would refuse it (409 after the click) | Resolved locally: disabled with the reason, using the same function as the route (S-06) |
| R-B6-5 | Sign-off sent with no readiness check, preview or confirmation; wrong "HOD Review" wording afterwards; duplicated agreement title | Resolved locally (S-11) |
| R-B6-6 | HR completion in one click with no confirmation | Resolved locally: confirmation with an optional note (S-13) |
| R-B6-7 | Workplan return reason stored but never shown | Resolved locally (S-03) |
| R-B6-8 | Dates displayed a day early (time-zone shift) | Resolved locally (S-19) |
| R-B6-9 | Submitter needed a separate approval step | Implemented, Disabled (`WORKPLAN_SUBMIT_APPROVAL_ENABLED`, B6-1) |
| R-B6-10 | HR Review had no correction or return path | See R-B5-2 |
| R-B6-11 | React state update during render after Accept all (found by the browser harness) | Resolved locally |
| R-B6-12 | Default factor weights total core 0, productivity 70, leadership 135, so every employee types weights | Decision (B6-2); the mechanism exists, and no defaults were invented |
