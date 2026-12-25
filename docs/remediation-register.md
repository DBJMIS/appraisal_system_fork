# Production-readiness remediation register

Cumulative status of the consolidated findings (R-01 to R-26) after Batches 1-4. Statuses:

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
| R-12 | Second scoring engine | Open | 5 | Batch 4 made `calculate-score` and `recommendation` HR-only through the access model. Retirement with scoring consolidation is Batch 5 |
| R-13 | Improper status changes | Resolved locally, live pending | 2, 4 | 0082 `transition_appraisal_status` is the only status writer: compare-and-set, transition table and audit in one transaction; static guard against direct writes. `CANCELLED` exists but is disabled (P). **Needs 0082 live (E)**. `workplans.status` is not maintained (documented) |
| R-14 | Obsolete agreements and broken sign-off workflow | Partial | 2, 3, 4 | Batch 4: dispute, cancel and decline withdraw first; an obsolete agreement cannot advance (E2E-15); dispute notifies the supervisor; reconciliation wording says "suspected". Open: FINAL snapshot on withdrawal (R-16); 0079 live (E) |
| R-15 | Manager KPI result not required before sign-off | Resolved locally | 4 | Every objective needs an explicit supervisor result (enter, or Accept the employee's figure); zero is valid; employee and supervisor results stay separate (E2E-05/06) |
| R-16 | PDF, snapshot and approved-score inconsistency; FINAL not superseded | Open | 5 | Batch 4: FINAL snapshots are never deleted; finalisation needs the signed current agreement and both approvals; the PDF uses the frozen track. Open (**Batch 5 production blocker**): FINAL after a dispute and resubmission, snapshot write failure still logged rather than blocking; pre-flight D14 |
| R-17 | Zero technical competencies, then mid-year deadlock | Resolved locally, Decision | 4 | Batch 4: submission and scored Mid-Year creation refuse an appraisal without technical competencies; affected appraisals are listed; recovery by HR reopening planning (E2E-08). No exemption and no weight redistribution: whether some roles are exempt is policy decision 3 (P) |
| R-18 | Management track: viewer email, client parameter, trigger resets `is_management` | Partial | 4, 5 | Batch 4: track of the appraisee only, no client parameter, frozen at approval and used by completion, summary, sign-off, Mid-Year and PDF. Open: backfill of appraisals approved before 0082 (deployment requirement), the 0002 trigger, and confirming the classification rule (P, Batch 5) |
| R-19 | Stage-lock gaps (workplan, technical competencies, evidence) | Resolved locally | 4 | Field and stage locks per the matrix, validated before writing; completed appraisals refuse every write (E2E-17) |
| R-20 | Create-missing appraisals have no manager | Resolved locally | 4 | Generator resolution; managerless joiners reported separately, listed as exceptions and unable to submit until HR assigns a supervisor (E2E-13/14). Live HRMIS data quality (E); pre-flight D6 |
| R-21 | Delegation | Partial, Disabled | 1, 4 | **Not withdrawn.** Repaired across listing, workplan, competencies, supervisor results, completion, summary, Mid-Year, audit and history, with expiry and revocation (E2E-09). Still behind `NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED` (off). A delegate never signs; approving as supervisor, sending or cancelling e-signature and HR recommendations are withheld pending policy decision 1 (P). Needs 0082 live (E) |
| R-22 | HOD access; middleware traps admin-only and HR-only users | Resolved locally, live pending | 4 | HOD of the appraisee reads and signs, never edits; no null-division match; oversight read-only; middleware aligned. HOD resolution depends on live HRMIS (E) |
| R-23 | Notifications | Partial | 4, 5 | Batch 4: in-app notifications for approve, return, recall, dispute, complete, reopen planning, reassignment and delegation; failures never reverse a transition. Open (Batch 5): four email systems; in-app needs an `app_users` row |
| R-24 | Reporting | Open, Decision | 5 | `/hr/analytics`, `/hr/trends`, `/hr/review` and `/history`: revive or retire (P) |
| R-25 | Master data (sync, reporting lines, leavers) | Open | 5 | Batch 3 documented the dependencies and an 8-step path in [HRMIS readiness](hrmis-readiness.md) |
| R-26 | Usability and operations | Partial | 3, 4 | Batch 4: readiness equals submission validation, `IN_PROGRESS` dashboard stage, labels from one source, cycle names from the cycle record, dead approval buttons removed, HR actions and exceptions report. Open: `/api/health` behind login (E), CI |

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
| F-06 | `calcCompletion` ignores `mgr_result`; weight rules; footers | Partially resolved | n/a | Explicit supervisor result per objective and weight totals are in `calcCompletion`; readiness equals validation (E2E-01, 05). Footer sums and scoring accuracy: **Batch 5** |
| F-07 | Create-missing and supervisor reassignment | Fully resolved | Externally unverified (0082, HRMIS data) | Generator resolution, no duplicates, HRMIS failure creates nothing, managerless reported; HR reassignment with reason, compare-and-set, refusal while signing, delegation revocation, audit (E2E-12, 13, 14) |
| F-08 | Migrations and drift | Partially resolved | Externally unverified | 0082 replays cleanly; pre-flight extended to 0082 (A6-0082, D16, D17). Live history still unread (A1-A6); duplicate versions deferred |
| F-09 | Management track | Partially resolved | Externally unverified | Appraisee only, never a client parameter, frozen at approval. Open: backfill of pre-0082 appraisals, the `is_management` trigger, classification rule (P) |
| F-10 | Stage locks and legacy RPCs | Fully resolved | Externally unverified (0082) | Locks per the matrix, validation before persistence, RPC routes retired, static guards (E2E-01, 03, 17). The RPC functions remain in the database, revoked from anon/authenticated, until dropped |
| F-11 | Technical competency Mid-Year deadlock | Fully resolved (prevention and recovery) | n/a | Cannot occur for new reviews; existing broken reviews are listed with a recovery path (E2E-08). Exemption policy not invented: decision 3 (P) |
| F-12 | Authorisation, IDOR and validation | Fully resolved | Externally unverified (0082) | One model for routes and page; foreign objective ids refused; admin alone sees nothing; input validated before writing (E2E-18 including API/page parity) |
| F-13 | `manager_employee_id` checks, delegated items, live Dynamics manager | Fully resolved; delegation **disabled** | Externally unverified | Stored supervisor or active delegate only; no live-HRMIS manager fallback. Delegation repaired but off (R-21) |
| F-14 | GM, HOD 404, oversight, middleware | Fully resolved | Externally unverified (HRMIS) | HOD and same-division GM read-only, oversight read-only, no null-division match, middleware aligned (E2E-10, 11, 18) |
| F-15 | Notifications, webhooks and audit | Partially resolved | Externally unverified (webhook URL) | Status changes and reassignment audited atomically; in-app notifications for every exceptional action. Email consolidation and in-app delivery for employees without `app_users`: Batch 5 |

## Batch 4 additions

| Ref | Item | Status |
| --- | --- | --- |
| R-B4-1 | Simultaneous approvals by both parties left the workplan stuck in `PENDING_APPROVAL` (found by E2E-19) | Resolved locally: approvals are read back after recording; the move happens once |
| R-B4-2 | A managerless workplan could be submitted and approved by the employee, then stall | Resolved locally: completion blocker until HR assigns a supervisor |
| R-B4-3 | HR could finalise without workplan approval records | Resolved locally (`APPROVALS_MISSING`); legacy RPC-approved workplans still finalise. Pre-flight D16 counts affected appraisals (E) |
| R-B4-4 | `create-missing` answered 401 to signed-in non-HR users | Resolved locally (403) |
| R-B4-5 | Frozen management track for appraisals approved before 0082 | Deployment requirement: HR-reviewed backfill; pre-flight D17 counts them (E) |
| R-B4-6 | Appraisals in `PENDING_APPROVAL` with one pre-0082 approval (no fingerprint) | Expected after deployment: the parties are asked to return and approve again (`STALE_APPROVAL`). Communicate before go-live (E) |
| R-B4-7 | `signer_chain` recorded but not re-checked at finalisation | Open, Batch 5 |
