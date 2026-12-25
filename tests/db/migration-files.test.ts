import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listMigrations, SUPABASE_MIGRATION_PATTERN } from "@/scripts/db/replay-migrations.mjs";
import { ADMIN_SCRIPTS, DESTRUCTIVE_ALLOWLIST, KNOWN_DUPLICATE_VERSIONS } from "@/scripts/db/baseline-register.mjs";

const migrations = listMigrations();

function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");
}

const DESTRUCTIVE_PATTERNS: Record<string, RegExp> = {
  truncate: /\btruncate\b/i,
  "drop table": /\bdrop\s+table\b/i,
  "delete from": /\bdelete\s+from\b/i,
  "drop column": /\bdrop\s+column\b/i,
};

describe("migration filenames", () => {
  it("every file parses to a Supabase version", () => {
    const unparseable = migrations.filter((m) => !SUPABASE_MIGRATION_PATTERN.test(m.file)).map((m) => m.file);
    expect(unparseable).toEqual([]);
  });

  it("no Supabase version is shared by more than one file, apart from registered duplicates", () => {
    const byVersion = new Map<string, string[]>();
    for (const m of migrations) {
      const version = m.version ?? m.file;
      byVersion.set(version, [...(byVersion.get(version) ?? []), m.file]);
    }
    const duplicates = Object.fromEntries([...byVersion.entries()].filter(([, files]) => files.length > 1));
    expect(duplicates).toEqual(KNOWN_DUPLICATE_VERSIONS);
  });
});

describe("destructive statements in active migrations", () => {
  const found: Record<string, string[]> = {};
  for (const m of migrations) {
    const sql = stripComments(m.sql);
    const kinds = Object.entries(DESTRUCTIVE_PATTERNS)
      .filter(([, re]) => re.test(sql))
      .map(([kind]) => kind);
    if (kinds.length) found[m.file] = kinds.sort();
  }

  it("only registered files contain data-destroying statements", () => {
    const expected = Object.fromEntries(
      Object.entries(DESTRUCTIVE_ALLOWLIST).map(([file, kinds]) => [file, Object.keys(kinds).sort()])
    );
    expect(found).toEqual(expected);
  });

  it("no active migration truncates tables", () => {
    const truncating = Object.entries(found)
      .filter(([, kinds]) => kinds.includes("truncate"))
      .map(([file]) => file);
    expect(truncating).toEqual([]);
  });
});

describe("administrative scripts outside the chain", () => {
  const adminDir = join(process.cwd(), "supabase", "admin");
  const adminFiles = readdirSync(adminDir).filter((f) => f.endsWith(".sql")).sort();

  it("every admin script is registered", () => {
    expect(adminFiles).toEqual(Object.keys(ADMIN_SCRIPTS).sort());
  });

  it.each(Object.entries(ADMIN_SCRIPTS))("%s refuses to run without its session confirmation", (file, { confirmation }) => {
    const sql = stripComments(readFileSync(join(adminDir, file), "utf8"));
    const guard = sql.indexOf(`current_setting('${confirmation}', true)`);
    const firstDestructive = Math.min(
      ...Object.values(DESTRUCTIVE_PATTERNS).map((re) => {
        const m = re.exec(sql);
        return m ? m.index : Infinity;
      })
    );
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(firstDestructive);
    expect(sql).toMatch(/RAISE EXCEPTION/);
  });

  it("no admin script is also present as a migration", () => {
    const migrationBodies = migrations.map((m) => stripComments(m.sql).replace(/\s+/g, " "));
    for (const file of adminFiles) {
      const body = stripComments(readFileSync(join(adminDir, file), "utf8")).replace(/\s+/g, " ");
      const truncateLine = /TRUNCATE [a-z_]+ CASCADE;/i.exec(body)?.[0];
      if (truncateLine) expect(migrationBodies.some((m) => m.includes(truncateLine))).toBe(false);
    }
  });
});
