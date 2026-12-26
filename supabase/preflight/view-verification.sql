-- ============================================================================================
-- DBJ Ascend: read-only view verification
--
-- Returns view definitions and grants only. It does not read view rows.
-- Run only after approval of this inspection. Ends with ROLLBACK.
-- ============================================================================================

begin transaction isolation level repeatable read read only;

select
  c.relname as view_name,
  c.reloptions,
  pg_get_viewdef(c.oid, true) as definition
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'v'
  and c.relname in (
    'appraisal_summary',
    'feedback_response_anonymous_aggregate',
    'user_roles',
    'workplan_approval_queue'
  )
order by c.relname;

select
  table_name,
  grantee,
  string_agg(privilege_type, ',' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'appraisal_summary',
    'feedback_response_anonymous_aggregate',
    'user_roles',
    'workplan_approval_queue'
  )
  and grantee in ('anon', 'authenticated', 'service_role')
group by table_name, grantee
order by table_name, grantee;

rollback;
