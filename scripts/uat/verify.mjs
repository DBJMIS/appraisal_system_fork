/**
 * Verify the isolated UAT database and, if the app is running, synthetic sign-in.
 * Never reads .env and never connects to production.
 *
 *   npm run uat:verify
 */
import { createClient } from "@supabase/supabase-js";
import { assertIsolatedUatEnv, hostOf, loadUatEnv } from "./guard.mjs";

const ACCOUNTS = [
  ["uat.employee@uat.invalid", "SYN-EMP-01", true],
  ["uat.employee.mgmt@uat.invalid", "SYN-EMP-02", true],
  ["uat.employee.report@uat.invalid", "SYN-EMP-03", true],
  ["uat.supervisor@uat.invalid", "SYN-MGR-01", true],
  ["uat.hod@uat.invalid", "SYN-HOD-01", true],
  ["uat.otherdept@uat.invalid", "SYN-EMP-OPS", true],
  ["uat.hr@uat.invalid", "SYN-HR-01", true],
  ["uat.admin@uat.invalid", "SYN-ADM-01", true],
  ["uat.joiner@uat.invalid", "SYN-EMP-NEW", true],
  ["uat.transfer@uat.invalid", "SYN-EMP-XFER", true],
  ["uat.inactive@uat.invalid", "SYN-EMP-INACT", false],
  ["uat.notech@uat.invalid", "SYN-EMP-NOTECH", true],
  ["uat.nosup@uat.invalid", "SYN-EMP-NOSUP", true],
];

async function appReachable(url) {
  try {
    const response = await fetch(url, { redirect: "manual" });
    return response.status > 0;
  } catch {
    return false;
  }
}

async function signIn(baseUrl, email, password) {
  const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf`);
  const csrf = await csrfResponse.json();
  const cookies = csrfResponse.headers.getSetCookie?.() ?? [];
  const body = new URLSearchParams({
    csrfToken: csrf.csrfToken,
    email,
    password,
    callbackUrl: baseUrl,
    json: "true",
  });
  const response = await fetch(`${baseUrl}/api/auth/callback/uat-credentials`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: cookies.map((value) => value.split(";")[0]).join("; "),
    },
    body,
    redirect: "manual",
  });
  const setCookies = response.headers.getSetCookie?.() ?? [];
  const signedIn = setCookies.some((value) => /(?:^|,\s*)(?:__Secure-)?next-auth\.session-token=/.test(value) && !/next-auth\.session-token=;/.test(value));
  return { status: response.status, signedIn };
}

async function main() {
  const env = loadUatEnv();
  const { host } = assertIsolatedUatEnv(env);
  const appUrl = env.NEXT_PUBLIC_APP_URL || env.NEXTAUTH_URL || "http://localhost:3000";
  if (hostOf(appUrl) && !["localhost", "127.0.0.1"].includes(hostOf(appUrl)) && hostOf(appUrl) !== env.UAT_ALLOWED_HOST) {
    throw new Error("UAT application URL is not the isolated host.");
  }

  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const findings = [];
  for (const [email, employeeId, shouldBeActive] of ACCOUNTS) {
    const { data: user, error } = await supabase
      .from("app_users")
      .select("id, email, employee_id, is_active")
      .eq("email", email)
      .maybeSingle();
    if (error || !user) findings.push(`${email}: missing app user`);
    else if (user.employee_id !== employeeId) findings.push(`${email}: employee link mismatch`);
    else if (Boolean(user.is_active) !== shouldBeActive) findings.push(`${email}: active flag mismatch`);

    const { data: employee } = await supabase
      .from("employees")
      .select("employee_id, is_active, full_name")
      .eq("employee_id", employeeId)
      .maybeSingle();
    if (!employee) findings.push(`${employeeId}: missing employee`);
    else if (!String(employee.full_name ?? "").includes("SYNTHETIC")) findings.push(`${employeeId}: name is not labelled SYNTHETIC`);
  }

  const { count: cycleCount } = await supabase
    .from("appraisal_cycles")
    .select("id", { count: "exact", head: true })
    .like("name", "SYNTHETIC UAT-%");
  if (cycleCount !== 3) findings.push(`Expected 3 synthetic cycles, found ${cycleCount}`);

  const { data: draft } = await supabase
    .from("appraisals")
    .select("id, status")
    .eq("employee_id", "SYN-EMP-01")
    .maybeSingle();
  if (!draft) findings.push("SYN-EMP-01 appraisal missing");

  const running = await appReachable(`${appUrl}/login`);
  const signInResults = [];
  if (running) {
    if (!env.UAT_SEED_PASSWORD) findings.push("UAT_SEED_PASSWORD missing; cannot verify sign-in");
    else {
      for (const [email, , shouldBeActive] of ACCOUNTS) {
        const result = await signIn(appUrl, email, env.UAT_SEED_PASSWORD);
        signInResults.push({ email, status: result.status, signedIn: result.signedIn });
        if (shouldBeActive && !result.signedIn) findings.push(`${email}: sign-in failed`);
        if (!shouldBeActive && result.signedIn) findings.push(`${email}: inactive account signed in`);
      }
    }
  }

  const report = {
    databaseHost: host,
    productionHost: false,
    applicationUrl: appUrl,
    applicationRunning: running,
    syntheticCycles: cycleCount,
    draftAppraisal: draft?.status ?? null,
    signInResults,
    findings,
    formalHrAcceptance: false,
  };
  console.log(JSON.stringify(report, null, 2));
  if (findings.length) process.exit(1);
  if (!running) {
    console.error("Database checks passed. Start the application with npm run uat:start, then rerun npm run uat:verify.");
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
