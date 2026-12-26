# Production schema comparison: instructions for MIS

This inspection is read-only. Do not apply migrations, insert migration history, create the 0079 index, or change employee records.

Database identity already confirmed for this work: the production Supabase project previously identified by the database owner. Do not paste keys, passwords, or connection strings into chat or the repository.

## What to run

1. Confirm the project name and reference with the database owner.
2. Use a read-only database role if one exists. Otherwise use the SQL editor only for this script.
3. Run the whole of `supabase/preflight/schema-comparison.sql`.
   - psql: `psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/preflight/schema-comparison.sql`
   - or paste the file into the Supabase SQL editor.
4. The script starts a read-only transaction and ends with `ROLLBACK`.
5. Export every result row: `section`, `object_kind`, `object_name`, `payload`.
6. Return that export. Do not add employee rows, appraisal content, or credential values.

## What the script returns

- Migration history: whether `supabase_migrations.schema_migrations` exists, and each recorded version, name, and statement count. Statement text is omitted.
- Public tables, columns, defaults, nullability, constraints, and indexes.
- Public functions, redacted definitions, and execute rights for `anon`, `authenticated`, and `service_role`.
- Triggers, row-level security flags, policies, and table grants.
- Enums.
- The two application storage buckets and `storage.objects` policies.
- Any unique index on `appraisal_agreements` that mentions `OUT_FOR_SIGNATURE`, including an equivalent index under another name.
- Installed extension names and versions.

## What to stop on

Stop and return the error if the script fails. Do not edit the script to skip a section. Do not follow this inspection with a schema change.

## Optional aggregate overlap counts

If the database owner approves a second read-only query, the following returns counts only. It returns no names, emails, or identifiers. Run it in a read-only transaction and roll back.

```sql
begin transaction isolation level repeatable read read only;

select
  count(*) filter (
    where a.status not in ('COMPLETE', 'CANCELLED') and a.manager_employee_id is null
  ) as open_without_supervisor,
  count(*) filter (
    where a.status not in ('COMPLETE', 'CANCELLED') and e.is_active is not true
  ) as open_on_inactive_employee,
  count(*) filter (
    where a.status not in ('COMPLETE', 'CANCELLED')
      and a.manager_employee_id is null
      and e.is_active is not true
  ) as open_inactive_and_without_supervisor,
  count(*) filter (
    where a.management_track is null
      and a.status::text not in ('DRAFT', 'PENDING_APPROVAL', 'CANCELLED')
  ) as past_planning_without_frozen_track,
  count(*) filter (
    where a.management_track is null
      and a.status::text not in ('DRAFT', 'PENDING_APPROVAL', 'CANCELLED')
      and a.manager_employee_id is null
  ) as unfrozen_and_without_supervisor,
  count(*) filter (
    where a.management_track is null
      and a.status::text not in ('DRAFT', 'PENDING_APPROVAL', 'CANCELLED')
      and e.is_active is not true
  ) as unfrozen_and_inactive_employee
from public.appraisals a
left join public.employees e on e.employee_id = a.employee_id;

select
  count(*) as delegation_rows,
  count(*) filter (where revoked_at is null) as unrevoked_delegation_rows
from public.appraisal_delegations;

select
  count(*) as stale_running_sync_rows
from public.employee_sync_log
where status = 'running'
  and triggered_at < now() - interval '30 minutes';

rollback;
```

If `revoked_at` or `management_track` is absent, stop and report that. Do not add the column.
