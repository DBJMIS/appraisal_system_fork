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
    for (const v of ["0069", "0070", "0071", "0072", "0073", "0074", "0075", "0076", "0077", "0078", "0079", "0080", "0081", "0082"]) {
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

  it("leaves the database unchanged", async () => {
    const before = (await db.query<{ n: number }>("select count(*)::int as n from public.app_users")).rows[0].n;
    await runPreflight(db);
    const after = (await db.query<{ n: number }>("select count(*)::int as n from public.app_users")).rows[0].n;
    expect(after).toBe(before);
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

  it("passes the baseline and lists 0069-0082 as pending, not failed", () => {
    expect(byId(rows, "A1").result).toBe("PASS");
    expect(byId(rows, "A2").result).toBe("PASS");
    expect(byId(rows, "A3").result).toBe("WARN");
    expect(byId(rows, "A3").detail).toContain("0069");
    expect(byId(rows, "A3").detail).toContain("0081");
    expect(byId(rows, "A4").result).toBe("PASS");
    expect(byId(rows, "A6-0070")).toMatchObject({ result: "WARN", detail: "0070: not applied yet" });
    expect(byId(rows, "A6-0081")).toMatchObject({ result: "WARN", detail: "0081: not applied yet" });
    expect(byId(rows, "A3").detail).toContain("0082");
    expect(byId(rows, "A6-0082")).toMatchObject({ result: "WARN", detail: "0082: not applied yet" });
    expect(byId(rows, "D16").result).toBe("PASS");
    expect(byId(rows, "D17").detail).toContain("0082 not applied");
  });

  it("explains the absent pre-0080 and pre-0081 objects instead of failing", () => {
    expect(byId(rows, "B1")).toMatchObject({ result: "WARN" });
    expect(byId(rows, "B1").detail).toContain("0080");
    expect(byId(rows, "B7")).toMatchObject({ result: "WARN" });
    expect(byId(rows, "D14").result).toBe("PASS");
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
