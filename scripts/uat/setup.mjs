/**
 * Isolated UAT setup. Never reads .env and never connects to production.
 *
 *   npm run uat:setup
 */
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  ROOT,
  assertIsolatedUatEnv,
  assertNotProduction,
  loadUatEnv,
  parseEnv,
} from "./guard.mjs";
import { listMigrations } from "../db/replay-migrations.mjs";

const ENV_PATH = resolve(ROOT, ".env.uat");
const EXAMPLE_PATH = resolve(ROOT, ".env.uat.example");
const SEED_PATH = resolve(ROOT, "supabase/scripts/uat_seed.sql");
const PROJECT_ID = "dbj-ascend-uat";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
    ...options,
  });
  return result;
}

function dockerReady() {
  const result = run("docker", ["info"], { stdio: "pipe" });
  return result.status === 0;
}

function misAction() {
  console.error(`Isolated UAT cannot start yet.

Exact MIS action required:
1. Sign in as an administrator who can start Docker Desktop.
2. Start Docker Desktop: C:\\Program Files\\Docker\\Docker\\frontend\\Docker Desktop.exe
3. Wait until "docker info" succeeds.
4. Confirm this setup is authorized for an isolated non-production database.
5. From the project root, run: npm run uat:setup
6. Then run: npm run uat:start
7. Then run: npm run uat:verify

Do not start the application from the workstation .env file. That file points at production.`);
}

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
  return randomBytes(32).toString("base64");
}

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex");
  return `${salt}:${hash}`;
}

function supabaseBin() {
  return process.platform === "win32" ? "npx.cmd" : "npx";
}

function ensureLocalStack() {
  const status = run(supabaseBin(), ["supabase", "status", "-o", "env"], { stdio: "pipe" });
  if (status.status === 0 && /API_URL=/.test(status.stdout)) return parseEnv(status.stdout.replaceAll('"', ""));
  console.log("Starting the local isolated Supabase stack. This is not a production project.");
  const started = run(supabaseBin(), ["supabase", "start"], { stdio: "inherit" });
  if (started.status !== 0) {
    throw new Error("Local Supabase did not start. Confirm Docker is running, then rerun npm run uat:setup.");
  }
  const ready = run(supabaseBin(), ["supabase", "status", "-o", "env"], { stdio: "pipe" });
  if (ready.status !== 0) throw new Error("Could not read local Supabase status.");
  return parseEnv(ready.stdout.replaceAll('"', ""));
}

function dbContainerName() {
  const listed = run("docker", ["ps", "--format", "{{.Names}}"], { stdio: "pipe" });
  const names = (listed.stdout ?? "").split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  return names.find((name) => name === `supabase_db_${PROJECT_ID}` || name.startsWith("supabase_db_")) ?? null;
}

function applySql(sql, label) {
  const container = dbContainerName();
  if (!container) throw new Error("Local database container is not running.");
  const result = spawnSync(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { cwd: ROOT, encoding: "utf8", input: sql }
  );
  if (result.status !== 0) {
    throw new Error(`${label} failed: ${(result.stderr || result.stdout || "").trim()}`);
  }
}

function querySql(sql) {
  const container = dbContainerName();
  if (!container) throw new Error("Local database container is not running.");
  const result = spawnSync(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-tA", "-c", sql],
    { cwd: ROOT, encoding: "utf8" }
  );
  if (result.status !== 0) {
    throw new Error(`Query failed: ${(result.stderr || result.stdout || "").trim()}`);
  }
  return (result.stdout ?? "").trim();
}

function applyRemoteSql(databaseUrl, sql, label) {
  assertNotProduction(databaseUrl, "UAT_DATABASE_URL");
  const result = spawnSync(
    "docker",
    ["run", "--rm", "-i", "postgres:16", "psql", databaseUrl, "-v", "ON_ERROR_STOP=1"],
    { cwd: ROOT, encoding: "utf8", input: sql }
  );
  if (result.status !== 0) {
    throw new Error(`${label} failed: ${(result.stderr || result.stdout || "").trim()}`);
  }
}

async function setPasswords(env) {
  const password = env.UAT_SEED_PASSWORD;
  if (!password) throw new Error("UAT_SEED_PASSWORD is missing from .env.uat.");
  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: users, error } = await supabase
    .from("app_users")
    .select("id, email, is_active")
    .like("email", "uat.%@uat.invalid");
  if (error) throw new Error(error.message);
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
    if (upsertErr) throw new Error(upsertErr.message);
  }
  return (users ?? []).length;
}

async function main() {
  if (!dockerReady()) {
    misAction();
    process.exit(2);
  }

  let env = existsSync(ENV_PATH) ? loadUatEnv() : {};
  const wantsRemote = Boolean(env.NEXT_PUBLIC_SUPABASE_URL) && !["127.0.0.1", "localhost"].includes(
    (() => {
      try { return new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname; } catch { return ""; }
    })()
  );

  if (wantsRemote) {
    assertIsolatedUatEnv(env);
    if (!env.UAT_DATABASE_URL) {
      throw new Error("Approved remote UAT requires UAT_DATABASE_URL for schema and seed. The URL must not be production.");
    }
    assertNotProduction(env.UAT_DATABASE_URL, "UAT_DATABASE_URL");
    const schemaPresent = env.UAT_SCHEMA_READY === "true";
    if (!schemaPresent) {
      for (const migration of listMigrations()) {
        applyRemoteSql(env.UAT_DATABASE_URL, migration.sql, migration.file);
      }
    }
    applyRemoteSql(env.UAT_DATABASE_URL, readFileSync(SEED_PATH, "utf8"), "uat seed");
  } else {
    const local = ensureLocalStack();
    const apiUrl = local.API_URL || "http://127.0.0.1:54321";
    assertNotProduction(apiUrl, "local API");
    const password = env.UAT_SEED_PASSWORD || `Uat-${randomBytes(6).toString("hex")}`;
    const nextSecret = env.NEXTAUTH_SECRET || randomSecret();
    writeEnv({
      UAT_ENVIRONMENT: "isolated",
      UAT_ALLOWED_HOST: "127.0.0.1",
      NEXT_PUBLIC_SUPABASE_URL: apiUrl,
      SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "",
      NEXTAUTH_URL: "http://localhost:3000",
      NEXTAUTH_SECRET: nextSecret,
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      ENABLE_UAT_CREDENTIALS: "true",
      NEXT_PUBLIC_ENABLE_UAT_CREDENTIALS: "true",
      UAT_SEED_PASSWORD: password,
      ALLOW_APPRAISAL_TEST_BYPASS: "false",
      NEXT_PUBLIC_ALLOW_APPRAISAL_TEST_BYPASS: "false",
    });
    env = loadUatEnv();
    assertIsolatedUatEnv(env);

    const present = querySql("select to_regclass('public.employees') is not null");
    if (present !== "t") {
      for (const migration of listMigrations()) {
        console.log(`Applying ${migration.file}`);
        applySql(migration.sql, migration.file);
      }
    } else {
      console.log("Isolated schema already present. Skipping migration replay.");
    }
    applySql(readFileSync(SEED_PATH, "utf8"), "uat seed");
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
