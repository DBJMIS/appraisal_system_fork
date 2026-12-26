/**
 * Runs the read-only schema comparison extract against a local migration replay.
 * Never connects to a real database.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { replayMigrations } from "./replay-migrations.mjs";

const sql = readFileSync(resolve("supabase/preflight/schema-comparison.sql"), "utf8");
const { db, results } = await replayMigrations({ stopOnError: true });
const failed = results.filter((row) => row.status !== "applied");
if (failed.length) {
  console.error(failed);
  process.exit(1);
}

const output = await db.exec(sql);
const table = output.find((result) => result.fields?.some((field) => field.name === "section"));
if (!table) {
  console.error("schema comparison returned no result set");
  process.exit(1);
}

const counts = {};
for (const row of table.rows) counts[row.section] = (counts[row.section] ?? 0) + 1;
const text = JSON.stringify(table.rows);
const leaked = /postgres(ql)?:\/\/|eyJ[A-Za-z0-9_-]{20,}/.test(text);
console.log(JSON.stringify({ rows: table.rows.length, counts, leaked }, null, 2));
await db.close();
if (leaked) process.exit(1);
