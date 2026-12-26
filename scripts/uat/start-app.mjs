/**
 * Start the application with the isolated UAT configuration.
 * Uses .env.uat only. Workstation env files are read for key names so those values cannot leak into the process. Refuses the production database host.
 *
 *   npm run uat:start
 */
import { spawn } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, assertIsolatedUatEnv, isolatedChildEnv, loadUatEnv } from "./guard.mjs";
import { ensurePostgres, startApiProcesses, waitForApi, localStackAvailable } from "./local/stack.mjs";
import { RUNTIME_DIR, MOCK_PORT } from "./local/paths.mjs";

function neutralizeWorkstationEnv(child, uatEnv) {
  for (const fileName of [".env", ".env.local", ".env.development", ".env.production"]) {
    let raw = "";
    try {
      raw = readFileSync(resolve(ROOT, fileName), "utf8");
    } catch {
      continue;
    }
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!Object.prototype.hasOwnProperty.call(uatEnv, key)) child[key] = "";
    }
  }
}

const env = loadUatEnv();
const { host, local } = assertIsolatedUatEnv(env);
const childEnv = isolatedChildEnv(env);
neutralizeWorkstationEnv(childEnv, env);
childEnv.__NEXT_PROCESSED_ENV = "true";
childEnv.NEXT_TELEMETRY_DISABLED = "1";
const mode = env.UAT_NEXT_MODE === "start" ? "start" : "dev";

if (local) {
  if (!localStackAvailable()) throw new Error("Local UAT stack is not available.");
  ensurePostgres();
  if (!env.UAT_JWT_SECRET) throw new Error("UAT_JWT_SECRET is missing. Rerun npm run uat:setup.");
  startApiProcesses(env.UAT_JWT_SECRET);
  await waitForApi();
  childEnv.NODE_OPTIONS = `--import ${pathToFileURL(resolve(ROOT, "scripts/uat/local/intercept.mjs")).href}`;
  childEnv.AZURE_AD_CLIENT_ID = "local-uat-placeholder";
  childEnv.AZURE_AD_CLIENT_SECRET = "local-uat-placeholder";
  childEnv.AZURE_AD_TENANT_ID = "local-uat-tenant";
  childEnv.DYNAMICS_TENANT_ID = "local-uat-tenant";
  childEnv.DYNAMICS_CLIENT_ID = "local-uat-placeholder";
  childEnv.DYNAMICS_CLIENT_SECRET = "local-uat-placeholder";
  childEnv.DYNAMICS_DATAVERSE_URL = `http://127.0.0.1:${MOCK_PORT}`;
  childEnv.ADOBE_SIGN_INTEGRATION_KEY = "";
  childEnv.ADOBE_SIGN_API_BASE = "";
  childEnv.AZURE_FROM_EMAIL = "";
  childEnv.OPENAI_API_KEY = "";
  childEnv.ANTHROPIC_API_KEY = "";
  childEnv.CRON_SECRET = "";
}

mkdirSync(RUNTIME_DIR, { recursive: true });
console.log(`Starting isolated UAT application against ${host}. Production integrations remain unset.`);
if (local) {
  console.log("Local HRMIS mock is enabled for directory lookups only. That mock is not live HRMIS acceptance.");
}
const child = spawn(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["next", mode],
  {
    cwd: ROOT,
    env: childEnv,
    stdio: "inherit",
    shell: process.platform === "win32",
  }
);
writeFileSync(resolve(RUNTIME_DIR, "app.pid"), String(child.pid));

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
