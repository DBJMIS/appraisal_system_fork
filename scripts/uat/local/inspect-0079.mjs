import { withDb } from "./db.mjs";

const report = await withDb(undefined, async (client) => {
  const index = (await client.query(`
    select indexname, indexdef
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
  `)).rows;
  const duplicates = (await client.query(`
    select count(*)::int as n
    from (
      select appraisal_id
      from public.appraisal_agreements
      where status = 'OUT_FOR_SIGNATURE'
      group by appraisal_id
      having count(*) > 1
    ) duplicates
  `)).rows[0].n;
  const agreements = (await client.query(`select count(*)::int as n from public.appraisal_agreements`)).rows[0].n;
  const columns = (await client.query(`
    select column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'appraisal_agreements'
      and column_name in ('appraisal_id', 'status', 'signer_chain', 'score_snapshot_id')
    order by column_name
  `)).rows.map((row) => row.column_name);
  return { index, duplicates, agreements, columns };
});

console.log(JSON.stringify(report, null, 2));
