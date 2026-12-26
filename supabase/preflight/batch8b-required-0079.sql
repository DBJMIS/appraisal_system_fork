-- ============================================================================================
-- DBJ Ascend Batch 8B: required forward change (FOR APPROVAL ONLY)
--
-- This file is the migration 0079 operation. Do not run it against production until MIS
-- approves the change, a restorable backup is confirmed, and the pre-change queries below
-- have passed.
--
-- It creates one partial unique index. It does not change rows, grants, policies, or
-- supabase_migrations.schema_migrations.
--
-- Locking: CREATE UNIQUE INDEX, without CONCURRENTLY, blocks writes to
-- appraisal_agreements until the index is built. Confirm the agreement count immediately
-- before the change. Production previously had zero agreements.
-- ============================================================================================

-- Pre-change validation. Run these first, in a read-only transaction, and stop if any check fails.
--
-- begin transaction read only;
--
-- -- Required columns. Expect four rows: appraisal_id, score_snapshot_id, signer_chain, status.
-- select column_name
-- from information_schema.columns
-- where table_schema = 'public'
--   and table_name = 'appraisal_agreements'
--   and column_name in ('appraisal_id', 'status', 'signer_chain', 'score_snapshot_id')
-- order by column_name;
--
-- -- Duplicate open agreements. Expect 0.
-- select count(*) as duplicate_open_appraisals
-- from (
--   select appraisal_id
--   from public.appraisal_agreements
--   where status = 'OUT_FOR_SIGNATURE'
--   group by appraisal_id
--   having count(*) > 1
-- ) duplicates;
--
-- -- Named index and any equivalent unique index. Expect no rows.
-- -- If a row is returned, do not create a second index. Compare the definition and stop.
-- select indexname, indexdef
-- from pg_indexes
-- where schemaname = 'public'
--   and tablename = 'appraisal_agreements'
--   and (
--     indexname = 'appraisal_agreements_one_open_per_appraisal'
--     or (
--       indexdef ilike '%unique%'
--       and indexdef ilike '%appraisal_id%'
--       and indexdef ilike '%OUT_FOR_SIGNATURE%'
--     )
--   );
--
-- rollback;

begin;

do $$
declare
  missing_columns text;
  duplicate_appraisals integer;
  existing_index text;
begin
  select string_agg(required.column_name, ', ' order by required.column_name)
    into missing_columns
  from (values
    ('appraisal_id'),
    ('status'),
    ('signer_chain'),
    ('score_snapshot_id')
  ) as required(column_name)
  where not exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'appraisal_agreements'
      and c.column_name = required.column_name
  );

  if missing_columns is not null then
    raise exception '0079: required column(s) missing on appraisal_agreements: %', missing_columns;
  end if;

  select count(*) into duplicate_appraisals
  from (
    select appraisal_id
    from public.appraisal_agreements
    where status = 'OUT_FOR_SIGNATURE'
    group by appraisal_id
    having count(*) > 1
  ) duplicates;

  if duplicate_appraisals > 0 then
    raise exception '0079: % appraisal(s) have more than one OUT_FOR_SIGNATURE agreement; resolve them before applying this migration', duplicate_appraisals;
  end if;

  select indexname into existing_index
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
  limit 1;

  if existing_index is not null then
    raise exception '0079: unique open-agreement index already present as %; do not create a second index', existing_index;
  end if;
end
$$;

create unique index appraisal_agreements_one_open_per_appraisal
  on public.appraisal_agreements (appraisal_id)
  where status = 'OUT_FOR_SIGNATURE';

comment on index public.appraisal_agreements_one_open_per_appraisal is
  'At most one agreement per appraisal can be OUT_FOR_SIGNATURE (Batch 2, agreement integrity).';

commit;

-- Post-change validation. Expect one row, and a definition that is unique on appraisal_id
-- where status = 'OUT_FOR_SIGNATURE'.
--
-- select indexname, indexdef
-- from pg_indexes
-- where schemaname = 'public'
--   and indexname = 'appraisal_agreements_one_open_per_appraisal';

-- Recovery, only if this approved change created the index:
-- drop index if exists public.appraisal_agreements_one_open_per_appraisal;
