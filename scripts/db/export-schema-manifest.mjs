/**
 * Replays the release-candidate migrations on the local PGlite engine and writes a schema manifest.
 * Never connects to a real database. Contains no employee or appraisal rows.
 *
 * Usage: node scripts/db/export-schema-manifest.mjs --json docs/batch8b-expected-schema.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { introspect, replayMigrations } from "./replay-migrations.mjs";

const jsonFlag = process.argv.indexOf("--json");
const target = resolve(jsonFlag > 0 ? process.argv[jsonFlag + 1] : "docs/batch8b-expected-schema.json");

const { db, results } = await replayMigrations({ stopOnError: true });
const failed = results.filter((row) => row.status !== "applied");
if (failed.length) {
  console.error("Replay did not complete:", failed);
  process.exit(1);
}

const q = async (sql) => (await db.query(sql)).rows;
const schema = await introspect(db);
schema.functionDefinitions = await q(`
  select p.proname as name,
         pg_get_function_identity_arguments(p.oid) as args,
         pg_get_functiondef(p.oid) as definition
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  order by 1, 2`);
schema.functionGrants = await q(`
  select p.proname as name,
         pg_get_function_identity_arguments(p.oid) as args,
         r.rolname as grantee,
         has_function_privilege(r.rolname, p.oid, 'EXECUTE') as can_execute
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join pg_roles r
  where n.nspname = 'public'
    and r.rolname in ('anon', 'authenticated', 'service_role')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  order by 1, 2, 3`);
schema.triggerDefinitions = await q(`
  select c.relname as table_name, t.tgname as name, pg_get_triggerdef(t.oid) as definition
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and not t.tgisinternal
  order by 1, 2`);

const manifest = {
  releaseCandidate: "6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f",
  engine: "PGlite local replay with scripts/db/supabase-shim.sql",
  replayedFiles: results.length,
  schema,
};

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(manifest, null, 2));
console.log(`manifest ${target}`);
console.log(`tables ${schema.tables.length} columns ${schema.columns.length} functions ${schema.functions.length} policies ${schema.policies.length} indexes ${schema.indexes.length}`);
await db.close();
