import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const PRODUCTION_HOST = "qvbjqzghoinghipiauyx.supabase.co";
export const ROOT = resolve(import.meta.dirname, "..", "..");

const BLOCKED_KEYS = [
  "AZURE_AD_CLIENT_ID",
  "AZURE_AD_CLIENT_SECRET",
  "AZURE_AD_TENANT_ID",
  "AZURE_FROM_EMAIL",
  "ADOBE_SIGN_INTEGRATION_KEY",
  "ADOBE_SIGN_API_BASE",
  "ADOBE_SIGN_WEBHOOK_CLIENT_IDS",
  "ADOBE_SIGN_WEBHOOK_URL_TOKEN",
  "DYNAMICS_TENANT_ID",
  "DYNAMICS_CLIENT_ID",
  "DYNAMICS_CLIENT_SECRET",
  "DYNAMICS_DATAVERSE_URL",
  "ACHIEVEIT_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "CRON_SECRET",
  "SEED_USER_EMAIL",
  "VERCEL_ENV",
  "NEXT_PUBLIC_VERCEL_ENV",
];

export function loadUatEnv(fileName = ".env.uat") {
  const path = resolve(ROOT, fileName);
  let raw = "";
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    throw new Error(`Missing ${fileName}. Run npm run uat:setup after Docker is available, or copy .env.uat.example to .env.uat.`);
  }
  return parseEnv(raw);
}

export function parseEnv(raw) {
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[trimmed.slice(0, eq).trim()] = value;
  }
  return env;
}

export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function isProductionHost(value) {
  return Boolean(value) && String(value).includes(PRODUCTION_HOST);
}

export function assertNotProduction(value, label) {
  if (isProductionHost(value)) {
    throw new Error(`Refusing to use the production database host for ${label}.`);
  }
}

export function assertIsolatedUatEnv(env, { requireSecrets = true } = {}) {
  if (env.UAT_ENVIRONMENT !== "isolated") {
    throw new Error("UAT_ENVIRONMENT must be isolated.");
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const host = hostOf(url);
  if (!url || !host) throw new Error("NEXT_PUBLIC_SUPABASE_URL is missing or invalid.");
  assertNotProduction(url, "NEXT_PUBLIC_SUPABASE_URL");
  assertNotProduction(env.UAT_DATABASE_URL, "UAT_DATABASE_URL");
  const allowed = (env.UAT_ALLOWED_HOST ?? "").trim();
  const local = host === "127.0.0.1" || host === "localhost";
  if (!local && host !== allowed) {
    throw new Error("UAT host is not local and does not match UAT_ALLOWED_HOST.");
  }
  if (requireSecrets) {
    if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing.");
    if (!env.NEXTAUTH_SECRET) throw new Error("NEXTAUTH_SECRET is missing.");
  }
  return { host, local };
}

function keepSystemEnv(source) {
  const kept = {};
  for (const [key, value] of Object.entries(source)) {
    if (
      key === "PATH" ||
      key === "PATHEXT" ||
      key === "SYSTEMROOT" ||
      key === "SystemRoot" ||
      key === "WINDIR" ||
      key === "COMSPEC" ||
      key === "ComSpec" ||
      key === "TEMP" ||
      key === "TMP" ||
      key === "USERPROFILE" ||
      key === "APPDATA" ||
      key === "LOCALAPPDATA" ||
      key === "HOMEDRIVE" ||
      key === "HOMEPATH" ||
      key === "USERNAME" ||
      key === "NUMBER_OF_PROCESSORS" ||
      key === "PROCESSOR_ARCHITECTURE" ||
      key === "OS" ||
      key === "ProgramFiles" ||
      key === "ProgramFiles(x86)" ||
      key === "ProgramData" ||
      key === "npm_config_cache" ||
      key.startsWith("npm_") ||
      key.startsWith("NODE_")
    ) {
      kept[key] = value;
    }
  }
  return kept;
}

export function isolatedChildEnv(env) {
  const child = {
    ...keepSystemEnv(process.env),
    ...env,
    UAT_ENVIRONMENT: "isolated",
    NODE_ENV: env.UAT_NEXT_MODE === "start" ? "production" : "development",
    ALLOW_APPRAISAL_TEST_BYPASS: "false",
    NEXT_PUBLIC_ALLOW_APPRAISAL_TEST_BYPASS: "false",
    WORKPLAN_SUBMIT_APPROVAL_ENABLED: "",
    HR_RETURN_FOR_CORRECTION_ENABLED: "",
    APPRAISAL_CANCELLATION_ENABLED: "",
    NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED: "",
    EMPLOYEE_SYNC_SCHEDULE_ENABLED: "",
    EVIDENCE_COLLECTION_ENABLED: "",
    ENABLE_UAT_CREDENTIALS: "true",
    NEXT_PUBLIC_ENABLE_UAT_CREDENTIALS: "true",
  };
  for (const key of BLOCKED_KEYS) {
    if (!env[key]) child[key] = "";
  }
  assertNotProduction(child.NEXT_PUBLIC_SUPABASE_URL, "started application");
  return child;
}
