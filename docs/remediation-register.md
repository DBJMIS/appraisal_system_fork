# Production-readiness remediation register

Cumulative status of the consolidated findings (R-01 to R-26) after Batches 1-3. Statuses:

- **Resolved**: fixed and verified locally.
- **Resolved locally, live pending**: code or migration ready; it needs deployment or live verification (E).
- **Partial**: some of the finding is fixed; the rest is named.
- **Open**: not yet addressed; the planned batch is shown.
- **Decision**: waits on a business or policy decision (P).

Nothing has been deployed or applied to a live database. All Adobe Sign behaviour was tested with mocks.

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
| R-11 | Legacy sign-off and workplan paths | Partial | 2, 3 | The legacy `/signoff` route refuses `PENDING_SIGNOFF` (Batch 2). Batch 3 retired `workplan/submit`, `workplan-can-submit`, `pending-approval`, `submit-manager-review` and the legacy pages. Still open (Batch 4): `workplan/approve` and `/reject`, `/workplan-approvals`, and the `/signoff` route for `HOD_REVIEW`/`HR_REVIEW` |
| R-12 | Second scoring engine | Open | 4 | No UI caller remains (Batch 3 removed `SummarySection`). Retire `score-engine`, `calculate-score` and `recommendation` together, keeping the historical fallback reader |
| R-13 | Improper status changes | Partial | 2 | E-signature writers use `transitionStatus` (Batch 2). Open (Batch 4): whether `CANCELLED` is a real state (P), atomic transition plus audit (design in Operations and recovery), a guard against direct status writes, and `workplans.status` |
| R-14 | Obsolete agreements and broken sign-off workflow | Partial | 2, 3 | Batch 3 added the read-only reconciliation report, `externalId` on agreements, and documented recovery. 0079 is written and replay-tested (live pending, E). Open: dispute notification (R-23) and the FINAL snapshot on withdrawal (R-16) |
| R-15 | Manager KPI result not required before sign-off | Open, Decision | 4 | Whether `mgr_result` is mandatory (P) |
| R-16 | PDF, snapshot and approved-score inconsistency; FINAL not superseded | Open | 4 | Pre-flight D14 counts stale FINAL snapshots. Snapshot write failure is still ignored |
| R-17 | Zero technical competencies, then mid-year deadlock | Open, Decision | 4 | Whether technical competencies are mandatory (P) |
| R-18 | Management track: viewer email, client parameter, trigger resets `is_management` | Open | 4 | Confirmed in Batch 3: the sync never sets `employee_type`, so the 0002 trigger always writes false, and `submit-for-approval` uses only that flag. FINAL snapshots are correct (live resolution) |
| R-19 | Stage-lock gaps (workplan, technical competencies, evidence) | Open | 4 | Confirmed in Batch 3: technical competencies POST has no stage check, and PUT validates after writing |
| R-20 | Create-missing appraisals have no manager | Open | 4 | Pre-flight D6 counts them |
| R-21 | Delegation | Withdrawn | 1 | Hidden until Phase 3 (decision taken) |
| R-22 | HOD access; middleware traps admin-only and HR-only users | Open | 4 | Middleware/`isHrOrAdmin` mismatch and the operational-plan prefix confirmed |
| R-23 | Notifications | Open | 5 | Four email systems; in-app notifications need an `app_users` row |
| R-24 | Reporting | Open, Decision | 5 | `/hr/analytics`, `/hr/trends`, `/hr/review` and `/history`: revive or retire (P) |
| R-25 | Master data (sync, reporting lines, leavers) | Open | 5 | Batch 3 documented the dependencies and an 8-step path in [HRMIS readiness](hrmis-readiness.md) |
| R-26 | Usability and operations | Partial | 3 | Batch 3 restored `npm run lint` (flat config, 0 errors), rewrote the README and added the operational docs. Open: the readiness bar weight rule (Batch 4), `/api/health` behind login (E), CI |

## Batch 3 additions

| Ref | Item | Status |
| --- | --- | --- |
| R-F08-1 | Migration history inferred, not read | Pre-flight A1-A6 read it directly; must be run live (E) |
| R-F08-2 | Duplicate versions 0049 and 0063 | Deferred. Options once A5 is known: leave as is and keep manual application (recommended), or record the second file under a new version through a forward-only no-op migration. Never rename an applied file |
| R-F08-3 | Database objects with no caller (functions, views, tables) | Retirement plan written; nothing dropped |
| R-QA-1 | `npm run lint` broken since Next.js 16 | Resolved: `eslint.config.mjs`, 0 errors. The warnings left are intentional (see the Batch 3 report) |
| R-QA-2 | Live identity lookup on every session refresh | Open; [HRMIS readiness](hrmis-readiness.md) step 2 |
