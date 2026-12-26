/**
 * Validates the synthetic UAT seed against a local PGlite replay.
 * Never connects to production.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { replayMigrations } from "../db/replay-migrations.mjs";

const seed = readFileSync(resolve("supabase/scripts/uat_seed.sql"), "utf8");
const { db, results } = await replayMigrations({ stopOnError: true });
const failed = results.filter((row) => row.status !== "applied");
if (failed.length) {
  console.error(failed);
  process.exit(1);
}

await db.exec(seed);
const counts = (await db.query(`
  select
    (select count(*) from employees where employee_id like 'SYN-%') as employees,
    (select count(*) from app_users where email like 'uat.%@uat.invalid') as users,
    (select count(*) from app_users where email like 'uat.%@uat.invalid' and is_active) as active_users,
    (select count(*) from appraisal_cycles where name like 'SYNTHETIC UAT-%' and status = 'open') as cycles,
    (select count(*) from appraisals a join employees e on e.employee_id = a.employee_id where e.employee_id like 'SYN-%') as appraisals,
    (select status from appraisals where employee_id = 'SYN-EMP-01') as draft_status,
    (select w.status from workplans w join appraisals a on a.id = w.appraisal_id where a.employee_id = 'SYN-EMP-04') as pending_workplan,
    (select status from appraisals where employee_id = 'SYN-EMP-HIST') as historical_status,
    (select count(*) from appraisal_score_snapshots s join appraisals a on a.id = s.appraisal_id where a.employee_id = 'SYN-EMP-HIST') as historical_scores,
    (select is_active from employees where employee_id = 'SYN-EMP-INACT') as inactive_flag,
    (select is_active from app_users where email = 'uat.inactive@uat.invalid') as inactive_user,
    (select manager_employee_id from appraisals where employee_id = 'SYN-EMP-NOSUP') as nosup_manager,
    (select count(*) from appraisal_technical_competencies t join appraisals a on a.id = t.appraisal_id where a.employee_id = 'SYN-EMP-NOTECH') as missing_technical,
    (select count(*) from app_users where email not like 'uat.%@uat.invalid' and is_active) as leftover_active_users
`)).rows[0];

const index = (await db.query(`
  select indexname from pg_indexes
  where schemaname = 'public' and indexname = 'appraisal_agreements_one_open_per_appraisal'
`)).rows;

console.log(JSON.stringify({ counts, index: index[0]?.indexname ?? null }, null, 2));
await db.close();

if (Number(counts.employees) < 19 || Number(counts.users) < 13 || Number(counts.cycles) !== 3) process.exit(1);
if (counts.draft_status !== "DRAFT" || counts.historical_status !== "COMPLETE") process.exit(1);
if (counts.pending_workplan !== "submitted") process.exit(1);
if (Number(counts.historical_scores) !== 1 || counts.inactive_flag !== false || counts.inactive_user !== false) process.exit(1);
if (counts.nosup_manager !== null || Number(counts.missing_technical) !== 0 || Number(counts.leftover_active_users) !== 0) process.exit(1);
if (!index.length) process.exit(1);
