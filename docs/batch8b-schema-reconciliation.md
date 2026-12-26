# Batch 8B: production schema and migration-history reconciliation

Release candidate `6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f`. This stage is read-only. No production schema change, migration-history change, application deployment, or employee-record change was made.

The MIS pre-flight summary is the production evidence used here. The full 60 result rows were not attached, so individual warning identities beyond the stated history, marker, schema, and security results are not treated as confirmed.

## 1. Pre-flight interpretation

MIS reported 60 checks, 38 passed, 21 warnings, and 1 failure. All seven schema checks passed. All six security checks passed. The failure concerns migration history.

The script has 60 checks: 22 migration checks, 7 schema checks, 6 security checks, and 25 data checks. The only migration check that fails when baseline versions are absent is A2. A3 and A6 warn. That matches the reported single failure, provided the returned failure row is A2. The failure row itself was not attached.

| Class | What the available evidence shows | What it does not show |
| --- | --- | --- |
| Missing migration history | Only version `20260506220514` is recorded. Versions 0001-0085 are not recorded | It does not show that those migration files were never applied |
| Confirmed missing database objects | The named 0079 index `appraisal_agreements_one_open_per_appraisal` is absent | An equivalent unique index under another name has not been ruled out. Function bodies, triggers, grants, and policies have not been compared |
| Objects present, definition unverified | Markers for 0069-0078 and 0080-0085 are present. The seven schema checks passed | A marker is one object. It does not prove every column, constraint, trigger, policy, grant, or function body from that migration |
| Data integrity exceptions | The request lists eight open appraisals without a supervisor, seven inactive employees with open appraisals, one appraisal missing a frozen management track, one stale synchronisation run, and one disabled delegation record | Overlap among those records is unknown. The pre-flight does not count inactive employees with open appraisals, and it does not describe a delegation row |
| Known historical schema differences | Earlier live metadata found `employees.department_head_system_user_id` absent, and `app_users.roles` present before 0080 | Those differences must be reconfirmed by the schema comparison. They are not repaired by replaying history |

A migration marker is insufficient because A6 tests one object:

- a table, column, policy, index, or function name;
- not the other statements in the same file;
- not whether a later migration replaced that object;
- not whether the object was created by hand with the expected name and a different definition.

Examples from this release:

- 0074 and 0077 are marked by the policy `service_role_full_access`. That policy can exist while an older permissive policy remains, or while `anon` still holds table privileges.
- 0082 is marked by the function name `transition_appraisal_status`. The name does not prove the signature, body, grants, `management_track` column, or delegation index.
- 0083 is marked by `appraisal_agreements.score_snapshot_id`. The column does not prove the immutability triggers or the later snapshot columns.
- 0085 is marked by `claim_employee_sync_run`. The function name does not prove heartbeat columns, the cycle trigger, or execute grants.

Schema checks B1-B7 passing means the selected reconciliation points matched the script. It is not a full schema comparison.

Security checks C1-C6 passing means the script's conditions held. C3 passing means every table `anon` can read or write has row-level security enabled. It does not mean the policies deny confidential rows. See section 8.

## 2. Migration history investigation

Recorded version: `20260506220514`.

This record was not altered or deleted.

| Question | Evidence | Conclusion |
| --- | --- | --- |
| Initial database baseline | The version is a 14-digit timestamp, `2026-05-06 22:05:14`. Repository migrations use versions such as `0001` and `0085` | The format is consistent with a Supabase CLI timestamp. That does not prove it is the baseline |
| Consolidated migration | No repository file, commit message, or document contains `20260506220514` | Not established |
| Manually created migration | The name and statement text were not returned | Not established |
| Migration from an earlier repository | Git history searched for this version found no match. The first repository commit found is `96d0633` on 2026-03-16. Nearby migration commits are 2026-04-27 and 2026-06-03. No migration commit dated 2026-05-06 was found | Not established |
| Unrelated historical change | Possible, and not excluded | Not established |

The origin of `20260506220514` remains unknown. MIS is asked to return its recorded name, statement count, and any dashboard migration note, without statement bodies if those bodies could contain data.

## 3. Expected release-candidate schema

The expected schema was reproduced by local replay of release candidate `6301dbcb`. All 87 migration files applied.

- Manifest: `docs/batch8b-expected-schema.json`
- Summary and engine differences: `docs/batch8b-expected-schema.md`

The local engine is PGlite with a Supabase shim. It is the verified repository replay. It is not the production PostgreSQL service. Default privileges, Auth, Storage, and catalog formatting can differ. Those differences are listed in the manifest summary. Production comparison waits for the MIS export.

## 4. Production read-only schema comparison

Script: `supabase/preflight/schema-comparison.sql`

Instructions: `docs/batch8b-schema-comparison-instructions.md`

The script runs in a read-only transaction, returns metadata only, redacts credential-like text in function definitions, omits migration statement bodies, and ends with `ROLLBACK`. It was executed only against the local replay. It returned 1,705 metadata rows and no credential-like value. It was not run against production.

## 5. Migration 0079

0079 creates one partial unique index and changes no rows:

```sql
CREATE UNIQUE INDEX IF NOT EXISTS appraisal_agreements_one_open_per_appraisal
  ON public.appraisal_agreements (appraisal_id)
  WHERE status = 'OUT_FOR_SIGNATURE';
```

Before creating the index, the migration counts appraisals with more than one `OUT_FOR_SIGNATURE` agreement and stops if that count is above zero.

Available production facts:

- The named marker is absent.
- MIS reported no duplicate open agreements. The earlier aggregate inspection also found zero agreement rows.
- An equivalent index under another name is not confirmed or excluded. The comparison script returns every unique index on `appraisal_agreements` whose definition mentions `OUT_FOR_SIGNATURE`.

Compatibility with the repository table: the index uses `appraisal_id` and `status`, both required by 0057 and present in the expected schema. Later migrations added `signer_chain` and `score_snapshot_id`. Those columns do not change the index. Production column definitions still need the comparison export.

Application dependency: `/api/appraisals/[id]/signoff/submit` checks for an existing open agreement and then inserts. Two concurrent submissions can both pass that check. The index is the database guarantee. The insert path also writes `signer_chain` and `score_snapshot_id`, so 0079 also depends on those columns already existing. The markers for 0082 and 0083 are present; the comparison must confirm the columns.

Locking: `CREATE UNIQUE INDEX` takes a lock that blocks writes to `appraisal_agreements` until the index is built. The migration does not use `CONCURRENTLY`. If the table is still empty, the lock is brief. MIS should reconfirm the agreement count immediately before any approved change. `CREATE INDEX CONCURRENTLY` is not the reviewed repository operation and cannot run inside the usual migration transaction.

Safe verification, after any later approved apply:

```sql
select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'appraisal_agreements'
  and indexdef ilike '%unique%'
  and indexdef ilike '%appraisal_id%'
  and indexdef ilike '%OUT_FOR_SIGNATURE%';
```

Rollback, only if the index was created by the approved change and no later dependency requires it:

```sql
drop index if exists public.appraisal_agreements_one_open_per_appraisal;
```

The index is not confirmed missing under every name. The reviewed SQL is the repository migration `supabase/migrations/0079_one_active_agreement_per_appraisal.sql`. Do not execute it until the comparison shows that no equivalent index exists, a backup is confirmed, and the change is approved.

## 6. Migration reconciliation register

No migration is classified as fully present and matching. Marker presence and passing schema checks are not that classification. No history row is to be inserted, and no blanket repair command is to be run.

| Migration | Classification | Corrective action |
| --- | --- | --- |
| 0001-0068, except the historical operations below | Unverified | Compare the live schema with the manifest. Do not replay these files merely because history is absent |
| `0049_5_reset_appraisal_data.sql` | Historical or destructive operation that must not be replayed | The file is now a no-op. Do not restore or re-run the former truncate |
| `0050_annual_only_appraisal.sql` | Historical or destructive operation that must not be replayed | It deleted duplicate appraisals and non-annual review types. Compare the resulting schema only |
| `0054_rating_scale_1_to_10.sql` | Historical or destructive operation that must not be replayed | It replaced the rating scale and deleted A-E ratings |
| `0062_eq_employee_id.sql` | Historical or destructive operation that must not be replayed | It dropped and recreated EQ tables |
| `0064_development_profile_employees_employee_id.sql` | Historical or destructive operation that must not be replayed | It deleted unmapped development profiles and replaced a column |
| 0019, 0020, 0051 | Historical or destructive operation that must not be replayed | Each drops or converts a column. Compare the resulting schema only |
| 0069-0078, 0080-0085 | Unverified | Marker present and version unrecorded. Compare every object from the file before deciding that the migration is present |
| 0079 | Missing named marker; equivalent object unverified | Run the comparison. Apply the reviewed 0079 SQL only if no equivalent unique index exists |
| 0080 | Unverified | Earlier evidence said `app_users.roles` existed before this migration. Confirm type, nullability, and default |
| `20260506220514` | Unverified historical record | Leave it in place. Identify its name and purpose from MIS evidence |

A later history baseline, if it is appropriate, is a separate proposal after the schema comparison. It is not part of this stage.

## 7. Data exception recovery

No production record was changed. Prefer the application operations below. Do not correct these rows with manual SQL.

Overlap is not established. The earlier aggregate inspection found 125 appraisals: 124 `DRAFT` and 1 `MANAGER_REVIEW`. The one appraisal past planning is therefore the only record that can be the missing frozen track. Whether that record, or any draft, is also unsupervised or belongs to an inactive employee is unknown. The optional count query in the MIS instructions returns those overlaps without identifiers.

### Eight open appraisals without a supervisor

- Application recovery: HR **Change supervisor**, `POST /api/appraisals/[id]/reassign-supervisor`, which calls `reassign_appraisal_supervisor`. The workflow exceptions report lists `NO_SUPERVISOR`.
- Authorization: HR, and not on the HR user's own appraisal. A reason of at least 10 characters is required.
- HR policy: the stored supervisor is authoritative. HRMIS is not written. The new supervisor must be a known employee.
- Dry-run: reopen the exceptions report and confirm the count. Do not submit a reassignment in this stage.
- Preservation: entered results, ratings, and signatures stay. An open agreement blocks reassignment.
- Audit: `appraisal_audit` action `supervisor_reassigned`, written in the same transaction as the change.

### Seven inactive employees with open appraisals

- Application recovery: the exceptions report lists `INACTIVE_EMPLOYEE_OPEN_APPRAISAL`. Nothing is cancelled automatically.
- Authorization: HR reviews. Cancellation, if later approved, is HR only and remains behind `APPRAISAL_CANCELLATION_ENABLED`, which is off.
- HR policy: decision B7-2 and W2. Leavers' open appraisals stay open until HR decides.
- Dry-run: confirm the seven records on the exceptions report. Do not cancel, deactivate, or delete.
- Preservation: keep the appraisal and its history.
- Audit: any later cancellation must record the HR reason. No such action is proposed now.

### One appraisal missing a frozen management track

- Application recovery: `GET /api/admin/management-track-backfill` is a read-only preview. Nothing in the current release writes the frozen track.
- Authorization: HR.
- HR policy: the scoring specification requires HR review of the preview, including ambiguous records.
- Dry-run: run the preview for the cycle, first without HRMIS and then with HRMIS if HR approves that read. Do not write `management_track`.
- Preservation: a signed record keeps its own track. Do not invent a track where the evidence disagrees.
- Audit: a later reviewed backfill, if approved, needs one audit row per appraisal. That write is not authorized now.

### One stale employee synchronisation run

- Application recovery: the next successful call to `claim_employee_sync_run` marks a run interrupted when it has had no heartbeat for the stale interval. The unfinished run does not deactivate employees.
- Authorization: a later manual sync is HR or admin. Scheduled sync is off.
- HR policy: a large deactivation is held for HR confirmation. Sync does not reassign supervisors or cancel appraisals.
- Dry-run: recount pre-flight D24. Do not start a sync in this stage, because a sync writes employee rows.
- Preservation: leave the stale log row. Do not delete it to clear the warning.
- Audit: the sync log is the run record. A later interruption is recorded on that row by the claim function.

### One disabled delegation record

- Application recovery: delegation stays behind `NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED`, which is off. While the switch is off, a stored delegation does not grant access. Revocation, if later required, is the delegation route, which keeps the row and sets `revoked_at`.
- Authorization: the supervisor of record, or HR under the delegation rules. Policy W1 keeps delegation off.
- HR policy: W1. Do not enable the switch to inspect the row.
- Dry-run: the aggregate query counts delegation rows and unrevoked rows. Do not update or delete the row.
- Preservation: delegation rows are history. 0082 keeps revoked rows.
- Audit: a later revocation writes `delegation_revoked`. No such action is proposed now.

## 8. Pre-flight interpretation corrections

D17 previously returned PASS even when it counted appraisals past planning with no frozen management track. That count needs HR review. D17 now returns WARN when the count is above zero, and WARN when `management_track` is absent. The business rule is unchanged.

D21 previously sat beside documentation that said HR completion refuses an agreement with no snapshot link. Batch 8B closed that gap. Production has no signature agreements. `lib/appraisal-finalisation.ts` now refuses `SCORE_SNAPSHOT_MISMATCH` when `score_snapshot_id` is missing or is not the current FINAL. The historical head-of-department portal sign-off path is unchanged and applies only when no agreement exists.

C3 passing means RLS is enabled on tables `anon` can access. In the expected schema, 57 tables still grant `SELECT` to `anon`. Several confidential tables, including `app_users`, `employees`, and `audit_log`, rely on RLS and a `service_role` policy rather than on the absence of the grant. `uat_login_credentials` has RLS enabled and no policy, which denies access only while RLS remains enabled. Policies on `appraisals` apply to `public` and depend on `auth.uid()`. The earlier anonymous probe saw no visible rows. That probe did not list policies. C3's PASS text now states that RLS enabled is not proof of confidential-row protection. Production policies and grants remain unverified until the comparison export returns.

The earlier deployment note that production was at 0068 is withdrawn. Missing history is not treated as proof that 0069-0085 are unapplied.

## 9. Deployment delta

The independent comparison results and the proposed forward package are in `docs/batch8b-database-change-package.md`. The required SQL is `supabase/preflight/batch8b-required-0079.sql`. It has been validated on the local PGlite replay. It has not been executed against production.

No historical migration is proposed for replay. No destructive reset, truncation, schema reset, or uncontrolled migration push is proposed.

| Candidate | Status |
| --- | --- |
| 0079 unique index | The only concrete schema gap reported so far. Apply the reviewed index only if the comparison finds no equivalent index |
| Any other missing or different object | Unknown until the comparison returns |
| Migration history baseline or repair | Separate proposal after the comparison. Not authorized now |
| Data exceptions in section 7 | Application and HR review. Not schema deployment |

If the comparison later confirms the 0079 index is absent and no equivalent exists, the change record must include: the reason, the index definition, the migration SQL, no row rewrite, compatibility with the current sign-off insert, a confirmed backup, the verification query in section 5, and the drop-index recovery.

## 10. Outstanding information from MIS

1. The full 60 pre-flight rows: check id, result, and detail.
2. The export from `supabase/preflight/schema-comparison.sql`.
3. For `20260506220514`: recorded name, statement count, and any non-secret note of how it was created. Do not delete or edit the row.
4. Whether `schema_migrations` has `name` and `statements` columns.
5. The agreement-table index list, including any unique index on open agreements under another name.
6. Current agreement row count, immediately before any later approved index change.
7. The aggregate overlap counts, if the database owner approves that second read-only query.
8. Whether the delegation row is revoked, returned as a count only.
9. Confirmation that a restorable backup exists. The backup identifier can be returned without credentials.

Further execution requires review and approval. This stage stops here.
