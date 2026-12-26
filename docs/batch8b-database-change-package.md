# Batch 8B: database change package for MIS approval

Release candidate baseline before the Batch 8B closeout commit: `6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f`. The closeout commit identifier is recorded in `docs/batch8b-completion.md` after that commit exists.

This package is for review. Nothing in it has been executed against production. Migration history is unchanged. The application is not deployed. Database change preparation is complete. Production execution is a Batch 8D activity.

The schema differences below are the independent comparison results accepted for this programme, checked against `docs/batch8b-expected-schema.json` and the application authorization code. The complete schema comparison is not reopened here.

## Schema difference register

The independent comparison reported that all 64 public tables, 32 function definitions, 96 function permission records, 15 triggers, 109 RLS policies, 191 table grant records, 16 enums, and both storage buckets match the expected manifest.

| Item | Production | Expected manifest | Disposition |
| --- | --- | --- | --- |
| `employees.department_head_system_user_id` | Absent | Present, nullable `text`, added by 0013 | Accepted. Leave absent. The application no longer reads it |
| `app_users.roles` default | `'{}'::text[]` | No default; column is `text[] NOT NULL` | Accepted. Keep the production default |
| `development_profile_snapshots.employee_id` | Different ordinal position | Ordinal 6 in the replay | Accepted. Leave the order unchanged |
| `employee_development_profiles.employee_id` | Different ordinal position | Ordinal 21 in the replay | Accepted. Leave the order unchanged |
| `app_users_roles_valid` | `CHECK (roles <@ ARRAY['hr'::text, 'admin'::text])` | Absent | Accepted. Keep the production constraint |
| `appraisal_agreements_one_open_per_appraisal` | Absent | Partial unique index on `appraisal_id` where `status = 'OUT_FOR_SIGNATURE'` | Required forward change |

Column order does not affect the application. Server queries name their columns.

## Roles default and constraint

The canonical authorization model stores only `hr` and `admin` in `app_users.roles`. An empty array means the legacy `role` column still applies. `lib/auth.ts` reads `roles` and falls back to `role` when the array is empty. User administration rejects any other value.

`CHECK (roles <@ ARRAY['hr','admin'])` allows `{}`, `{hr}`, `{admin}`, and `{hr,admin}`. The default `'{}'::text[]` satisfies both `NOT NULL` and the check. The release-candidate create path already supplies `roles`.

Do not drop the default or the constraint. Do not rewrite existing role rows.

Local validation inserted a user without supplying `roles` on a database given the production default. The row received an empty array. An update to `super_admin` was rejected by `app_users_roles_valid`.

## Views

MIS confirmed that all four expected views exist with `security_invoker=true`:

- `appraisal_summary`
- `feedback_response_anonymous_aggregate`
- `user_roles`
- `workplan_approval_queue`

The application does not read these views. Application code reads `appraisal_summary_data`, which is a table. No caller of `get_360_anonymous_report` exists in the application.

A same-day PostgREST snapshot previously showed the four views present with matching column names. That snapshot did not return definitions or grants. The existing export likewise does not contain view definitions or view grants.

Remaining read-only check, for the Batch 8D pre-deployment list only: `supabase/preflight/view-verification.sql`. Do not request another complete production schema export. Do not recreate or replace a view from this package.

Local replay confirmed the same four views with `security_invoker=true`. Local view grants are not production evidence, because the replay shim grants default privileges.

## Security permission reconciliation

The independent comparison reported that production policies, table grants, and function permissions match the expected manifest. Canonical access is NextAuth plus the server-side service role. Application code does not create a Supabase Auth session and does not use the anon key.

Local effective-access results, using synthetic rows on the PGlite replay:

| Finding | Local result | Classification |
| --- | --- | --- |
| Anonymous table grants | `anon` holds SELECT on 57 public tables in the replay. A synthetic confidential employee row was not visible. Insert was denied by RLS | Verified secure for ordinary anonymous clients in the isolated replay. Production effective access still depends on the matching policies already compared |
| Authenticated table grants | `authenticated` holds SELECT on 66 public tables in the replay. Without a JWT, and with a synthetic HR JWT, appraisal rows were not visible and the appraisal status was unchanged | Verified secure for ordinary Supabase-authenticated clients in the isolated replay. `app_users` has only a `service_role` policy, so a JWT cannot satisfy the legacy `auth.uid()` policies through that table |
| Legacy RLS policies | Policies remain, including `hr_admin_full_access`, which still treats `admin` as HR if a session can read `app_users` | Accepted residual risk for the canonical application. A later rewrite needs separate approval. Do not remove these policies in the 0079 change |
| Authenticated evidence-storage access | Policies allow `authenticated` read, upload, and delete on `workplan-evidence`. The local shim denied table access until a grant was simulated. After that grant, select and insert succeeded | Unable to verify production storage grants in this closeout. If a Supabase authenticated client exists, this is a residual path. The application uploads through the service role. Tightening is a separate approved security change |
| Legacy administrator permissions | Application routes refuse appraisal content to a system administrator who is not HR. Database policies still mention `admin` | Application path verified by existing tests. Database policy rewrite is optional housekeeping |
| Anonymous execution of `get_360_anonymous_report` | Function is security invoker. `anon` and `authenticated` can execute it. The call returned no rows without feedback data, and underlying tables remain under RLS | Accepted residual risk. No application caller. Revoke execute only after confirming no report client uses it |
| Direct database access outside NextAuth | A holder of the service-role key or database password bypasses the application | Accepted residual risk, subject to keeping those secrets off the browser. RLS is not a substitute for that control |

No grant or policy is removed by the required change. No live permission was modified.

## Required change

The only confirmed missing schema operation is the migration 0079 index.

Required SQL: `supabase/preflight/batch8b-required-0079.sql`

The package includes:

- Preconditions, as commented read-only queries and as checks inside the transaction.
- Duplicate agreement detection. The transaction raises and creates nothing if any appraisal has more than one `OUT_FOR_SIGNATURE` agreement.
- Equivalent index detection. The transaction stops if the named index, or another unique index on `appraisal_id` for `OUT_FOR_SIGNATURE`, already exists.
- Required column validation for `appraisal_id`, `status`, `signer_chain`, and `score_snapshot_id`.
- Safe transactional execution.
- Post-change verification.
- Locking considerations. `CREATE UNIQUE INDEX` blocks writes to `appraisal_agreements` until the index is built. The package does not use `CONCURRENTLY`.
- Compatibility with the existing application and the release candidate.
- Recovery: `DROP INDEX IF EXISTS public.appraisal_agreements_one_open_per_appraisal;`

Local validation on PGlite, after simulating the accepted production differences and dropping the index:

- Duplicate open agreements were refused and no index was created.
- An equivalent index under another name was refused.
- The package then created `CREATE UNIQUE INDEX appraisal_agreements_one_open_per_appraisal ON public.appraisal_agreements USING btree (appraisal_id) WHERE (status = 'OUT_FOR_SIGNATURE'::text)`.
- A second open agreement for the same appraisal was refused. A `SIGNED` historical row was allowed.
- Dropping the index preserved the agreement rows. The package reapplied.

PGlite is in-process, so two simultaneous database connections were not available. The unique index is the control that rejects the second open agreement.

Execution order for a later authorized production change:

1. Confirm a restorable backup and record its identifier.
2. Run the pre-change validation queries. Stop if any check fails.
3. Apply the 0079 block in one transaction.
4. Run the post-change validation query.
5. Leave `supabase_migrations.schema_migrations` unchanged until a history entry is separately approved.

Data impact: no row is inserted, updated, or deleted.

Do not execute this change against production without explicit authorization and a confirmed restorable backup.

## Optional housekeeping

These items are not required to deploy the release candidate. They are not in the required SQL file. Do not combine them with the 0079 change.

- Revoke unused `anon` and `authenticated` table, view, and function privileges after confirming that no dashboard, Edge Function, or external client uses those roles.
- Replace the workplan-evidence storage policies with service-role-only access, after confirming that no Supabase `authenticated` client uploads evidence.
- Rewrite legacy HR/admin policies so a system administrator is not treated as HR, and so authorization uses `roles` rather than only `role`.
- Revoke `anon` and `authenticated` execute on `get_360_anonymous_report` after confirming that no report client calls it.
- Run `supabase/preflight/view-verification.sql` and record the definitions and grants.

## Migration history strategy

Preserve `20260506220514`. The latest programme statement names it `supabase_security_linter_fix`. Repository file `0066_supabase_security_linter_fix.sql` exists, but no repository file or commit contains the timestamp version. Do not treat that identity as proven beyond the recorded name supplied for this closeout. Do not delete or edit the row.

Do not insert versions `0001` through `0085`. Do not replay those migrations. Do not restore destructive historical operations. Do not falsely record historical migrations as executed.

Accepted production schema baseline: the compared schema matches the release candidate except for the accepted differences in this register and the missing 0079 index. That baseline is documentation. It is not a migration repair.

Forward procedure:

1. Never run `supabase db push` or `supabase db reset` against production. Duplicate versions 0049 and 0063 already make CLI replay unsafe, and incomplete history would make a push attempt to apply the historical chain.
2. Apply only a reviewed forward SQL file, by hand, after backup confirmation.
3. After success, record only that forward operation, and only if MIS approves a history entry. Use a new unused version that cannot collide with `0001`-`0085` or `20260506220514`. Suggested form: a timestamp version plus a name that identifies the forward change, for example the 0079 index creation. Do not record `0079` as though the historical file had been applied by the migration tool.
4. Keep a change record outside the history table: backup identifier, pre-check output, SQL file hash, post-check output, and operator.
5. New repository migrations after 0085 continue to use the next unused numeric prefix. They are applied only to environments whose schema baseline has been confirmed. They are not applied by replaying 0001-0085.

Any modification of production migration history remains a separately authorized release activity.

## Objects left unchanged

- Do not add `employees.department_head_system_user_id`.
- Do not change column order.
- Do not change the `roles` default or `app_users_roles_valid`.
- Do not replay historical or destructive migrations.
- Do not change employee or appraisal rows.
