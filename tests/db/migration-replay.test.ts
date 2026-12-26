import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createScratchDb, introspect, replayMigrations } from "@/scripts/db/replay-migrations.mjs";
import { extractUsage } from "@/scripts/db/extract-app-schema-usage.mjs";
import { FUNCTION_REGISTER, KNOWN_APP_SCHEMA_DRIFT } from "@/scripts/db/baseline-register.mjs";
import { APPRAISAL_STATUS } from "@/types/appraisal";

type Replay = Awaited<ReturnType<typeof replayMigrations>>;
type Schema = Awaited<ReturnType<typeof introspect>>;

const RESET_FILE = "0049_5_reset_appraisal_data.sql";
const PGLITE_BOOT_TIMEOUT_MS = 60_000;

/** The chain exactly as committed, applied to an empty database. */
let live: Replay;
let liveSchema: Schema;
let liveSchemaWithoutReset: Schema;

beforeAll(async () => {
  live = await replayMigrations();
  liveSchema = await introspect(live.db);
  const withoutReset = await replayMigrations({ exclude: [RESET_FILE] });
  liveSchemaWithoutReset = await introspect(withoutReset.db);
  await withoutReset.db.close();
}, 180_000);

afterAll(async () => {
  await live?.db.close();
});

function columnsOf(schema: Schema, table: string): Set<string> {
  return new Set(schema.columns.filter((c) => c.table_name === table).map((c) => c.column_name));
}

describe("fresh replay of the migration chain", () => {
  it("applies every file as committed, with no in-memory corrections", () => {
    const failed = live.results.filter((r) => r.status !== "applied").map((r) => `${r.file}: ${r.error?.message ?? r.status}`);
    expect(failed).toEqual([]);
  });

  it("exposes user_roles.role as text, as in the live project", () => {
    const role = liveSchema.columns.find((c) => c.table_name === "user_roles" && c.column_name === "role");
    expect(role?.data_type).toBe("text");
  });

  it("the reset migration contributes no schema objects", () => {
    expect(liveSchemaWithoutReset).toEqual(liveSchema);
  });
});

describe("core schema produced by the chain", () => {
  it("appraisals.status CHECK allows exactly the application statuses (CANCELLED included)", () => {
    const check = liveSchema.constraints.find((c) => c.table_name === "appraisals" && c.name === "appraisals_status_check");
    expect(check).toBeDefined();
    const allowed = [...String(check!.definition).matchAll(/'([A-Z_]+)'::text/g)].map((m) => m[1]).sort();
    expect(allowed).toEqual([...APPRAISAL_STATUS].sort());
  });

  it.each([
    ["app_users", ["id", "aad_object_id", "email", "role", "employee_id", "is_active"]],
    ["employees", ["employee_id", "email", "full_name", "division_id", "is_active"]],
    ["reporting_lines", ["employee_id", "manager_employee_id", "is_primary"]],
    ["appraisals", ["id", "cycle_id", "employee_id", "manager_employee_id", "status", "review_type", "is_active"]],
    [
      "appraisal_cycles",
      ["id", "status", "cycle_type", "fiscal_year", "midyear_review_enabled", "midyear_scoring_enabled", "midyear_window_start", "midyear_due_date"],
    ],
    ["check_ins", ["id", "appraisal_id", "check_in_type", "status", "review_mode", "is_management_track"]],
    [
      "check_in_responses",
      [
        "id", "check_in_id", "workplan_item_id", "employee_status", "progress_pct", "employee_comment", "mgr_status_override",
        "mgr_comment", "employee_actual_raw", "employee_completion_date", "employee_result", "mgr_actual_raw",
        "mgr_completion_date", "mgr_result", "weight_snapshot",
      ],
    ],
    [
      "check_in_competency_ratings",
      [
        "id", "check_in_id", "section", "factor_id", "technical_competency_id", "name_snapshot", "weight_snapshot",
        "employee_rating_code", "manager_rating_code", "employee_comment", "manager_comment", "created_at", "updated_at",
      ],
    ],
    ["workplans", ["id", "appraisal_id", "status", "locked_at"]],
    ["workplan_items", ["id", "workplan_id", "major_task", "key_output", "weight", "actual_result"]],
    ["appraisal_approvals", ["appraisal_id", "role"]],
    ["appraisal_signoffs", ["appraisal_id", "role", "stage", "signed_by"]],
    ["appraisal_agreements", ["appraisal_id", "adobe_agreement_id", "status", "signed_pdf_path"]],
    ["appraisal_delegations", ["appraisal_id"]],
    ["appraisal_audit", ["appraisal_id", "actor_id"]],
    ["uat_login_credentials", ["app_user_id", "password_hash"]],
    [
      "appraisal_score_snapshots",
      [
        "id", "appraisal_id", "score_type", "check_in_id", "is_management_track", "total_points", "overall_grade",
        "grade_label", "cc_actual", "cc_points", "prod_actual", "prod_points", "technical_actual", "technical_points",
        "leadership_actual", "leadership_points", "workplan_actual", "workplan_points", "components", "inputs",
        "engine_version", "calculated_at", "calculated_by", "revision", "superseded_at", "superseded_by",
      ],
    ],
    [
      "midyear_review_revisions",
      [
        "id", "check_in_id", "appraisal_id", "revision_number", "reopened_at", "reopened_by", "reopened_by_name", "reopen_reason",
        "previous_score_revision", "completed_at", "completed_by", "score_revision",
      ],
    ],
  ])("%s has its required columns", (table, required) => {
    const cols = columnsOf(liveSchema, table);
    expect(required.filter((c) => !cols.has(c))).toEqual([]);
  });

  it.each([
    ["appraisals", /UNIQUE INDEX idx_appraisals_one_per_employee_per_cycle .*\(employee_id, cycle_id\) WHERE \(status <> 'CANCELLED'::text\)/],
    ["appraisal_approvals", /UNIQUE INDEX .*\(appraisal_id, role\)/],
    ["appraisal_agreements", /UNIQUE INDEX .*\(adobe_agreement_id\)/],
    ["appraisal_delegations", /UNIQUE INDEX appraisal_delegations_one_active .*\(appraisal_id\) WHERE \(revoked_at IS NULL\)/],
    ["workplans", /UNIQUE INDEX .*\(appraisal_id\)/],
    ["appraisal_factor_ratings", /UNIQUE INDEX .*\(appraisal_id, factor_id\)/],
    ["employees", /UNIQUE INDEX .*\(employee_id\)/],
    ["app_users", /UNIQUE INDEX .*\(aad_object_id\)/],
    ["appraisal_score_snapshots", /UNIQUE INDEX appraisal_score_snapshots_revision_key .*\(appraisal_id, score_type, revision\)/],
    ["appraisal_score_snapshots", /UNIQUE INDEX idx_appraisal_score_snapshots_one_current .*\(appraisal_id, score_type\) WHERE \(superseded_at IS NULL\)/],
    ["midyear_review_revisions", /UNIQUE INDEX midyear_review_revisions_check_in_number_key .*\(check_in_id, revision_number\)/],
    ["midyear_review_revisions", /UNIQUE INDEX idx_midyear_review_revisions_one_open .*\(check_in_id\) WHERE \(completed_at IS NULL\)/],
    ["check_ins", /UNIQUE INDEX idx_check_ins_one_formal_midyear_per_appraisal .*\(appraisal_id\) WHERE/],
    ["check_in_competency_ratings", /UNIQUE INDEX check_in_competency_ratings_factor_key .*\(check_in_id, factor_id\)/],
    ["check_in_competency_ratings", /UNIQUE INDEX check_in_competency_ratings_technical_key .*\(check_in_id, technical_competency_id\)/],
  ])("%s has unique index %s", (table, pattern) => {
    const defs = liveSchema.indexes.filter((i) => i.table_name === table).map((i) => String(i.definition));
    expect(defs.some((d) => pattern.test(d))).toBe(true);
  });

  it("every public function is classified in the function register", () => {
    const names = [...new Set(liveSchema.functions.map((f) => String(f.name)))].sort();
    expect(names).toEqual(Object.keys(FUNCTION_REGISTER).sort());
  });
});

describe("application schema usage against the replayed chain", () => {
  const usage = extractUsage();

  it("every table the application queries exists", () => {
    const relations = new Set([...liveSchema.tables.map((t) => t.table_name), ...liveSchema.views.map((v) => v.view_name)]);
    expect(Object.keys(usage.tables).filter((t) => !relations.has(t))).toEqual([]);
  });

  it("every column the application references exists, apart from registered drift", () => {
    const missing: string[] = [];
    for (const [table, info] of Object.entries(usage.tables)) {
      const cols = columnsOf(liveSchema, table);
      for (const col of Object.keys(info.columns)) if (!cols.has(col)) missing.push(`${table}.${col}`);
    }
    expect(missing.sort()).toEqual(Object.keys(KNOWN_APP_SCHEMA_DRIFT).sort());
  });

  it("every RPC the application calls exists", () => {
    const fns = new Set(liveSchema.functions.map((f) => String(f.name)));
    expect(Object.keys(usage.rpcs).filter((r) => !fns.has(r))).toEqual([]);
  });

  it("every storage bucket the application names exists", () => {
    const buckets = new Set(liveSchema.buckets.map((b) => String(b.id)));
    expect(Object.keys(usage.buckets).filter((b) => !buckets.has(b))).toEqual([]);
  });
});

describe("known defects characterised on synthetic rows", () => {
  let appraisalId: string;
  let workplanId: string;

  beforeAll(async () => {
    const db = live.db;
    await db.exec(`
      insert into employees (employee_id, full_name) values ('T-EMP', 'Test Employee'), ('T-MGR', 'Test Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Test cycle', 'annual', '2026', '2026-01-01', '2026-12-31', 'open');
    `);
    const appraisal = await db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'T-EMP', 'T-MGR', 'annual' from appraisal_cycles where name = 'Test cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
    const workplan = await db.query<{ id: string }>(`insert into workplans (appraisal_id) values ($1) returning id`, [appraisalId]);
    workplanId = workplan.rows[0].id;
    await db.query(`insert into workplan_items (workplan_id, major_task, weight) values ($1, 'Task', 100)`, [workplanId]);
  });

  it("submit_workplan_for_approval aborts because it writes a status the CHECK rejects", async () => {
    await expect(
      live.db.query(`select submit_workplan_for_approval($1, 'T-EMP')`, [workplanId])
    ).rejects.toThrow(/appraisals_status_check/);
  });

  it("appraisal_agreements rejects statuses outside its CHECK, such as the COMPLETED the old v2 webhook wrote", async () => {
    await live.db.query(`insert into appraisal_agreements (appraisal_id, adobe_agreement_id) values ($1, 'agr-test')`, [appraisalId]);
    await expect(
      live.db.query(`update appraisal_agreements set status = 'COMPLETED' where adobe_agreement_id = 'agr-test'`)
    ).rejects.toThrow(/check constraint/);
  });
});

describe("appraisal_score_snapshots on synthetic rows", () => {
  let appraisalId: string;
  const insertSnapshot = (scoreType: string, total = 80.6) =>
    live.db.query(
      `insert into appraisal_score_snapshots
         (appraisal_id, score_type, is_management_track, total_points, overall_grade, grade_label,
          cc_actual, cc_points, workplan_actual, workplan_points, components, inputs, engine_version)
       values ($1, $2, false, $3, 'C', 'Meets Expectations', 90, 9, 82, 57.4,
               '[{"key":"cc","points":9}]'::jsonb, '{"isManagementTrack":false}'::jsonb, 'summary-calc/v1')
       on conflict (appraisal_id, score_type, revision) do update set total_points = excluded.total_points`,
      [appraisalId, scoreType, total]
    );

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('S-EMP', 'Snapshot Employee'), ('S-MGR', 'Snapshot Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Snapshot cycle', 'annual', '2036', '2026-01-01', '2026-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'S-EMP', 'S-MGR', 'annual' from appraisal_cycles where name = 'Snapshot cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
  });

  it("accepts MIDYEAR and FINAL", async () => {
    await insertSnapshot("FINAL");
    await insertSnapshot("MIDYEAR", 72.4);
    const rows = await live.db.query<{ score_type: string }>(
      `select score_type from appraisal_score_snapshots where appraisal_id = $1 order by score_type`,
      [appraisalId]
    );
    expect(rows.rows.map((r) => r.score_type)).toEqual(["FINAL", "MIDYEAR"]);
  });

  it.each(["INTERIM", "final", ""])("rejects score_type %j", async (scoreType) => {
    await expect(insertSnapshot(scoreType)).rejects.toThrow(/appraisal_score_snapshots_score_type_check/);
  });

  it("allows only one current FINAL per appraisal; an existing FINAL cannot be overwritten (0083)", async () => {
    await expect(
      live.db.query(
        `insert into appraisal_score_snapshots (appraisal_id, score_type, is_management_track, total_points, components, inputs, engine_version)
         values ($1, 'FINAL', false, 1, '[]'::jsonb, '{}'::jsonb, 'summary-calc/v1')`,
        [appraisalId]
      )
    ).rejects.toThrow(/appraisal_score_snapshots_revision_key|idx_appraisal_score_snapshots_one_current/);

    await expect(insertSnapshot("FINAL", 81.6)).rejects.toThrow(/final_score_snapshot_immutable/);
    const finals = await live.db.query<{ total_points: string }>(
      `select total_points from appraisal_score_snapshots where appraisal_id = $1 and score_type = 'FINAL'`,
      [appraisalId]
    );
    expect(finals.rows.map((r) => Number(r.total_points))).toEqual([80.6]);
  });

  it("stores section values and JSON exactly", async () => {
    const row = await live.db.query<Record<string, unknown>>(
      `select cc_actual, cc_points, workplan_points, overall_grade, grade_label, is_management_track, components, inputs
       from appraisal_score_snapshots where appraisal_id = $1 and score_type = 'FINAL'`,
      [appraisalId]
    );
    expect(row.rows[0]).toMatchObject({
      overall_grade: "C",
      grade_label: "Meets Expectations",
      is_management_track: false,
      components: [{ key: "cc", points: 9 }],
      inputs: { isManagementTrack: false },
    });
    expect(Number(row.rows[0].workplan_points)).toBe(57.4);
  });

  it.each(["is_management_track", "total_points", "components", "inputs", "engine_version"])(
    "requires %s",
    async (column) => {
      const cols = ["appraisal_id", "score_type", "is_management_track", "total_points", "components", "inputs", "engine_version"];
      const values = ["$1", "'MIDYEAR'", "false", "1", "'[]'::jsonb", "'{}'::jsonb", "'v'"];
      const keep = cols.map((c, i) => [c, values[i]]).filter(([c]) => c !== column);
      await expect(
        live.db.query(
          `insert into appraisal_score_snapshots (${keep.map(([c]) => c).join(", ")}) values (${keep.map(([, v]) => v).join(", ")})`,
          [appraisalId]
        )
      ).rejects.toThrow(/null value/);
    }
  );

  it("rejects an unknown appraisal", async () => {
    await expect(
      live.db.query(
        `insert into appraisal_score_snapshots (appraisal_id, score_type, is_management_track, total_points, components, inputs, engine_version)
         values (gen_random_uuid(), 'FINAL', false, 1, '[]'::jsonb, '{}'::jsonb, 'v')`
      )
    ).rejects.toThrow(/foreign key/);
  });

  it("has row level security enabled", async () => {
    const rls = await live.db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where relname = 'appraisal_score_snapshots'`
    );
    expect(rls.rows[0].relrowsecurity).toBe(true);
  });
});

describe("Mid-Year cycle configuration on synthetic rows", () => {
  let cycleId: string;
  let appraisalId: string;
  const insertCheckIn = (type: string, mode: string | null, status = "OPEN") =>
    live.db.query<{ id: string; review_mode: string }>(
      mode === null
        ? `insert into check_ins (appraisal_id, title, check_in_type, status) values ($1, 't', $2, $3) returning id, review_mode`
        : `insert into check_ins (appraisal_id, title, check_in_type, status, review_mode, is_management_track)
           values ($1, 't', $2, $3, $4, case when $4 = 'INFORMAL' then null else false end) returning id, review_mode`,
      mode === null ? [appraisalId, type, status] : [appraisalId, type, status, mode]
    );

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('M-EMP', 'Mid-Year Employee'), ('M-MGR', 'Mid-Year Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Mid-Year cycle', 'annual', '2027', '2027-01-01', '2027-12-31', 'open');
    `);
    const cycle = await live.db.query<{ id: string }>(`select id from appraisal_cycles where name = 'Mid-Year cycle'`);
    cycleId = cycle.rows[0].id;
    const appraisal = await live.db.query<{ id: string }>(
      `insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type) values ($1, 'M-EMP', 'M-MGR', 'annual') returning id`,
      [cycleId]
    );
    appraisalId = appraisal.rows[0].id;
  });

  it("new cycles default to Mid-Year off", async () => {
    const row = await live.db.query<Record<string, unknown>>(
      `select midyear_review_enabled, midyear_scoring_enabled, midyear_window_start, midyear_due_date from appraisal_cycles where id = $1`,
      [cycleId]
    );
    expect(row.rows[0]).toEqual({
      midyear_review_enabled: false,
      midyear_scoring_enabled: false,
      midyear_window_start: null,
      midyear_due_date: null,
    });
  });

  it("rejects scoring while the review is off", async () => {
    await expect(
      live.db.query(`update appraisal_cycles set midyear_scoring_enabled = true where id = $1`, [cycleId])
    ).rejects.toThrow(/appraisal_cycles_midyear_scoring_requires_review/);
  });

  it("rejects a due date before the window start", async () => {
    await expect(
      live.db.query(
        `update appraisal_cycles set midyear_review_enabled = true, midyear_window_start = '2027-07-01', midyear_due_date = '2027-06-01' where id = $1`,
        [cycleId]
      )
    ).rejects.toThrow(/appraisal_cycles_midyear_dates_order/);
  });

  it("accepts a valid configuration", async () => {
    await live.db.query(
      `update appraisal_cycles set midyear_review_enabled = true, midyear_scoring_enabled = true,
         midyear_window_start = '2027-06-01', midyear_due_date = '2027-06-30' where id = $1`,
      [cycleId]
    );
    const row = await live.db.query<{ midyear_scoring_enabled: boolean }>(
      `select midyear_scoring_enabled from appraisal_cycles where id = $1`,
      [cycleId]
    );
    expect(row.rows[0].midyear_scoring_enabled).toBe(true);
  });

  it("check-ins default to INFORMAL", async () => {
    const r = await insertCheckIn("QUARTERLY", null);
    expect(r.rows[0].review_mode).toBe("INFORMAL");
  });

  it("rejects an unknown review_mode", async () => {
    await expect(insertCheckIn("MIDYEAR", "SCORED")).rejects.toThrow(/check_ins_review_mode_check/);
  });

  it.each(["QUARTERLY", "ADHOC"])("rejects a formal %s check-in", async (type) => {
    await expect(insertCheckIn(type, "FORMAL")).rejects.toThrow(/check_ins_formal_only_midyear/);
  });

  it("allows one formal Mid-Year per appraisal; cancelled ones do not count", async () => {
    await insertCheckIn("MIDYEAR", "FORMAL", "CANCELLED");
    await insertCheckIn("MIDYEAR", "FORMAL_SCORED");
    await expect(insertCheckIn("MIDYEAR", "FORMAL")).rejects.toThrow(/idx_check_ins_one_formal_midyear_per_appraisal/);
    await insertCheckIn("MIDYEAR", "INFORMAL");
  });

  it("a COMPLETE formal Mid-Year still blocks a second formal review", async () => {
    await live.db.query(
      `update check_ins set status = 'COMPLETE' where appraisal_id = $1 and review_mode = 'FORMAL_SCORED'`,
      [appraisalId]
    );
    await expect(insertCheckIn("MIDYEAR", "FORMAL")).rejects.toThrow(/idx_check_ins_one_formal_midyear_per_appraisal/);
  });
});

describe("Mid-Year assessment inputs on synthetic rows", () => {
  let appraisalId: string;
  let checkInId: string;
  let factorId: string;
  let techId: string;
  const insertRating = (cols: Record<string, string>) => {
    const names = ["check_in_id", ...Object.keys(cols)];
    const values = ["$1", ...Object.values(cols)];
    return live.db.query(`insert into check_in_competency_ratings (${names.join(", ")}) values (${values.join(", ")}) returning id`, [checkInId]);
  };

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('I-EMP', 'Input Employee'), ('I-MGR', 'Input Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Input cycle', 'annual', '2028', '2028-01-01', '2028-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'I-EMP', 'I-MGR', 'annual' from appraisal_cycles where name = 'Input cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
    const tech = await live.db.query<{ id: string }>(
      `insert into appraisal_technical_competencies (appraisal_id, name, required_level, weight) values ($1, 'SQL', '6', 100) returning id`,
      [appraisalId]
    );
    techId = tech.rows[0].id;
    const factor = await live.db.query<{ id: string }>(`select id from evaluation_factors limit 1`);
    if (factor.rows[0]) {
      factorId = factor.rows[0].id;
    } else {
      const cat = await live.db.query<{ id: string }>(`insert into evaluation_categories (name, category_type) values ('Core', 'core') returning id`);
      const f = await live.db.query<{ id: string }>(
        `insert into evaluation_factors (category_id, name, weight) values ($1, 'Integrity', 100) returning id`,
        [cat.rows[0].id]
      );
      factorId = f.rows[0].id;
    }
    const ci = await live.db.query<{ id: string }>(
      `insert into check_ins (appraisal_id, title, check_in_type, review_mode, is_management_track)
       values ($1, 'Mid-Year Review – 2028', 'MIDYEAR', 'FORMAL', true) returning id`,
      [appraisalId]
    );
    checkInId = ci.rows[0].id;
  });

  it("a formal check-in must have its management track frozen", async () => {
    await live.db.query(`update check_ins set status = 'CANCELLED' where id = $1`, [checkInId]);
    await expect(
      live.db.query(`insert into check_ins (appraisal_id, title, check_in_type, review_mode) values ($1, 't', 'MIDYEAR', 'FORMAL')`, [appraisalId])
    ).rejects.toThrow(/check_ins_formal_track_frozen/);
    await live.db.query(`update check_ins set status = 'OPEN' where id = $1`, [checkInId]);
  });

  it("informal check-ins leave the track and every new response column NULL", async () => {
    const ci = await live.db.query<{ id: string; is_management_track: boolean | null }>(
      `insert into check_ins (appraisal_id, title, check_in_type) values ($1, 'Q', 'QUARTERLY') returning id, is_management_track`,
      [appraisalId]
    );
    expect(ci.rows[0].is_management_track).toBeNull();
    const wp = await live.db.query<{ id: string }>(`insert into workplans (appraisal_id) values ($1) returning id`, [appraisalId]);
    const item = await live.db.query<{ id: string }>(
      `insert into workplan_items (workplan_id, major_task, weight) values ($1, 'Task', 100) returning id`,
      [wp.rows[0].id]
    );
    const r = await live.db.query<Record<string, unknown>>(
      `insert into check_in_responses (check_in_id, workplan_item_id) values ($1, $2)
       returning employee_actual_raw, employee_completion_date, employee_result, mgr_actual_raw, mgr_completion_date, mgr_result, weight_snapshot`,
      [ci.rows[0].id, item.rows[0].id]
    );
    expect(Object.values(r.rows[0]).every((v) => v === null)).toBe(true);
    await expect(
      live.db.query(`update check_in_responses set employee_result = 101 where check_in_id = $1`, [ci.rows[0].id])
    ).rejects.toThrow(/check_in_responses_employee_result_range/);
    await expect(
      live.db.query(`update check_in_responses set mgr_result = -1 where check_in_id = $1`, [ci.rows[0].id])
    ).rejects.toThrow(/check_in_responses_mgr_result_range/);
  });

  it("stores factor and technical rows once per check-in", async () => {
    await insertRating({ section: "'CORE'", factor_id: `'${factorId}'`, name_snapshot: "'Integrity'", weight_snapshot: "100" });
    await insertRating({ section: "'TECHNICAL'", technical_competency_id: `'${techId}'`, name_snapshot: "'SQL'", weight_snapshot: "100" });
    await expect(
      insertRating({ section: "'CORE'", factor_id: `'${factorId}'`, name_snapshot: "'Integrity'" })
    ).rejects.toThrow(/check_in_competency_ratings_factor_key/);
    await expect(
      insertRating({ section: "'TECHNICAL'", technical_competency_id: `'${techId}'`, name_snapshot: "'SQL'" })
    ).rejects.toThrow(/check_in_competency_ratings_technical_key/);
  });

  it.each([
    [{ section: "'OTHER'", name_snapshot: "'x'" }, /check_in_competency_ratings_section_check/],
    [{ section: "'CORE'", technical_competency_id: "'TECH'", name_snapshot: "'x'" }, /check_in_competency_ratings_source_check/],
    [{ section: "'TECHNICAL'", factor_id: "'FACTOR'", name_snapshot: "'x'" }, /check_in_competency_ratings_source_check/],
    [{ section: "'CORE'", name_snapshot: "'x'", employee_rating_code: "'11'" }, /check_in_competency_ratings_employee_rating_check/],
    [{ section: "'CORE'", name_snapshot: "'x'", manager_rating_code: "'A'" }, /check_in_competency_ratings_manager_rating_check/],
    [{ section: "'CORE'", name_snapshot: "'x'", weight_snapshot: "-1" }, /check_in_competency_ratings_weight_check/],
    [{ section: "'CORE'" }, /null value/],
  ])("rejects invalid competency row %#", async (cols, message) => {
    const resolved = Object.fromEntries(
      Object.entries(cols).map(([k, v]) => [k, v === "'TECH'" ? `'${techId}'` : v === "'FACTOR'" ? `'${factorId}'` : v])
    );
    await expect(insertRating(resolved)).rejects.toThrow(message);
  });

  it("deleting the check-in removes its competency rows; the annual rows are untouched", async () => {
    await live.db.query(`delete from check_ins where id = $1`, [checkInId]);
    const left = await live.db.query<{ n: number }>(`select count(*)::int as n from check_in_competency_ratings where check_in_id = $1`, [checkInId]);
    expect(left.rows[0].n).toBe(0);
    const tech = await live.db.query<{ n: number }>(`select count(*)::int as n from appraisal_technical_competencies where id = $1`, [techId]);
    expect(tech.rows[0].n).toBe(1);
  });

  it("has row level security enabled", async () => {
    const rls = await live.db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where relname = 'check_in_competency_ratings'`
    );
    expect(rls.rows[0].relrowsecurity).toBe(true);
  });
});

describe("Mid-Year window notices on synthetic rows", () => {
  let appraisalId: string;

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('W-EMP', 'Window Employee'), ('W-MGR', 'Window Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Window cycle', 'annual', '2029', '2029-01-01', '2029-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'W-EMP', 'W-MGR', 'annual' from appraisal_cycles where name = 'Window cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
  });

  it("records one notice per appraisal and recipient", async () => {
    await live.db.query(`insert into midyear_window_notices (appraisal_id, recipient_employee_id) values ($1, 'W-MGR')`, [appraisalId]);
    await expect(
      live.db.query(`insert into midyear_window_notices (appraisal_id, recipient_employee_id) values ($1, 'W-MGR')`, [appraisalId])
    ).rejects.toThrow(/midyear_window_notices_appraisal_recipient_key/);
    await live.db.query(`insert into midyear_window_notices (appraisal_id, recipient_employee_id) values ($1, 'W-DELEGATE')`, [appraisalId]);
  });

  it("has row level security enabled", async () => {
    const rls = await live.db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relname = 'midyear_window_notices'`);
    expect(rls.rows[0].relrowsecurity).toBe(true);
  });
});

describe("check-in RLS hardening and Mid-Year locks (0074)", () => {
  const MIDYEAR_TABLES = ["check_ins", "check_in_responses", "check_in_competency_ratings", "appraisal_score_snapshots", "midyear_window_notices"];
  let appraisalId: string;
  let formalId: string;
  let informalId: string;
  let itemId: string;

  const asRole = async <T,>(role: "anon" | "authenticated" | "service_role", sql: string, params: unknown[] = []) => {
    await live.db.exec(`set role ${role}`);
    try {
      return await live.db.query<T>(sql, params);
    } finally {
      await live.db.exec(`reset role`);
    }
  };

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('R-EMP', 'RLS Employee'), ('R-MGR', 'RLS Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('RLS cycle', 'annual', '2030', '2030-01-01', '2030-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'R-EMP', 'R-MGR', 'annual' from appraisal_cycles where name = 'RLS cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
    const wp = await live.db.query<{ id: string }>(`insert into workplans (appraisal_id) values ($1) returning id`, [appraisalId]);
    const item = await live.db.query<{ id: string }>(
      `insert into workplan_items (workplan_id, major_task, weight) values ($1, 'Task', 100) returning id`,
      [wp.rows[0].id]
    );
    itemId = item.rows[0].id;
    const formal = await live.db.query<{ id: string }>(
      `insert into check_ins (appraisal_id, title, check_in_type, review_mode, is_management_track, status)
       values ($1, 'Mid-Year Review – 2030', 'MIDYEAR', 'FORMAL_SCORED', false, 'MANAGER_REVIEWED') returning id`,
      [appraisalId]
    );
    formalId = formal.rows[0].id;
    await live.db.query(`insert into check_in_responses (check_in_id, workplan_item_id, weight_snapshot) values ($1, $2, 100)`, [formalId, itemId]);
    const informal = await live.db.query<{ id: string }>(
      `insert into check_ins (appraisal_id, title, check_in_type, status) values ($1, 'Q1', 'QUARTERLY', 'COMPLETE') returning id`,
      [appraisalId]
    );
    informalId = informal.rows[0].id;
  });

  it("no check-in or score table keeps a policy open to every role", async () => {
    const rows = await live.db.query<{ table_name: string; name: string; roles: string; qual: string | null }>(
      `select tablename as table_name, policyname as name, roles::text as roles, qual from pg_policies
       where schemaname = 'public' and tablename = any($1)`,
      [MIDYEAR_TABLES]
    );
    const open = rows.rows.filter((p) => p.qual === "true" && p.roles !== "{service_role}");
    expect(open).toEqual([]);
    expect(rows.rows.map((p) => p.name)).not.toContain("check_ins_access");
    expect(rows.rows.map((p) => p.name)).not.toContain("check_in_responses_access");
    for (const t of MIDYEAR_TABLES) {
      expect(rows.rows.some((p) => p.table_name === t && p.name === "service_role_full_access" && p.roles === "{service_role}")).toBe(true);
    }
  });

  it.each(["check_ins", "check_in_responses", "check_in_competency_ratings", "appraisal_score_snapshots", "midyear_window_notices"])(
    "anon cannot read or write %s",
    async (table) => {
      await expect(asRole("anon", `select * from ${table} limit 1`)).rejects.toThrow(/permission denied/);
      await expect(asRole("anon", `delete from ${table}`)).rejects.toThrow(/permission denied/);
    }
  );

  it("an authenticated (non-service) session sees no check-ins and cannot write them", async () => {
    expect((await asRole<{ n: number }>("authenticated", `select count(*)::int as n from check_ins`)).rows[0].n).toBe(0);
    expect((await asRole<{ n: number }>("authenticated", `select count(*)::int as n from check_in_responses`)).rows[0].n).toBe(0);
    await expect(
      asRole("authenticated", `insert into check_ins (appraisal_id, title, check_in_type) values ($1, 'x', 'ADHOC')`, [appraisalId])
    ).rejects.toThrow(/row-level security/);
    await asRole("authenticated", `update check_ins set title = 'hacked' where id = $1`, [formalId]);
    await asRole("authenticated", `delete from check_in_responses where check_in_id = $1`, [formalId]);
    const row = await live.db.query<{ title: string }>(`select title from check_ins where id = $1`, [formalId]);
    expect(row.rows[0].title).toBe("Mid-Year Review – 2030");
    const n = await live.db.query<{ n: number }>(`select count(*)::int as n from check_in_responses where check_in_id = $1`, [formalId]);
    expect(n.rows[0].n).toBe(1);
  });

  it("the service role (used by the API) keeps full access", async () => {
    const r = await asRole<{ n: number }>("service_role", `select count(*)::int as n from check_ins where appraisal_id = $1`, [appraisalId]);
    expect(r.rows[0].n).toBe(2);
  });

  it("a COMPLETE formal review and its rows are locked", async () => {
    await live.db.query(`update check_ins set status = 'COMPLETE' where id = $1`, [formalId]);
    await expect(live.db.query(`update check_ins set status = 'OPEN' where id = $1`, [formalId])).rejects.toThrow(/midyear_review_locked/);
    await expect(live.db.query(`update check_ins set manager_overall_notes = 'x' where id = $1`, [formalId])).rejects.toThrow(/midyear_review_locked/);
    await expect(live.db.query(`update check_in_responses set mgr_result = 10 where check_in_id = $1`, [formalId])).rejects.toThrow(
      /midyear_review_locked/
    );
    await expect(
      live.db.query(`insert into check_in_competency_ratings (check_in_id, section, name_snapshot) values ($1, 'CORE', 'Late')`, [formalId])
    ).rejects.toThrow(/midyear_review_locked/);
  });

  it("the explicit correction path can change a completed review", async () => {
    await live.db.exec(`begin`);
    try {
      await live.db.exec(`set local app.midyear_correction = 'on'`);
      await live.db.query(`update check_in_responses set mgr_result = 55 where check_in_id = $1`, [formalId]);
      await live.db.query(`update check_ins set manager_overall_notes = 'Corrected' where id = $1`, [formalId]);
      await live.db.exec(`commit`);
    } catch (err) {
      await live.db.exec(`rollback`);
      throw err;
    }
    const r = await live.db.query<{ mgr_result: number }>(`select mgr_result from check_in_responses where check_in_id = $1`, [formalId]);
    expect(Number(r.rows[0].mgr_result)).toBe(55);
    await expect(live.db.query(`update check_ins set manager_overall_notes = 'again' where id = $1`, [formalId])).rejects.toThrow(
      /midyear_review_locked/
    );
  });

  it("informal check-ins and deletions are not affected", async () => {
    await live.db.query(`update check_ins set title = 'Q1 renamed' where id = $1`, [informalId]);
    await live.db.query(`delete from check_ins where id = $1`, [formalId]);
    const left = await live.db.query<{ n: number }>(`select count(*)::int as n from check_in_responses where check_in_id = $1`, [formalId]);
    expect(left.rows[0].n).toBe(0);
  });
});

describe("Mid-Year review revisions (0075)", () => {
  let appraisalId: string;
  let checkInId: string;
  const reopen = (reason = "Wrong target used", actor = "u-hr") =>
    live.db.query<{ r: { revision_number: number; previous_score_revision: number | null } }>(
      `select reopen_midyear_review($1, $2, 'Helen HR', $3) as r`,
      [checkInId, actor, reason]
    );
  const insertMidyear = (revision: number, total: number) =>
    live.db.query(
      `insert into appraisal_score_snapshots (appraisal_id, score_type, revision, check_in_id, is_management_track, total_points, components, inputs, engine_version)
       values ($1, 'MIDYEAR', $2, $3, false, $4, '[]'::jsonb, '{}'::jsonb, 'summary-calc/v1')`,
      [appraisalId, revision, checkInId, total]
    );
  const asRole = async <T,>(role: "anon" | "authenticated", sql: string, params: unknown[] = []) => {
    await live.db.exec(`set role ${role}`);
    try {
      return await live.db.query<T>(sql, params);
    } finally {
      await live.db.exec(`reset role`);
    }
  };
  const status = async () => (await live.db.query<{ status: string }>(`select status from check_ins where id = $1`, [checkInId])).rows[0].status;
  const snapshots = async () =>
    (
      await live.db.query<{ revision: number; total_points: string; superseded: boolean }>(
        `select revision, total_points, superseded_at is not null as superseded from appraisal_score_snapshots
         where appraisal_id = $1 and score_type = 'MIDYEAR' order by revision`,
        [appraisalId]
      )
    ).rows.map((r) => [r.revision, Number(r.total_points), r.superseded]);

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('V-EMP', 'Revision Employee'), ('V-MGR', 'Revision Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Revision cycle', 'annual', '2031', '2031-01-01', '2031-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, status)
      select id, 'V-EMP', 'V-MGR', 'annual', 'IN_PROGRESS' from appraisal_cycles where name = 'Revision cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
    const wp = await live.db.query<{ id: string }>(`insert into workplans (appraisal_id) values ($1) returning id`, [appraisalId]);
    const item = await live.db.query<{ id: string }>(`insert into workplan_items (workplan_id, major_task, weight) values ($1, 'Task', 100) returning id`, [
      wp.rows[0].id,
    ]);
    const ci = await live.db.query<{ id: string }>(
      `insert into check_ins (appraisal_id, title, check_in_type, review_mode, is_management_track, status)
       values ($1, 'Mid-Year Review – 2031', 'MIDYEAR', 'FORMAL_SCORED', false, 'MANAGER_REVIEWED') returning id`,
      [appraisalId]
    );
    checkInId = ci.rows[0].id;
    await live.db.query(
      `insert into check_in_responses (check_in_id, workplan_item_id, weight_snapshot, employee_actual_raw, mgr_result) values ($1, $2, 100, 8, 60)`,
      [checkInId, item.rows[0].id]
    );
    await insertMidyear(1, 72.4);
    await live.db.query(`update check_ins set status = 'COMPLETE' where id = $1`, [checkInId]);
  });

  it("only the service role can reopen or read revisions", async () => {
    await expect(asRole("anon", `select reopen_midyear_review($1, 'x', 'x', 'reason')`, [checkInId])).rejects.toThrow(/permission denied/);
    await expect(asRole("authenticated", `select reopen_midyear_review($1, 'x', 'x', 'reason')`, [checkInId])).rejects.toThrow(/permission denied/);
    await expect(asRole("anon", `select * from midyear_review_revisions`)).rejects.toThrow(/permission denied/);
    expect((await asRole<{ n: number }>("authenticated", `select count(*)::int as n from midyear_review_revisions`)).rows[0].n).toBe(0);
    expect(await status()).toBe("COMPLETE");
  });

  it("requires an actor and a reason, and an In progress appraisal", async () => {
    await expect(reopen("   ")).rejects.toThrow(/midyear_reopen_reason_required/);
    await expect(reopen("Reason", "")).rejects.toThrow(/midyear_reopen_actor_required/);
    await live.db.query(`update appraisals set status = 'SELF_ASSESSMENT' where id = $1`, [appraisalId]);
    await expect(reopen()).rejects.toThrow(/midyear_reopen_appraisal_locked/);
    await live.db.query(`update appraisals set status = 'IN_PROGRESS' where id = $1`, [appraisalId]);
    expect(await status()).toBe("COMPLETE");
  });

  it("reopens atomically: status, revision record and superseded score", async () => {
    const r = await reopen();
    expect(r.rows[0].r).toMatchObject({ revision_number: 2, previous_score_revision: 1 });
    expect(await status()).toBe("EMPLOYEE_SUBMITTED");
    const appraisal = await live.db.query<{ status: string }>(`select status from appraisals where id = $1`, [appraisalId]);
    expect(appraisal.rows[0].status).toBe("IN_PROGRESS");
    const rev = await live.db.query<Record<string, unknown>>(
      `select revision_number, reopened_by, reopened_by_name, reopen_reason, previous_score_revision, completed_at from midyear_review_revisions where check_in_id = $1`,
      [checkInId]
    );
    expect(rev.rows).toEqual([
      { revision_number: 2, reopened_by: "u-hr", reopened_by_name: "Helen HR", reopen_reason: "Wrong target used", previous_score_revision: 1, completed_at: null },
    ]);
    expect(await snapshots()).toEqual([[1, 72.4, true]]);
  });

  it("an open review cannot be reopened again, and the superseded score cannot change", async () => {
    await expect(reopen()).rejects.toThrow(/midyear_reopen_not_complete/);
    await expect(
      live.db.query(`update appraisal_score_snapshots set total_points = 99 where appraisal_id = $1 and revision = 1`, [appraisalId])
    ).rejects.toThrow(/midyear_score_revision_immutable/);
    await expect(
      live.db.query(`update appraisal_score_snapshots set superseded_at = now() where appraisal_id = $1 and revision = 1`, [appraisalId])
    ).rejects.toThrow(/midyear_score_revision_immutable/);
  });

  it("the manager portion is editable during the revision without the correction flag", async () => {
    await live.db.query(`update check_in_responses set mgr_result = 80 where check_in_id = $1`, [checkInId]);
    await live.db.query(`update check_ins set status = 'MANAGER_REVIEWED' where id = $1`, [checkInId]);
  });

  it("re-completion adds revision 2 as the only current score, then the lock applies again", async () => {
    await insertMidyear(2, 75.1);
    await expect(insertMidyear(3, 50)).rejects.toThrow(/idx_appraisal_score_snapshots_one_current/);
    await live.db.query(`update check_ins set status = 'COMPLETE' where id = $1`, [checkInId]);
    await live.db.query(`update midyear_review_revisions set completed_at = now(), completed_by = 'u-mgr', score_revision = 2 where check_in_id = $1`, [checkInId]);
    expect(await snapshots()).toEqual([
      [1, 72.4, true],
      [2, 75.1, false],
    ]);
    await expect(live.db.query(`update check_in_responses set mgr_result = 10 where check_in_id = $1`, [checkInId])).rejects.toThrow(/midyear_review_locked/);
    await expect(
      live.db.query(`update midyear_review_revisions set reopen_reason = 'rewritten' where check_in_id = $1`, [checkInId])
    ).rejects.toThrow(/midyear_revision_immutable/);
    await expect(
      live.db.query(`update midyear_review_revisions set completed_at = now() where check_in_id = $1`, [checkInId])
    ).rejects.toThrow(/midyear_revision_immutable/);
  });

  it("a second reopen creates revision 3 and keeps revisions 1 and 2", async () => {
    const r = await reopen("Second correction");
    expect(r.rows[0].r).toMatchObject({ revision_number: 3, previous_score_revision: 2 });
    expect(await snapshots()).toEqual([
      [1, 72.4, true],
      [2, 75.1, true],
    ]);
  });

  it("FINAL keeps revisions too (0083): one current revision, superseded ones kept", async () => {
    const final = (revision: number, superseded: boolean) =>
      live.db.query(
        `insert into appraisal_score_snapshots (appraisal_id, score_type, revision, superseded_at, is_management_track, total_points, components, inputs, engine_version)
         values ($1, 'FINAL', $2, ${superseded ? "now()" : "null"}, false, 80, '[]'::jsonb, '{}'::jsonb, 'v')`,
        [appraisalId, revision]
      );
    await final(1, false);
    await expect(final(2, false)).rejects.toThrow(/idx_appraisal_score_snapshots_one_current/);
    await final(2, true);
  });

  it("rejects a blank reason written directly", async () => {
    await expect(
      live.db.query(
        `insert into midyear_review_revisions (check_in_id, appraisal_id, revision_number, reopened_by, reopen_reason) values ($1, $2, 9, 'u', '  ')`,
        [checkInId, appraisalId]
      )
    ).rejects.toThrow(/midyear_review_revisions_reason_check/);
  });

  it("deleting the check-in removes its revisions and keeps the score history", async () => {
    await live.db.query(`delete from check_ins where id = $1`, [checkInId]);
    const left = await live.db.query<{ n: number }>(`select count(*)::int as n from midyear_review_revisions where check_in_id = $1`, [checkInId]);
    expect(left.rows[0].n).toBe(0);
    expect((await snapshots()).map(([rev]) => rev)).toEqual([1, 2]);
  });

  it("has row level security enabled", async () => {
    const rls = await live.db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relname = 'midyear_review_revisions'`);
    expect(rls.rows[0].relrowsecurity).toBe(true);
  });
});

describe("appraisal notification deliveries (0076) on synthetic rows", () => {
  let appraisalId: string;

  const insert = (cols: Record<string, unknown>) => {
    const row = {
      appraisal_id: appraisalId,
      recipient_employee_id: "N-EMP",
      recipient_role: "employee",
      notification_kind: "MIDYEAR_DUE_SOON",
      reminder_key: "MIDYEAR_DUE_SOON:-7:2031-10-30",
      scheduled_for: "2031-10-23",
      ...cols,
    };
    const keys = Object.keys(row);
    return live.db.query<{ id: string; status: string; attempt_count: number }>(
      `insert into appraisal_notification_deliveries (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})
       returning id, status, attempt_count`,
      Object.values(row)
    );
  };

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('N-EMP', 'Notice Employee'), ('N-MGR', 'Notice Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Notice cycle', 'annual', '2037', '2031-01-01', '2031-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'N-EMP', 'N-MGR', 'annual' from appraisal_cycles where name = 'Notice cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
  });

  it("starts PENDING with no attempts", async () => {
    const r = await insert({});
    expect(r.rows[0]).toMatchObject({ status: "PENDING", attempt_count: 0 });
  });

  it("records each occurrence once per appraisal, recipient and reminder key", async () => {
    await expect(insert({})).rejects.toThrow(/appraisal_notification_deliveries_occurrence_key/);
    await insert({ reminder_key: "MIDYEAR_DUE_SOON:-3:2031-10-30", scheduled_for: "2031-10-27" });
    await insert({
      recipient_employee_id: "N-MGR",
      recipient_role: "manager",
      notification_kind: "MIDYEAR_MANAGER_REVIEW_PENDING",
      reminder_key: "MIDYEAR_DUE_SOON:-7:2031-10-30",
    });
  });

  it("only allows the delivery statuses and recipient roles", async () => {
    await expect(insert({ reminder_key: "k1", status: "DONE" })).rejects.toThrow(/appraisal_notification_deliveries_status_check/);
    await expect(insert({ reminder_key: "k2", recipient_role: "director" })).rejects.toThrow(/appraisal_notification_deliveries_role_check/);
    await expect(insert({ reminder_key: "k3", attempt_count: -1 })).rejects.toThrow(/appraisal_notification_deliveries_attempts_check/);
  });

  it("stores only a short sanitised error code, never raw provider text", async () => {
    await insert({ reminder_key: "k4", status: "FAILED", error_code: "GRAPH_503", attempt_count: 1 });
    await expect(
      insert({ reminder_key: "k5", status: "FAILED", error_code: "Graph sendMail failed (503): mailbox unavailable" })
    ).rejects.toThrow(/appraisal_notification_deliveries_error_code_check/);
  });

  it("cannot be marked SENT without a sent time", async () => {
    await expect(insert({ reminder_key: "k6", status: "SENT" })).rejects.toThrow(/appraisal_notification_deliveries_sent_at_check/);
    await insert({ reminder_key: "k7", status: "SENT", sent_at: "2031-10-23T13:00:00Z", attempt_count: 1 });
  });

  it("has no columns for message content", async () => {
    const cols = columnsOf(liveSchema, "appraisal_notification_deliveries");
    for (const forbidden of ["subject", "body", "html", "text_content", "score", "token", "error_message"]) {
      expect(cols.has(forbidden)).toBe(false);
    }
  });

  it("is service-role only apart from an HR/admin read policy, and anon has no access", async () => {
    const rls = await live.db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where relname = 'appraisal_notification_deliveries'`
    );
    expect(rls.rows[0].relrowsecurity).toBe(true);
    const anon = await live.db.query<{ ok: boolean }>(
      `select has_table_privilege('anon', 'public.appraisal_notification_deliveries', 'select') as ok`
    );
    expect(anon.rows[0].ok).toBe(false);
    const policies = await live.db.query<{ name: string; cmd: string; roles: string }>(
      `select policyname as name, cmd, roles::text as roles from pg_policies where tablename = 'appraisal_notification_deliveries' order by 1`
    );
    expect(policies.rows).toEqual([
      { name: "appraisal_notification_deliveries_select_hr_admin", cmd: "SELECT", roles: "{authenticated}" },
      { name: "service_role_full_access", cmd: "ALL", roles: "{service_role}" },
    ]);
  });

  it("is removed with its appraisal", async () => {
    await live.db.query(`delete from appraisals where id = $1`, [appraisalId]);
    const left = await live.db.query<{ n: number }>(
      `select count(*)::int as n from appraisal_notification_deliveries where appraisal_id = $1`,
      [appraisalId]
    );
    expect(left.rows[0].n).toBe(0);
  });
});

describe("cycle reminder settings (0078) on synthetic rows", () => {
  const MIGRATION = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/0078_cycle_reminder_settings.sql"), "utf8");
  let cycleId: string;
  const settings = () =>
    live.db.query<{ reminder_days_before: number[]; overdue_reminder_days: number[]; final_review_notice_days: number }>(
      `select reminder_days_before, overdue_reminder_days, final_review_notice_days from appraisal_cycles where id = $1`,
      [cycleId]
    );
  const set = (assignment: string) => live.db.query(`update appraisal_cycles set ${assignment} where id = $1`, [cycleId]);

  beforeAll(async () => {
    // A cycle that existed before 0078: drop the columns, insert, then apply the migration again.
    await live.db.exec(`
      alter table appraisal_cycles drop column reminder_days_before, drop column overdue_reminder_days, drop column final_review_notice_days;
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Reminder cycle', 'annual', '2038', '2029-01-01', '2029-12-31', 'open');
    `);
    await live.db.exec(MIGRATION);
    const cycle = await live.db.query<{ id: string }>(`select id from appraisal_cycles where name = 'Reminder cycle'`);
    cycleId = cycle.rows[0].id;
  });

  it("gives existing cycles the current reminder policy", async () => {
    expect((await settings()).rows[0]).toEqual({ reminder_days_before: [7, 3, 1, 0], overdue_reminder_days: [1, 3, 7], final_review_notice_days: 30 });
  });

  it("can be applied again without changing anything", async () => {
    await set(`reminder_days_before = '{10,5}'`);
    await live.db.exec(MIGRATION);
    expect((await settings()).rows[0].reminder_days_before).toEqual([10, 5]);
  });

  it.each([
    ["reminder_days_before = '{}'", "appraisal_cycles_reminder_days_before_check"],
    ["reminder_days_before = '{61}'", "appraisal_cycles_reminder_days_before_check"],
    ["reminder_days_before = '{-1}'", "appraisal_cycles_reminder_days_before_check"],
    ["reminder_days_before = '{7,NULL}'", "appraisal_cycles_reminder_days_before_check"],
    ["reminder_days_before = '{1,2,3,4,5,6,7,8,9,10,11}'", "appraisal_cycles_reminder_days_before_check"],
    ["reminder_days_before = '{{1,2},{3,4}}'", "appraisal_cycles_reminder_days_before_check"],
    ["overdue_reminder_days = '{0,3}'", "appraisal_cycles_overdue_reminder_days_check"],
    ["overdue_reminder_days = '{1,61}'", "appraisal_cycles_overdue_reminder_days_check"],
    ["final_review_notice_days = 0", "appraisal_cycles_final_review_notice_days_check"],
    ["final_review_notice_days = 91", "appraisal_cycles_final_review_notice_days_check"],
  ])("rejects %s", async (assignment, constraint) => {
    await expect(set(assignment)).rejects.toThrow(new RegExp(constraint));
  });

  it("rejects NULL settings", async () => {
    for (const column of ["reminder_days_before", "overdue_reminder_days", "final_review_notice_days"]) {
      await expect(set(`${column} = NULL`)).rejects.toThrow(/null/i);
    }
  });

  it("accepts the full allowed range", async () => {
    await set(`reminder_days_before = '{60,0}', overdue_reminder_days = '{1,60}', final_review_notice_days = 90`);
    expect((await settings()).rows[0]).toEqual({ reminder_days_before: [60, 0], overdue_reminder_days: [1, 60], final_review_notice_days: 90 });
  });
});

describe("one open agreement per appraisal (0079) on synthetic rows", () => {
  const MIGRATION = fs.readFileSync(
    path.join(process.cwd(), "supabase/migrations/0079_one_active_agreement_per_appraisal.sql"),
    "utf8"
  );
  let appraisalId: string;
  const addAgreement = (adobeId: string, status = "OUT_FOR_SIGNATURE") =>
    live.db.query(`insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status) values ($1, $2, $3)`, [
      appraisalId,
      adobeId,
      status,
    ]);
  const statuses = async () =>
    (
      await live.db.query<{ adobe_agreement_id: string; status: string }>(
        `select adobe_agreement_id, status from appraisal_agreements where appraisal_id = $1 order by adobe_agreement_id`,
        [appraisalId]
      )
    ).rows;

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('SIG-EMP', 'Sign Employee'), ('SIG-MGR', 'Sign Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Signature cycle', 'annual', '2032', '2032-01-01', '2032-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'SIG-EMP', 'SIG-MGR', 'annual' from appraisal_cycles where name = 'Signature cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
  });

  it("rejects a second open agreement for the same appraisal", async () => {
    await addAgreement("sig-1");
    await expect(addAgreement("sig-2")).rejects.toThrow(/appraisal_agreements_one_open_per_appraisal/);
  });

  it("keeps closed agreements as history and allows a new one once the open one is closed", async () => {
    await live.db.query(`update appraisal_agreements set status = 'CANCELLED' where adobe_agreement_id = 'sig-1'`);
    await addAgreement("sig-3", "DECLINED");
    await addAgreement("sig-4");
    expect(await statuses()).toEqual([
      { adobe_agreement_id: "sig-1", status: "CANCELLED" },
      { adobe_agreement_id: "sig-3", status: "DECLINED" },
      { adobe_agreement_id: "sig-4", status: "OUT_FOR_SIGNATURE" },
    ]);
  });

  it("cannot reopen a closed agreement while another is open", async () => {
    await expect(
      live.db.query(`update appraisal_agreements set status = 'OUT_FOR_SIGNATURE' where adobe_agreement_id = 'sig-1'`)
    ).rejects.toThrow(/appraisal_agreements_one_open_per_appraisal/);
  });

  it("can be applied again without changing anything", async () => {
    const before = await statuses();
    await live.db.exec(MIGRATION);
    expect(await statuses()).toEqual(before);
  });

  it("refuses to apply, and changes nothing, when existing rows already violate the rule", async () => {
    await live.db.exec(`drop index appraisal_agreements_one_open_per_appraisal`);
    await addAgreement("sig-5");
    await expect(live.db.exec(MIGRATION)).rejects.toThrow(/more than one OUT_FOR_SIGNATURE agreement/);
    const index = await live.db.query(
      `select 1 from pg_indexes where indexname = 'appraisal_agreements_one_open_per_appraisal'`
    );
    expect(index.rows).toHaveLength(0);
    expect((await statuses()).filter((r) => r.status === "OUT_FOR_SIGNATURE")).toHaveLength(2);

    await live.db.query(`update appraisal_agreements set status = 'CANCELLED' where adobe_agreement_id = 'sig-5'`);
    await live.db.exec(MIGRATION);
    await expect(addAgreement("sig-6")).rejects.toThrow(/appraisal_agreements_one_open_per_appraisal/);
  });
});

describe("app_users.roles reconciliation (0080)", () => {
  const MIGRATION_0080 = fs.readFileSync(
    path.join(process.cwd(), "supabase/migrations/0080_reconcile_app_users_roles.sql"),
    "utf8"
  );

  it("new installations get roles as text[] NOT NULL, backfilled with admin or hr from the legacy role", async () => {
    const col = liveSchema.columns.find((c) => c.table_name === "app_users" && c.column_name === "roles");
    expect(col).toMatchObject({ data_type: "ARRAY", udt_name: "_text", is_nullable: "NO" });
    const rows = await live.db.query<{ role: string; roles: string[] }>(`select role::text as role, roles from app_users`);
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const r of rows.rows) expect(r.roles).toEqual(["admin", "hr"].includes(r.role) ? [r.role] : []);
  });

  it("changes nothing on an existing installation where the column was added by hand", async () => {
    const existing = await replayMigrations({
      exclude: ["0080_reconcile_app_users_roles.sql", "0081_atomic_app_user_admin.sql"],
    });
    try {
      await existing.db.exec(`
        alter table app_users add column roles text[];
        update app_users set roles = '{}';
        alter table app_users alter column roles set not null;
        insert into app_users (aad_object_id, email, role, roles) values
          ('live-1', 'legacy-hr@dbj.test', 'hr', '{}'),
          ('live-2', 'explicit@dbj.test', 'individual', '{admin}');
      `);
      const snapshot = () =>
        existing.db.query(`select email, role::text, roles, updated_at from app_users order by email`).then((r) => r.rows);
      const before = await snapshot();
      await existing.db.exec(MIGRATION_0080);
      expect(await snapshot()).toEqual(before);
      const meta = await existing.db.query<{ column_default: string | null }>(
        `select column_default from information_schema.columns where table_name = 'app_users' and column_name = 'roles'`
      );
      expect(meta.rows[0].column_default).toBeNull();
    } finally {
      await existing.db.close();
    }
  }, 120_000);
});

describe("atomic user administration (0081)", () => {
  const ACTOR = "00000000-0000-4000-8000-0000000000a1";
  const OTHER_ADMIN = "00000000-0000-4000-8000-0000000000a2";
  const TARGET = "00000000-0000-4000-8000-0000000000b1";
  const user = (id: string) =>
    live.db
      .query<{ role: string; roles: string[]; is_active: boolean; display_name: string | null }>(
        `select role::text as role, roles, is_active, display_name from app_users where id = $1`,
        [id]
      )
      .then((r) => r.rows[0]);
  const auditCount = (id: string) =>
    live.db
      .query<{ n: number }>(`select count(*)::int as n from audit_log where entity_type = 'app_user' and entity_id = $1`, [id])
      .then((r) => r.rows[0].n);
  const update = (actor: string, target: string, changes: Record<string, unknown>) =>
    live.db.query<{ result: Record<string, unknown> }>(`select admin_update_app_user($1, $2, $3::jsonb) as result`, [
      actor,
      target,
      JSON.stringify(changes),
    ]);

  beforeAll(async () => {
    await live.db.exec(`
      update app_users set is_active = false;
      insert into app_users (id, aad_object_id, email, role, roles) values
        ('${ACTOR}', 'atomic-actor', 'actor@dbj.test', 'admin', '{admin}'),
        ('${OTHER_ADMIN}', 'atomic-other', 'other-admin@dbj.test', 'admin', '{admin}'),
        ('${TARGET}', 'atomic-target', 'target@dbj.test', 'individual', '{}');
    `);
  });

  it("applies a change and writes its audit row together", async () => {
    const res = await update(ACTOR, TARGET, { roles: ["hr"], display_name: "  Target User " });
    expect(res.rows[0].result).toMatchObject({ id: TARGET, role: "hr", roles: ["hr"], display_name: "Target User" });
    expect(await user(TARGET)).toMatchObject({ role: "hr", roles: ["hr"], display_name: "Target User" });
    const audit = await live.db.query<{ user_id: string; action: string; previous_data: { roles: string[] }; new_data: { roles: string[] } }>(
      `select user_id, action, previous_data, new_data from audit_log where entity_id = $1`,
      [TARGET]
    );
    expect(audit.rows).toEqual([
      expect.objectContaining({ user_id: ACTOR, action: "update", previous_data: expect.objectContaining({ roles: [] }), new_data: expect.objectContaining({ roles: ["hr"] }) }),
    ]);
  });

  it("leaves the user unchanged when the audit row cannot be written", async () => {
    const before = await user(TARGET);
    const audits = await auditCount(TARGET);
    // audit_log.user_id references app_users, so an unknown actor makes the audit insert fail.
    await expect(update("00000000-0000-4000-8000-00000000dead", TARGET, { is_active: false })).rejects.toThrow(/foreign key/);
    expect(await user(TARGET)).toEqual(before);
    expect(await auditCount(TARGET)).toBe(audits);
  });

  it("refuses to remove the last active admin and records nothing", async () => {
    await update(ACTOR, OTHER_ADMIN, { roles: ["hr"] });
    const audits = await auditCount(ACTOR);
    await expect(update(OTHER_ADMIN, ACTOR, { is_active: false })).rejects.toThrow(/LAST_ACTIVE_ADMIN/);
    expect(await user(ACTOR)).toMatchObject({ is_active: true, roles: ["admin"] });
    expect(await auditCount(ACTOR)).toBe(audits);
  });

  it("reports an unknown user without writing anything", async () => {
    await expect(update(ACTOR, "00000000-0000-4000-8000-00000000beef", { display_name: "x" })).rejects.toThrow(/APP_USER_NOT_FOUND/);
  });

  it("creates a user and its audit row together", async () => {
    const res = await live.db.query<{ result: { id: string; email: string; role: string; roles: string[] } }>(
      `select admin_create_app_user($1, $2::jsonb) as result`,
      [ACTOR, JSON.stringify({ email: "  New.User@DBJ.test ", roles: ["hr"], employee_id: "" })]
    );
    const created = res.rows[0].result;
    expect(created).toMatchObject({ email: "new.user@dbj.test", role: "hr", roles: ["hr"], employee_id: null });
    expect(await auditCount(created.id)).toBe(1);
  });

  it("does not create a user when the audit row cannot be written", async () => {
    await expect(
      live.db.query(`select admin_create_app_user($1, $2::jsonb)`, [
        "00000000-0000-4000-8000-00000000dead",
        JSON.stringify({ email: "orphan@dbj.test", roles: [] }),
      ])
    ).rejects.toThrow(/foreign key/);
    const rows = await live.db.query(`select 1 from app_users where email = 'orphan@dbj.test'`);
    expect(rows.rows).toHaveLength(0);
  });

  it("is executable by the service role only", async () => {
    const privs = await live.db.query<{ grantee: string; allowed: boolean }>(`
      select r as grantee, has_function_privilege(r, 'public.admin_update_app_user(uuid, uuid, jsonb)', 'execute') as allowed
      from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`);
    expect(privs.rows).toEqual([
      { grantee: "anon", allowed: false },
      { grantee: "authenticated", allowed: false },
      { grantee: "service_role", allowed: true },
    ]);
  });
});

describe("workflow integrity (0082) on synthetic rows", () => {
  const ACTOR = "00000000-0000-4000-8000-0000000000c1";
  let appraisalId: string;
  const transition = (from: string, to: string, actor = ACTOR, track: boolean | null = null) =>
    live.db
      .query<{ r: { ok: boolean; code?: string; current?: string } }>(
        `select transition_appraisal_status($1, $2, $3, $4, 'synthetic', '{"source":"test"}'::jsonb, $5) as r`,
        [appraisalId, from, to, actor, track]
      )
      .then((res) => res.rows[0].r);
  const row = () =>
    live.db
      .query<{ status: string; management_track: boolean | null; submitted_at: string | null; manager_employee_id: string | null }>(
        `select status, management_track, submitted_at, manager_employee_id from appraisals where id = $1`,
        [appraisalId]
      )
      .then((r) => r.rows[0]);
  const count = (table: string) =>
    live.db.query<{ n: number }>(`select count(*)::int as n from ${table} where appraisal_id = $1`, [appraisalId]).then((r) => r.rows[0].n);
  const reassign = (expected: string | null, next: string | null, reason = "Supervisor left the division") =>
    live.db
      .query<{ r: { ok: boolean; code?: string; revoked_delegations?: number } }>(
        `select reassign_appraisal_supervisor($1, $2, $3, $4, $5) as r`,
        [appraisalId, expected, next, ACTOR, reason]
      )
      .then((res) => res.rows[0].r);

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('WF-EMP', 'Workflow Employee'), ('WF-MGR', 'Workflow Manager'), ('WF-MGR2', 'New Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Workflow cycle', 'annual', '2033', '2033-01-01', '2033-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
      select id, 'WF-EMP', 'WF-MGR', 'annual' from appraisal_cycles where name = 'Workflow cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
  });

  it.each([
    "transition_appraisal_status(uuid, text, text, text, text, jsonb, boolean)",
    "reassign_appraisal_supervisor(uuid, text, text, text, text)",
    "appraisal_transition_allowed(text, text)",
  ])("%s is executable by the service role only", async (signature) => {
    const privs = await live.db.query<{ grantee: string; allowed: boolean }>(
      `select r as grantee, has_function_privilege(r, $1, 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
      [`public.${signature}`]
    );
    expect(privs.rows).toEqual([
      { grantee: "anon", allowed: false },
      { grantee: "authenticated", allowed: false },
      { grantee: "service_role", allowed: true },
    ]);
  });

  it("the legacy workplan functions can no longer be called by anon or authenticated", async () => {
    for (const fn of ["approve_workplan(uuid, text)", "reject_workplan(uuid, text, text)", "submit_workplan_for_approval(uuid, text)"]) {
      const exists = await live.db.query<{ p: string | null }>(`select to_regprocedure($1)::text as p`, [`public.${fn}`]);
      if (!exists.rows[0].p) continue;
      const privs = await live.db.query<{ anon: boolean; auth: boolean }>(
        `select has_function_privilege('anon', $1, 'execute') as anon, has_function_privilege('authenticated', $1, 'execute') as auth`,
        [`public.${fn}`]
      );
      expect(privs.rows[0]).toEqual({ anon: false, auth: false });
    }
  });

  it("refuses a stale expected status and changes nothing", async () => {
    const before = await count("appraisal_timeline");
    expect(await transition("PENDING_APPROVAL", "IN_PROGRESS")).toMatchObject({ ok: false, code: "STATUS_MISMATCH", current: "DRAFT" });
    expect((await row()).status).toBe("DRAFT");
    expect(await count("appraisal_timeline")).toBe(before);
  });

  it("refuses a pair outside the transition table", async () => {
    expect(await transition("DRAFT", "COMPLETE")).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    expect((await row()).status).toBe("DRAFT");
  });

  it("requires an actor", async () => {
    await expect(transition("DRAFT", "PENDING_APPROVAL", " ")).rejects.toThrow(/TRANSITION_ACTOR_REQUIRED/);
  });

  it("changes the status and writes the timeline and audit rows together", async () => {
    const [t, a] = [await count("appraisal_timeline"), await count("appraisal_audit")];
    expect(await transition("DRAFT", "PENDING_APPROVAL")).toMatchObject({ ok: true });
    expect((await row()).status).toBe("PENDING_APPROVAL");
    expect(await count("appraisal_timeline")).toBe(t + 1);
    expect(await count("appraisal_audit")).toBe(a + 1);
    const audit = await live.db.query<{ actor_id: string; detail: Record<string, unknown> }>(
      `select actor_id, detail from appraisal_audit where appraisal_id = $1 order by acted_at desc limit 1`,
      [appraisalId]
    );
    expect(audit.rows[0]).toMatchObject({
      actor_id: ACTOR,
      detail: { actor: ACTOR, from_status: "DRAFT", to_status: "PENDING_APPROVAL", source: "test" },
    });
  });

  it("a second identical request is refused rather than applied twice", async () => {
    const t = await count("appraisal_timeline");
    expect(await transition("DRAFT", "PENDING_APPROVAL")).toMatchObject({ ok: false, code: "STATUS_MISMATCH" });
    expect(await count("appraisal_timeline")).toBe(t);
  });

  it("rolls the status back when the audit row cannot be written", async () => {
    await live.db.exec(`
      create or replace function test_block_audit() returns trigger language plpgsql as $$ begin raise exception 'audit unavailable'; end $$;
      create trigger test_block_audit before insert on appraisal_audit for each row execute function test_block_audit();
    `);
    try {
      const t = await count("appraisal_timeline");
      await expect(transition("PENDING_APPROVAL", "IN_PROGRESS", ACTOR, true)).rejects.toThrow(/audit unavailable/);
      expect((await row()).status).toBe("PENDING_APPROVAL");
      expect(await count("appraisal_timeline")).toBe(t);
    } finally {
      await live.db.exec(`drop trigger test_block_audit on appraisal_audit; drop function test_block_audit();`);
    }
  });

  it("freezes the management track on approval and clears it with the approvals on return to Draft", async () => {
    await live.db.query(
      `insert into appraisal_approvals (appraisal_id, approved_by, role) values ($1, gen_random_uuid(), 'EMPLOYEE'), ($1, gen_random_uuid(), 'MANAGER')`,
      [appraisalId]
    );
    expect(await transition("PENDING_APPROVAL", "IN_PROGRESS", ACTOR, true)).toMatchObject({ ok: true });
    expect((await row()).management_track).toBe(true);
    expect(await count("appraisal_approvals")).toBe(2);
    expect(await transition("IN_PROGRESS", "DRAFT")).toMatchObject({ ok: true });
    expect(await row()).toMatchObject({ status: "DRAFT", management_track: null });
    expect(await count("appraisal_approvals")).toBe(0);
  });

  it("keeps revoked delegations as history and allows one active delegation", async () => {
    const add = () =>
      live.db.query(
        `insert into appraisal_delegations (appraisal_id, delegated_by, delegated_to, delegated_to_name) values ($1, gen_random_uuid(), gen_random_uuid(), 'Delegate')`,
        [appraisalId]
      );
    await add();
    await expect(add()).rejects.toThrow(/appraisal_delegations_one_active/);
    await live.db.query(`update appraisal_delegations set revoked_at = now(), revoked_by = 'test' where appraisal_id = $1`, [appraisalId]);
    await add();
    expect(await count("appraisal_delegations")).toBe(2);
  });

  it("reassignment refuses a stale supervisor, self-supervision and unknown employees", async () => {
    expect(await reassign("SOMEONE-ELSE", "WF-MGR2")).toMatchObject({ ok: false, code: "STATUS_MISMATCH" });
    expect(await reassign("WF-MGR", "WF-EMP")).toMatchObject({ ok: false, code: "INVALID_SUPERVISOR" });
    expect(await reassign("WF-MGR", "WF-MGR")).toMatchObject({ ok: false, code: "INVALID_SUPERVISOR" });
    expect(await reassign("WF-MGR", "NOBODY")).toMatchObject({ ok: false, code: "UNKNOWN_EMPLOYEE" });
    await expect(reassign("WF-MGR", "WF-MGR2", "  ")).rejects.toThrow(/REASSIGN_REASON_REQUIRED/);
    expect((await row()).manager_employee_id).toBe("WF-MGR");
  });

  it("reassignment is refused while an agreement is open", async () => {
    await live.db.query(`insert into appraisal_agreements (appraisal_id, adobe_agreement_id) values ($1, 'wf-open')`, [appraisalId]);
    expect(await reassign("WF-MGR", "WF-MGR2")).toMatchObject({ ok: false, code: "AGREEMENT_OPEN" });
    await live.db.query(`update appraisal_agreements set status = 'CANCELLED' where adobe_agreement_id = 'wf-open'`);
  });

  it("reassigns, revokes the active delegation and audits in one step", async () => {
    const audits = await count("appraisal_audit");
    expect(await reassign("WF-MGR", "WF-MGR2")).toMatchObject({ ok: true, revoked_delegations: 1 });
    expect((await row()).manager_employee_id).toBe("WF-MGR2");
    const active = await live.db.query<{ n: number }>(
      `select count(*)::int as n from appraisal_delegations where appraisal_id = $1 and revoked_at is null`,
      [appraisalId]
    );
    expect(active.rows[0].n).toBe(0);
    expect(await count("appraisal_audit")).toBe(audits + 1);
  });

  it("assigns a supervisor to a managerless appraisal (expected NULL)", async () => {
    await live.db.query(`update appraisals set manager_employee_id = null where id = $1`, [appraisalId]);
    expect(await reassign(null, "WF-MGR")).toMatchObject({ ok: true });
    expect((await row()).manager_employee_id).toBe("WF-MGR");
  });

  it("a completed appraisal cannot be reassigned and nothing leaves COMPLETE", async () => {
    await live.db.query(`update appraisals set status = 'COMPLETE' where id = $1`, [appraisalId]);
    expect(await reassign("WF-MGR", "WF-MGR2")).toMatchObject({ ok: false, code: "INVALID_STAGE" });
    for (const to of ["DRAFT", "HR_REVIEW", "CANCELLED", "MANAGER_REVIEW"]) {
      expect(await transition("COMPLETE", to)).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    }
  });
});

describe("score integrity (0083) on synthetic rows", () => {
  let appraisalId: string;
  const insertFinal = (revision: number, total: number) =>
    live.db
      .query<{ id: string }>(
        `insert into appraisal_score_snapshots
           (appraisal_id, score_type, revision, is_management_track, total_points, overall_grade, components, inputs, engine_version,
            calculation_rules, inputs_sha256, document_path, document_sha256)
         values ($1, 'FINAL', $2, false, $3, 'C', '[]'::jsonb, '{}'::jsonb, 'summary-calc/v2',
                 '{"engine":"summary-calc/v2"}'::jsonb, repeat('a', 64), 'a/draft.pdf', repeat('b', 64))
         returning id`,
        [appraisalId, revision, total]
      )
      .then((r) => r.rows[0].id);
  const finals = () =>
    live.db
      .query<{ revision: number; total: string; current: boolean; reason: string | null; by: string | null }>(
        `select revision, total_points as total, superseded_at is null as current, superseded_reason as reason, superseded_by as by
         from appraisal_score_snapshots where appraisal_id = $1 and score_type = 'FINAL' order by revision`,
        [appraisalId]
      )
      .then((r) => r.rows.map((x) => [x.revision, Number(x.total), x.current, x.reason, x.by]));
  const setStatus = (status: string) => live.db.query(`update appraisals set status = $2 where id = $1`, [appraisalId, status]);

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('SI-EMP', 'Integrity Employee'), ('SI-MGR', 'Integrity Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Integrity cycle', 'annual', '2034', '2034-01-01', '2034-12-31', 'open');
    `);
    const appraisal = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, status)
      select id, 'SI-EMP', 'SI-MGR', 'annual', 'MANAGER_REVIEW' from appraisal_cycles where name = 'Integrity cycle' returning id`);
    appraisalId = appraisal.rows[0].id;
  });

  it("a FINAL row cannot be edited: totals, inputs, the document hash or the engine", async () => {
    await insertFinal(1, 80.6);
    for (const change of ["total_points = 99", "inputs = '{\"x\":1}'::jsonb", "document_sha256 = repeat('c', 64)", "engine_version = 'x'", "revision = 7"]) {
      await expect(
        live.db.query(`update appraisal_score_snapshots set ${change} where appraisal_id = $1 and score_type = 'FINAL'`, [appraisalId])
      ).rejects.toThrow(/final_score_snapshot_immutable/);
    }
    await expect(
      live.db.query(`update appraisal_score_snapshots set superseded_reason = 'RESUBMITTED' where appraisal_id = $1`, [appraisalId])
    ).rejects.toThrow(/final_score_snapshot_immutable|superseded_reason_check/);
    expect(await finals()).toEqual([[1, 80.6, true, null, null]]);
  });

  it("forward moves into and through the sign-off stages keep the FINAL current", async () => {
    for (const status of ["PENDING_SIGNOFF", "HR_REVIEW"]) {
      await setStatus(status);
      expect(await finals()).toEqual([[1, 80.6, true, null, null]]);
    }
    await setStatus("PENDING_SIGNOFF");
  });

  it("returning from PENDING_SIGNOFF (dispute, cancel, decline, expiry) supersedes it as SIGNOFF_WITHDRAWN, once", async () => {
    await setStatus("MANAGER_REVIEW");
    expect(await finals()).toEqual([[1, 80.6, false, "SIGNOFF_WITHDRAWN", "system:workflow"]]);
    await expect(
      live.db.query(`update appraisal_score_snapshots set superseded_reason = 'RESUBMITTED' where appraisal_id = $1`, [appraisalId])
    ).rejects.toThrow(/final_score_snapshot_immutable/);
  });

  it("a resubmission adds revision 2; revision 1 stays as history", async () => {
    await insertFinal(2, 77.4);
    expect(await finals()).toEqual([
      [1, 80.6, false, "SIGNOFF_WITHDRAWN", "system:workflow"],
      [2, 77.4, true, null, null],
    ]);
  });

  it("an agreement records the snapshot it was sent with; an unknown snapshot id is refused", async () => {
    const current = await live.db.query<{ id: string }>(
      `select id from appraisal_score_snapshots where appraisal_id = $1 and score_type = 'FINAL' and superseded_at is null`,
      [appraisalId]
    );
    await live.db.query(
      `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status, score_snapshot_id) values ($1, 'si-1', 'CANCELLED', $2)`,
      [appraisalId, current.rows[0].id]
    );
    await expect(
      live.db.query(
        `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status, score_snapshot_id) values ($1, 'si-2', 'CANCELLED', gen_random_uuid())`,
        [appraisalId]
      )
    ).rejects.toThrow(/foreign key/);
  });

  it("any other backwards move (here HR reopening to planning) supersedes as APPRAISAL_REOPENED", async () => {
    await setStatus("PENDING_SIGNOFF");
    await setStatus("HR_REVIEW");
    await setStatus("IN_PROGRESS");
    expect((await finals()).at(-1)).toEqual([2, 77.4, false, "APPRAISAL_REOPENED", "system:workflow"]);
  });

  it("a MIDYEAR row and other appraisals are untouched by the trigger", async () => {
    const other = await live.db.query<{ id: string }>(`
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, status)
      select id, 'SI-MGR', 'SI-EMP', 'annual', 'PENDING_SIGNOFF' from appraisal_cycles where name = 'Integrity cycle' returning id`);
    const otherId = other.rows[0].id;
    await live.db.query(
      `insert into appraisal_score_snapshots (appraisal_id, score_type, is_management_track, total_points, components, inputs, engine_version)
       values ($1, 'FINAL', false, 70, '[]'::jsonb, '{}'::jsonb, 'v'), ($1, 'MIDYEAR', false, 60, '[]'::jsonb, '{}'::jsonb, 'v')`,
      [otherId]
    );
    await setStatus("SELF_ASSESSMENT");
    const rows = await live.db.query<{ score_type: string; current: boolean }>(
      `select score_type, superseded_at is null as current from appraisal_score_snapshots where appraisal_id = $1 order by score_type`,
      [otherId]
    );
    expect(rows.rows).toEqual([
      { score_type: "FINAL", current: true },
      { score_type: "MIDYEAR", current: true },
    ]);
    await live.db.query(`update appraisals set status = 'MANAGER_REVIEW' where id = $1`, [otherId]);
    const after = await live.db.query<{ score_type: string; current: boolean }>(
      `select score_type, superseded_at is null as current from appraisal_score_snapshots where appraisal_id = $1 order by score_type`,
      [otherId]
    );
    expect(after.rows).toEqual([
      { score_type: "FINAL", current: false },
      { score_type: "MIDYEAR", current: true },
    ]);
  });

  it("supersede_final_score_on_reopen cannot be called by anon or authenticated", async () => {
    const privs = await live.db.query<{ grantee: string; allowed: boolean }>(
      `select r as grantee, has_function_privilege(r, 'public.supersede_final_score_on_reopen()', 'execute') as allowed
       from unnest(array['anon', 'authenticated']) as r order by r`
    );
    expect(privs.rows).toEqual([
      { grantee: "anon", allowed: false },
      { grantee: "authenticated", allowed: false },
    ]);
  });

  it("workplan_items.mgr_assessment accepts only ACCEPTED, OVERRIDDEN or NULL", async () => {
    const wp = await live.db.query<{ id: string }>(`insert into workplans (appraisal_id) values ($1) returning id`, [appraisalId]);
    const item = (assessment: string | null) =>
      live.db.query(
        `insert into workplan_items (workplan_id, major_task, weight, mgr_assessment) values ($1, 'Objective', 100, $2)`,
        [wp.rows[0].id, assessment]
      );
    await item("ACCEPTED");
    await item("OVERRIDDEN");
    await item(null);
    await expect(item("accepted")).rejects.toThrow(/workplan_items_mgr_assessment_check/);
  });
});

describe("HR corrections (0084) on synthetic rows", () => {
  const HR = "00000000-0000-4000-8000-0000000000c4";
  let held: string;
  let returned: string;
  const open = (appraisalId: string, issue: string, returnToSupervisor: boolean, reason = "Rating for objective two is wrong") =>
    live.db
      .query<{ r: { ok: boolean; code?: string; id?: string; returned?: boolean } }>(
        `select open_appraisal_correction($1, $2, $3, null, 'SUPERVISOR', 'HC-MGR', $4, $5) as r`,
        [appraisalId, issue, reason, returnToSupervisor, HR]
      )
      .then((res) => res.rows[0].r);
  const resolve = (correctionId: string, note: string) =>
    live.db
      .query<{ r: { ok: boolean; code?: string } }>(`select resolve_appraisal_correction($1, $2, $3) as r`, [correctionId, note, HR])
      .then((res) => res.rows[0].r);
  const statusOf = (appraisalId: string) =>
    live.db.query<{ status: string }>(`select status from appraisals where id = $1`, [appraisalId]).then((r) => r.rows[0].status);
  const corrections = (appraisalId: string) =>
    live.db
      .query<{ status: string; original_status: string; returned_to_status: string | null; agreement_id: string | null; score_snapshot_id: string | null }>(
        `select status, original_status, returned_to_status, agreement_id, score_snapshot_id from appraisal_corrections
         where appraisal_id = $1 order by raised_at`,
        [appraisalId]
      )
      .then((r) => r.rows);
  const audit = (appraisalId: string) =>
    live.db
      .query<{ action_type: string }>(`select action_type from appraisal_audit where appraisal_id = $1 order by acted_at, action_type`, [appraisalId])
      .then((r) => r.rows.map((x) => x.action_type));

  async function signedAppraisal(employee: string) {
    const a = await live.db.query<{ id: string }>(
      `insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, status)
       select id, $1, 'HC-MGR', 'annual', 'HR_REVIEW' from appraisal_cycles where name = 'Correction cycle' returning id`,
      [employee]
    );
    const id = a.rows[0].id;
    const snap = await live.db.query<{ id: string }>(
      `insert into appraisal_score_snapshots (appraisal_id, score_type, revision, is_management_track, total_points, components, inputs, engine_version)
       values ($1, 'FINAL', 1, false, 81, '[]'::jsonb, '{}'::jsonb, 'summary-calc/v2') returning id`,
      [id]
    );
    await live.db.query(
      `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status, score_snapshot_id) values ($1, $2, 'SIGNED', $3)`,
      [id, `hc-${employee}`, snap.rows[0].id]
    );
    return id;
  }

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('HC-EMP1', 'Correction One'), ('HC-EMP2', 'Correction Two'), ('HC-MGR', 'Correction Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Correction cycle', 'annual', '2035', '2035-01-01', '2035-12-31', 'open');
    `);
    held = await signedAppraisal("HC-EMP1");
    returned = await signedAppraisal("HC-EMP2");
  });

  it.each([
    "open_appraisal_correction(uuid, text, text, text, text, text, boolean, text)",
    "resolve_appraisal_correction(uuid, text, text)",
  ])("%s is executable by the service role only", async (signature) => {
    const privs = await live.db.query<{ grantee: string; allowed: boolean }>(
      `select r as grantee, has_function_privilege(r, $1, 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
      [`public.${signature}`]
    );
    expect(privs.rows).toEqual([
      { grantee: "anon", allowed: false },
      { grantee: "authenticated", allowed: false },
      { grantee: "service_role", allowed: true },
    ]);
  });

  it("anon and authenticated cannot read or write the corrections table", async () => {
    const privs = await live.db.query<{ grantee: string; allowed: boolean }>(
      `select r as grantee, has_table_privilege(r, 'public.appraisal_corrections', 'select, insert, update, delete') as allowed
       from unnest(array['anon', 'authenticated']) as r order by r`
    );
    expect(privs.rows).toEqual([
      { grantee: "anon", allowed: false },
      { grantee: "authenticated", allowed: false },
    ]);
  });

  it("recording a correction keeps the appraisal in HR Review and captures the signed agreement and FINAL revision", async () => {
    const r = await open(held, "ASSESSMENT", false);
    expect(r).toMatchObject({ ok: true, returned: false });
    expect(await statusOf(held)).toBe("HR_REVIEW");
    const [row] = await corrections(held);
    expect(row).toMatchObject({ status: "OPEN", original_status: "HR_REVIEW", returned_to_status: null });
    expect(row.agreement_id).not.toBeNull();
    expect(row.score_snapshot_id).not.toBeNull();
    expect(await audit(held)).toContain("correction_opened");
  });

  it("only one correction can be open on an appraisal", async () => {
    expect(await open(held, "ADMINISTRATIVE", false)).toMatchObject({ ok: false, code: "CORRECTION_ALREADY_OPEN" });
    expect(await corrections(held)).toHaveLength(1);
  });

  it("an appraisal with an open correction cannot become COMPLETE, by any writer", async () => {
    await expect(live.db.query(`update appraisals set status = 'COMPLETE' where id = $1`, [held])).rejects.toThrow(/CORRECTION_OPEN/);
    expect(await statusOf(held)).toBe("HR_REVIEW");
  });

  it("resolving needs a note; once resolved the appraisal can complete and the correction stays as history", async () => {
    const [{ id }] = (await live.db.query<{ id: string }>(`select id from appraisal_corrections where appraisal_id = $1`, [held])).rows;
    expect(await resolve(id, "short")).toMatchObject({ ok: false, code: "NOTE_REQUIRED" });
    expect(await resolve(id, "Supervisor confirmed the rating with HR")).toMatchObject({ ok: true });
    expect(await resolve(id, "Supervisor confirmed the rating with HR")).toMatchObject({ ok: false, code: "ALREADY_RESOLVED" });
    await live.db.query(`update appraisals set status = 'COMPLETE' where id = $1`, [held]);
    expect(await corrections(held)).toEqual([expect.objectContaining({ status: "RESOLVED" })]);
    expect(await audit(held)).toEqual(expect.arrayContaining(["correction_opened", "correction_resolved"]));
  });

  it("only assessment and signature issues can be returned; a refused return records nothing", async () => {
    for (const issue of ["ADMINISTRATIVE", "DATA_INTEGRITY"]) {
      expect(await open(returned, issue, true)).toMatchObject({ ok: false, code: "RETURN_NOT_ALLOWED" });
    }
    expect(await corrections(returned)).toEqual([]);
    expect(await statusOf(returned)).toBe("HR_REVIEW");
  });

  it("a return moves to MANAGER_REVIEW, supersedes the FINAL as APPRAISAL_REOPENED and leaves the signed agreement as it was", async () => {
    const before = (await live.db.query(`select * from appraisal_agreements where appraisal_id = $1`, [returned])).rows;
    expect(await open(returned, "ASSESSMENT", true)).toMatchObject({ ok: true, returned: true });
    expect(await statusOf(returned)).toBe("MANAGER_REVIEW");
    expect(await corrections(returned)).toEqual([expect.objectContaining({ status: "OPEN", returned_to_status: "MANAGER_REVIEW" })]);
    const finals = await live.db.query<{ current: boolean; reason: string | null }>(
      `select superseded_at is null as current, superseded_reason as reason from appraisal_score_snapshots
       where appraisal_id = $1 and score_type = 'FINAL'`,
      [returned]
    );
    expect(finals.rows).toEqual([{ current: false, reason: "APPRAISAL_REOPENED" }]);
    expect((await live.db.query(`select * from appraisal_agreements where appraisal_id = $1`, [returned])).rows).toEqual(before);
  });

  it("a returned correction cannot be resolved until the appraisal is back in HR Review", async () => {
    const [{ id }] = (await live.db.query<{ id: string }>(`select id from appraisal_corrections where appraisal_id = $1`, [returned])).rows;
    expect(await resolve(id, "Corrected and signed again by everyone")).toMatchObject({ ok: false, code: "NOT_BACK_IN_HR_REVIEW" });
  });

  it("a correction cannot be raised outside HR Review", async () => {
    expect(await open(returned, "ASSESSMENT", false)).toMatchObject({ ok: false, code: "STATUS_MISMATCH", current: "MANAGER_REVIEW" });
  });

  it("the table refuses unknown issue types and short reasons", async () => {
    await expect(
      live.db.query(
        `insert into appraisal_corrections (appraisal_id, issue_type, reason, original_status, next_responsible_role, raised_by)
         values ($1, 'OTHER', 'A long enough reason', 'HR_REVIEW', 'HR', 'x')`,
        [held]
      )
    ).rejects.toThrow(/appraisal_corrections_issue_type_check/);
    await expect(
      live.db.query(
        `insert into appraisal_corrections (appraisal_id, issue_type, reason, original_status, next_responsible_role, raised_by)
         values ($1, 'ADMINISTRATIVE', 'short', 'HR_REVIEW', 'HR', 'x')`,
        [held]
      )
    ).rejects.toThrow(/appraisal_corrections_reason_check/);
  });
});

describe("operations and notifications (0085) on synthetic rows", () => {
  let appraisalId: string;
  const claim = (trigger: string) =>
    live.db
      .query<{ r: { ok: boolean; code?: string; id?: string; interrupted?: number } }>(`select claim_employee_sync_run($1, 30) as r`, [trigger])
      .then((res) => res.rows[0].r);
  const rejects = async (sql: string, params: unknown[] = []) => {
    let message = "";
    try {
      await live.db.query(sql, params);
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    return message;
  };

  beforeAll(async () => {
    await live.db.exec(`
      insert into employees (employee_id, full_name) values ('OP-EMP', 'Operations Employee'), ('OP-MGR', 'Operations Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Operations cycle', 'annual', '2039', '2039-01-01', '2039-12-31', 'draft');
    `);
    const a = await live.db.query<{ id: string }>(
      `insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type)
       select id, 'OP-EMP', 'OP-MGR', 'annual' from appraisal_cycles where name = 'Operations cycle' returning id`
    );
    appraisalId = a.rows[0].id;
  });

  it("claim_employee_sync_run is executable by the service role only", async () => {
    const privs = await live.db.query<{ grantee: string; allowed: boolean }>(
      `select r as grantee, has_function_privilege(r, 'public.claim_employee_sync_run(text, integer)', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`
    );
    expect(privs.rows).toEqual([
      { grantee: "anon", allowed: false },
      { grantee: "authenticated", allowed: false },
      { grantee: "service_role", allowed: true },
    ]);
  });

  it("anon and authenticated cannot read the notification sweep marker; it starts at migration time", async () => {
    const privs = await live.db.query<{ allowed: boolean }>(
      `select bool_or(has_table_privilege(r, 'public.notification_outbox_state', 'select')) as allowed
       from unnest(array['anon', 'authenticated']) as r`
    );
    expect(privs.rows[0].allowed).toBe(false);
    const state = await live.db.query<{ n: number; has_from: boolean }>(
      `select count(*)::int as n, bool_and(sweep_from is not null) as has_from from notification_outbox_state`
    );
    expect(state.rows[0]).toEqual({ n: 1, has_from: true });
  });

  it("an in-app notification can be addressed to an employee without an app_users row", async () => {
    await live.db.query(
      `insert into app_notifications (recipient_employee_id, type, title, body, dedupe_key) values ('OP-EMP', 'appraisal.completed', 'Done', 'Done', 'T:op-1')`
    );
    const rows = await live.db.query<{ user_id: string | null }>(`select user_id from app_notifications where recipient_employee_id = 'OP-EMP'`);
    expect(rows.rows).toEqual([{ user_id: null }]);
  });

  it("a notification needs a recipient", async () => {
    expect(await rejects(`insert into app_notifications (type, title, body) values ('appraisal.completed', 'x', 'x')`)).toMatch(
      /app_notifications_recipient_check/
    );
  });

  it("one notification per recipient per business event", async () => {
    expect(
      await rejects(
        `insert into app_notifications (recipient_employee_id, type, title, body, dedupe_key) values ('OP-EMP', 'appraisal.completed', 'Again', 'Again', 'T:op-1')`
      )
    ).toMatch(/duplicate key|app_notifications_employee_dedupe/);
    await live.db.query(
      `insert into app_notifications (recipient_employee_id, type, title, body, dedupe_key) values ('OP-MGR', 'appraisal.completed', 'Done', 'Done', 'T:op-1')`
    );
    await live.db.query(
      `insert into app_notifications (recipient_employee_id, type, title, body) values ('OP-EMP', 'system.announcement', 'a', 'a'), ('OP-EMP', 'system.announcement', 'b', 'b')`
    );
    const n = await live.db.query<{ n: number }>(`select count(*)::int as n from app_notifications where dedupe_key = 'T:op-1'`);
    expect(n.rows[0].n).toBe(2);
  });

  it("the delivery ledger accepts signer and HR recipients and nothing else", async () => {
    const insert = (role: string, key: string) =>
      live.db.query(
        `insert into appraisal_notification_deliveries (appraisal_id, recipient_employee_id, recipient_role, notification_kind, reminder_key, scheduled_for)
         values ($1, 'OP-MGR', $2, 'EVENT_SIGNATURE_REQUIRED', $3, current_date)`,
        [appraisalId, role, key]
      );
    await insert("signer", "EVENT:signer");
    await insert("hr", "EVENT:hr");
    let message = "";
    try {
      await insert("boss", "EVENT:boss");
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toMatch(/appraisal_notification_deliveries_role_check/);
  });

  it("only one synchronisation run at a time; a run without progress is marked interrupted and a new one starts", async () => {
    const first = await claim("cron");
    expect(first).toMatchObject({ ok: true, interrupted: 0 });
    const second = await claim("manual");
    expect(second).toMatchObject({ ok: false, code: "RUN_IN_PROGRESS", running_id: first.id });

    await live.db.query(`update employee_sync_log set heartbeat_at = now() - interval '2 hours', triggered_at = now() - interval '2 hours' where id = $1`, [first.id]);
    const third = await claim("manual");
    expect(third).toMatchObject({ ok: true, interrupted: 1 });
    const old = await live.db.query<{ status: string; error_message: string; completed_at: string | null }>(
      `select status, error_message, completed_at from employee_sync_log where id = $1`,
      [first.id]
    );
    expect(old.rows[0].status).toBe("interrupted");
    expect(old.rows[0].error_message).toMatch(/^INTERRUPTED/);
    expect(old.rows[0].completed_at).not.toBeNull();

    await live.db.query(`update employee_sync_log set status = 'completed', completed_at = now() where id = $1`, [third.id]);
  });

  it("refuses an unknown trigger and unknown run statuses", async () => {
    expect(await rejects(`select claim_employee_sync_run('webhook', 30)`)).toMatch(/SYNC_TRIGGER_INVALID/);
    expect(await rejects(`insert into employee_sync_log (triggered_by, status) values ('manual', 'done')`)).toMatch(
      /employee_sync_log_status_check/
    );
  });

  it.each([
    ["draft", "open", true],
    ["open", "draft", false],
    ["open", "closed", true],
    ["closed", "open", true],
    ["closed", "archived", true],
    ["archived", "open", false],
  ])("cycle status %s → %s allowed: %s", async (from, to, allowed) => {
    await live.db.query(`alter table appraisal_cycles disable trigger trg_guard_cycle_status_transition`);
    await live.db.query(`update appraisal_cycles set status = $1 where name = 'Operations cycle'`, [from]);
    await live.db.query(`alter table appraisal_cycles enable trigger trg_guard_cycle_status_transition`);
    const message = await rejects(`update appraisal_cycles set status = $1 where name = 'Operations cycle'`, [to]);
    if (allowed) expect(message).toBe("");
    else expect(message).toMatch(/CYCLE_TRANSITION_INVALID/);
  });

  it("one cycle per fiscal year", async () => {
    expect(
      await rejects(
        `insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
         values ('Operations cycle 2', 'annual', '2039', '2039-01-01', '2039-12-31', 'draft')`
      )
    ).toMatch(/appraisal_cycles_one_per_fiscal_year|duplicate key/);
  });
});

describe("retired reset script (supabase/admin/reset_appraisal_data.sql)", () => {
  it("refuses to run without the session confirmation and leaves every row in place", async () => {
    const script = fs.readFileSync(path.join(process.cwd(), "supabase/admin/reset_appraisal_data.sql"), "utf8");
    const counts = () =>
      live.db
        .query(`select (select count(*) from appraisals) as a, (select count(*) from appraisal_cycles) as c`)
        .then((r) => r.rows[0]);
    const before = await counts();
    expect(Number((before as { a: number }).a)).toBeGreaterThan(0);
    await expect(live.db.exec(script)).rejects.toThrow(/reset_appraisal_data refused/);
    expect(await counts()).toEqual(before);
  });
});

describe("scratch database isolation", () => {
  // Booting a fresh PGlite instance takes several seconds when the full suite runs in parallel.
  it("runs in memory with the Supabase shim roles", async () => {
    const db = await createScratchDb();
    try {
      const roles = await db.query<{ rolname: string }>(
        `select rolname from pg_roles where rolname in ('anon','authenticated','service_role') order by 1`
      );
      expect(roles.rows.map((r) => r.rolname)).toEqual(["anon", "authenticated", "service_role"]);
    } finally {
      await db.close();
    }
  }, PGLITE_BOOT_TIMEOUT_MS);
});
