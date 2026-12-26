# Batch 8B completion report

Batch 8B closes the remaining technical preparation for DBJ Ascend. It does not start Batch 8C and it does not deploy production.

Approved starting baseline: branch `production-readiness`, commit `6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f`, 2,691 automated tests passed, TypeScript and production build passed, lint with zero errors, no critical dependency advisories, eleven high-severity findings documented.

The closeout commit identifier is recorded after the local commit exists. Nothing was pushed.

## 1. Final database reconciliation disposition

The accepted comparison stands:

- 64 public tables, 32 function definitions, 96 function permission records, 15 triggers, 109 RLS policies, 191 table grant records, 16 enums, and both storage buckets match.
- Four views exist with `security_invoker=true`.
- The 0079 partial unique index is missing.
- Historical migration tracking is incomplete.

Accepted differences, not reopened: missing unused `employees.department_head_system_user_id`; existing `app_users.roles` default; existing `app_users_roles_valid`; historical column ordering.

Database reconciliation is closed. The complete schema comparison was not repeated.

## 2. Validated production database change package

The required operation remains:

```sql
CREATE UNIQUE INDEX appraisal_agreements_one_open_per_appraisal
ON public.appraisal_agreements (appraisal_id)
WHERE status = 'OUT_FOR_SIGNATURE';
```

Package: `docs/batch8b-database-change-package.md` and `supabase/preflight/batch8b-required-0079.sql`.

Local validation passed for preconditions, duplicate refusal, equivalent-index refusal, required columns, transactional apply, post-check definition, duplicate-open prevention, and drop-index recovery. Production execution was not performed. Database change preparation is complete. Production execution is Batch 8D.

## 3. Migration history strategy

Preserve `20260506220514`. Do not replay 0001-0085. Do not restore destructive historical operations. Do not insert historical versions. The accepted schema baseline is documentary. Forward changes are applied by hand after backup confirmation and recorded only as new forward operations if MIS separately approves a history entry. `supabase db push` remains forbidden. Detail: change package, migration history strategy.

## 4. Isolated environment validation results

Best available environment: local PGlite replay. No staging project exists. Local Supabase and `psql` are absent. Docker is installed, but the engine was not running. No paid service was provisioned. No production records were used.

Evidence: `docs/batch8b-isolated-validation.json`, produced by `node scripts/db/batch8b-isolated-validation.mjs`.

Passed locally, with synthetic rows, against the accepted differences:

- roles default and constraint;
- absence of the unused department-head column;
- missing 0079 index, then package apply;
- synthetic employees and appraisals, including an inactive employee and an appraisal with no supervisor;
- a historical Mid-Year snapshot;
- notification and synchronisation tables.

This is local isolated validation. It is not deployed staging validation. The staging checklist is in `docs/batch8b-environment-inventory.md`.

Current appraisal workflows remain covered by the existing automated regression suite. That suite was re-run after the finalisation correction.

## 5. Effective database security assessment

Canonical access remains NextAuth plus the server-side service role.

| Concern | Classification |
| --- | --- |
| Anonymous table grants | Verified secure in the isolated replay for ordinary anonymous clients: confidential synthetic rows were not visible and inserts were denied. Matching production policies were already compared |
| Authenticated table grants | Verified secure in the isolated replay for ordinary Supabase-authenticated clients, including a synthetic HR JWT. `app_users` is readable only by `service_role`, so the JWT could not read appraisal rows |
| Legacy RLS policies | Accepted residual risk. Policies remain. They are not the application's authorization control |
| Authenticated evidence-storage access | Unable to verify production storage grants here. Local policies allow authenticated access to `workplan-evidence` if the table grant exists. Separate approved change if MIS wants that path closed |
| Legacy administrator permissions | Application path remains HR-only for confidential content. Database policy rewrite is optional housekeeping |
| Anonymous execution of the 360 report function | Accepted residual risk. Function is security invoker, has no application caller, and returned no rows without underlying visible data |
| Direct database access outside NextAuth | Accepted residual risk, subject to secret control |

No live permission was modified. No grant was removed.

## 6. Integration readiness results

No integration was live-verified in this closeout.

| Integration | Result | Missing prerequisite | Owner | Gate |
| --- | --- | --- | --- | --- |
| Microsoft Entra ID | Configuration and live identity mapping not inspected. Application session, role separation, and inactive-account handling remain covered by local tests | Designated test accounts and tenant inspection | MIS and identity administrator | UAT entry for role sign-in |
| Dynamics HRMIS | Read-only design remains. Live mapping, pagination, and error recovery not called. No production sync was started | Read-only credentials | MIS | Pilot / pre-production |
| Adobe Sign | Webhook authentication, signer chain, lifecycle, snapshot association, and obsolete-event handling remain locally tested with mocks | Sandbox account. Do not change production webhooks | MIS and Adobe administrator | Pre-production |
| Microsoft Graph email | Recipient determination, retry, and duplicate prevention remain locally tested. No live email was sent | Approved test mailbox and allow-list | MIS | Pre-production |
| AchieveIt | Routes remain HR/admin and require configured credentials. Live call not made. Old compromised credentials were not used | Rotated credential | MIS | Pre-production, if the feature is used |
| Graph evidence collection | Remains disabled. Appraisal workflow does not depend on it | Privacy approval | HR and privacy owner | Later |

## 7. Scheduled operations readiness

| Operation | Local readiness | Production state |
| --- | --- | --- |
| Employee synchronisation | Cron route requires `CRON_SECRET` and does nothing unless `EMPLOYEE_SYNC_SCHEDULE_ENABLED=true`. Overlap uses `claim_employee_sync_run`. Interrupted runs are recovered by the next claim | Not in `vercel.json`. Keep disabled |
| Mid-Year window processing | Scheduler entry requires `CRON_SECRET`. Duplicate supervisor notices are prevented per appraisal | Not in `vercel.json`. Keep disabled |
| Appraisal reminders | `/api/cron/appraisal-reminders` requires the scheduler secret. Manual dry-run is available | Listed in `vercel.json` at `0 13 * * *`. Live activation unverified |
| Notification delivery | Failures do not reverse status changes. Deliveries are recorded for retry and duplicate prevention | Live delivery unverified |
| Retry and recovery | Sign-off reconciliation and reminder retry remain documented in `docs/operations-and-recovery.md` | Do not activate production jobs in Batch 8B |

Production activation sequence: Batch 8D runbook steps 12 and 13, and only for approved schedules.

## 8. Data exception resolution register

Do not treat these counts as separate employees. Overlap is unknown. No production record was modified. Business decisions transfer to Batch 8C.

| Exception | Application mechanism | Decision or authorization | Dry-run | Owner | Needed before |
| --- | --- | --- | --- | --- | --- |
| Eight open appraisals without supervisors | Exceptions report `NO_SUPERVISOR`; HR Change supervisor | Confirm the correct supervisor | Open the exceptions report. Do not reassign production rows during UAT preparation | HR, with HRMIS owner | Pilot and production |
| Seven inactive employees with open appraisals | Exceptions report `INACTIVE_EMPLOYEE_OPEN_APPRAISAL`. Cancellation is off | W2 / B7-2 | Confirm the seven records on the report. Do not cancel | HR | Pilot and production |
| One appraisal past planning without a frozen management track | Read-only management-track backfill preview | Q10 / W8 | Run the preview. Write nothing | HR | Pilot and production |
| One stale employee synchronisation run | Next `claim_employee_sync_run` marks a stale run interrupted | Later authorized sync | Recount the sync log. Do not start a production sync now | MIS | Production schedule activation |
| One delegation record | Switch off means the row grants no access | W1 | Count the row. Do not enable delegation to inspect it | HR | Not required while the switch stays off |

## 9. Residual dependency assessment

`npm audit --omit=dev` reports 0 critical and 11 high findings: `xlsx`, `zod`, `puppeteer`, `puppeteer-core`, and the Puppeteer chain `@puppeteer/browsers`, `basic-ftp`, `chromium-bidi`, `extract-zip`, `get-uri`, `pac-proxy-agent`, `proxy-agent`. Advisories were not suppressed. No major upgrade was undertaken.

| Finding | Reachable | Untrusted input | Mitigation | Additional low-risk fix | Remaining impact | Formal acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| `xlsx@0.18.5` | Yes. Workplan upload and export, AchieveIt workbook parse | Yes. Uploaded workbooks | `lib/spreadsheet-guard.ts`: 5 MB, 20 sheets, 5,000 rows, formulas and HTML disabled | No npm fix. Parser replacement is not a localized compatible change | Residual high | Required before pilot and production |
| Zod 3.25.76 | Yes. Request validation, including cycle creation, and the PDF dependency chain | Possible oversized input | Existing request checks and authenticated routes | Zod 4 is a breaking change and was not taken | Residual high, denial of service | Required before pilot and production |
| Puppeteer 24 and its chain | Yes. Appraisal PDF rendering | PDF generation uses application data. Browser download packages are mainly install-time | Current PDF path retained. Forced downgrade refused | Puppeteer 26 is a major upgrade and was not taken | Residual high | Required before pilot and production |

These remain pilot and production blockers until formally accepted or later corrected. They do not block preparation of HR UAT.

## 10. Backup and recovery readiness

Local demonstration: synthetic employees, appraisals, and a Mid-Year snapshot were copied, deleted, and restored on the PGlite replay. Record counts matched. This is a logical local restore, not a production backup restore.

Production backup confirmation is a mandatory Batch 8D prerequisite. Required administrator: the database administrator. Checklist:

1. Record the production backup identifier and time.
2. Confirm point-in-time recovery if the plan includes it.
3. Restore only to a scratch target.
4. Verify table counts and a sample of synthetic or non-sensitive checks.
5. Confirm storage recovery for `appraisal-pdfs` and `workplan-evidence`.
6. Record the application rollback: redeploy the previous verified build.

Do not restore over production.

## 11. Final release candidate and test evidence

Application correction in this closeout: HR finalisation now refuses an agreement with no `score_snapshot_id`. Production currently has no signature agreements. New sign-off already writes the snapshot link. The legacy head-of-department path remains only when no agreement exists. Scoring and Adobe architecture were not redesigned.

If the closeout commit succeeds, that commit is the release candidate. Until then the starting baseline remains `6301dbcb`.

Verification on the closeout tree:

| Check | Result |
| --- | --- |
| TypeScript | `tsc --noEmit` passed |
| Lint | 0 errors, 13 warnings |
| Production build | Passed |
| Affected tests | `tests/e2e/workflow-annual.test.ts` and `tests/db/preflight.test.ts`: 96 passed |
| Full regression suite | 138 files, 2,693 tests passed |
| Migration replay | 87 files applied, 0 failed. Duplicate versions 0049 and 0063 remain intentionally unrenumbered |
| Isolated 0079 and baseline validation | 14 passed, 5 recorded, 0 failed |

The previous baseline was 2,691 tests. The closeout added the missing-snapshot finalisation regression. The working tree also retained earlier Batch 8B documentation and pre-flight corrections.

Starting commit: `6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f`. The closeout commit is the subsequent local commit on `production-readiness`. Its identifier is reported with this closeout, because a commit cannot contain its own hash. Nothing was pushed.

## 12. Formal HR UAT package

`docs/batch8b-hr-uat-package.md`. Synthetic identities only. Policy switches stay off.

## 13. Consolidated HR business decision register

`docs/hr-decisions.md`, with the Batch 8C grouping added. The detailed register was not regenerated. Unapproved policy-dependent features stay disabled.

## 14. Production release runbook

`docs/batch8d-release-runbook.md`. Not executed.

## 15. Definitive outstanding action register

`docs/outstanding-action-register.md`.

## 16. Recommended Batch 8C entry conditions

Batch 8C may start formal HR business acceptance and UAT when:

- an isolated UAT deployment and synthetic identities are available;
- designated test accounts can sign in, or HR agrees to begin with the approved UAT sign-in method;
- policy switches remain off;
- scenarios that need Adobe, HRMIS, or live email are marked deferred rather than passed if those prerequisites are absent.

Batch 8C should not wait for production index creation, production backup confirmation, or live integration verification. Those remain later gates.

## Verdict

Batch 8B technical preparation complete — Conditional HR UAT entry, subject to explicitly listed operational prerequisites.

The prerequisites are an isolated UAT environment and designated test identities. No unresolved technical defect prevents meaningful UAT once those operational prerequisites exist. Live integrations, production backup confirmation, the 0079 production change, and residual dependency acceptance remain later gates. They do not keep Batch 8B open.
