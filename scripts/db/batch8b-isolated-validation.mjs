/**
 * Isolated Batch 8B validation against a local PGlite replay.
 * Never connects to production. Uses synthetic rows only.
 *
 * Usage: node scripts/db/batch8b-isolated-validation.mjs [--json <out.json>]
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { replayMigrations } from "./replay-migrations.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGE_SQL = readFileSync(resolve(ROOT, "supabase/preflight/batch8b-required-0079.sql"), "utf8");
const APPLY_SQL = PACKAGE_SQL.slice(PACKAGE_SQL.indexOf("begin;"));

function fail(message) {
  throw new Error(message);
}

async function q(db, sql, params) {
  return (await db.query(sql, params)).rows;
}

async function expectError(db, sql, params, pattern) {
  try {
    await db.query(sql, params);
  } catch (err) {
    const text = `${err?.message ?? err}`;
    if (!pattern.test(text)) fail(`Expected ${pattern} but got: ${text}`);
    return text;
  }
  fail(`Expected error matching ${pattern}`);
}

async function simulateAcceptedProductionDifferences(db) {
  await db.exec(`
    drop index if exists public.appraisal_agreements_one_open_per_appraisal;
    alter table public.employees drop column if exists department_head_system_user_id;
    alter table public.app_users alter column roles set default '{}'::text[];
    alter table public.app_users drop constraint if exists app_users_roles_valid;
    alter table public.app_users
      add constraint app_users_roles_valid check (roles <@ array['hr'::text, 'admin'::text]);
  `);
}

async function seedSynthetic(db) {
  await db.exec(`
    insert into employees (employee_id, full_name, email, is_active)
      values
        ('B8B-EMP', 'Synthetic Employee', 'b8b-emp@example.test', true),
        ('B8B-MGR', 'Synthetic Supervisor', 'b8b-mgr@example.test', true),
        ('B8B-INACTIVE', 'Synthetic Inactive', 'b8b-inactive@example.test', false);
    insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
      values ('Batch 8B cycle', 'annual', '2041', '2041-04-01', '2042-03-31', 'open');
    insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, management_track, status)
      select id, 'B8B-EMP', 'B8B-MGR', 'annual', false, 'IN_PROGRESS'
      from appraisal_cycles where name = 'Batch 8B cycle';
    insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, status)
      select id, 'B8B-INACTIVE', null, 'annual', 'DRAFT'
      from appraisal_cycles where name = 'Batch 8B cycle';
    insert into workplans (appraisal_id)
      select id from appraisals where employee_id = 'B8B-EMP';
    insert into appraisal_score_snapshots (
      appraisal_id, score_type, revision, is_management_track, total_points, components, inputs, engine_version
    )
      select id, 'MIDYEAR', 1, false, 70, '[]'::jsonb, '{}'::jsonb, 'batch8b'
      from appraisals where employee_id = 'B8B-EMP';
  `);
}

async function applyPackage(db) {
  await db.exec(APPLY_SQL);
}

function packageBodyWithoutTransaction() {
  return APPLY_SQL.replace(/^\s*begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
}

async function main() {
  const jsonPath = process.argv.includes("--json")
    ? process.argv[process.argv.indexOf("--json") + 1]
    : null;
  const evidence = {
    engine: "PGlite local replay",
    productionAccess: false,
    staging: false,
    checks: [],
  };
  const record = (id, result, detail) => evidence.checks.push({ id, result, detail });

  const { db, results } = await replayMigrations({ stopOnError: true });
  const failed = results.filter((r) => r.status !== "applied");
  if (failed.length) fail(`Replay failed: ${failed.map((r) => r.file).join(", ")}`);
  record("replay", "PASS", `${results.length} migration files applied locally`);

  const before = await q(db, `
    select
      (select count(*) from employees) as employees,
      (select count(*) from appraisals) as appraisals,
      (select count(*) from appraisal_agreements) as agreements
  `);
  record("replay-empty-counts", "PASS", JSON.stringify(before[0]));

  await simulateAcceptedProductionDifferences(db);
  const baseline = await q(db, `
    select
      (select count(*) from information_schema.columns
        where table_schema = 'public' and table_name = 'employees'
          and column_name = 'department_head_system_user_id') as department_head_column,
      (select column_default from information_schema.columns
        where table_schema = 'public' and table_name = 'app_users' and column_name = 'roles') as roles_default,
      (select pg_get_constraintdef(oid) from pg_constraint where conname = 'app_users_roles_valid') as roles_constraint,
      (select ordinal_position from information_schema.columns
        where table_schema = 'public' and table_name = 'development_profile_snapshots'
          and column_name = 'employee_id') as snapshot_employee_ordinal,
      (select count(*) from pg_indexes
        where schemaname = 'public' and indexname = 'appraisal_agreements_one_open_per_appraisal') as named_index
  `);
  if (Number(baseline[0].department_head_column) !== 0) fail("department head column still present");
  if (!String(baseline[0].roles_default).includes("'{}'")) fail(`roles default was ${baseline[0].roles_default}`);
  if (!String(baseline[0].roles_constraint).includes("hr")) fail("roles constraint missing");
  if (Number(baseline[0].named_index) !== 0) fail("0079 index still present before package");
  record("accepted-baseline", "PASS", JSON.stringify(baseline[0]));

  await q(db, `insert into app_users (id, aad_object_id, email, role) values (gen_random_uuid(), 'b8b-aad', 'b8b-roles@example.test', 'hr')`);
  const insertedRoles = await q(db, `select roles from app_users where email = 'b8b-roles@example.test'`);
  if (JSON.stringify(insertedRoles[0].roles) !== "[]" && String(insertedRoles[0].roles) !== "{}") {
    fail(`default roles insert produced ${JSON.stringify(insertedRoles[0].roles)}`);
  }
  await expectError(
    db,
    `update app_users set roles = array['super_admin']::text[] where email = 'b8b-roles@example.test'`,
    [],
    /app_users_roles_valid|check constraint/i
  );
  record("roles-default-and-constraint", "PASS", "Empty default accepted; invalid role rejected");

  await seedSynthetic(db);
  const seeded = await q(db, `
    select
      (select count(*) from employees where employee_id like 'B8B-%') as employees,
      (select status from appraisals where employee_id = 'B8B-EMP') as appraisal_status,
      (select count(*) from appraisal_score_snapshots where score_type = 'MIDYEAR') as midyear_snapshots,
      (select manager_employee_id from appraisals where employee_id = 'B8B-INACTIVE') as inactive_manager,
      (select count(*) from employees e
        where e.employee_id = 'B8B-EMP' and not exists (
          select 1 from information_schema.columns
          where table_name = 'employees' and column_name = 'department_head_system_user_id'
        )) as employee_read_without_unused_column
  `);
  if (Number(seeded[0].employees) !== 3 || seeded[0].appraisal_status !== "IN_PROGRESS") fail("synthetic seed failed");
  if (Number(seeded[0].midyear_snapshots) !== 1) fail("mid-year snapshot missing");
  record("synthetic-records", "PASS", JSON.stringify(seeded[0]));

  const columns = await q(db, `
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'appraisal_agreements'
      and column_name in ('appraisal_id', 'status', 'signer_chain', 'score_snapshot_id')
    order by column_name
  `);
  if (columns.length !== 4) fail(`required agreement columns: ${columns.length}`);
  record("required-columns", "PASS", columns.map((c) => c.column_name).join(","));

  const appraisalId = (await q(db, `select id from appraisals where employee_id = 'B8B-EMP'`))[0].id;
  await db.query(
    `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status)
     values ($1, 'b8b-dup-1', 'OUT_FOR_SIGNATURE'), ($1, 'b8b-dup-2', 'OUT_FOR_SIGNATURE')`,
    [appraisalId]
  );
  let duplicateRefused = false;
  try {
    await applyPackage(db);
  } catch (err) {
    duplicateRefused = /more than one OUT_FOR_SIGNATURE/i.test(String(err?.message ?? err));
    await db.exec("rollback").catch(() => {});
  }
  if (!duplicateRefused) fail("duplicate open agreements were not refused");
  const indexAfterDuplicate = await q(db, `
    select count(*) as n from pg_indexes
    where schemaname = 'public' and indexname = 'appraisal_agreements_one_open_per_appraisal'
  `);
  if (Number(indexAfterDuplicate[0].n) !== 0) fail("index was created despite duplicates");
  record("duplicate-refusal", "PASS", "Package refused duplicate open agreements and created no index");

  await db.query(`delete from appraisal_agreements where appraisal_id = $1`, [appraisalId]);
  await db.exec(`
    create unique index appraisal_agreements_equivalent_open
      on public.appraisal_agreements (appraisal_id)
      where status = 'OUT_FOR_SIGNATURE'
  `);
  let equivalentRefused = false;
  try {
    await applyPackage(db);
  } catch (err) {
    equivalentRefused = /already present/i.test(String(err?.message ?? err));
    await db.exec("rollback").catch(() => {});
  }
  if (!equivalentRefused) fail("equivalent index was not refused");
  await db.exec(`drop index if exists public.appraisal_agreements_equivalent_open`);
  record("equivalent-index-detection", "PASS", "Package refused an equivalent unique index under another name");

  await applyPackage(db);
  const created = await q(db, `
    select indexname, indexdef from pg_indexes
    where schemaname = 'public' and indexname = 'appraisal_agreements_one_open_per_appraisal'
  `);
  if (created.length !== 1) fail("index missing after apply");
  if (!/unique/i.test(created[0].indexdef) || !/OUT_FOR_SIGNATURE/.test(created[0].indexdef)) {
    fail(`unexpected index definition: ${created[0].indexdef}`);
  }
  record("index-apply", "PASS", created[0].indexdef);

  await db.query(
    `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status, signer_chain, score_snapshot_id)
     values ($1, 'b8b-open-1', 'OUT_FOR_SIGNATURE', '[]'::jsonb, null)`,
    [appraisalId]
  );
  await expectError(
    db,
    `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status)
     values ($1, 'b8b-open-2', 'OUT_FOR_SIGNATURE')`,
    [appraisalId],
    /appraisal_agreements_one_open_per_appraisal|duplicate key/i
  );
  await db.query(
    `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status)
     values ($1, 'b8b-signed-history', 'SIGNED')`,
    [appraisalId]
  );
  record("duplicate-open-prevention", "PASS", "Second OUT_FOR_SIGNATURE insert refused; a SIGNED historical row was allowed");

  await db.exec(`drop index if exists public.appraisal_agreements_one_open_per_appraisal`);
  const afterDrop = await q(db, `
    select count(*) as n from appraisal_agreements where appraisal_id = $1
  `, [appraisalId]);
  if (Number(afterDrop[0].n) !== 2) fail("recovery drop removed agreement rows");
  await applyPackage(db);
  record("recovery-drop", "PASS", "Dropping the index preserved agreement rows; package reapplied");

  const views = await q(db, `
    select c.relname as view_name, coalesce(array_to_string(c.reloptions, ','), '') as options
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and c.relname in ('appraisal_summary','feedback_response_anonymous_aggregate','user_roles','workplan_approval_queue')
    order by 1
  `);
  if (views.length !== 4 || views.some((v) => !String(v.options).includes("security_invoker=true"))) {
    fail(`local view options: ${JSON.stringify(views)}`);
  }
  record("local-views", "PASS", views.map((v) => `${v.view_name}:${v.options}`).join("; "));

  const fn = await q(db, `
    select p.prosecdef as security_definer,
           has_function_privilege('anon', p.oid, 'execute') as anon_execute,
           has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_360_anonymous_report'
  `);
  record("get-360-function", "RECORDED", JSON.stringify(fn[0] ?? null));

  await db.query(
    `insert into employees (employee_id, full_name, email) values ('B8B-SECRET', 'Confidential Synthetic', 'secret@example.test')`
  );

  const security = {};
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    try {
      const visible = await q(db, `select employee_id from employees where employee_id = 'B8B-SECRET'`);
      security[`${role}_employees_visible`] = visible.length;
    } catch (err) {
      security[`${role}_employees_visible`] = `error: ${err.message}`;
    }
    try {
      const appraisals = await q(db, `select id from appraisals`);
      security[`${role}_appraisals_visible`] = appraisals.length;
    } catch (err) {
      security[`${role}_appraisals_visible`] = `error: ${err.message}`;
    }
    try {
      await db.query(`insert into employees (employee_id, full_name) values ('B8B-ANON-WRITE', 'Should Fail')`);
      security[`${role}_employee_insert`] = "allowed";
    } catch (err) {
      security[`${role}_employee_insert`] = `denied: ${err.message}`;
    }
    try {
      const report = await q(db, `select * from get_360_anonymous_report(gen_random_uuid(), 'B8B-EMP')`);
      security[`${role}_360_report_rows`] = report.length;
    } catch (err) {
      security[`${role}_360_report_rows`] = `error: ${err.message}`;
    }
    await db.exec("reset role");
  }
  const stillHidden = await q(db, `select count(*) as n from employees where employee_id = 'B8B-ANON-WRITE'`);
  if (Number(stillHidden[0].n) !== 0 && security.anon_employee_insert === "allowed") {
    fail("anonymous insert wrote an employee row");
  }
  record("effective-access", "RECORDED", JSON.stringify(security));

  const policies = await q(db, `
    select tablename, policyname, cmd, roles::text as roles
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
    order by policyname
  `);
  record("storage-policies", "RECORDED", JSON.stringify(policies));

  await db.query(
    `insert into storage.objects (bucket_id, name) values ('workplan-evidence', 'b8b-synthetic-evidence.txt')`
  );
  const hrUser = (await q(db, `select id from app_users where email = 'b8b-roles@example.test'`))[0].id;
  await db.query(`update app_users set employee_id = 'B8B-MGR' where id = $1`, [hrUser]);

  const jwtAccess = {};
  await db.exec(`set role authenticated`);
  try {
    jwtAccess.authenticated_no_jwt_appraisals = (await q(db, `select id from appraisals`)).length;
  } catch (err) {
    jwtAccess.authenticated_no_jwt_appraisals = `error: ${err.message}`;
  }
  try {
    jwtAccess.authenticated_storage_select = (await q(db, `select name from storage.objects where bucket_id = 'workplan-evidence'`)).length;
  } catch (err) {
    jwtAccess.authenticated_storage_select = `error: ${err.message}`;
  }
  try {
    await db.query(`insert into storage.objects (bucket_id, name) values ('workplan-evidence', 'b8b-auth-upload.txt')`);
    jwtAccess.authenticated_storage_insert = "allowed";
  } catch (err) {
    jwtAccess.authenticated_storage_insert = `denied: ${err.message}`;
  }
  await db.exec(`reset role`);

  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [hrUser]);
  await db.query(`select set_config('request.jwt.claim.role', 'authenticated', false)`);
  await db.exec(`set role authenticated`);
  try {
    jwtAccess.authenticated_hr_jwt_appraisals = (await q(db, `select id from appraisals`)).length;
  } catch (err) {
    jwtAccess.authenticated_hr_jwt_appraisals = `error: ${err.message}`;
  }
  try {
    const updated = await q(db, `update appraisals set status = 'DRAFT' where employee_id = 'B8B-EMP' returning id`);
    jwtAccess.authenticated_hr_jwt_appraisal_update_rows = updated.length;
  } catch (err) {
    jwtAccess.authenticated_hr_jwt_appraisal_update_rows = `denied: ${err.message}`;
  }
  await db.exec(`reset role`);
  jwtAccess.status_after_jwt_update = (await q(db, `select status from appraisals where employee_id = 'B8B-EMP'`))[0].status;
  jwtAccess.auth_uid_probe = (await q(db, `select current_setting('request.jwt.claim.sub', true) as sub`))[0].sub;
  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  await db.query(`select set_config('request.jwt.claim.role', '', false)`);

  await db.exec(`set role anon`);
  try {
    jwtAccess.anon_storage_select = (await q(db, `select name from storage.objects`)).length;
  } catch (err) {
    jwtAccess.anon_storage_select = `error: ${err.message}`;
  }
  await db.exec(`reset role`);

  // Local shim does not grant storage.objects. Simulate the usual Supabase table grant, then retest the policy.
  await db.exec(`grant select, insert, delete on storage.objects to authenticated`);
  await db.exec(`set role authenticated`);
  try {
    jwtAccess.authenticated_storage_select_after_grant = (await q(db, `select name from storage.objects where bucket_id = 'workplan-evidence'`)).length;
  } catch (err) {
    jwtAccess.authenticated_storage_select_after_grant = `error: ${err.message}`;
  }
  try {
    await db.query(`insert into storage.objects (bucket_id, name) values ('workplan-evidence', 'b8b-auth-upload.txt')`);
    jwtAccess.authenticated_storage_insert_after_grant = "allowed";
  } catch (err) {
    jwtAccess.authenticated_storage_insert_after_grant = `denied: ${err.message}`;
  }
  await db.exec(`reset role`);
  record("legacy-jwt-and-storage", "RECORDED", JSON.stringify(jwtAccess));

  const grants = await q(db, `
    select grantee, count(*) as tables
    from information_schema.role_table_grants
    where table_schema = 'public' and privilege_type = 'SELECT' and grantee in ('anon','authenticated')
    group by grantee order by grantee
  `);
  record("select-grants", "RECORDED", JSON.stringify(grants));

  const backup = await q(db, `
    select employee_id, full_name, is_active from employees where employee_id like 'B8B-%' order by employee_id
  `);
  const backupAppraisals = await q(db, `
    select employee_id, status, manager_employee_id from appraisals
    where employee_id like 'B8B-%' order by employee_id
  `);
  const backupSnapshots = await q(db, `
    select a.employee_id, s.score_type, s.revision, s.total_points
    from appraisal_score_snapshots s join appraisals a on a.id = s.appraisal_id
    where a.employee_id like 'B8B-%'
  `);
  await db.exec(`
    delete from appraisal_score_snapshots
      where appraisal_id in (select id from appraisals where employee_id like 'B8B-%');
    delete from appraisal_agreements
      where appraisal_id in (select id from appraisals where employee_id like 'B8B-%');
    delete from workplans where appraisal_id in (select id from appraisals where employee_id like 'B8B-%');
    delete from appraisals where employee_id like 'B8B-%';
    delete from employees where employee_id like 'B8B-%';
  `);
  const emptied = await q(db, `select count(*) as n from employees where employee_id like 'B8B-%'`);
  if (Number(emptied[0].n) !== 0) fail("destructive local wipe failed");
  for (const row of backup) {
    await db.query(
      `insert into employees (employee_id, full_name, is_active) values ($1, $2, $3)`,
      [row.employee_id, row.full_name, row.is_active]
    );
  }
  const cycleId = (await q(db, `select id from appraisal_cycles where name = 'Batch 8B cycle'`))[0].id;
  for (const row of backupAppraisals) {
    await db.query(
      `insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, status)
       values ($1, $2, $3, 'annual', $4)`,
      [cycleId, row.employee_id, row.manager_employee_id, row.status]
    );
  }
  const restoredEmpId = (await q(db, `select id from appraisals where employee_id = 'B8B-EMP'`))[0].id;
  for (const row of backupSnapshots) {
    await db.query(
      `insert into appraisal_score_snapshots (
         appraisal_id, score_type, revision, is_management_track, total_points, components, inputs, engine_version
       ) values ($1, $2, $3, false, $4, '[]'::jsonb, '{}'::jsonb, 'batch8b')`,
      [restoredEmpId, row.score_type, row.revision, row.total_points]
    );
  }
  const restored = await q(db, `
    select
      (select count(*) from employees where employee_id like 'B8B-%') as employees,
      (select count(*) from appraisals where employee_id like 'B8B-%') as appraisals,
      (select count(*) from appraisal_score_snapshots s
        join appraisals a on a.id = s.appraisal_id where a.employee_id like 'B8B-%') as snapshots
  `);
  if (Number(restored[0].employees) !== backup.length) fail("employee restore count mismatch");
  if (Number(restored[0].appraisals) !== backupAppraisals.length) fail("appraisal restore count mismatch");
  if (Number(restored[0].snapshots) !== backupSnapshots.length) fail("snapshot restore count mismatch");
  record("local-logical-restore", "PASS", JSON.stringify({ backupEmployees: backup.length, restored: restored[0] }));

  const notificationTables = await q(db, `
    select table_name from information_schema.tables
    where table_schema = 'public'
      and table_name in (
        'appraisal_notification_deliveries', 'employee_sync_log', 'midyear_window_notices', 'app_notifications'
      )
    order by 1
  `);
  if (notificationTables.length !== 4) fail("notification or sync tables missing");
  record("notification-and-sync-structures", "PASS", notificationTables.map((t) => t.table_name).join(","));

  const failedChecks = evidence.checks.filter((c) => c.result === "FAIL");
  evidence.summary = {
    passed: evidence.checks.filter((c) => c.result === "PASS").length,
    recorded: evidence.checks.filter((c) => c.result === "RECORDED").length,
    failed: failedChecks.length,
  };

  if (jsonPath) {
    mkdirSync(dirname(resolve(jsonPath)), { recursive: true });
    writeFileSync(resolve(jsonPath), JSON.stringify(evidence, null, 2));
  }
  for (const check of evidence.checks) {
    console.log(`${check.result.padEnd(8)} ${check.id}  ${check.detail}`);
  }
  console.log(`\n${evidence.summary.passed} passed, ${evidence.summary.recorded} recorded, ${evidence.summary.failed} failed`);
  await db.close();
  if (failedChecks.length) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 2;
  });
}

export { packageBodyWithoutTransaction };
