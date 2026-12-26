-- ============================================================================================
-- DBJ Ascend: production schema comparison extract (READ ONLY)
--
-- Purpose: return database metadata for release candidate
-- 6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f so it can be compared with
-- docs/batch8b-expected-schema.json. This script does not change schema, data,
-- privileges, or migration history.
--
-- Guarantees:
--   * runs inside a READ ONLY transaction and ends with ROLLBACK;
--   * returns catalog metadata only, never employee rows or appraisal content;
--   * does not return connection strings, passwords, or API keys;
--   * redacts credential-like text inside function definitions and policy expressions;
--   * omits migration statement bodies. History rows return version, name, and
--     statement count only.
--
-- Run (psql):
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/preflight/schema-comparison.sql
-- Or paste the whole file into the Supabase SQL editor.
--
-- Return every result row: section, object_kind, object_name, payload.
-- Do not run supabase/migrations/0079_one_active_agreement_per_appraisal.sql from this inspection.
-- ============================================================================================

begin transaction isolation level repeatable read read only;

with
redact(pattern, replacement) as (
  values
    ('eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[REDACTED_JWT]'),
    ('postgres(ql)?://[^[:space:]'']+', '[REDACTED_CONNECTION]'),
    ('(password|passwd|secret|api[_-]?key|service[_-]?role[_-]?key|access[_-]?token)\s*[:=]\s*''[^'']*''', '\1=[REDACTED]')
),
history_present as (
  select to_regclass('supabase_migrations.schema_migrations') is not null as present
),
history_name as (
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'name'
  ) as present
),
history_statements as (
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'statements'
  ) as present
),
extracted(section, object_kind, object_name, payload) as (
  select 'history', 'table', 'supabase_migrations.schema_migrations',
         jsonb_build_object('present', (select present from history_present))
  union all
  select 'history', 'migration', version_text,
         jsonb_build_object(
           'version', version_text,
           'name', name_text,
           'statement_count', statement_count
         )
  from (
    select
      case when (select present from history_present) then
        coalesce((xpath('/row/v/text()', query_to_xml(
          case
            when (select present from history_name) and (select present from history_statements) then
              $q$select string_agg(version::text || chr(31) || coalesce(name, '') || chr(31) || coalesce(array_length(statements, 1), 0)::text, chr(30) order by version) as v from supabase_migrations.schema_migrations$q$
            when (select present from history_name) then
              $q$select string_agg(version::text || chr(31) || coalesce(name, '') || chr(31) || '', chr(30) order by version) as v from supabase_migrations.schema_migrations$q$
            else
              $q$select string_agg(version::text || chr(31) || '' || chr(31) || '', chr(30) order by version) as v from supabase_migrations.schema_migrations$q$
          end,
          false, true, '')))[1]::text, '')
      else '' end as packed
  ) src
  cross join lateral unnest(string_to_array(nullif(src.packed, ''), chr(30))) as item(raw)
  cross join lateral (
    select split_part(item.raw, chr(31), 1) as version_text,
           nullif(split_part(item.raw, chr(31), 2), '') as name_text,
           nullif(split_part(item.raw, chr(31), 3), '') as statement_count
  ) parsed
  where (select present from history_present)

  union all
  select 'config', 'extension', e.extname,
         jsonb_build_object('version', e.extversion, 'schema', n.nspname)
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace

  union all
  select 'table', 'table', c.relname,
         jsonb_build_object(
           'rls_enabled', c.relrowsecurity,
           'rls_forced', c.relforcerowsecurity,
           'replica_identity', c.relreplident
         )
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')

  union all
  select 'column', 'column', table_name || '.' || column_name,
         jsonb_build_object(
           'table', table_name,
           'column', column_name,
           'data_type', data_type,
           'udt_name', udt_name,
           'nullable', is_nullable,
           'default', column_default,
           'position', ordinal_position
         )
  from information_schema.columns
  where table_schema = 'public'

  union all
  select 'constraint', 'constraint', rel.relname || '.' || con.conname,
         jsonb_build_object(
           'table', rel.relname,
           'name', con.conname,
           'type', con.contype,
           'definition', pg_get_constraintdef(con.oid)
         )
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace n on n.oid = rel.relnamespace
  where n.nspname = 'public'

  union all
  select 'index', 'index', tablename || '.' || indexname,
         jsonb_build_object('table', tablename, 'name', indexname, 'definition', indexdef)
  from pg_indexes
  where schemaname = 'public'

  union all
  select 'function', 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         jsonb_build_object(
           'name', p.proname,
           'args', pg_get_function_identity_arguments(p.oid),
           'returns', pg_get_function_result(p.oid),
           'language', l.lanname,
           'security_definer', p.prosecdef,
           'config', p.proconfig,
           'definition', regexp_replace(
             regexp_replace(
               regexp_replace(pg_get_functiondef(p.oid), (select pattern from redact where replacement = '[REDACTED_JWT]'), '[REDACTED_JWT]', 'g'),
               (select pattern from redact where replacement = '[REDACTED_CONNECTION]'), '[REDACTED_CONNECTION]', 'g'),
             (select pattern from redact where replacement = '\1=[REDACTED]'), '\1=[REDACTED]', 'gi')
         )
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_language l on l.oid = p.prolang
  where n.nspname = 'public'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')

  union all
  select 'function_grant', 'function_grant',
         p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || r.rolname,
         jsonb_build_object(
           'name', p.proname,
           'args', pg_get_function_identity_arguments(p.oid),
           'grantee', r.rolname,
           'can_execute', has_function_privilege(r.rolname, p.oid, 'EXECUTE')
         )
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join pg_roles r
  where n.nspname = 'public'
    and r.rolname in ('anon', 'authenticated', 'service_role')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')

  union all
  select 'trigger', 'trigger', c.relname || '.' || t.tgname,
         jsonb_build_object(
           'table', c.relname,
           'name', t.tgname,
           'function', p.proname,
           'definition', pg_get_triggerdef(t.oid)
         )
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_proc p on p.oid = t.tgfoid
  where n.nspname = 'public' and not t.tgisinternal

  union all
  select 'policy', 'policy', schemaname || '.' || tablename || '.' || policyname,
         jsonb_build_object(
           'schema', schemaname,
           'table', tablename,
           'name', policyname,
           'command', cmd,
           'roles', roles::text,
           'permissive', permissive,
           'using', regexp_replace(coalesce(qual, ''), 'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[REDACTED_JWT]', 'g'),
           'with_check', regexp_replace(coalesce(with_check, ''), 'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '[REDACTED_JWT]', 'g')
         )
  from pg_policies
  where schemaname = 'public'
     or (schemaname = 'storage' and tablename = 'objects')

  union all
  select 'grant', 'table_grant', table_name || ':' || grantee,
         jsonb_build_object('table', table_name, 'grantee', grantee, 'privileges', privileges)
  from (
    select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privileges
    from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
    group by table_name, grantee
  ) g

  union all
  select 'enum', 'enum', t.typname,
         jsonb_build_object('labels', array_agg(e.enumlabel order by e.enumsortorder))
  from pg_type t
  join pg_enum e on e.enumtypid = t.oid
  join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public'
  group by t.typname

  union all
  select 'storage', 'bucket', id,
         jsonb_build_object(
           'id', id,
           'public', public,
           'file_size_limit', file_size_limit,
           'allowed_mime_types', allowed_mime_types
         )
  from storage.buckets
  where id in ('appraisal-pdfs', 'workplan-evidence')

  union all
  select 'agreement_index', 'index', indexname,
         jsonb_build_object('table', tablename, 'name', indexname, 'definition', indexdef)
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'appraisal_agreements'
    and (
      indexname = 'appraisal_agreements_one_open_per_appraisal'
      or (
        indexdef ilike '%unique%'
        and indexdef ilike '%appraisal_id%'
        and indexdef ilike '%OUT_FOR_SIGNATURE%'
      )
    )
)
select section, object_kind, object_name, payload
from extracted
order by section, object_kind, object_name;

rollback;
