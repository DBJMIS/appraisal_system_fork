# Batch 8D: final production readiness, release preparation and technical project closure

Verification date: 26 December 2026.

This is the definitive Batch 8D report. It closes the planned technical programme. It does not record HR acceptance, production authorization, or a production release.

Related controlling documents: `docs/batch8d-release-runbook.md`, `docs/outstanding-action-register.md`, `docs/batch8b-database-change-package.md`, `docs/hr-decisions.md`, `docs/batch8c-handover.md`, `docs/operations-and-recovery.md`, `docs/production-configuration.md`.

## 1. Final release candidate

| Item | Finding |
| --- | --- |
| Branch | `production-readiness` |
| Application ancestor | `ca0aecfd760835401728babc34b40d391954169f` |
| Batch 8C closeout | `67e4aa76068fe8561d5412b2737b07a202f794f3` |
| Previous verified candidate | `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee`, the Batch 8D closeout |
| Proposed UI candidate | `f33452ceb9d0a1a938d27ac32ff8bcf8dd7b929d`. This is a proposal only. It is not a production release and not HR acceptance |
| Production currently deployed | Vercel project `appraisal-system-fork`, GitHub `DBJMIS/appraisal_system_fork` `master`, commit `df2314f1668a7be562e7d31bef42dc304243d4d0`, deployment `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ` |
| Primary application rollback target | The verified production deployment immediately preceding the authorized release. That is currently `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ` / `df2314f1668a7be562e7d31bef42dc304243d4d0` |
| Local remote | `origin` is `https://github.com/delly2k/appraisal_system.git`. `production-readiness` is local only |

The verified candidate includes:

- Application behaviour from `ca0aecf`, plus the Batch 8D Summary correction that shows a stored official or sign-off total even when component actuals are absent.
- Isolated UAT support files under `scripts/uat/`.
- Regression coverage in `tests/components/summary-tab.test.ts`.

Do not deploy synthetic UAT configuration to `appraisal-system-fork`. Do not push or deploy without authorization.

Secret and confidentiality review of the tracked and uncommitted repository files found no committed `.env`, `.env.uat`, UAT password, service-role secret, production export, or confidential employee record. `.env.uat` remains gitignored. UAT passwords stay in that file and are not recorded here.

`AGENTS.md`, `next-env.d.ts`, `tsconfig.tsbuildinfo`, and `supabase/.temp/` are generated or local-tool files. They are not part of the release candidate.

## 2. Technical work completed

Completed in Batch 8D, without production writes, production schema changes, live integration activation, or a production deploy:

- Release-baseline inspection of `production-readiness`, including `ca0aecf`, `67e4aa7`, and subsequent Docker-free UAT changes.
- Technical HR-01 to HR-20 validation on isolated UAT at `http://localhost:3000`.
- Independent score check of the representative official result 65.4, grade E.
- Authorization checks for incorrect role, department, appraisal ownership, and workflow stage.
- One genuine defect closed: the historical Summary tab hid a stored official score when snapshot components had no actuals.
- Local confirmation of the 0079 index package. Production execution was not performed.
- Read-only production exception recount.
- Residual security review. No production grant, policy, or RPC permission was changed.
- Integration classification from existing access only.
- Backup, rollback, and Vercel deployment procedure prepared. Not executed.
- Full regression of the working-tree candidate.
- This report, including the HR acceptance package and the consolidated production authorization request.

Not reopened: the accepted Batch 8B schema comparison, completed Batch 8A defect closures, and unapproved HR policy questions.

## 3. Technical acceptance results

Technical acceptance is not formal HR business acceptance. Isolated UAT used synthetic accounts. Live Adobe Sign, live HRMIS, live Graph email, live AchieveIt, and live Entra were not used. Formal HR columns remain blank.

Isolated UAT health on 26 December 2026: `uat:verify` reported database host `127.0.0.1`, `productionHost` false, 12 active synthetic sign-ins successful, inactive sign-in 401, 3 synthetic cycles, and draft `SYN-EMP-01`. Application login returned 200.

Score verification:

- Automated annual fixture: core 8.0 + productivity 7.0 + technical 7.0 + workplan 43.4 = 65.4, grade E.
- UAT historical snapshot stores the same components and total.
- After the seed rebuild, the historical Summary page showed Official 65.4, grade E, with the four component rows.

| Scenario | Technical result | Evidence class | Formal HR result |
| --- | --- | --- | --- |
| HR-01 Employee authentication and workplan path | Active synthetic sign-in succeeded. Draft appraisal opened. Submission still requires a supervisor and both approvals | UAT verify, API, automated E2E | Blank |
| HR-02 Return and reapproval | Supervisor return of the pending Finance workplan cleared earlier approvals and returned the record to Draft | Isolated UAT lifecycle | Blank |
| HR-03 Mid-Year | Automated Mid-Year lifecycle, reopen, and snapshot preservation passed. Live Mid-Year was not re-signed in Adobe | Automated suite | Blank |
| HR-04 Self-assessment | Automated start, carry-forward, and supervisor-field separation passed | Automated suite | Blank |
| HR-05 Supervisor assessment | Automated missing-result refusal, verified zero, and supervisor-result scoring passed | Automated suite | Blank |
| HR-06 Management track | Management-track employee summary reported `isManagementTrack` true. Viewing user does not choose the track | Isolated UAT API | Blank |
| HR-07 Signature routing | Unconfigured Adobe sign-off was refused. Live signing was not executed | Isolated UAT API. Live Adobe deferred | Blank |
| HR-08 Dispute | Dispute and cancellation controls remain in the application. No live agreement was created | Automated sign-off lifecycle. Live Adobe deferred | Blank |
| HR-09 Corrections | Open-correction and disabled signed-return behaviour remain covered by automated tests. Production has 0 open corrections | Automated suite; production count | Blank |
| HR-10 HR finalisation | Completion without a signed agreement returned 409 `SIGNATURES_INCOMPLETE` | Isolated UAT API | Blank |
| HR-11 Joiners and missing supervisor | Joiner appraisal created once; duplicate skipped. Missing-supervisor submit returned 422 | Isolated UAT API and lifecycle | Blank |
| HR-12 Transfer | Reassignment was audited. Previous supervisor write returned 403. Previous supervisor remained able to view through documented read-only oversight | Isolated UAT lifecycle | Blank |
| HR-13 Head of department | `/department` listed Finance records only, excluded the HOD's own appraisal, and excluded Operations employees | Browser | Blank |
| HR-14 Administrator | `/admin/appraisals` and `/hr/analytics` redirected to `/dashboard`. `/admin/users` opened. Appraisal content API returned 403 | Browser and API | Blank |
| HR-15 Inactive employee | Browser sign-in showed failure. API sign-in returned 401. History remains for HR | Browser, API, `uat:verify` | Blank |
| HR-16 Reporting | HR analytics returned 200. Reports remain unranked | Isolated UAT API | Blank |
| HR-17 Exceptions | HR exceptions page listed no-supervisor, inactive open, and missing-competency cases | Browser and API | Blank |
| HR-18 Notifications | In-app notifications returned 200. Cron without secret returned 401. No mail was sent to ordinary employees | Isolated UAT API | Blank |
| HR-19 Historical record | Historical COMPLETE record refused an ordinary write with 403. Summary showed stored 65.4 / E | Browser and API | Blank |
| HR-20 Missing technical competency | Summary remained incomplete. Scored Mid-Year and sign-off remain refused by current rules | Isolated UAT API and automated suite | Blank |

Authorization attempts with the wrong role, department, ownership, or stage were refused. Unauthenticated `/api/me` redirected to login. Evidence collection returned 404. Adobe webhook returned 503 because UAT has no live webhook configuration.

One application defect was found and corrected in the working tree. Historical Summary treated a stored official score as empty when every component `actual` was null. The UI now shows a stored official or sign-off total. A source-guard test was added. After the UAT rebuild, the historical Summary page showed the component rows and 65.4 / E.

## 4. Original defect closure summary

| Item | Disposition |
| --- | --- |
| Batch 8A N-04 to N-10 | Closed in Batch 8A. Not reopened |
| Batch 8A N-11 Graph evidence collection | Remains disabled pending privacy approval |
| Batch 8A N-12 / F-22 dependency advisories | Critical advisories remain cleared. 11 high findings remain residual |
| Batch 8B missing `score_snapshot_id` finalisation gap | Closed in `ca0aecf` |
| Batch 8D historical Summary stored-score display | Closed in the uncommitted working tree. Regression test added |
| R-B5-3 Adobe create/local-row crash window | Accepted residual operational risk, with the existing reconciliation and cancel procedure |
| create-missing role check | Existing behaviour allows HR or admin. Appraisal content remains refused to an administrator who is not HR. No new policy was introduced |

No remaining open technical defect currently blocks isolated UAT. Production release remains blocked by authorization and unverified operational controls, not by an unresolved application defect.

## 5. Production database status

The accepted Batch 8B comparison was not repeated. No evidence of later schema drift was available through the authorized read-only PostgREST inspection.

Accepted historical differences remain accepted:

- unused `employees.department_head_system_user_id` stays absent;
- production `app_users.roles` default stays;
- production `app_users_roles_valid` stays;
- historical column order stays.

Outstanding required change: partial unique index `appraisal_agreements_one_open_per_appraisal`.

Confirmed index definition:

```sql
CREATE UNIQUE INDEX appraisal_agreements_one_open_per_appraisal
  ON public.appraisal_agreements (appraisal_id)
  WHERE status = 'OUT_FOR_SIGNATURE';
```

Package: `supabase/preflight/batch8b-required-0079.sql`  
SHA256: `6F59815B51F0CEB9097826AAB6B73A6A1F2ABCD0B1D762D9FF57D89122767BCA`

Local isolated database on 26 December 2026:

- named index present with the expected definition;
- required columns present: `appraisal_id`, `status`, `signer_chain`, `score_snapshot_id`;
- 0 agreements;
- 0 duplicate open agreements.

Production read-only PostgREST facts on 26 December 2026:

- 0 agreements;
- therefore 0 duplicate open agreements and 0 open agreements.

Production live SQL was not available. This closeout did not confirm whether the named index, or an equivalent unique index under another name, already exists. The last MIS pre-flight recorded the named index as absent. The change package already stops if an equivalent index is present.

Locking: `CREATE UNIQUE INDEX` without `CONCURRENTLY` blocks writes to `appraisal_agreements` until the index is built. Production currently has zero agreements, so the lock window is expected to be short. Recheck the agreement count immediately before execution.

Rollback:

```sql
drop index if exists public.appraisal_agreements_one_open_per_appraisal;
```

The drop removes no rows.

Do not execute this change until explicit authorization and a restorable backup identifier exist. Do not replay migrations 0001 through 0085. Do not run `supabase db push`, `supabase db reset`, blanket history repairs, or historical version inserts. Preserve `20260506220514`.

Approved forward-only strategy, unchanged from Batch 8B:

1. Apply only a reviewed forward SQL file, by hand, after backup confirmation.
2. Record only that forward operation, and only if MIS separately approves a history entry.
3. Use a new unused version that cannot collide with `0001`-`0085` or `20260506220514`.
4. Keep the change record outside the history table: backup identifier, pre-check output, SQL hash, post-check output, and operator.

View definition and grant verification remains outstanding: `supabase/preflight/view-verification.sql`.

## 6. Integration verification matrix

Mock or local verification is not live integration acceptance. No ordinary employee was contacted. No real agreement was executed. Graph evidence collection remained disabled.

| Integration | Classification | What was verified | Remaining prerequisite |
| --- | --- | --- | --- |
| Microsoft Entra ID | Mock verified for application session, role, and inactive-account handling. Live Entra awaiting authorization | Synthetic UAT sign-in, inactive refusal, administrator content refusal. Production still has Azure AD settings present | Designated Entra test accounts and a controlled production or pre-production sign-in |
| Dynamics 365 HRMIS | Mock verified on the local UAT directory. Live HRMIS awaiting authorization | Department oversight, transfer reassignment, and missing-supervisor handling used the local mock | Read-only HRMIS mapping, pagination, and failure recovery |
| Adobe Sign | Mock verified for webhook refusal, snapshot-link rules, and unconfigured sign-off refusal. Sandbox and live awaiting authorization | UAT webhook 503; completion without a signed agreement 409 | Sandbox lifecycle, webhook registration, and production `ADOBE_SIGN_WEBHOOK_CLIENT_IDS` plus `ADOBE_SIGN_WEBHOOK_URL_TOKEN` |
| Microsoft Graph email | Mock verified for retry and duplicate prevention. Live delivery awaiting authorization | Reminder and notification tests used mocks. UAT cron without secret returned 401 | Approved test mailbox and allow-list. No ordinary-employee mail |
| AchieveIt | Mock verified for authorization tests. Live access awaiting authorization | HR/admin authorization tests passed. Old compromised credentials were not used | Rotated credential and `ACHIEVEIT_PLAN_ID` if the feature is used |
| AI-assisted functionality | Configuration present on the production project. Live AI awaiting authorization | UAT left AI keys unset. Evidence collection remained 404 | Privacy and security approval before any live AI or Graph evidence use |
| Graph evidence collection | Formally deferred | Routes return 404 while `EVIDENCE_COLLECTION_ENABLED` is unset | Privacy approval |

Vercel production environment names present on 26 December 2026 included Entra, Supabase, Adobe Sign client settings, Dynamics, SMTP, Graph-related mail settings, AchieveIt key, cron secret, and AI keys. Values were not decrypted into this report.

Names not present in the listed production variables: `ADOBE_SIGN_WEBHOOK_CLIENT_IDS`, `ADOBE_SIGN_WEBHOOK_URL_TOKEN`, `ACHIEVEIT_PLAN_ID`, `SESSION_MAX_AGE_HOURS`, and the policy switches. Missing Adobe webhook configuration fails closed.

## 7. Security risk disposition

`npm audit --omit=dev` on 26 December 2026: 11 high, 0 critical. `npm audit fix --force` was not run.

| Finding | Exposure | Preconditions | Impact | Compensating control | Residual risk | Acceptance authority |
| --- | --- | --- | --- | --- | --- | --- |
| `xlsx@0.18.5` | Workplan upload and export; AchieveIt workbook parse | Authenticated user can upload a workbook | Prototype pollution or ReDoS | `lib/spreadsheet-guard.ts`: 5 MB, 20 sheets, 5,000 rows, formulas and HTML disabled | High. No npm fix | MIS security owner |
| Zod 3 | Request validation and PDF dependency chain | Oversized constrained input reaches validation | Memory exhaustion / denial of service | Authenticated routes and existing request checks | High. Zod 4 is a breaking change | MIS security owner |
| Puppeteer 24 chain | PDF rendering; install-time browser packages | PDF generation path; some packages mainly at install | High advisories including extract-zip symlink writes and proxy/FTP issues | Current PDF path retained. Forced downgrade to 19.8 refused | High. Puppeteer 26 is a major upgrade | MIS security owner |
| Legacy RLS policies | Direct Supabase client path | A caller uses anon or authenticated keys outside NextAuth | Policies still mention admin as HR if `app_users` can be read | Canonical path is NextAuth plus server service role. Application refuses admin appraisal content | Residual. Do not rewrite in the 0079 change | MIS |
| Anonymous RPC `get_360_anonymous_report` | Direct RPC | Caller can execute the function | Security invoker; no application caller | Underlying tables remain under RLS | Residual | MIS |
| Authenticated storage access | `workplan-evidence` policies | A Supabase authenticated client exists | Possible storage read/write if grants exist | Application uploads through the service role. Production storage grants were not re-probed | Residual, unverified on production storage | MIS |
| Direct database access | Service-role key or database password | Secret disclosure | Bypass of application authorization | Service-role key is server-only. Browser does not call Supabase | Residual, subject to secret control | MIS |
| Service-role protection | Hosting secrets | Key copied to a client or log | Full data access | Server client refuses browser use and never falls back to the anon key | Residual operational control | MIS |
| Production isolation | Preview and development Vercel targets currently share production Supabase and live secrets | A preview deploy uses those settings | Non-production URL can reach production data | Do not use `appraisal-system-fork` for UAT | Residual hosting isolation gap | MIS |
| Webhook authentication | `/api/webhooks/adobe-sign` | Missing client-id allow-list or production URL token | Request refused 503 | Fail closed. Payload is not trusted; agreement is re-read | Residual until production webhook settings exist | MIS and Adobe administrator |
| Scheduled endpoint authentication | `/api/cron/appraisal-reminders` | Missing or wrong `CRON_SECRET` | Request refused | Isolated UAT returned 401 without the secret. Constant-time comparison | Residual until live schedule is confirmed | MIS |
| UAT password flags on Vercel | Production and preview flags exist | A non-production deployment enables the flags | Test login could appear outside production | Production deployment disables UAT login when `VERCEL_ENV=production` | Residual configuration hygiene | MIS |
| Test-bypass flags | Present on Vercel targets | `NODE_ENV=development` | Would bypass role checks only in development | Bypass is inert unless `NODE_ENV=development` | Residual configuration hygiene | MIS |
| `ADOBE_SIGN_INTEGRATION_KEY` visibility | Vercel marked the variable `readable-secret` | A project member can read the value | Integration-key disclosure | Restrict project access | Residual secret-handling item | MIS |

No safe compatible remediation remained for the 11 high advisories. Production grants, policies, and RPC permissions were left unchanged. These residual security findings remain pending formal acceptance. They are not already accepted.

Hobby-plan runtime errors over the last 7 days showed only a Node `url.parse()` deprecation warning. That is not a release defect.

## 8. Production data exception status

Read-only recount on 26 December 2026. No production row was changed. Names and emails are omitted.

Current production totals: 150 employees (127 active, 23 inactive); 125 appraisals (124 Draft, 1 Manager Review, 0 Complete); 0 agreements; 1 Mid-Year snapshot; 0 open corrections.

The 8 no-supervisor records and 7 inactive-open records do not overlap. The unfrozen-track record is the Manager Review appraisal and holds the only snapshot.

| Case | Current condition | Business impact | HR decision | Proposed correction | Approval | Audit | Verification and rollback |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Open appraisals without supervisor | 8 Draft records: `7cce8153-8296-4196-bb8c-568a653f2697`, `3d0170d7-79f1-446a-8396-c950f4e4c6ab`, `8284f7a2-888b-43a2-a76e-b0dde4cb97ec`, `c5b5a75e-5b68-4573-8233-421dcaa1ff9a`, `c028cbb1-ee03-4076-b90c-a59d2638a4a1`, `d184fd30-0b2a-4697-8fad-e0a38f1344f8`, `82aeefa9-d398-49c2-b96a-b9e09c76a341`, `5f936bdd-b376-4a99-84cb-d3590b4c2554` | Workplan cannot be submitted | W7 | HR Change supervisor after confirming the correct supervisor. Do not edit the table directly | HR, with HRMIS owner | `supervisor_reassigned` | Exceptions report no longer lists `NO_SUPERVISOR`. Reassignment can be reversed by a later authorized reassignment |
| Inactive employees with open appraisals | 7 Draft records, each with a supervisor: `e2cbcbda-d20e-4898-b39f-a298c7eba1ec`, `8325af1b-dd23-4385-b402-c32d31f35e70`, `bba9e8a0-7177-4a36-8ab8-a68f754437e9`, `58a5714a-8211-4bf9-a28c-40eb8d971a1a`, `94bf66f2-2cb2-4682-9f34-2bb232c10413`, `bce13474-d5f5-4d75-954e-91cb5bfca4cb`, `056f0be1-4974-4680-89c7-2c5ed8fbd3e7` | Inactive employees cannot sign in. Records remain open | W2 / B7-2 | Confirm departure. Leave records open while cancellation is off. Do not delete history | HR | Cancellation, if later approved, writes a reason | Exceptions report and inactive sign-in refusal. Do not restore by deleting history |
| Missing frozen management track | 1 Manager Review record `22c89948-aab6-4f44-bbc9-29351cbc792f` | Leadership scoring cannot be finalized from a frozen track | Q10 / W8 | Run the read-only backfill preview. Write a track only after preview approval | HR | Backfill write, if approved, must be recorded | Preview first. Do not guess a track |
| Stale synchronization | 1 `employee_sync_log` row still `running` from 2026-03-26. Latest successful sync 2026-09-30 | Next authorized claim marks a stale run interrupted | Later authorized sync | Leave the row. Do not start a production sync now | MIS | Sync log | Recount after the next authorized sync |
| Delegation | 1 unrevoked row `6985da33-09e6-4f52-8ca1-9ba61a088295` on appraisal `5868ec58-9614-4991-b3f2-8a1e3c01c7d3` | Switch off, so the row grants no access | W1 | Leave the row. Keep delegation off | HR | None while the switch stays off | Confirm the switch remains off |

Do not delete historical appraisal records.

## 9. Backup and recovery readiness

| Control | Status |
| --- | --- |
| Production backup identifier | Not obtained. Awaiting database-administrator evidence |
| Backup retention | Not confirmed |
| Restore capability | Not verified against the actual production backup |
| Batch 8B synthetic restore | Reusable as local technical evidence only. It is not production backup verification |
| Primary application rollback target | Verified production deployment immediately preceding the authorized release: `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ` / `df2314f1668a7be562e7d31bef42dc304243d4d0`. Do not use the earlier `5d1bfae` deployment as the primary rollback target |
| Configuration recovery | Production secrets remain in the Vercel project. They were not changed |
| Appraisal history and snapshots | Production currently has one Mid-Year snapshot and no FINAL snapshot. Completed-score preservation remains an application rule: FINAL snapshots are immutable |
| 0079 compatibility with application rollback | The index adds no column. An older application build can run with the index present. Drop the index only if the approved change created it and rollback of that change is required |

Required MIS / database-administrator operation:

1. Record the production backup identifier and time.
2. Confirm retention and point-in-time recovery if the plan includes it.
3. Restore only to a scratch target.
4. Confirm storage recovery for `appraisal-pdfs` and `workplan-evidence`.
5. Do not restore over production as a test.

Post-deployment rollback decision:

1. If sign-in, authorization, or smoke tests fail, redeploy the verified production deployment immediately preceding the authorized release and stop the rollout. The current primary target is `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ`.
2. If the 0079 index was created by the approved change and must be removed before any later dependency requires it, run the drop statement above.
3. If a data restore is required, restore the confirmed backup to scratch first, then follow the approved production restore.
4. Do not repair scores or agreements by direct table edits.

## 10. HR decision and acceptance status

Formal HR acceptance has not been given. MIS does not complete the acceptance template.

This section is the single HR acceptance package. Detailed option text remains in `docs/hr-decisions.md`. No new policy question was added.

| Decision | Current implemented behaviour | Required HR confirmation | MIS recommendation | Blocks production? | Existing default allows controlled rollout? | Switch can remain disabled? |
| --- | --- | --- | --- | --- | --- | --- |
| Q2 / W3 | No official score and no signature if a scored section has nothing to rate | Whether any role is exempt | Always require a technical competency unless HR names exempt roles | Yes, for those records | Yes, if those records are excluded from the first cycle | No switch. Current refusal stays |
| B6-3 | Correction holds completion. Signed return is off | Whether HR may return a signed appraisal | Allow, limited to assessment and signature issues | Yes, for signed corrections | Yes, if HR accepts an outside remedy for signed errors | Yes. `HR_RETURN_FOR_CORRECTION_ENABLED` stays off |
| Q10 / W8 | Track freezes at workplan approval. One production record has no frozen track | Confirm the direct-report rule and backfill approver | Confirm the current rule and approve the preview | Yes | No for that record | Preview only until approved |
| Q1 | Sections below 20% earn 20% of weight | Confirm or reject the floor | Confirm or reject explicitly | Yes, before official scores are treated as policy | Yes, if HR accepts current scores as interim | No switch |
| Q4 | A 95, B 90, C 80, D 70 | Confirm thresholds | Confirm current thresholds | Yes, as confirmation | Yes, if HR accepts current grades | No switch |
| W9 | Employee, supervisor, then head of department | Confirm signatories | Confirm current chain | Yes | Yes, if HR confirms current routing | No switch |
| W2 / B7-2 | Leaver appraisals stay open. Cancellation off | Departing-employee treatment | HR-only cancellation with a reason, if HR wants it | Yes, for those records | Yes, if records stay listed and unchanged | Yes. `APPRAISAL_CANCELLATION_ENABLED` stays off |
| W7 | HR creates the appraisal. It cannot be submitted without a supervisor | Who owns no-supervisor records | Name the responsible HR officer | Yes, for those records | Yes, if those records stay blocked | No switch |
| W6 | Administrator without HR cannot open appraisal content | Confirm administrator access | No routine content access | Yes, as confirmation | Yes | No switch |
| Historical records | Completed scores are not recalculated | Confirm history stays stable | Confirm | Yes, as confirmation | Yes | No switch |
| B6-13 | 360 stays outside the scored appraisal | Confirm separation | Confirm | Yes, as confirmation | Yes | No switch |
| Remaining open items in `docs/hr-decisions.md` | Current defaults remain | Record each decision | Keep unapproved switches off | Some items | Yes for a controlled first cycle if mandatory items above are recorded or deferred with conditions | Yes |

HR acceptance template, to be completed by HR only:

| Item | HR entry |
| --- | --- |
| Environment used | |
| Testers and dates | |
| Mandatory workflows completed | Yes / No |
| Official scores accepted | Yes / No |
| Permissions accepted | Yes / No |
| Exception handling accepted | Yes / No |
| Mandatory decisions recorded | Yes / No |
| Critical or high defects remaining | |
| Deferred integration scenarios | |
| Decision | Accept / Conditional accept / Reject |
| Conditions, if any | |
| Approver name and date | |

## 11. Deployment status

Production was not deployed. Nothing was pushed.

| Check | Finding |
| --- | --- |
| Vercel project | `appraisal-system-fork` (`prj_X6VZI7WsTdc9qCmbWi4xeEkJol4q`), team `team_TRD1It1zaPrD62Eo0almmNCQ`, plan hobby |
| Production domain | `appraisal-system-fork.vercel.app` |
| Git link | GitHub `DBJMIS/appraisal_system_fork` |
| Current production deploy | `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ`, `master`, `df2314f1668a7be562e7d31bef42dc304243d4d0` |
| Framework | Next.js, Node 24.x |
| Build | Local `npm run build` passed on the working-tree candidate |
| Cron | `vercel.json` schedules `/api/cron/appraisal-reminders` at `0 13 * * *`. Live execution was not confirmed. Last 50 minutes of production logs contained no reminder records. Hobby retention is about one hour |
| UAT flags | Present on production and preview. Production deployment disables UAT login |
| Isolation | Preview, production, and development currently target the production database and live integration secrets |
| Webhook tokens | Not present in the listed production variables |
| Session lifetime | `SESSION_MAX_AGE_HOURS` is unset, so the 30-day default remains |
| Monitoring | Web Analytics is enabled. Runtime-error cluster over 7 days was a deprecation warning only |

Exact release steps, after authorization:

1. Use the recorded Batch 8D closeout commit SHA. Do not include `.env.uat`, secrets, or generated local files.
2. Confirm HR acceptance or recorded conditional acceptance.
3. Confirm backup identifier and scratch restore.
4. Run read-only pre-flight, 0079 pre-checks, and `view-verification.sql`.
5. Apply only the 0079 package if authorized.
6. Set missing production webhook secrets. Leave unapproved switches off. Unset UAT flags on production if they are no longer required.
7. Promote the recorded SHA to the production-linked GitHub repository and branch. Do not deploy from the local `delly2k` remote by accident.
8. Smoke-test with approved identities only.
9. Confirm reminder schedule without changing unapproved jobs.
10. Keep rollback to `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ` available, or to the then-current verified production deployment immediately preceding the authorized release.

The single production execution checklist is in `docs/batch8d-release-runbook.md`.

Do not deploy experimental or synthetic UAT configuration to `appraisal-system-fork`.

## 12. Remaining blockers and owners

| Item | Classification | Owner |
| --- | --- | --- |
| Isolated local UAT environment | Completed and verified | MIS |
| Technical HR-01 to HR-20 rehearsal | Completed and verified | MIS |
| Full regression of the working-tree candidate | Completed and verified | MIS |
| Local 0079 package validation | Completed and verified | MIS |
| Production exception recount | Completed and verified | MIS |
| Commit of the verified candidate | Completed locally on `production-readiness`. Not pushed | MIS |
| Formal HR UAT and acceptance | Awaiting business authorization | HR leadership |
| Mandatory HR decisions | Awaiting business authorization | HR leadership |
| Production backup identifier and scratch restore | Awaiting an external operational prerequisite | Database administrator |
| Live production SQL for 0079 index existence and equivalent-index check | Awaiting an external operational prerequisite | MIS / database administrator |
| 0079 production execution | Awaiting business authorization | MIS, after backup and approval |
| View definition and grant verification | Awaiting an external operational prerequisite | MIS |
| Live Entra, HRMIS, Adobe, Graph email, AchieveIt | Awaiting business authorization | MIS and named administrators |
| Graph evidence collection | Deferred enhancement | HR and privacy owner |
| Residual high dependency findings | Pending formal acceptance | MIS security owner |
| Legacy RLS, anonymous RPC, storage, direct-access findings | Pending formal acceptance | MIS |
| Production data corrections | Awaiting business authorization | HR |
| Reminder-schedule live confirmation | Awaiting an external operational prerequisite | MIS |
| Production release authorization | Awaiting business authorization | Release owner |
| Remote HR UAT hosting | Deferred enhancement unless HR cannot test on the MIS workstation | MIS |
| Technical competency library, 360-score linkage, AI expansion | Deferred enhancement | HR / later programme |

## 13. Post-production enhancement backlog

These items are not required to close the technical programme. They stay deferred unless a later authorized change is opened:

- Replace SheetJS, migrate to Zod 4, or upgrade Puppeteer, when a compatible path is approved.
- Tighten unused anon/authenticated grants, storage policies, and legacy admin RLS, after confirming no external client uses them.
- Provide an isolated remote UAT database if HR cannot test on the MIS workstation.
- Add a technical-competency library if HR later owns the content.
- Add four-eyes correction, workplan search, or cycle-date extension only after HR decisions.
- Enable Graph evidence collection only after privacy approval.
- Add CI if the operating model later requires it.
- Move the remaining historical lint warnings only if a later maintenance change already touches those files.

## 14. Final release recommendation

Independent technical preparation that could be executed with existing access is complete. The working-tree candidate passed typecheck, lint with 0 errors and 13 historical warnings, production build, seed validation, isolated UAT verification, and 138 test files / 2,694 tests.

The application is not fully production-ready. Mandatory controls remain unverified or unauthorized: formal HR acceptance, production backup, live 0079 SQL confirmation and execution, live integrations, residual-risk acceptance, reminder-schedule confirmation, and production promotion of the committed candidate.

Controlled production release cannot proceed.

**B. Technical release preparation complete, awaiting explicitly listed business or operational authorization.**

## Operational handover summary

Architecture: Next.js App Router, NextAuth sessions, server-side Supabase service role, `lib/appraisal-workflow.ts`, `summary-calc/v2`, immutable FINAL snapshots, Adobe Sign for signature.

Environments: production is Vercel `appraisal-system-fork` plus Supabase host `qvbjqzghoinghipiauyx.supabase.co`. Isolated UAT is local only: `npm run uat:setup`, `npm run uat:start`, `npm run uat:verify`, `npm run uat:stop`. Do not start UAT from workstation `.env`.

Routine operations: HR creates cycles, generates appraisals, reviews exceptions, reassigns supervisors, and finalizes only after signature and a linked FINAL snapshot. Employee sync remains a manual authorized action until a schedule is approved.

Support: `docs/batch8c-user-guides.md`, `docs/operations-and-recovery.md`, `docs/production-configuration.md`, `docs/outstanding-action-register.md`.

Known limitations: unapproved policy switches stay off; live integrations are unverified; residual high advisories remain; production preview isolation is incomplete; Hobby logs retain about one hour.

## Final regression record

| Check | Result | Date |
| --- | --- | --- |
| TypeScript | Passed | 26 December 2026 |
| Lint | 0 errors, 13 historical warnings | 26 December 2026 |
| Production build | Passed. Warnings: React 18 deprecation, middleware-to-proxy deprecation, stale browserslist data | 26 December 2026 |
| Full suite | 138 files, 2,694 tests, 0 failed | 26 December 2026 |
| Migration replay | 194 tests passed inside the full suite | 26 December 2026 |
| Annual workflow | 78 tests passed | 26 December 2026 |
| Mid-Year workflow | 4 tests passed | 26 December 2026 |
| Scoring and snapshots | Scoring matrix, snapshot library, snapshot route, and snapshot guards passed | 26 December 2026 |
| Authorization and security | Admin/HR separation, factor-rating authorization, Mid-Year security, webhook security, auth hardening, and access guards passed | 26 December 2026 |
| Integration failure handling | Adobe webhook, employee sync, reminder, evidence-disabled, and notification failure tests passed with mocks | 26 December 2026 |
| Isolated UAT | `uat:verify` passed; HR-19 Summary rechecked after rebuild | 26 December 2026 |
| Dependency audit | 11 high, 0 critical | 26 December 2026 |

Verification was executed against the working tree that became the Batch 8D closeout commit. The extra test versus the Batch 8B count of 2,693 is the Summary stored-score guard. The exact release-candidate SHA is recorded after that commit exists.

## Production authorization request

Complete independent work continues to wait only on the items below. No production action in this table has been executed.

| Action | Reason | Risk | Prerequisite | Execution procedure | Rollback | Required approver |
| --- | --- | --- | --- | --- | --- | --- |
| Confirm production backup and scratch restore | Mandatory release prerequisite | Restore without a verified backup can lose appraisal history | Database-administrator access | Record backup identifier, retention, and scratch restore. Do not restore over production | Not applicable. Do not restore over production as a test | Database administrator and release owner |
| Run live read-only 0079 and view checks | Named index existence and equivalent index were not confirmed by live SQL | Creating a second unique index, or applying the change against unexpected data | Backup identifier; read-only SQL access | Run the commented pre-checks in `supabase/preflight/batch8b-required-0079.sql` and `supabase/preflight/view-verification.sql`. Stop on any failed precondition | Read-only. No rollback | MIS |
| Create `appraisal_agreements_one_open_per_appraisal` | Required production schema change from migration 0079 | Brief write lock on `appraisal_agreements`; duplicate open agreements would abort the change | Explicit authorization, backup, passed pre-checks, agreement count rechecked | Apply only `supabase/preflight/batch8b-required-0079.sql`. Preserve migration history `20260506220514` | `drop index if exists public.appraisal_agreements_one_open_per_appraisal;` | MIS and release owner |
| Approve production data-correction list | 8 no-supervisor, 7 inactive-open, and 1 unfrozen-track records remain | Wrong supervisor, premature cancellation, or guessed track | HR decisions W7, W2 / B7-2, and Q10 / W8 | Execute only named records through application actions after HR confirmation. Do not delete history | Reverse a reassignment through a later authorized reassignment. Do not delete snapshots | HR leadership |
| Controlled live integration tests | Entra, HRMIS, Adobe, Graph email, and AchieveIt are not live-accepted | Live mail, live agreements, or writes to HRMIS | Named test identities, Adobe sandbox or approved production test agreement, mail allow-list, rotated AchieveIt credential | Follow the runbook. Do not contact ordinary employees. Do not change production webhooks until tokens exist | Disable the tested path. Leave evidence collection off | MIS and named administrators |
| Accept residual security risks | 11 high advisories and residual direct-access findings remain | Upload, denial-of-service, and secret-disclosure exposure | MIS security review of section 7 | Record acceptance or approve a later compatible replacement. Do not run `npm audit fix --force` | Not applicable | MIS security owner |
| Promote the verified candidate | Production currently runs a different repository and commit | Deploying the wrong branch or SHA | Recorded release-candidate SHA; repository mapping confirmed | Promote only the recorded SHA to the production-linked repository after the earlier prerequisites | Redeploy `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ` / `df2314f1668a7be562e7d31bef42dc304243d4d0`, or the then-current verified production deployment immediately preceding the authorized release | Release owner |
| Confirm reminder schedule | `vercel.json` lists the reminder cron. Live activation is unverified | Reminders may already be active, or may be inactive | Hosting access | Inspect the production schedule. Do not change unapproved jobs | Leave the current schedule unchanged until approved | MIS |
| HR business acceptance | Formal testers have not recorded results | Releasing without business acceptance | Isolated UAT and the blank HR columns in this report | HR executes `docs/batch8c-uat-package.md` and completes the template in section 10 | Not applicable | HR leadership |
| Production release authorization | Release cannot start from technical preparation alone | Production users, data, and integrations | All mandatory rows above, or a recorded conditional acceptance that names the deferred items | Execute the production execution checklist in `docs/batch8d-release-runbook.md` | Application rollback to `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ`; 0079 index drop only if that approved change created it | Release owner |
