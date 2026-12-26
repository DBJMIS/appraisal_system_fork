import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { listMigrations, replayMigrations } from "@/scripts/db/replay-migrations.mjs";

const PREFLIGHT = path.join(process.cwd(), "supabase", "preflight", "preflight.sql");
const sql = fs.readFileSync(PREFLIGHT, "utf8");

type Row = { check_id: string; area: string; result: string; detail: string };
type Db = Awaited<ReturnType<typeof replayMigrations>>["db"];

async function runPreflight(db: Db): Promise<Row[]> {
  const results = await db.exec(sql);
  const table = results.find((r) => r.fields.some((f) => f.name === "check_id"));
  if (!table) throw new Error("pre-flight returned no result set");
  return table.rows as unknown as Row[];
}

function byId(rows: Row[], id: string): Row {
  const row = rows.find((r) => r.check_id === id);
  if (!row) throw new Error(`check ${id} missing`);
  return row;
}

/** Comments and string/dollar-quoted literals removed, leaving only executable SQL keywords. */
function executableText(source: string): string {
  return source
    .replace(/--[^\n]*/g, " ")
    .replace(/\$q\$[\s\S]*?\$q\$/g, " ")
    .replace(/'(?:[^']|'')*'/g, " ");
}

describe("pre-flight script is read-only by construction", () => {
  it("runs inside a read-only transaction that is rolled back", () => {
    const text = executableText(sql).trim().toLowerCase();
    expect(text.startsWith("begin transaction isolation level repeatable read read only;")).toBe(true);
    expect(text.endsWith("rollback;")).toBe(true);
    expect(text.match(/\bbegin\b/g)).toHaveLength(1);
  });

  it("contains no statement that writes data, changes schema or permissions, or commits", () => {
    const writes =
      /\b(insert|update|delete|merge|upsert|create|alter|drop|truncate|grant|revoke|commit|copy|vacuum|reindex|cluster|refresh|call|lock|perform|execute|nextval|setval|set_config|pg_terminate_backend|pg_cancel_backend)\b|\bdo\s+\$/i;
    expect(executableText(sql)).not.toMatch(writes);
    const dynamic = [...sql.matchAll(/\$q\$([\s\S]*?)\$q\$/g)].map((m) => m[1]);
    expect(dynamic.length).toBeGreaterThan(0);
    for (const query of dynamic) {
      expect(query.trim().toLowerCase().startsWith("select")).toBe(true);
      expect(query.replace(/'(?:[^']|'')*'/g, " ")).not.toMatch(writes);
    }
  });

  it("returns aggregates only: never selects names, emails or identifiers of people", () => {
    const text = executableText(sql);
    expect(text).not.toMatch(/\b(full_name|first_name|last_name|display_name)\b/i);
    expect(text).not.toMatch(/string_agg\([^)]*\b(email|employee_id|appraisal_id|user_id)\b/i);
  });
});

describe("pre-flight against a database with every migration applied", () => {
  let db: Db;
  let rows: Row[];

  beforeAll(async () => {
    const replay = await replayMigrations();
    db = replay.db;
    rows = await runPreflight(db);
  }, 180_000);

  afterAll(async () => {
    await db?.close();
  });

  it("completes without error and reports only PASS, WARN or FAIL", () => {
    expect(rows.length).toBeGreaterThan(30);
    for (const row of rows) expect(["PASS", "WARN", "FAIL"]).toContain(row.result);
    expect(new Set(rows.map((r) => r.check_id)).size).toBe(rows.length);
  });

  it("reports every migration from 0069 onwards as applied", () => {
    for (const v of ["0069", "0070", "0071", "0072", "0073", "0074", "0075", "0076", "0077", "0078", "0079", "0080", "0081", "0082", "0083", "0084", "0085"]) {
      expect(byId(rows, `A6-${v}`)).toMatchObject({ result: "PASS", detail: `${v}: applied` });
    }
  });

  it("confirms the reconciled schema", () => {
    expect(byId(rows, "B1").result).toBe("PASS");
    expect(byId(rows, "B3").result).toBe("PASS");
    expect(byId(rows, "B6").result).toBe("PASS");
    expect(byId(rows, "B7").result).toBe("PASS");
  });

  it("finds no security issue once 0074 and 0077 have hardened RLS", () => {
    const security = rows.filter((r) => r.area === "security");
    expect(security.map((r) => r.check_id)).toEqual(["C1", "C2", "C3", "C4", "C5", "C6"]);
    for (const row of security) expect(row).toMatchObject({ result: "PASS" });
  });

  it("finds no data-integrity failure on a clean database except the missing admin", () => {
    const failures = rows.filter((r) => r.area === "data" && r.result === "FAIL").map((r) => r.check_id);
    const admins = byId(rows, "D10");
    expect(failures).toEqual(admins.result === "FAIL" ? ["D10"] : []);
  });

  it("counts appraisals HR could not finalise and unfrozen management tracks", async () => {
    expect(byId(rows, "D16")).toMatchObject({ result: "PASS", detail: expect.stringMatching(/^0 appraisal/) });
    expect(byId(rows, "D17")).toMatchObject({ result: "PASS", detail: expect.stringMatching(/^0 appraisal/) });
  });

  it("warns when an appraisal past planning has no frozen management track (D17)", async () => {
    await db.exec(`
      insert into employees (employee_id, full_name) values ('PF-D17', 'Preflight Track'), ('PF-D17M', 'Preflight Track Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Preflight track cycle', 'annual', '2041', '2041-01-01', '2041-12-31', 'open');
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, status, management_track)
        select id, 'PF-D17', 'PF-D17M', 'annual', 'IN_PROGRESS', null from appraisal_cycles where name = 'Preflight track cycle';
    `);
    const after = await runPreflight(db);
    expect(byId(after, "D17")).toMatchObject({ result: "WARN", detail: expect.stringMatching(/^1 appraisal/) });
  });

  it("leaves the database unchanged", async () => {
    const before = (await db.query<{ n: number }>("select count(*)::int as n from public.app_users")).rows[0].n;
    await runPreflight(db);
    const after = (await db.query<{ n: number }>("select count(*)::int as n from public.app_users")).rows[0].n;
    expect(after).toBe(before);
  });

  it("reports scoring data that would block or weaken sign-off (D14, D18-D21) and counts only current FINAL rows", async () => {
    for (const id of ["D14", "D18", "D19", "D20", "D21"]) {
      expect(byId(rows, id), id).toMatchObject({ result: "PASS", detail: expect.stringMatching(/^0 /) });
    }
    await db.exec(`
      insert into employees (employee_id, full_name) values ('PF-EMP', 'Preflight Employee'), ('PF-MGR', 'Preflight Manager');
      insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status)
        values ('Preflight cycle', 'annual', '2040', '2040-01-01', '2040-12-31', 'open');
      insert into appraisals (cycle_id, employee_id, manager_employee_id, review_type, management_track)
        select id, 'PF-EMP', 'PF-MGR', 'annual', false from appraisal_cycles where name = 'Preflight cycle';
    `);
    const id = (await db.query<{ id: string }>("select id from appraisals where employee_id = 'PF-EMP'")).rows[0].id;
    await db.query("update appraisals set status = 'MANAGER_REVIEW' where id = $1", [id]);
    const wp = (await db.query<{ id: string }>("insert into workplans (appraisal_id) values ($1) returning id", [id])).rows[0].id;
    await db.query("insert into workplan_items (workplan_id, major_task, weight, mgr_result) values ($1, 'Objective', 50, 120)", [wp]);
    await db.query("insert into appraisal_agreements (appraisal_id, adobe_agreement_id) values ($1, 'pf-1')", [id]);
    const snapshot = (revision: number, superseded: boolean) =>
      db.query(
        `insert into appraisal_score_snapshots (appraisal_id, score_type, revision, superseded_at, is_management_track, total_points, components, inputs, engine_version)
         values ($1, 'FINAL', $2, ${superseded ? "now()" : "null"}, false, 80, '[]'::jsonb, '{}'::jsonb, 'v')`,
        [id, revision]
      );
    await snapshot(1, true);
    await snapshot(2, false);

    const after = await runPreflight(db);
    for (const check of ["D14", "D18", "D19", "D20", "D21"]) {
      expect(byId(after, check), check).toMatchObject({ result: "WARN", detail: expect.stringMatching(/^1 /) });
    }
  });

  it("counts open HR corrections, and how many were returned to the supervisor (D22)", async () => {
    expect(byId(rows, "D22")).toMatchObject({ result: "PASS", detail: expect.stringMatching(/^0 open HR correction/) });
    const id = (await db.query<{ id: string }>("select id from appraisals limit 1")).rows[0].id;
    const correction = (returned: boolean, status: "OPEN" | "RESOLVED") =>
      db.query(
        `insert into appraisal_corrections (appraisal_id, issue_type, reason, original_status, returned_to_status,
           next_responsible_role, raised_by, status, resolved_by, resolved_at, resolution_note)
         values ($1, 'ASSESSMENT', 'Pre-flight synthetic correction', 'HR_REVIEW', $2, 'SUPERVISOR', 'pf-hr', $3,
           $4, $5, $6)`,
        status === "OPEN"
          ? [id, returned ? "MANAGER_REVIEW" : null, status, null, null, null]
          : [id, returned ? "MANAGER_REVIEW" : null, status, "pf-hr", new Date().toISOString(), "Resolved in the pre-flight test"]
      );
    await correction(true, "RESOLVED");
    await correction(true, "OPEN");
    const after = await runPreflight(db);
    expect(byId(after, "D22")).toMatchObject({
      result: "WARN",
      detail: expect.stringMatching(/^1 open HR correction\(s\), 1 of them returned to the supervisor/),
    });
  });

  it("reports duplicate cycles, abandoned synchronisation runs and stored signed PDF links (D23-D25)", async () => {
    for (const id of ["D23", "D24", "D25"]) expect(byId(rows, id).result, id).toBe("PASS");
    await db.query(
      `insert into employee_sync_log (triggered_by, triggered_at, status) values ('cron', now() - interval '2 hours', 'running')`
    );
    const appraisalId = (await db.query<{ id: string }>("select id from appraisals limit 1")).rows[0].id;
    await db.query(
      `insert into appraisal_agreements (appraisal_id, adobe_agreement_id, status, signed_pdf_url) values ($1, 'pf-f18', 'CANCELLED', 'https://example.invalid/signed')`,
      [appraisalId]
    );
    const after = await runPreflight(db);
    expect(byId(after, "D24")).toMatchObject({ result: "WARN", detail: expect.stringMatching(/^1 employee synchronisation run/) });
    expect(byId(after, "D25")).toMatchObject({ result: "WARN", detail: expect.stringMatching(/^1 agreement\(s\) still store/) });
    expect(byId(after, "D23").result).toBe("PASS");
  });
});

describe("pre-flight against a database at 0068 with Supabase migration history", () => {
  let db: Db;
  let rows: Row[];

  beforeAll(async () => {
    const pending = listMigrations()
      .filter((m) => Number(m.version) > 68)
      .map((m) => m.file);
    const replay = await replayMigrations({ exclude: pending });
    db = replay.db;
    const applied = [...new Set(listMigrations().filter((m) => Number(m.version) <= 68).map((m) => m.version))];
    await db.exec(`
      create schema supabase_migrations;
      create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
      insert into supabase_migrations.schema_migrations (version, name)
        values ${applied.map((v) => `('${v}', 'm${v}')`).join(", ")};
    `);
    rows = await runPreflight(db);
  }, 180_000);

  afterAll(async () => {
    await db?.close();
  });

  it("passes the baseline and lists 0069-0083 as pending, not failed", () => {
    expect(byId(rows, "A1").result).toBe("PASS");
    expect(byId(rows, "A2").result).toBe("PASS");
    expect(byId(rows, "A3").result).toBe("WARN");
    expect(byId(rows, "A3").detail).toContain("0069");
    expect(byId(rows, "A3").detail).toContain("0081");
    expect(byId(rows, "A4").result).toBe("PASS");
    expect(byId(rows, "A6-0070")).toMatchObject({ result: "WARN", detail: expect.stringContaining("expected marker absent") });
    expect(byId(rows, "A6-0081")).toMatchObject({ result: "WARN", detail: expect.stringContaining("expected marker absent") });
    expect(byId(rows, "A3").detail).toContain("0082");
    expect(byId(rows, "A6-0082")).toMatchObject({ result: "WARN", detail: expect.stringContaining("expected marker absent") });
    expect(byId(rows, "A3").detail).toContain("0083");
    expect(byId(rows, "A6-0083")).toMatchObject({ result: "WARN", detail: expect.stringContaining("expected marker absent") });
    expect(byId(rows, "D21")).toMatchObject({ result: "PASS", detail: expect.stringContaining("0083 not applied") });
    expect(byId(rows, "A3").detail).toContain("0084");
    expect(byId(rows, "A6-0084")).toMatchObject({ result: "WARN", detail: expect.stringContaining("expected marker absent") });
    expect(byId(rows, "D22")).toMatchObject({ result: "PASS", detail: expect.stringContaining("0084 not applied") });
    expect(byId(rows, "A3").detail).toContain("0085");
    expect(byId(rows, "A6-0085")).toMatchObject({ result: "WARN", detail: expect.stringContaining("expected marker absent") });
    expect(byId(rows, "D24").result).toBe("PASS");
    expect(byId(rows, "D25").result).toBe("PASS");
    expect(byId(rows, "D16").result).toBe("PASS");
    expect(byId(rows, "D17")).toMatchObject({ result: "WARN", detail: expect.stringContaining("0082 not applied") });
  });

  it("explains the absent pre-0080 and pre-0081 objects instead of failing", () => {
    expect(byId(rows, "B1")).toMatchObject({ result: "WARN" });
    expect(byId(rows, "B1").detail).toContain("0080");
    expect(byId(rows, "B7")).toMatchObject({ result: "WARN" });
    expect(byId(rows, "D14").result).toBe("PASS");
    for (const id of ["D18", "D19", "D20"]) expect(byId(rows, id).result, id).toBe("PASS");
  });

  it("fails when a recorded migration's object is missing", async () => {
    await db.exec("insert into supabase_migrations.schema_migrations (version) values ('0070')");
    try {
      const after = await runPreflight(db);
      expect(byId(after, "A6-0070")).toMatchObject({ result: "FAIL" });
    } finally {
      await db.exec("delete from supabase_migrations.schema_migrations where version = '0070'");
    }
  });

  it("fails when a baseline version is missing from history", async () => {
    await db.exec("delete from supabase_migrations.schema_migrations where version = '0042'");
    try {
      const after = await runPreflight(db);
      expect(byId(after, "A2")).toMatchObject({ result: "FAIL", detail: expect.stringContaining("0042") });
    } finally {
      await db.exec("insert into supabase_migrations.schema_migrations (version) values ('0042')");
    }
  });
});
