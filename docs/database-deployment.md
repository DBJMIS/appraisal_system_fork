# Database deployment, pre-flight and recovery

This page covers how to bring a Supabase database up to the schema the application expects, how to check it before and after, how to back out, and which database objects are planned for retirement. Nothing here has been run against production; every statement about the live database is marked with how it was established.

## Rules

- **Never run `supabase db push` or `supabase db reset` against a shared environment.** Two migration versions are duplicated (below), so the CLI cannot apply the chain correctly, and `db reset` drops the database.
- Apply each pending migration **individually, in filename order**, each in its own transaction (the Supabase SQL editor does this per run; with psql use `-1 -v ON_ERROR_STOP=1 -f <file>`).
- Migrations are **forward-only**. An applied migration is never edited to change what it does; corrections are new migrations. The one exception, `0049_5`, is explained below and does not change any existing environment.
- Run the read-only pre-flight (`supabase/preflight/preflight.sql`) before and after every deployment.
- Do not start until a backup has been confirmed restorable (see the procedure).

## Current state of the live database

Established from a read-only schema snapshot taken through the PostgREST API on 2026-09-28 (`scripts/db/fetch-live-schema-metadata.mjs`). The Supabase migration history table was **not** readable that way, so the applied version list is inferred from which objects exist. **Status: externally unverified. Confirm with pre-flight check A3 before deploying.**

- Every object created by 0001-0068 exists, including `uat_login_credentials` (0067).
- No object created by 0069-0078 exists: `employee_sync_log.details`, `appraisal_score_snapshots`, the mid-year and reminder columns on `appraisal_cycles`, `check_in_competency_ratings`, `midyear_window_notices`, `midyear_review_revisions`, `appraisal_notification_deliveries`.
- `app_users.roles` exists as `text[]` although no migration created it before 0080 (added by hand). `app_users.role` is the `user_role` enum.
- `employees.department_head_system_user_id` does not exist live. The application no longer reads it.

That 0068 inference is superseded. The later comparison established that the production schema matches the release candidate except for the accepted differences and the missing 0079 index. Only migration version `20260506220514` is recorded. Versions 0001-0085 are not recorded. Do not replay the historical chain. Do not insert those versions into migration history. The controlling production sequence is `docs/batch8d-release-runbook.md`. The only approved forward schema operation currently identified is `supabase/preflight/batch8b-required-0079.sql`, and only after separate authorization and a confirmed restorable backup.

## Duplicate versions: 0049 and 0063

The Supabase CLI takes the version from the numeric filename prefix, so these pairs share a version:

| Version | Files | Live effect |
| --- | --- | --- |
| 0049 | `0049_360_manager_and_audit.sql`, `0049_5_reset_appraisal_data.sql` | `feedback_audit_log` from the first file exists live |
| 0063 | `0063_appraisal_delegations.sql`, `0063_employee_sync_log.sql` | Both tables exist live |

Both files of each pair were evidently applied, but `schema_migrations` can hold only one row per version. Renumbering is deliberately **deferred**: renaming an applied file makes the CLI see a new, unapplied migration and try to run it again. Once the recorded names have been read (pre-flight check A5), the options are documented in the remediation register (R-F08-2). Until then the files stay as they are and are applied by hand, never with `db push`.

`0049_5_reset_appraisal_data.sql` used to truncate every appraisal table. It is now a no-op (`SELECT 1`):

- In any existing environment, version 0049 is already recorded, so the file never runs again; changing its content has no effect there.
- In a new installation, the truncation ran against empty tables, so removing it changes nothing either.

The destructive reset is preserved, for deliberate manual use only, as `supabase/admin/reset_appraisal_data.sql`. It refuses to run unless the session sets `app.confirm_destructive_reset` to the exact phrase in the file, runs as one block, and is not in the migration chain. The unguarded `supabase/scripts/purge_cycles_and_appraisals.sql` was removed.

## Pending migrations (0069-0085)

All of them are additive: no table, column or row is removed, except that 0074 and 0077 remove permissive policies and anon privileges.

| Version | Change | Notes |
| --- | --- | --- |
| 0069 | `employee_sync_log.details` (jsonb, nullable) | |
| 0070 | `appraisal_score_snapshots` | FINAL score copy written at sign-off |
| 0071 | Mid-year settings on `appraisal_cycles`; `check_ins.review_mode` | Defaults keep current behaviour |
| 0072 | Mid-year assessment inputs | Writes no rows |
| 0073 | `midyear_window_notices` | |
| 0074 | Check-in RLS hardening and the mid-year lock trigger | Removes anon access to `check_ins` and `check_in_responses` |
| 0075 | `midyear_review_revisions`, `reopen_midyear_review()` | Needs 0070 and 0074 |
| 0076 | `appraisal_notification_deliveries` | Reminder ledger; needed before the daily reminder job runs with this release |
| 0077 | RLS hardening for `appraisal_agreements` and `workplan_item_evidence` | Removes anon access |
| 0078 | Reminder settings on `appraisal_cycles` | Defaults equal the previous policy |
| 0079 | Partial unique index: one open agreement per appraisal | Stops without changes if duplicates exist (pre-flight D1) |
| 0080 | `app_users.roles` brought into the chain | No-op where the column exists, as it does live |
| 0081 | `admin_create_app_user`, `admin_update_app_user` (atomic user administration plus audit) | Needs 0080. Service role only |
| 0082 | Workflow integrity (Batch 4): `transition_appraisal_status`, `appraisal_transition_allowed`, `reassign_appraisal_supervisor`; `appraisal_approvals.workplan_fingerprint`; `appraisals.management_track` and `management_track_frozen_at`; delegation expiry and revocation columns, with the one-row-per-appraisal constraint replaced by a partial unique index on active delegations; `appraisal_agreements.signer_chain`; EXECUTE on `approve_workplan`, `reject_workplan` and `submit_workplan_for_approval` revoked from anon and authenticated | Service role only. Adds nullable columns and functions; changes no existing row. See below |
| 0083 | Score integrity (Batch 5): FINAL snapshot revisions (drops the 0075 single-revision check), `superseded_reason`, `calculation_rules`, `inputs_sha256`, `document_path`, `document_sha256`; triggers `guard_final_score_snapshot` (FINAL rows immutable except being superseded once) and `supersede_final_score_on_reopen`; `appraisal_agreements.score_snapshot_id`; `workplan_items.mgr_assessment`, `mgr_assessed_at`, `mgr_assessed_by` | Needs 0070, 0075 and 0082. Adds nullable columns and triggers; changes no existing row. See below |
| 0084 | HR corrections (Batch 6): table `appraisal_corrections`; functions `open_appraisal_correction` and `resolve_appraisal_correction`; trigger `guard_complete_with_open_correction`; `appraisal_transition_allowed` adds `HR_REVIEW` → `MANAGER_REVIEW` | Needs 0082 and 0083. One new table, functions and a trigger; changes no existing row. Service role only. See below |
| 0085 | HR operations (Batch 7): in-app notifications by employee id; delivery ledger roles `signer` and `hr`; `notification_outbox_state`; employee sync heartbeat, warnings and `claim_employee_sync_run`; cycle status transition guard | Needs 0076 and 0082. Additive. One-cycle-per-fiscal-year index is created only when existing data allows it (pre-flight D23). See the migration header. Not applied |

### Migration 0082 (workflow integrity)

- **Why the application needs it.** Every appraisal status change now goes through `transition_appraisal_status`. Without it, every workflow action (submitting, approving, recalling, sign-off, finalisation, reopening planning) answers **503 "workflow unavailable"** and changes nothing; HR supervisor reassignment answers 503 too. Reading appraisals keeps working. The new build must therefore not be deployed before 0082 is applied.
- **What it does to existing data.** Nothing is rewritten. `management_track` is NULL for every existing appraisal, so their track keeps being resolved live from HRMIS until backfilled (below). Existing approvals have no fingerprint; an appraisal waiting in `PENDING_APPROVAL` with one approval from before 0082 will ask the parties to return the workplan and approve again (`STALE_APPROVAL`).
- **Delegation constraint.** `appraisal_delegations_appraisal_id_key` (one row per appraisal) is replaced by `appraisal_delegations_one_active` (one **unrevoked** row per appraisal), so revoked delegations are kept as history. Existing rows satisfy the new index because the old constraint was stricter.
- **Old builds.** The previously deployed application keeps working with 0082 applied: it writes `appraisals.status` directly and does not use the new columns. Its legacy workplan approve and reject routes call `approve_workplan`/`reject_workplan` with the service role, which keeps EXECUTE.
- **Pre-flight.** Check A6-0082 reads "applied" afterwards. Before deploying, review:
  - **D16**: appraisals in `HR_REVIEW` with neither both approvals nor an approved workplan. The new build refuses to finalise them (`APPROVALS_MISSING`). Investigate each before deployment; do not insert approval rows by hand without HR confirmation.
  - **D17** (after 0082): appraisals past planning with no frozen management track. A count above zero is a warning for HR review. The earlier pre-flight returned PASS for this count.
- **Management-track backfill (deployment requirement, not done).** Appraisals approved before 0082 have no frozen track. A one-off backfill, reviewed by HR, should set `management_track` from the live HRMIS resolution at the time of deployment, with an audit row per appraisal. Until then those appraisals behave as before (live resolution). This is a Batch 5 dependency because it affects scoring.
- **Rollback.** Statements are in the file header. After dropping the functions, the new build answers 503 for every workflow action, so roll the application back first. Re-adding the old delegation constraint fails if any appraisal has more than one delegation row; in that case keep the partial index.
- **Management-track backfill.** Batch 5 adds a read-only preview (`GET /api/admin/management-track-backfill`, HR only); nothing writes tracks yet. The procedure and the HR decision needed are in [Scoring specification](scoring-specification.md#management-track-backfill).

### Migration 0083 (score integrity)

- **Why the application needs it.** Sign-off writes a FINAL revision for every attempt and links it to the agreement (`score_snapshot_id`). The supervisor-result route records acceptance or override (`mgr_assessment`). Without 0083, a second sign-off attempt for the same appraisal fails the 0075 single-revision check (`SNAPSHOT_FAILED`, nothing sent), and supervisor results cannot be saved because the new columns are missing. **Apply 0083 before deploying the Batch 5 build.**
- **What it does to existing data.** Nothing is rewritten or deleted. Existing FINAL rows (all revision 1) stay current and become immutable. Rows written before 0083 have no reproducibility columns; they keep their stored figures and are shown as stored.
- **Triggers.**
  - `guard_final_score_snapshot` rejects any change to a FINAL row except setting the superseded fields once (error `final_score_snapshot_immutable`).
  - `supersede_final_score_on_reopen` supersedes the current FINAL when an appraisal moves back out of Pending Sign-off, HOD Review, HR Review or Complete, in the same transaction as the status change. The reason is `SIGNOFF_WITHDRAWN` from Pending Sign-off, otherwise `APPRAISAL_REOPENED`, by `system:workflow`. Other appraisals and MIDYEAR rows are untouched (replay-tested).
- **Old builds.** The previously deployed build writes FINAL with revision 1 through an upsert. After 0083, that upsert can no longer overwrite an existing FINAL row, so an old build's resubmission after a dispute fails to store its score instead of silently replacing it. Deploy the new build promptly after 0083.
- **Pre-flight.** A6-0083 reads "applied" afterwards. Review before deploying:
  - **D14**: appraisals back in Manager Review (or earlier) that still have a current FINAL. Before 0083 this is every disputed or cancelled sign-off. The new build supersedes such a row on the next sign-off attempt; it is history, not an error. After 0083 the count should only fall.
  - **D18**: open objectives with a result outside 0-100 or a negative raw figure. The new build refuses to score them; the supervisor must correct the figure.
  - **D19**: workplans or competency rows past planning whose weights do not total 100. They are scored as a weighted average and flagged (HR question Q3).
  - **D20**: appraisals in supervisor review or sign-off with no technical, core or productivity rows. **No official score can be calculated and sign-off is refused** until HR decides (question Q2). Resolve or communicate these before go-live.
  - **D21** (after 0083): open or signed agreements on unfinished appraisals with no snapshot link. Release-candidate finalisation refuses a missing link with `SCORE_SNAPSHOT_MISMATCH`. Do not invent a snapshot link. Production currently has no signature agreements.
- **Rollback.** The statements are in the file header. They are safe only while no FINAL revision 2 exists; check with `select count(*) from appraisal_score_snapshots where score_type = 'FINAL' and revision > 1;`. Superseded FINAL rows are history: never delete them to make a rollback possible. Fix forward instead.

### Migration 0084 (HR corrections)

- **Why the application needs it.** HR can record a correction on an appraisal in HR Review; an open correction blocks completion until HR resolves it. With `HR_RETURN_FOR_CORRECTION_ENABLED` on (off by default, HR decision B6-3), HR can also return a signed appraisal to the supervisor. See [HR correction workflow](hr-correction-workflow.md).
- **Without it** the correction routes answer **503** ("HR corrections are unavailable until the database update (migration 0084) is applied") and record nothing. Completion, the dashboard and the HR Review panel work as in Batch 5, because the readers treat a missing table as "no corrections". 0084 is therefore not a hard prerequisite of the Batch 6 build, but should be applied with it.
- **What it does to existing data.** Nothing is read, changed or removed. The transition table gains one pair, `HR_REVIEW` → `MANAGER_REVIEW`, which only `open_appraisal_correction` uses, and only when the application asks it to.
- **Interaction with 0083.** A return moves the appraisal out of HR Review, so the existing `supersede_final_score_on_reopen` trigger supersedes the current FINAL with reason `APPRAISAL_REOPENED` in the same transaction. The signed agreement and its PDF are not touched.
- **Old builds.** The Batch 5 build ignores the new table. It does not know the trigger, so on an appraisal with an open correction its "Mark as Complete" fails with error `CORRECTION_OPEN` instead of completing. That is the intended protection. Corrections can only exist once the Batch 6 build is deployed.
- **Pre-flight.** A6-0084 reads "applied" afterwards. **D22** counts open corrections, and how many of them were returned to the supervisor. It should be 0 at deployment; after go-live it is an operational count, not an error.
- **Rollback.** The statements are in the file header, and are safe only while no correction has returned an appraisal. Check with `select count(*) from appraisal_corrections where returned_to_status is not null;`. Corrections are history: export them before dropping the table, and never drop it once a return has happened. Fix forward instead.

### Compatibility with the application

- **The new application requires every migration to 0083, and should be deployed with 0084 and 0085** (see above). Without 0070-0078 the mid-year, snapshot and reminder features fail. Without 0081, user administration returns 503 ("User administration is unavailable until the database is updated"), and no unaudited change is made. Without 0082, every workflow action returns 503 and no status changes. Without 0083, supervisor results cannot be saved and a second sign-off attempt cannot store its score, so nothing is sent.
- **The application currently deployed must keep working while migrations are applied.** The additive migrations do not affect it. **0074 and 0077 remove anon access.** An older build that reads those tables from the browser with the anon key, or whose server falls back to the anon key when `SUPABASE_SERVICE_ROLE_KEY` is missing, would lose that access. Before applying 0074 and 0077, confirm `SUPABASE_SERVICE_ROLE_KEY` is set in the production Vercel environment. Then either apply them immediately before deploying the new build, or accept that workplan evidence counts in the old build show zero until the deployment.
- **The new application never uses the anon key.** Its server fails closed without the service key (see [Production configuration](production-configuration.md)).

## Deployment procedure

1. **Freeze and back up.**
   - Announce a maintenance window, and pause HR sign-off activity so no agreement is sent mid-deployment.
   - Take a fresh backup, either from the Supabase dashboard (Database, then Backups; point-in-time recovery if the plan includes it) or with `pg_dump --format=custom`.
   - Record the backup identifier and time, and confirm it is restorable, for example by restoring it to a scratch project.
2. **Pre-flight before.** Run `supabase/preflight/preflight.sql` and save the output with the change record.
   - Any **FAIL** stops the deployment. Resolve it and run the pre-flight again.
   - **Expected WARNs** before deployment, only where the object is actually absent: A3 (0069-0085 unrecorded), A6-0069 to A6-0085 (marker absent), B1 only if `roles` is absent, B7 (0081 absent), and C2 (the open policies that 0077 removes). An unrecorded version whose marker is present is not evidence that the migration is unapplied.
   - **Review every other WARN**, especially D8/D9 (sign-off inconsistencies, see [Operations and recovery](operations-and-recovery.md)), D11 (HR or admin users with empty `roles`), D13 (UAT personas and unmatched identities), D16 (appraisals HR could not finalise after 0082), D17 (appraisals past planning with no frozen management track), and D14 and D18-D21 (scoring; see "Migration 0083" above). A2 FAIL means migration history is incomplete. It is not, by itself, proof that the schema objects are missing.
3. **Specific checks.**
   - D1 must be 0, or 0079 will stop.
   - D10 must be at least 1.
   - Confirm `SUPABASE_SERVICE_ROLE_KEY` is set in Vercel production before 0074/0077.
4. **Do not apply 0069 to 0085 on the current production database.** Those objects are already present, except the 0079 index. Replaying that chain can repeat historical operations. Apply only a separately approved forward change. The current required change is the 0079 index package.
5. **Pre-flight after.** Run it again.
   - The result must have no FAIL; A3 and every A6 row must PASS; B1 and B7 must PASS; C1 to C6 must PASS.
   - Remaining WARNs must match those accepted at step 2.
6. **Deploy the application** to Vercel production. Then smoke-test:
   - sign-in;
   - opening an appraisal as employee, manager and HR;
   - one workflow action on a test appraisal (for example submitting a test workplan), which must succeed and appear in the audit trail; a 503 "workflow unavailable" means 0082 is missing;
   - the user administration list and one role change on a test account (it must appear in the audit trail);
   - `GET /api/admin/signoff-reconciliation` as HR;
   - the Summary tab of a completed appraisal (its stored score, marked Official) and of an appraisal in progress (marked Provisional);
   - `GET /api/admin/management-track-backfill?cycleId=…` as HR (read-only preview);
   - a manual reminder run with body `{ "dryRun": true }`, which previews without creating deliveries, emails or notifications;
   - as HR, the HR Review panel of a test appraisal in HR Review: it lists the finalisation checks, and "Record a correction" says that returning to the supervisor is not switched on (unless HR decision B6-3 has been applied).
7. **Resume activity** and keep the pre-flight outputs and backup identifier with the change record.

## Rollback

- **The application** rolls back independently: redeploy the previous Vercel build. Every migration in this release is additive, so the previous build still works with the new schema, except for the anon-key caveat above.
- **A failed migration** needs no rollback; it ran in its own transaction.
- **Backing out an applied migration** is a last resort. Restoring the backup is safer once users have written data. Per-migration rollback statements:
  - 0079: `drop index if exists public.appraisal_agreements_one_open_per_appraisal;`
  - 0080: nothing to roll back where `roles` pre-existed (live). On a new installation only: `alter table public.app_users drop column roles;`
  - 0081: drop the four functions listed in the file header. User administration then returns 503 until the application is rolled back too.
  - 0082: the statements in the file header. Roll the application back first; the new build needs the functions.
  - 0083: the statements in the file header, only while no FINAL revision 2 exists. Otherwise fix forward; superseded FINAL rows are history and are never deleted.
  - 0084: the statements in the file header, only while no correction has returned an appraisal. Export `appraisal_corrections` first; otherwise fix forward.
  - 0074 and 0077: re-creating the removed permissive policies would re-open the data to the anon key. **Do not do this**; fix forward instead.
  - 0069-0073, 0075, 0076, 0078: drop the added table, column or function only if it holds no rows written since deployment. Otherwise restore the backup.
- **Full restore:** restore the step 1 backup and redeploy the previous build. Writes made after the backup are lost and must be reconciled from the application audit logs.

## Planned retirement of database objects

None of these objects is removed in this release. Each removal needs its own migration, a backup, a pre-flight showing the row counts (check D15), and HR confirmation that the historical data is either not needed or has been archived. Historical data is never deleted as a side effect.

| Object | Kind | Why it can go | Precondition |
| --- | --- | --- | --- |
| `can_edit_workplan`, `can_edit_assessment` | functions | No caller in the application | None beyond the backup |
| `submit_workplan_for_approval` | function | Its only caller, the retired workplan/submit route, was removed in this release | None |
| `approve_workplan`, `reject_workplan` | functions | Their routes were retired in Batch 4 (410); 0082 revokes EXECUTE from anon and authenticated | Wait until no previously deployed build can call them, then drop |
| `get_360_anonymous_report` | function | No caller; SECURITY DEFINER | Revoke execute from anon/authenticated now (C6 confirms whether exposed); drop later |
| `appraisal_summary`, `workplan_approval_queue` | views | No reader | None |
| `user_signatures`, `workplan_change_requests`, `workplan_item_change_proposals`, `development_profiles`, `development_skills`, `career_aspirations` | tables | No reader or writer | Archive any rows (D15) |
| `employees.department_head_system_user_id` | column | No longer read; absent live | Drop where present |
| `appraisal_section_scores` | table | Its writer (the second engine) was retired in Batch 5 | **Retain permanently, read-only**: it is the official score of appraisals completed before score snapshots existed (`lib/official-scores.ts`, `LEGACY_SECTION_SCORES`) |
| `appraisal_recommendations`, `appraisal_signoffs`, `rating_bands`, `recommendation_rules`, `appraisal_summary_data`, `cycle_review_types` | tables | Legacy scoring and reporting. `rating_bands` is not read; the grade thresholds are in `lib/summary-calc.ts`, and its ranges overlap (see the scoring specification) | **Retain** until the reporting decision (R-24) removes the remaining readers; archive first |
| `reporting_lines` | table | No writer remains, but about eight readers do | Retain; HRMIS work decides whether a sync repopulates it or the readers move to `employees` |
| `appraisal_delegations` | table | Delegation is repaired but stays behind its switch (Batch 4) | **Retain**: it holds delegation history |
| `appraisal_timeline` | table | Duplicates the status rows in `appraisal_audit`; 0082 still writes both in one transaction | Retain until the HR activity feed reads `appraisal_audit` |

## Testing the chain locally

- `node scripts/db/replay-migrations.mjs` replays every migration on an empty PGlite database and reports each file.
- `npm test` runs the replay suites, including:
  - `tests/db/migration-replay.test.ts`: the reconciliation, roles, 0079, 0080 and 0081 behaviour on new and existing installations;
  - `tests/db/preflight.test.ts`: the pre-flight on a fully migrated database and on a 0068-era database with a migration history table, including WARN scenarios for D14 and D17-D21;
  - the "score integrity (0083)" suite in `tests/db/migration-replay.test.ts`: FINAL immutability, revisions, the one-current index, supersession on every backwards move (and not on forward moves), the agreement link and the `mgr_assessment` check, on synthetic rows.
- `tests/static/workflow-guards.test.ts` keeps the transition table in 0082 equal to `VALID_TRANSITIONS` and fails if any application file writes `appraisals.status` directly.
- The in-memory test database (`tests/helpers/fake-supabase.ts`) mirrors `transition_appraisal_status` and `reassign_appraisal_supervisor` for route and end-to-end tests. It is a stand-in: the real functions are exercised only by the PGlite replay.
