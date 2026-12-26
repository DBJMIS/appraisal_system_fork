/**
 * Start the application with the isolated UAT configuration.
 * Uses .env.uat only. Workstation env files are read for key names so those values cannot leak into the process. Refuses the production database host.
 *
 *   npm run uat:start
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, assertIsolatedUatEnv, isolatedChildEnv, loadUatEnv } from "./guard.mjs";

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
const { host } = assertIsolatedUatEnv(env);
const childEnv = isolatedChildEnv(env);
neutralizeWorkstationEnv(childEnv, env);
const mode = env.UAT_NEXT_MODE === "start" ? "start" : "dev";

console.log(`Starting isolated UAT application against ${host}. Production integrations remain unset.`);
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

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
