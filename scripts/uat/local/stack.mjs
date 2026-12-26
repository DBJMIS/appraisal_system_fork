import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  API_PORT,
  DB_NAME,
  LOCAL_ROOT,
  MOCK_PORT,
  PG_CTL,
  PG_DATA,
  PG_PORT,
  POSTGREST,
  POSTGREST_PORT,
  RUNTIME_DIR,
} from "./paths.mjs";
import { withDb } from "./db.mjs";

function running(pidFile) {
  if (!existsSync(pidFile)) return false;
  const pid = Number(readFileSync(pidFile, "utf8"));
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function savePid(name, pid) {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  writeFileSync(join(RUNTIME_DIR, name), String(pid));
}

export function localStackAvailable() {
  return existsSync(PG_CTL) && existsSync(POSTGREST) && existsSync(PG_DATA);
}

export function ensurePostgres() {
  if (!localStackAvailable()) {
    throw new Error(`Portable local Postgres was not found under ${LOCAL_ROOT}.`);
  }
  const status = spawnSync(PG_CTL, ["-D", PG_DATA, "status"], { encoding: "utf8" });
  if (status.status !== 0) {
    const started = spawnSync(PG_CTL, ["-D", PG_DATA, "-o", `-p ${PG_PORT}`, "-w", "start"], { encoding: "utf8" });
    if (started.status !== 0) {
      throw new Error(`Could not start portable Postgres: ${(started.stderr || started.stdout || "").trim()}`);
    }
  }
}

export function stopListeners(ports) {
  if (process.platform !== "win32") return;
  for (const port of ports) {
    try {
      const out = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`,
        ],
        { encoding: "utf8" }
      );
      for (const pid of out.split(/\s+/).map(Number).filter((value) => value > 0)) {
        try { process.kill(pid); } catch {}
      }
    } catch {}
  }
}

export async function recreateDatabase() {
  await withDb("postgres", async (client) => {
    await client.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`, [DB_NAME]);
    await client.query(`drop database if exists ${DB_NAME}`);
    await client.query(`create database ${DB_NAME}`);
    await client.query(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'authenticator') then
        create role authenticator login noinherit;
      end if;
    end $$;`);
  });
}

export function writePostgrestConfig(jwtSecret) {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  const file = join(RUNTIME_DIR, "postgrest.conf");
  writeFileSync(
    file,
    [
      `db-uri = "postgres://authenticator@127.0.0.1:${PG_PORT}/${DB_NAME}"`,
      `db-schemas = "public"`,
      `db-anon-role = "anon"`,
      `db-pool = 10`,
      `jwt-secret = ${JSON.stringify(jwtSecret)}`,
      `server-host = "127.0.0.1"`,
      `server-port = ${POSTGREST_PORT}`,
      "",
    ].join("\n")
  );
  return file;
}

function startDetached(script, pidName) {
  const pidFile = join(RUNTIME_DIR, pidName);
  if (running(pidFile)) return;
  const child = spawn(process.execPath, [script], {
    cwd: RUNTIME_DIR,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  savePid(pidName, child.pid);
}

export function startApiProcesses(jwtSecret) {
  mkdirSync(RUNTIME_DIR, { recursive: true });
  stopListeners([API_PORT, POSTGREST_PORT, MOCK_PORT]);
  const conf = writePostgrestConfig(jwtSecret);
  const child = spawn(POSTGREST, [conf], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: { ...process.env, PATH: `${dirname(PG_CTL)};${process.env.PATH ?? ""}` },
  });
  child.unref();
  savePid("postgrest.pid", child.pid);
  startDetached(join(import.meta.dirname, "proxy.mjs"), "proxy.pid");
  startDetached(join(import.meta.dirname, "mocks.mjs"), "mocks.pid");
}

export function stopApiProcesses() {
  for (const name of ["proxy.pid", "mocks.pid", "postgrest.pid", "app.pid"]) {
    const pidFile = join(RUNTIME_DIR, name);
    if (!existsSync(pidFile)) continue;
    const pid = Number(readFileSync(pidFile, "utf8"));
    if (pid) {
      try { process.kill(pid); } catch {}
    }
  }
  stopListeners([API_PORT, POSTGREST_PORT, MOCK_PORT]);
}

export function stopPostgres() {
  if (!existsSync(PG_CTL)) return;
  spawnSync(PG_CTL, ["-D", PG_DATA, "-m", "fast", "stop"], { encoding: "utf8" });
}

export async function waitForApi() {
  for (let i = 0; i < 40; i++) {
    try {
      const postgrest = await fetch(`http://127.0.0.1:${POSTGREST_PORT}/`);
      const proxy = await fetch(`http://127.0.0.1:${API_PORT}/rest/v1/employees?select=employee_id&limit=1`);
      if (postgrest.ok && proxy.status !== 502 && proxy.status !== 503) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Local UAT API did not become ready.");
}
