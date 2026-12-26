/**
 * Isolated UAT setup. Never reads .env and never connects to production.
 * Docker is not required. Uses a portable local Postgres stack when present,
 * or an approved remote non-production database.
 *
 *   npm run uat:setup
 */
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  ROOT,
  assertIsolatedUatEnv,
  assertNotProduction,
  loadUatEnv,
} from "./guard.mjs";
import { listMigrations } from "../db/replay-migrations.mjs";
import { localStackAvailable, ensurePostgres, recreateDatabase, startApiProcesses, waitForApi } from "./local/stack.mjs";
import { applySchemaAndSeed, validateLocalDatabase } from "./local/apply.mjs";
import { serviceRoleKey } from "./local/jwt.mjs";
import { withDb } from "./local/db.mjs";

const ENV_PATH = resolve(ROOT, ".env.uat");
const EXAMPLE_PATH = resolve(ROOT, ".env.uat.example");
const SEED_PATH = resolve(ROOT, "supabase/scripts/uat_seed.sql");

function writeEnv(values) {
  const example = readFileSync(EXAMPLE_PATH, "utf8");
  const lines = example.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return line;
    const key = trimmed.slice(0, trimmed.indexOf("=")).trim();
    return Object.prototype.hasOwnProperty.call(values, key) ? `${key}=${values[key] ?? ""}` : line;
  });
  for (const [key, value] of Object.entries(values)) {
    if (!lines.some((line) => line.startsWith(`${key}=`))) lines.push(`${key}=${value ?? ""}`);
  }
  writeFileSync(ENV_PATH, `${lines.join("\n")}\n`, "utf8");
}

function randomSecret() {
  return randomBytes(32).toString("base64url");
}

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex");
  return `${salt}:${hash}`;
}

function remoteHost(env) {
  try {
    return new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname;
  } catch {
    return "";
  }
}

async function applyRemoteSql(databaseUrl, sql, label) {
  assertNotProduction(databaseUrl, "UAT_DATABASE_URL");
  const { createRequire } = await import("node:module");
  const require = createRequire(resolve(ROOT, "package.json"));
  let Client;
  try {
    ({ Client } = require("pg"));
  } catch {
    throw new Error("Remote schema apply needs the pg package. Run npm install pg --save-dev, then rerun npm run uat:setup.");
  }
  const client = new Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query(sql);
  } catch (error) {
    throw new Error(`${label} failed: ${error instanceof Error ? error.message : error}`);
  } finally {
    await client.end();
  }
}

async function setPasswords(env) {
  const password = env.UAT_SEED_PASSWORD;
  if (!password) throw new Error("UAT_SEED_PASSWORD is missing from .env.uat.");
  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let users = null;
  let error = null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await supabase
      .from("app_users")
      .select("id, email, is_active")
      .like("email", "uat.%@uat.invalid");
    users = result.data;
    error = result.error;
    if (!error) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (error) throw new Error(error.message || JSON.stringify(error));
  for (const user of users ?? []) {
    const { error: upsertErr } = await supabase.from("uat_login_credentials").upsert(
      {
        app_user_id: user.id,
        password_hash: hashPassword(password),
        is_active: user.is_active !== false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "app_user_id" }
    );
    if (upsertErr) throw new Error(upsertErr.message || JSON.stringify(upsertErr));
  }
  return (users ?? []).length;
}

function misAction(reason) {
  console.error(`Isolated UAT cannot start yet.

${reason}

Exact action required:
1. Authenticate the authorized Supabase account in this workspace, or sign in at https://supabase.com/dashboard.
2. Create or identify a free-tier non-production project. Do not use qvbjqzghoinghipiauyx.supabase.co.
3. Put that project's URL, service role key, and database URL into .env.uat. Keep UAT_ALLOWED_HOST equal to that project host.
4. Rerun npm run uat:setup.

Do not create a paid resource without approval. Do not start the application from the workstation .env file.`);
}

async function setupLocal(env) {
  ensurePostgres();
  const jwtSecret = env.UAT_JWT_SECRET || randomSecret();
  const password = env.UAT_SEED_PASSWORD || `Uat-${randomBytes(6).toString("hex")}`;
  const nextSecret = env.NEXTAUTH_SECRET || randomSecret();
  writeEnv({
    UAT_ENVIRONMENT: "isolated",
    UAT_ALLOWED_HOST: "127.0.0.1",
    UAT_JWT_SECRET: jwtSecret,
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey(jwtSecret),
    NEXTAUTH_URL: "http://localhost:3000",
    NEXTAUTH_SECRET: nextSecret,
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    ENABLE_UAT_CREDENTIALS: "true",
    NEXT_PUBLIC_ENABLE_UAT_CREDENTIALS: "true",
    UAT_SEED_PASSWORD: password,
    ALLOW_APPRAISAL_TEST_BYPASS: "false",
    NEXT_PUBLIC_ALLOW_APPRAISAL_TEST_BYPASS: "false",
  });
  const ready = loadUatEnv();
  assertIsolatedUatEnv(ready);
  console.log("Rebuilding isolated local UAT database dbj_uat on 127.0.0.1:54329. This is not production.");
  await recreateDatabase();
  await applySchemaAndSeed();
  startApiProcesses(ready.UAT_JWT_SECRET);
  await waitForApi();
  await withDb(undefined, async (client) => {
    await client.query("notify pgrst, 'reload schema'");
  });
  const report = await validateLocalDatabase();
  const { counts } = report;
  if (counts.employees < 19 || counts.users < 13 || counts.cycles !== 3 || counts.index_0079 < 1 || counts.leftover_active_users !== 0) {
    throw new Error(`Isolated UAT seed validation failed: ${JSON.stringify(counts)}`);
  }
  console.log(JSON.stringify({ isolation: "127.0.0.1:54329/dbj_uat", productionHost: false, ...counts }, null, 2));
  return ready;
}

async function setupRemote(env) {
  assertIsolatedUatEnv(env);
  if (!env.UAT_DATABASE_URL) {
    throw new Error("Approved remote UAT requires UAT_DATABASE_URL. The URL must not be production.");
  }
  assertNotProduction(env.UAT_DATABASE_URL, "UAT_DATABASE_URL");
  if (env.UAT_SCHEMA_READY !== "true") {
    for (const migration of listMigrations()) {
      console.log(`Applying ${migration.file}`);
      await applyRemoteSql(env.UAT_DATABASE_URL, migration.sql, migration.file);
    }
  }
  await applyRemoteSql(env.UAT_DATABASE_URL, readFileSync(SEED_PATH, "utf8"), "uat seed");
}

async function main() {
  let env = existsSync(ENV_PATH) ? loadUatEnv() : {};
  const host = remoteHost(env);
  const wantsRemote = Boolean(host) && !["127.0.0.1", "localhost"].includes(host);

  if (wantsRemote) {
    await setupRemote(env);
  } else if (localStackAvailable()) {
    env = await setupLocal(env);
  } else {
    misAction("No Docker-free local stack was found, and no approved remote non-production project is configured.");
    process.exit(2);
  }

  env = loadUatEnv();
  assertIsolatedUatEnv(env);
  const count = await setPasswords(env);
  console.log(`Isolated UAT database is ready. Passwords set for ${count} synthetic accounts.`);
  console.log("UAT application URL after start: http://localhost:3000");
  console.log("Account emails and the shared UAT password are in .env.uat. Do not commit that file.");
  console.log("Next: npm run uat:start");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
