import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { VALID_TRANSITIONS } from "@/lib/appraisal-workflow";
import { APPRAISAL_STATUS } from "@/types/appraisal";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, name);
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(rel.replace(/\\/g, "/"));
  }
  return out;
}

const SOURCE = [...walk("app"), ...walk("lib"), ...walk("components"), ...walk("hooks")];
const ROUTES = walk("app/api").filter((f) => f.endsWith("/route.ts"));

describe("workflow transition table", () => {
  it("the latest migration defining appraisal_transition_allowed allows exactly the pairs in VALID_TRANSITIONS", () => {
    const defining = readdirSync(join(ROOT, "supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .filter((f) => read(`supabase/migrations/${f}`).includes("FUNCTION public.appraisal_transition_allowed(p_from text"));
    expect(defining.length).toBeGreaterThan(0);
    const sql = read(`supabase/migrations/${defining[defining.length - 1]}`);
    const start = sql.indexOf("appraisal_transition_allowed(p_from text");
    const body = sql.slice(start, sql.indexOf("$$;", start));
    const sqlPairs = [...body.matchAll(/\('([A-Z_]+)',\s*'([A-Z_]+)'\)/g)].map((m) => `${m[1]}>${m[2]}`).sort();
    const tsPairs = Object.entries(VALID_TRANSITIONS)
      .flatMap(([from, tos]) => tos.map((to) => `${from}>${to}`))
      .sort();
    expect(sqlPairs).toEqual(tsPairs);
  });

  it("every status in the table is a known status, and nothing leaves COMPLETE or CANCELLED", () => {
    for (const [from, tos] of Object.entries(VALID_TRANSITIONS)) {
      expect(APPRAISAL_STATUS).toContain(from);
      for (const to of tos) expect(APPRAISAL_STATUS).toContain(to);
    }
    expect(VALID_TRANSITIONS.COMPLETE).toEqual([]);
    expect(VALID_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it("nothing moves an appraisal into HOD_REVIEW (legacy records only)", () => {
    for (const tos of Object.values(VALID_TRANSITIONS)) expect(tos).not.toContain("HOD_REVIEW");
  });

  it("only the complete route leaves HR_REVIEW through transitionStatus; a return goes through open_appraisal_correction", () => {
    const callers = SOURCE.filter((f) => /expectedFrom:\s*["']HR_REVIEW["']/.test(read(f)));
    expect(callers).toEqual(["app/api/appraisals/[id]/complete/route.ts"]);
    const openers = SOURCE.filter((f) => read(f).includes('"open_appraisal_correction"'));
    expect(openers).toEqual(["lib/appraisal-corrections.ts"]);
  });
});

describe("appraisal cycle status", () => {
  it("no code filters appraisal_cycles by a status the cycle_status enum does not have", () => {
    const enumSql = read("supabase/migrations/0002_appraisal_cycles_and_appraisals.sql");
    const values = /create type cycle_status as enum \(([^)]*)\)/i.exec(enumSql)![1].match(/'([a-z_]+)'/g)!.map((v) => v.slice(1, -1));
    const offenders: string[] = [];
    for (const f of SOURCE) {
      const src = read(f);
      for (const m of src.matchAll(/\.from\(\s*["']appraisal_cycles["']\s*\)([\s\S]{0,400}?)(?:;|\n\s*\n)/g)) {
        for (const s of m[1].matchAll(/\.(?:eq|neq|in)\(\s*["']status["']\s*,\s*(\[[^\]]*\]|["'][^"']*["'])/g)) {
          for (const v of s[1].match(/["']([^"']*)["']/g) ?? []) {
            if (!values.includes(v.slice(1, -1))) offenders.push(`${f}: ${v}`);
          }
        }
      }
    }
    expect(values).toEqual(["draft", "open", "closed", "archived"]);
    expect(offenders).toEqual([]);
  });
});

describe("single status writer", () => {
  it("no application code updates appraisals.status directly", () => {
    const offenders: string[] = [];
    for (const f of SOURCE) {
      const src = read(f);
      for (const m of src.matchAll(/\.from\(\s*["']appraisals["']\s*\)\s*\.update\(([\s\S]{0,300}?)\)/g)) {
        if (/\bstatus\b/.test(m[1])) offenders.push(f);
      }
      // a payload built elsewhere and passed by name
      if (/\.from\(\s*["']appraisals["']\s*\)\s*\.update\(\s*[a-zA-Z_]\w*\s*\)/.test(src)) offenders.push(`${f} (variable payload)`);
    }
    expect(offenders).toEqual([]);
  });

  it("only lib/appraisal-workflow.ts calls transition_appraisal_status", () => {
    const callers = SOURCE.filter((f) => read(f).includes('"transition_appraisal_status"'));
    expect(callers).toEqual(["lib/appraisal-workflow.ts"]);
  });

  it("the legacy workplan functions are never called", () => {
    const callers = SOURCE.filter((f) => /rpc\(\s*["'](approve_workplan|reject_workplan|submit_workplan_for_approval)["']/.test(read(f)));
    expect(callers).toEqual([]);
  });

  it("new appraisals are only ever inserted as DRAFT", () => {
    const offenders: string[] = [];
    for (const f of SOURCE) {
      const src = read(f);
      for (const m of src.matchAll(/status:\s*["']([A-Z_]+)["']/g)) {
        const before = src.slice(Math.max(0, m.index! - 600), m.index!);
        if (/\.from\(\s*["']appraisals["']\s*\)\s*\.insert\(/.test(before) && m[1] !== "DRAFT") offenders.push(`${f}: ${m[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("retired routes", () => {
  const retired = [
    "app/api/appraisals/[id]/status/route.ts",
    "app/api/appraisals/[id]/workplan/approve/route.ts",
    "app/api/appraisals/[id]/workplan/reject/route.ts",
    "app/api/appraisals/create-checkin/route.ts",
    "app/api/cycles/[cycleId]/open-assessment/route.ts",
  ];
  it.each(retired)("%s only returns 410", (f) => {
    const src = read(f);
    expect(src).toContain("status: 410");
    expect(src).not.toMatch(/\.from\(|\.rpc\(/);
  });
});

describe("one authorisation model", () => {
  it("no route uses the old per-route access helpers or compares the stored supervisor itself", () => {
    const offenders = ROUTES.filter((f) =>
      /canAccessAppraisal|manager_employee_id\s*(===|!==|==)|(===|!==)\s*\w+(\?)?\.manager_employee_id/.test(read(f))
    );
    expect(offenders).toEqual([]);
  });

  it("every live route under /api/appraisals/[id] authorises through loadAppraisalForAction", () => {
    const missing = ROUTES.filter((f) => f.startsWith("app/api/appraisals/[id]/")).filter((f) => {
      const src = read(f);
      return !src.includes("loadAppraisalForAction") && !src.includes("status: 410");
    });
    expect(missing).toEqual([]);
  });

  it("route files export only handlers and route config", () => {
    const allowed = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|dynamic|runtime|revalidate|maxDuration|fetchCache|preferredRegion)$/;
    const offenders: string[] = [];
    for (const f of ROUTES) {
      for (const m of read(f).matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)) {
        if (!allowed.test(m[1])) offenders.push(`${f}: ${m[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no route or page trusts a client-supplied management track", () => {
    const offenders = SOURCE.filter((f) => /searchParams\.get\(\s*["']showLeadership["']\)|\?showLeadership=/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});

describe("delegation never signs", () => {
  it("no e-signature action is open to a delegate", async () => {
    const { APPRAISAL_ACTION_RULES } = await import("@/lib/appraisal-access");
    for (const action of ["submit_signoff", "cancel_signoff", "resend_signoff", "approve_plan_manager", "finalize", "edit_hr_recommendations"] as const) {
      expect(Object.keys(APPRAISAL_ACTION_RULES[action].actors)).not.toContain("delegate");
    }
  });

  it("the signer chain is built from stored parties, never the delegation table", () => {
    const routing = read("lib/signoff-routing.ts");
    expect(routing).not.toMatch(/appraisal_delegations|manager-delegation|isDelegate/);
  });
});

describe("history is kept", () => {
  it("no application code deletes FINAL score snapshots or agreements", () => {
    const offenders = SOURCE.filter((f) =>
      /\.from\(\s*["'](appraisal_score_snapshots|appraisal_agreements)["']\s*\)\s*\.delete\(/.test(read(f))
    ).map((f) => relative(ROOT, join(ROOT, f)));
    expect(offenders).toEqual([]);
  });
});
