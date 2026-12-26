# Expected release-candidate schema

Release candidate `6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f`.

The full manifest is `docs/batch8b-expected-schema.json`. It was produced by replaying every file in `supabase/migrations` on the local PGlite engine, after `scripts/db/supabase-shim.sql`. The replay applied 87 files and stopped on no error. The manifest contains schema metadata only. It contains no employee records and no appraisal content.

Regenerate with:

```text
node scripts/db/export-schema-manifest.mjs --json docs/batch8b-expected-schema.json
```

## Contents

| Object | Count in the local replay |
| --- | --- |
| Public tables | 64, all with row-level security enabled |
| Columns | 730 |
| Constraints | 260: 64 primary keys, 99 foreign keys, 32 unique constraints, 65 check constraints |
| Indexes | 186 |
| Functions | 32, with signatures, security mode, and definitions |
| Function execute checks | anon, authenticated, and service_role |
| Triggers | 15 |
| Policies | 106 on public tables, 3 on `storage.objects` |
| Enums | 16 |
| Storage buckets | `appraisal-pdfs` and `workplan-evidence`, both private |
| Table grants | anon, authenticated, and service_role |

The expected 0079 object is the partial unique index `appraisal_agreements_one_open_per_appraisal` on `appraisal_agreements (appraisal_id) WHERE status = 'OUT_FOR_SIGNATURE'`.

## Local replay and a Supabase deployment are not the same engine

The local replay is the verified way to reproduce the release-candidate schema from the repository. It is not a copy of the hosted PostgreSQL service.

- PGlite is an in-process PostgreSQL build. Its version, planner, and catalog formatting can differ from the production Supabase Postgres version.
- `scripts/db/supabase-shim.sql` creates stand-in roles `anon`, `authenticated`, and `service_role`, a minimal `auth` schema, and a minimal `storage` schema. Production Supabase supplies the real Auth, Storage, and API roles.
- The shim grants default table, sequence, and function privileges to `anon`, `authenticated`, and `service_role`. Production default privileges must be read from the live catalog. They must not be assumed to match the shim.
- The replay does not create `supabase_migrations.schema_migrations`. Migration history is therefore outside the expected application schema and is compared separately.
- Function definitions are compared after whitespace is not normalised. A difference in `pg_get_functiondef` formatting is a review item, not automatic proof that the function body changed.
- Platform schemas, publications, and Supabase-managed extensions are outside this manifest unless the application depends on them. The comparison script returns installed extension names and versions so those dependencies can be checked.
- Storage policies in the replay cover the objects created by the migration chain. Production Storage may contain additional platform policies. Those are returned only for `storage.objects`, and bucket rows are limited to the two application buckets.

Compare the production extract with this manifest only after MIS returns `supabase/preflight/schema-comparison.sql`.
