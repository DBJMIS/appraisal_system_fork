-- ============================================================================================
-- DBJ Ascend: production database pre-flight (READ ONLY)
--
-- Purpose: confirm that a database is safe to receive the pending migrations and the matching
-- application release, and confirm afterwards that it reached the expected schema.
-- Procedure and interpretation: docs/database-deployment.md.
--
-- Guarantees:
--   * runs inside a READ ONLY transaction and ends with ROLLBACK; it cannot change data or schema;
--   * returns aggregates only (counts, status values, object names, migration versions), never
--     employee names, emails, identifiers or appraisal content;
--   * every reference to an object that may not exist yet is guarded, so it runs before and after
--     deployment and on any environment.
--
-- Run (psql):  psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/preflight/preflight.sql
-- Or paste into the Supabase SQL editor. Output: one row per check with result PASS, WARN or FAIL.
--   FAIL  = stop: deploying now would fail or would leave the system inconsistent.
--   WARN  = review before continuing; some WARNs are expected before deployment (see the detail).
--   PASS  = condition met (informational rows also report PASS with their figures in detail).
-- ============================================================================================

begin transaction isolation level repeatable read read only;

with
-- ---------- migration history ----------
expected as (
  select lpad(n::text, 4, '0') as version, n from generate_series(1, 85) n
),
mig as (
  select to_regclass('supabase_migrations.schema_migrations') is not null as present
),
applied_csv as (
  select case when (select present from mig) then
    coalesce((xpath('/row/v/text()', query_to_xml(
      $q$select string_agg(version::text, ',' order by version) as v from supabase_migrations.schema_migrations$q$,
      false, true, '')))[1]::text, '')
  end as csv
),
applied as (
  select ltrim(x, '0') as v from applied_csv, unnest(string_to_array(coalesce(csv, ''), ',')) x where x <> ''
),
missing as (
  select e.version, e.n from expected e
  where (select present from mig) and not exists (select 1 from applied a where a.v = ltrim(e.version, '0'))
),
-- ---------- migration markers: one object each migration from 0069 creates ----------
markers(version, kind, tbl, obj) as (
  values
    ('0069', 'column',   'employee_sync_log',         'details'),
    ('0070', 'table',    'appraisal_score_snapshots', null),
    ('0071', 'column',   'appraisal_cycles',          'midyear_review_enabled'),
    ('0072', 'table',    'check_in_competency_ratings', null),
    ('0073', 'table',    'midyear_window_notices',    null),
    ('0074', 'policy',   'check_ins',                 'service_role_full_access'),
    ('0075', 'table',    'midyear_review_revisions',  null),
    ('0076', 'table',    'appraisal_notification_deliveries', null),
    ('0077', 'policy',   'appraisal_agreements',      'service_role_full_access'),
    ('0078', 'column',   'appraisal_cycles',          'reminder_days_before'),
    ('0079', 'index',    'appraisal_agreements',      'appraisal_agreements_one_open_per_appraisal'),
    ('0080', 'column',   'app_users',                 'roles'),
    ('0081', 'function', null,                        'admin_update_app_user'),
    ('0082', 'function', null,                        'transition_appraisal_status'),
    ('0083', 'column',   'appraisal_agreements',      'score_snapshot_id'),
    ('0084', 'table',    'appraisal_corrections',     null),
    ('0085', 'function', null,                        'claim_employee_sync_run')
),
marker_state as (
  select m.version,
    case m.kind
      when 'table'    then to_regclass('public.' || m.tbl) is not null
      when 'column'   then exists (select 1 from information_schema.columns c
                                   where c.table_schema = 'public' and c.table_name = m.tbl and c.column_name = m.obj)
      when 'policy'   then exists (select 1 from pg_policies p
                                   where p.schemaname = 'public' and p.tablename = m.tbl and p.policyname = m.obj)
      when 'index'    then to_regclass('public.' || m.obj) is not null
      when 'function' then exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                   where n.nspname = 'public' and p.proname = m.obj)
    end as object_present,
    exists (select 1 from applied a where a.v = ltrim(m.version, '0')) as recorded
  from markers m
),
has_0083 as (
  select exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'appraisal_agreements' and column_name = 'score_snapshot_id') as present
),
has_0084 as (
  select to_regclass('public.appraisal_corrections') is not null as present
),
has_0085 as (
  select exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'employee_sync_log' and column_name = 'heartbeat_at') as present
),
has_superseded as (
  select exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'appraisal_score_snapshots' and column_name = 'superseded_at') as present
),
has_roles as (
  select exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'app_users' and column_name = 'roles') as present
),
checks(check_id, area, result, detail) as (
  -- ===================================== A. Migration history =====================================
  select 'A1', 'migrations',
    case when (select present from mig) then 'PASS' else 'WARN' end,
    case when (select present from mig)
      then 'supabase_migrations.schema_migrations present; ' || (select count(*) from applied) || ' version(s) recorded'
      else 'No Supabase migration history table: versions cannot be verified; establish how migrations were applied before continuing'
    end
  union all
  select 'A2', 'migrations',
    case when not (select present from mig) then 'WARN'
         when exists (select 1 from missing where n <= 68) then 'FAIL' else 'PASS' end,
    case when not (select present from mig) then 'Baseline versions 0001-0068 cannot be verified (no history table)'
         else coalesce('Baseline versions not recorded. Missing history is not proof the objects are absent, and this result is not authority to insert history rows: '
             || (select string_agg(version, ', ' order by version) from missing where n <= 68),
             'All baseline versions 0001-0068 recorded') end
  union all
  select 'A3', 'migrations',
    case when not (select present from mig) then 'WARN'
         when exists (select 1 from missing where n > 68) then 'WARN' else 'PASS' end,
    case when not (select present from mig) then 'Versions 0069-0085 cannot be verified (no history table); rely on the A6 object checks'
         else coalesce('Versions 0069-0085 not recorded. An unrecorded version is not proof the migration is unapplied; confirm each object in the schema comparison before any deployment: '
             || (select string_agg(version, ', ' order by version) from missing where n > 68),
             'Versions 0069-0085 all recorded') end
  union all
  select 'A4', 'migrations',
    case when exists (select 1 from applied a where a.v not in (select ltrim(version, '0') from expected))
      then 'WARN' else 'PASS' end,
    coalesce('Recorded versions with no file in this repository: '
             || (select string_agg(a.v, ', ' order by a.v) from applied a
                 where a.v not in (select ltrim(version, '0') from expected)),
             'No unknown versions recorded')
  union all
  select 'A5', 'migrations', 'PASS',
    case when (select present from mig) and exists (
           select 1 from information_schema.columns
           where table_schema = 'supabase_migrations' and table_name = 'schema_migrations' and column_name = 'name')
      then 'Duplicate-version files (0049, 0063): recorded names = ' || coalesce((xpath('/row/v/text()', query_to_xml(
        $q$select string_agg(version::text || ':' || coalesce(name, '?'), '; ' order by version) as v
           from supabase_migrations.schema_migrations where ltrim(version::text, '0') in ('49', '63')$q$,
        false, true, '')))[1]::text, 'none')
      else 'Duplicate-version files (0049, 0063): migration names not available; see docs/database-deployment.md'
    end
  union all
  select 'A6-' || s.version, 'migrations',
    case when s.recorded and not s.object_present then 'FAIL'
         when s.object_present and not s.recorded and (select present from mig) then 'WARN'
         when not s.object_present then 'WARN'
         else 'PASS' end,
    s.version || ': ' ||
    case when s.recorded and not s.object_present then 'recorded as applied but its object is missing (partial or reverted change)'
         when s.object_present and not s.recorded and (select present from mig) then 'marker present but version not recorded; the marker does not prove every operation in the migration was applied'
         when not s.object_present then 'expected marker absent; an equivalent object under another name is not detected by this check'
         else 'applied' end
  from marker_state s

  -- ===================================== B. Schema reconciliation =================================
  union all
  select 'B1', 'schema',
    case when not (select present from has_roles) then 'WARN'
         when (select udt_name from information_schema.columns where table_schema = 'public'
               and table_name = 'app_users' and column_name = 'roles') <> '_text' then 'FAIL'
         when (select is_nullable from information_schema.columns where table_schema = 'public'
               and table_name = 'app_users' and column_name = 'roles') = 'YES' then 'WARN'
         else 'PASS' end,
    case when not (select present from has_roles) then 'app_users.roles absent: 0080 adds and backfills it'
         else 'app_users.roles ' || (select udt_name || ' nullable=' || is_nullable || ' default=' || coalesce(column_default, 'none')
                                     from information_schema.columns where table_schema = 'public'
                                     and table_name = 'app_users' and column_name = 'roles') end
  union all
  select 'B2', 'schema', 'PASS',
    'app_users.role type = ' || coalesce((select udt_name from information_schema.columns where table_schema = 'public'
      and table_name = 'app_users' and column_name = 'role'), 'absent')
      || '; user_role labels = ' || coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder)
      from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public' and t.typname = 'user_role'), 'none')
  union all
  select 'B3', 'schema',
    case coalesce((select data_type from information_schema.columns where table_schema = 'public'
                   and table_name = 'user_roles' and column_name = 'role'), 'absent')
      when 'text' then 'PASS' when 'absent' then 'WARN' else 'WARN' end,
    'user_roles.role type = ' || coalesce((select data_type from information_schema.columns where table_schema = 'public'
      and table_name = 'user_roles' and column_name = 'role'), 'absent') || ' (0041 defines it as text)'
  union all
  select 'B4', 'schema', 'PASS',
    'employees.department_head_system_user_id '
      || case when exists (select 1 from information_schema.columns where table_schema = 'public'
                           and table_name = 'employees' and column_name = 'department_head_system_user_id')
              then 'present (unused by the application)' else 'absent (the application no longer reads it)' end
  union all
  select 'B5', 'schema',
    case when exists (select 1 from pg_constraint c where c.conrelid = to_regclass('public.audit_log')
                      and c.contype = 'f' and pg_get_constraintdef(c.oid) ~ 'REFERENCES (public\.)?app_users')
      then 'PASS' else 'WARN' end,
    case when to_regclass('public.audit_log') is null then 'audit_log absent'
         else 'audit_log foreign key to app_users '
           || case when exists (select 1 from pg_constraint c where c.conrelid = to_regclass('public.audit_log')
                                and c.contype = 'f' and pg_get_constraintdef(c.oid) ~ 'REFERENCES (public\.)?app_users')
                   then 'present' else 'absent' end
           || '; entity_id type = ' || coalesce((select data_type from information_schema.columns
                where table_schema = 'public' and table_name = 'audit_log' and column_name = 'entity_id'), 'absent')
           || ' (user administration writes the target user id)' end
  union all
  select 'B6', 'schema',
    case when exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'appraisals'
                      and indexdef ilike '%unique%' and indexdef ilike '%employee_id%' and indexdef ilike '%cycle_id%')
      then 'PASS' else 'WARN' end,
    'Unique index on appraisals (employee_id, cycle_id): '
      || coalesce((select string_agg(indexname, ', ') from pg_indexes where schemaname = 'public' and tablename = 'appraisals'
                   and indexdef ilike '%unique%' and indexdef ilike '%employee_id%' and indexdef ilike '%cycle_id%'), 'none')
  union all
  select 'B7', 'schema',
    case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and p.proname in ('admin_create_app_user', 'admin_update_app_user'))
           then 'WARN'
         when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname in ('admin_create_app_user', 'admin_update_app_user')
                      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')))
           then 'FAIL'
         else 'PASS' end,
    case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and p.proname in ('admin_create_app_user', 'admin_update_app_user'))
           then 'User administration functions absent: 0081 adds them; until then user administration returns 503'
         else 'User administration functions present; executable by anon/authenticated must be false' end

  -- ===================================== C. Security =============================================
  union all
  select 'C1', 'security',
    case when exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity)
      then 'WARN' else 'PASS' end,
    coalesce('Public tables without RLS: ' || (select string_agg(c.relname, ', ' order by c.relname)
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
             'RLS enabled on every public table')
  union all
  select 'C2', 'security',
    case when exists (select 1 from pg_policies where schemaname = 'public' and qual = 'true'
                      and (roles @> array['public']::name[] or roles @> array['anon']::name[]))
      then 'WARN' else 'PASS' end,
    coalesce('Policies open to public/anon with USING (true): ' || (select string_agg(tablename || '.' || policyname, ', '
             order by tablename) from pg_policies where schemaname = 'public' and qual = 'true'
             and (roles @> array['public']::name[] or roles @> array['anon']::name[])),
             'No public tables open to anon through a USING (true) policy')
  union all
  select 'C3', 'security',
    case when exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
                      and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT')
                           or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE')))
      then 'FAIL' else 'PASS' end,
    coalesce('Tables readable or writable by anon with RLS disabled: ' || (select string_agg(c.relname, ', ' order by c.relname)
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
      and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT')
           or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE'))),
      'RLS is enabled on every table anon can read or write ('
      || (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege('anon', c.oid, 'SELECT'))
      || ' tables still grant SELECT to anon). RLS enabled is not itself proof that policies deny confidential rows; review policies and effective privileges')
  union all
  select 'C4', 'security',
    case when to_regclass('storage.buckets') is null then 'WARN'
         when coalesce((xpath('/row/n/text()', query_to_xml(
           $q$select count(*) as n from storage.buckets where id in ('appraisal-pdfs', 'workplan-evidence') and public$q$,
           false, true, '')))[1]::text::int, 0) > 0 then 'FAIL'
         when coalesce((xpath('/row/n/text()', query_to_xml(
           $q$select count(*) as n from storage.buckets where id in ('appraisal-pdfs', 'workplan-evidence')$q$,
           false, true, '')))[1]::text::int, 0) < 2 then 'WARN'
         else 'PASS' end,
    case when to_regclass('storage.buckets') is null then 'storage.buckets not available'
         else 'Private buckets appraisal-pdfs and workplan-evidence: '
           || coalesce((xpath('/row/v/text()', query_to_xml(
                $q$select string_agg(id || case when public then ' PUBLIC' else ' private' end, ', ' order by id) as v
                   from storage.buckets where id in ('appraisal-pdfs', 'workplan-evidence')$q$,
                false, true, '')))[1]::text, 'neither exists') end
  union all
  select 'C5', 'security',
    case when exists (select 1 from pg_policies where schemaname = 'storage'
                      and (roles @> array['public']::name[] or roles @> array['anon']::name[]))
      then 'WARN' else 'PASS' end,
    'Storage policies applying to public/anon: ' || (select count(*) from pg_policies where schemaname = 'storage'
      and (roles @> array['public']::name[] or roles @> array['anon']::name[]))
  union all
  select 'C6', 'security',
    case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')
                      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e'))
      then 'WARN' else 'PASS' end,
    coalesce('SECURITY DEFINER functions executable by anon: ' || (select string_agg(p.proname, ', ' order by p.proname)
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
             'No SECURITY DEFINER function in public is executable by anon')

  -- ===================================== D. Data integrity (aggregates) ===========================
  union all
  select 'D1', 'data',
    case when n > 0 then 'FAIL' else 'PASS' end,
    n || ' appraisal(s) with more than one OUT_FOR_SIGNATURE agreement (0079 refuses to apply while this is above 0)'
  from (select count(*) as n from (select appraisal_id from public.appraisal_agreements
        where status = 'OUT_FOR_SIGNATURE' group by appraisal_id having count(*) > 1) d) x
  union all
  select 'D2', 'data',
    case when count(*) > 0 then 'FAIL' else 'PASS' end,
    coalesce('Appraisal statuses outside the workflow: ' || string_agg(status || '=' || n, ', '), 'All appraisal statuses valid')
  from (select coalesce(status, 'NULL') as status, count(*) as n from public.appraisals
        where status is null or status not in ('DRAFT', 'PENDING_APPROVAL', 'IN_PROGRESS', 'SELF_ASSESSMENT', 'SUBMITTED',
          'MANAGER_REVIEW', 'PENDING_SIGNOFF', 'HOD_REVIEW', 'HR_REVIEW', 'COMPLETE', 'CANCELLED')
        group by 1) s
  union all
  select 'D3', 'data', 'PASS',
    coalesce('Deprecated-but-valid appraisal statuses in use: ' || string_agg(status || '=' || n, ', '), 'No SUBMITTED, HOD_REVIEW or CANCELLED appraisals')
  from (select status, count(*) as n from public.appraisals where status in ('SUBMITTED', 'HOD_REVIEW', 'CANCELLED') group by 1) s
  union all
  select 'D4', 'data',
    case when count(*) > 0 then 'FAIL' else 'PASS' end,
    coalesce('Agreement statuses outside the lifecycle: ' || string_agg(status || '=' || n, ', '), 'All agreement statuses valid')
  from (select coalesce(status, 'NULL') as status, count(*) as n from public.appraisal_agreements
        where status is null or status not in ('OUT_FOR_SIGNATURE', 'SIGNED', 'DECLINED', 'CANCELLED', 'EXPIRED')
        group by 1) s
  union all
  select 'D5', 'data',
    case when n > 0 then 'FAIL' else 'PASS' end,
    n || ' appraisal(s) whose employee_id has no employees row'
  from (select count(*) as n from public.appraisals a
        where not exists (select 1 from public.employees e where e.employee_id = a.employee_id)) x
  union all
  select 'D6', 'data',
    case when missing_ref > 0 then 'FAIL' when null_mgr > 0 then 'WARN' else 'PASS' end,
    missing_ref || ' appraisal(s) whose manager_employee_id has no employees row; '
      || null_mgr || ' active appraisal(s) without a manager_employee_id (live HRMIS lookup is the only manager source for these)'
  from (select
          count(*) filter (where a.manager_employee_id is not null
                           and not exists (select 1 from public.employees e where e.employee_id = a.manager_employee_id)) as missing_ref,
          count(*) filter (where a.manager_employee_id is null and a.status not in ('COMPLETE', 'CANCELLED')) as null_mgr
        from public.appraisals a) x
  union all
  select 'D7', 'data',
    case when n > 0 then 'FAIL' else 'PASS' end,
    n || ' employee/cycle pair(s) with more than one appraisal'
  from (select count(*) as n from (select employee_id, cycle_id from public.appraisals
        group by 1, 2 having count(*) > 1) d) x
  union all
  select 'D8', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' appraisal(s) in PENDING_SIGNOFF without an open agreement (recover with Cancel sign-off; see /api/admin/signoff-reconciliation)'
  from (select count(*) as n from public.appraisals a where a.status = 'PENDING_SIGNOFF'
        and not exists (select 1 from public.appraisal_agreements g where g.appraisal_id = a.id and g.status = 'OUT_FOR_SIGNATURE')) x
  union all
  select 'D9', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' agreement(s) still OUT_FOR_SIGNATURE whose appraisal is not in PENDING_SIGNOFF (HR to review in Adobe Sign)'
  from (select count(*) as n from public.appraisal_agreements g join public.appraisals a on a.id = g.appraisal_id
        where g.status = 'OUT_FOR_SIGNATURE' and a.status <> 'PENDING_SIGNOFF') x
  union all
  select 'D10', 'data',
    case when n = 0 then 'FAIL' else 'PASS' end,
    n || ' active admin account(s) (0081 refuses to remove the last one; at least one is required)'
  from (select coalesce((xpath('/row/n/text()', query_to_xml(
          case when (select present from has_roles)
            then $q$select count(*) as n from public.app_users where is_active
                    and ('admin' = any(roles) or (coalesce(cardinality(roles), 0) = 0 and role::text = 'admin'))$q$
            else $q$select count(*) as n from public.app_users where is_active and role::text = 'admin'$q$ end,
          false, true, '')))[1]::text::bigint, 0) as n) x
  union all
  select 'D11', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' active user(s) with empty roles but legacy role hr/admin (server access granted, but sign-in token and navigation omit the role)'
  from (select case when (select present from has_roles) then coalesce((xpath('/row/n/text()', query_to_xml(
          $q$select count(*) as n from public.app_users where is_active and coalesce(cardinality(roles), 0) = 0
             and role::text in ('hr', 'admin')$q$, false, true, '')))[1]::text::bigint, 0) else 0 end as n) x
  union all
  select 'D12', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' app_users email(s) duplicated when compared case-insensitively (sign-in matches case-insensitively)'
  from (select count(*) as n from (select lower(email) from public.app_users group by 1 having count(*) > 1) d) x
  union all
  select 'D13', 'data',
    case when unmatched > 0 or non_guid > 0 then 'WARN' else 'PASS' end,
    unmatched || ' app_users with an employee_id that matches no employees row; '
      || non_guid || ' with a non-GUID employee_id (for example UAT personas from 0068)'
  from (select
          count(*) filter (where u.employee_id is not null
                           and not exists (select 1 from public.employees e where e.employee_id = u.employee_id)) as unmatched,
          count(*) filter (where u.employee_id is not null
                           and u.employee_id !~* '^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$') as non_guid
        from public.app_users u) x
  union all
  select 'D14', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' current FINAL score snapshot(s) on appraisals no longer at or after sign-off (left by a sign-off withdrawn before 0083; '
      || 'shown as provisional, superseded on the next sign-off attempt or backwards status change, never deleted)'
  from (select case when to_regclass('public.appraisal_score_snapshots') is null then 0
               when (select present from has_superseded) then coalesce((xpath('/row/n/text()', query_to_xml(
          $q$select count(*) as n from public.appraisal_score_snapshots s join public.appraisals a on a.id = s.appraisal_id
             where s.score_type = 'FINAL' and s.superseded_at is null
               and a.status not in ('PENDING_SIGNOFF', 'HOD_REVIEW', 'HR_REVIEW', 'COMPLETE')$q$,
          false, true, '')))[1]::text::bigint, 0)
               else coalesce((xpath('/row/n/text()', query_to_xml(
          $q$select count(*) as n from public.appraisal_score_snapshots s join public.appraisals a on a.id = s.appraisal_id
             where s.score_type = 'FINAL' and a.status not in ('PENDING_SIGNOFF', 'HOD_REVIEW', 'HR_REVIEW', 'COMPLETE')$q$,
          false, true, '')))[1]::text::bigint, 0) end as n) x
  union all
  select 'D15', 'data', 'PASS',
    'Row counts of legacy, hidden-feature and retirement-candidate tables (retire none without the plan in docs/database-deployment.md): ' || string_agg(t || '=' ||
      case when to_regclass('public.' || t) is not null then coalesce((xpath('/row/n/text()', query_to_xml(
        format('select count(*) as n from public.%I', t), false, true, '')))[1]::text, '?') else 'absent' end, ', ' order by t)
  from unnest(array['user_signatures', 'workplan_change_requests', 'workplan_item_change_proposals', 'development_profiles',
                    'development_skills', 'career_aspirations', 'appraisal_section_scores', 'appraisal_recommendations',
                    'appraisal_signoffs', 'rating_bands', 'reporting_lines', 'appraisal_delegations']) t
  union all
  select 'D16', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' appraisal(s) in HR_REVIEW without both workplan approvals and without an approved workplan (HR cannot finalise them after 0082: APPROVALS_MISSING)'
  from (select count(*) as n from public.appraisals a
        where a.status::text = 'HR_REVIEW'
          and (select count(distinct upper(p.role::text)) from public.appraisal_approvals p
               where p.appraisal_id = a.id and upper(p.role::text) in ('EMPLOYEE', 'MANAGER')) < 2
          and not exists (select 1 from public.workplans w where w.appraisal_id = a.id and lower(w.status::text) = 'approved')) x
  union all
  select 'D17', 'data',
    case when not exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'appraisals' and column_name = 'management_track')
           then 'WARN'
         when coalesce((xpath('/row/n/text()', query_to_xml(
                $q$select count(*) as n from public.appraisals
                   where management_track is null and status::text not in ('DRAFT', 'PENDING_APPROVAL', 'CANCELLED')$q$,
                false, true, '')))[1]::text::bigint, 0) > 0
           then 'WARN'
         else 'PASS' end,
    case when exists (select 1 from information_schema.columns
                      where table_schema = 'public' and table_name = 'appraisals' and column_name = 'management_track')
      then coalesce((xpath('/row/n/text()', query_to_xml(
             $q$select count(*) as n from public.appraisals
                where management_track is null and status::text not in ('DRAFT', 'PENDING_APPROVAL', 'CANCELLED')$q$,
             false, true, '')))[1]::text, '0')
           || ' appraisal(s) past planning without a frozen management track (HR review; resolved live from HRMIS until a reviewed backfill)'
      else 'appraisals.management_track absent (0082 not applied): every management track is resolved live from HRMIS' end
  union all
  select 'D18', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' objective(s) on open appraisals with a stored result outside 0-100% or a negative raw KPI value '
      || '(the scoring engine treats these as invalid, so the appraisal cannot be scored until they are corrected)'
  from (select count(*) as n from public.workplan_items i
        join public.workplans w on w.id = i.workplan_id
        join public.appraisals a on a.id = w.appraisal_id
        where a.status::text not in ('COMPLETE', 'CANCELLED')
          and (i.actual_result < 0 or i.actual_result > 100 or i.mgr_result < 0 or i.mgr_result > 100
               or i.metric_actual_raw < 0 or i.mgr_actual_raw < 0)) x
  union all
  select 'D19', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' appraisal(s) past planning whose objective weights do not total 100% '
      || '(scored as a weighted average and flagged; HR to confirm the rule, docs/scoring-specification.md)'
  from (select count(*) as n from (
          select w.appraisal_id from public.workplans w
          join public.appraisals a on a.id = w.appraisal_id
          join public.workplan_items i on i.workplan_id = w.id
          where a.status::text not in ('DRAFT', 'PENDING_APPROVAL', 'CANCELLED')
          group by w.appraisal_id
          having abs(coalesce(sum(i.weight), 0) - 100) > 0.01) d) x
  union all
  select 'D20', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    n || ' appraisal(s) in supervisor review or sign-off with no technical competency, core or productivity rating rows '
      || '(no overall score can be calculated, so sign-off is refused; HR decision required, docs/scoring-specification.md)'
  from (select count(*) as n from public.appraisals a
        where a.status::text in ('MANAGER_REVIEW', 'PENDING_SIGNOFF', 'HOD_REVIEW', 'HR_REVIEW')
          and (not exists (select 1 from public.appraisal_technical_competencies t where t.appraisal_id = a.id)
               or not exists (select 1 from public.appraisal_factor_ratings r
                              join public.evaluation_factors f on f.id = r.factor_id
                              join public.evaluation_categories c on c.id = f.category_id
                              where r.appraisal_id = a.id and c.category_type = 'core')
               or not exists (select 1 from public.appraisal_factor_ratings r
                              join public.evaluation_factors f on f.id = r.factor_id
                              join public.evaluation_categories c on c.id = f.category_id
                              where r.appraisal_id = a.id and c.category_type = 'productivity'))) x
  union all
  select 'D21', 'data',
    case when not (select present from has_0083) then 'PASS' when n > 0 then 'WARN' else 'PASS' end,
    case when not (select present from has_0083)
      then 'appraisal_agreements.score_snapshot_id absent (0083 not applied): agreements are not yet linked to score snapshots'
      else n || ' open or signed agreement(s) on unfinished appraisals with no score snapshot link. '
             || 'Release-candidate finalisation refuses a missing link with SCORE_SNAPSHOT_MISMATCH. '
             || 'Do not invent a snapshot link' end
  from (select case when (select present from has_0083) then coalesce((xpath('/row/n/text()', query_to_xml(
          $q$select count(*) as n from public.appraisal_agreements g join public.appraisals a on a.id = g.appraisal_id
             where g.score_snapshot_id is null and g.status in ('OUT_FOR_SIGNATURE', 'SIGNED')
               and a.status not in ('COMPLETE', 'CANCELLED')$q$,
          false, true, '')))[1]::text::bigint, 0) else 0 end as n) x
  union all
  select 'D22', 'data',
    case when not (select present from has_0084) then 'PASS' when n > 0 then 'WARN' else 'PASS' end,
    case when not (select present from has_0084)
      then 'appraisal_corrections absent (0084 not applied): no HR corrections recorded'
      else n || ' open HR correction(s), ' || r || ' of them returned to the supervisor '
             || '(each appraisal stays out of Complete until HR resolves it; see docs/hr-correction-workflow.md)' end
  from (select
          case when (select present from has_0084) then coalesce((xpath('/row/n/text()', query_to_xml(
            $q$select count(*) as n from public.appraisal_corrections where status = 'OPEN'$q$,
            false, true, '')))[1]::text::bigint, 0) else 0 end as n,
          case when (select present from has_0084) then coalesce((xpath('/row/n/text()', query_to_xml(
            $q$select count(*) as n from public.appraisal_corrections where status = 'OPEN' and returned_to_status is not null$q$,
            false, true, '')))[1]::text::bigint, 0) else 0 end as r) x
  union all
  select 'D23', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    case when n > 0
      then n || ' fiscal year(s) with more than one appraisal cycle: 0085 does not create the one-cycle-per-year index '
           || 'until HR decides which cycle is authoritative (reports never combine cycles)'
      else 'At most one appraisal cycle per fiscal year' end
  from (select count(*) as n from (select fiscal_year from public.appraisal_cycles
                                   group by fiscal_year, cycle_type having count(*) > 1) d) x
  union all
  select 'D24', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    case when n > 0
      then n || ' employee synchronisation run(s) still marked running after 30 minutes (interrupted; '
           || case when (select present from has_0085) then 'the next run marks them interrupted' else 'apply 0085, then the next run marks them interrupted' end
           || '; employees were not deactivated by an unfinished run)'
      else 'No employee synchronisation run left running' end
  from (select count(*) as n from public.employee_sync_log
        where status = 'running' and triggered_at < now() - interval '30 minutes') x
  union all
  select 'D25', 'data',
    case when n > 0 then 'WARN' else 'PASS' end,
    case when n > 0
      then n || ' agreement(s) still store a long-lived signed PDF link (F-18). The application no longer reads or '
           || 'returns it; links issued before this release stay valid until they expire (docs/batch7-operations.md)'
      else 'No stored signed PDF links' end
  from (select count(*) as n from public.appraisal_agreements where signed_pdf_url is not null) x
)
select check_id, area, result, detail
from checks
order by case area when 'migrations' then 1 when 'schema' then 2 when 'security' then 3 else 4 end,
         substring(check_id from '^[A-Z]([0-9]+)')::int, check_id;

rollback;
