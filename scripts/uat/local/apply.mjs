import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../guard.mjs";
import { listMigrations } from "../../db/replay-migrations.mjs";
import { withDb } from "./db.mjs";

const SHIM = resolve(ROOT, "scripts/db/supabase-shim.sql");
const SEED = resolve(ROOT, "supabase/scripts/uat_seed.sql");

export async function applySchemaAndSeed() {
  await withDb(undefined, async (client) => {
    await client.query(readFileSync(SHIM, "utf8"));
    await client.query("grant anon, authenticated, service_role to authenticator");
    for (const migration of listMigrations()) {
      try {
        await client.query("begin");
        await client.query(migration.sql);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw new Error(`${migration.file} failed: ${error instanceof Error ? error.message : error}`);
      }
    }
    await client.query(`
      grant usage on schema public to anon, authenticated, service_role;
      grant all on all tables in schema public to service_role;
      grant all on all sequences in schema public to service_role;
      grant all on all functions in schema public to service_role;
      notify pgrst, 'reload schema';
    `);
    await client.query(readFileSync(SEED, "utf8"));
  });
}

export async function validateLocalDatabase() {
  return withDb(undefined, async (client) => {
    const counts = (await client.query(`
      select
        (select count(*)::int from information_schema.tables where table_schema='public' and table_type='BASE TABLE') as tables,
        (select count(*)::int from pg_policies where schemaname in ('public','storage')) as policies,
        (select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') as functions,
        (select count(*)::int from employees where employee_id like 'SYN-%') as employees,
        (select count(*)::int from app_users where email like 'uat.%@uat.invalid') as users,
        (select count(*)::int from app_users where email like 'uat.%@uat.invalid' and is_active) as active_users,
        (select count(*)::int from appraisal_cycles where name like 'SYNTHETIC UAT-%' and status = 'open') as cycles,
        (select count(*)::int from appraisals a join employees e on e.employee_id = a.employee_id where e.employee_id like 'SYN-%') as appraisals,
        (select count(*)::int from app_users where email not like 'uat.%@uat.invalid' and is_active) as leftover_active_users,
        (select count(*)::int from pg_indexes where indexname = 'appraisal_agreements_one_open_per_appraisal') as index_0079,
        (select to_regclass('public.notification_outbox_state') is not null) as outbox,
        (select count(*)::int from storage.buckets where id in ('appraisal-pdfs','workplan-evidence') and public = false) as private_buckets
    `)).rows[0];
    const roles = (await client.query(`
      select email, role, roles, employee_id, is_active
      from app_users
      where email like 'uat.%@uat.invalid'
      order by email
    `)).rows;
    return { counts, roles };
  });
}
