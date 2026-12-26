import { createRequire } from "node:module";
import { resolve } from "node:path";
import { ROOT } from "../guard.mjs";
import { PG_PACKAGE, PG_PORT, DB_NAME } from "./paths.mjs";

function loadPg() {
  for (const pkg of [resolve(ROOT, "package.json"), PG_PACKAGE]) {
    try {
      return createRequire(pkg)("pg");
    } catch {}
  }
  throw new Error("The pg package is required for Docker-free UAT. Run npm install pg --save-dev.");
}

export function pgClient(database = DB_NAME) {
  const { Client } = loadPg();
  return new Client({ host: "127.0.0.1", port: PG_PORT, user: "postgres", database });
}

export async function withDb(database, fn) {
  const client = pgClient(database);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}
