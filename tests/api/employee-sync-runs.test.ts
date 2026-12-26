/**
 * §7–§8: one authoritative Dynamics 365 employee synchronisation. Synthetic employees and a mocked Dataverse; no
 * network call is made.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  dataverseGet: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/dynamics-sync", () => ({ createDataverseApiClient: async () => ({ get: mocks.dataverseGet }) }));

import {
  DEACTIVATION_GUARD_FLOOR,
  deactivationLimit,
  retryDelayMs,
  runEmployeeSync,
  type DynamicsEmployeeRow,
  type XrmEmployeeODataPage,
} from "@/lib/employee-sync";
import { POST as manualSync } from "@/app/api/sync/employees/route";
import { GET as scheduledSync } from "@/app/api/cron/employee-sync/route";

const HR = { id: "hr-1", roles: ["hr"] };

const person = (id: string, overrides: Partial<DynamicsEmployeeRow> = {}): DynamicsEmployeeRow => ({
  xrm1_employeeid: `x-${id}`,
  _xrm1_employee_user_id_value: id,
  xrm1_fullname: `Person ${id}`,
  emailaddress: `${id.toLowerCase()}@dbankjm.com`,
  xrm1_job_title: "Officer",
  _dbjhr_divisions_value: "div-1",
  _xrm1_employee_department_id_value: "dept-1",
  _xrm1_manager_employee_id_value: "x-BOSS",
  statecode: 0,
  ...overrides,
});

const BOSS = person("BOSS", { _xrm1_manager_employee_id_value: "x-BOSS" });

let db: FakeSupabase;

function seed(existing: Record<string, unknown>[] = [], opts: { running?: boolean } = {}) {
  db = new FakeSupabase(
    {
      employees: existing.map((e) => ({ email: null, job_title: null, division_id: null, department_id: null, ...e })),
      employee_sync_log: opts.running
        ? [{ id: "run-busy", status: "running", triggered_by: "cron", triggered_at: "2026-12-25T10:00:00Z" }]
        : [],
      appraisal_cycles: [{ id: "cycle-1", status: "open", created_at: "2026-04-01T00:00:00Z" }],
      appraisals: [],
    },
    { employees: [["employee_id"], ["email"]] }
  );
  db.rpcHandlers.claim_employee_sync_run = (args, d) => {
    const running = d.tables.employee_sync_log.find((r) => r.status === "running");
    if (running) return { data: { ok: false, code: "RUN_IN_PROGRESS", running_id: running.id }, error: null };
    const row = { id: d.newId(), triggered_by: args.p_triggered_by, status: "running", triggered_at: "2026-12-25T12:00:00Z" };
    d.tables.employee_sync_log.push(row);
    return { data: { ok: true, id: row.id, interrupted: 0 }, error: null };
  };
  mocks.createClient.mockReturnValue(db);
}

const active = (id: string, extra: Record<string, unknown> = {}) => ({
  employee_id: id,
  is_active: true,
  full_name: `Person ${id}`,
  email: `${id.toLowerCase()}@dbankjm.com`,
  ...extra,
});

/** Pages served by URL; each nextLink is absolute, as Dataverse returns it. */
function pages(...batches: DynamicsEmployeeRow[][]) {
  const urls: string[] = [];
  const fetchPage = vi.fn(async (url: string): Promise<XrmEmployeeODataPage> => {
    urls.push(url);
    const index = url.startsWith("/xrm1_employees?$select") && !url.includes("skiptoken") ? 0 : Number(url.split("skiptoken=")[1]);
    const next = index + 1 < batches.length ? `https://org.crm.dynamics.com/api/data/v9.2/xrm1_employees?skiptoken=${index + 1}` : undefined;
    return { value: batches[index], ...(next ? { "@odata.nextLink": next } : {}) };
  });
  return { fetchPage, urls };
}

const sleep = vi.fn(async () => {});
const log = () => db.tables.employee_sync_log.at(-1)!;
const employeeWrites = () => db.writes.filter((w) => w.table === "employees");
const httpError = (status: number, headers: Record<string, string> = {}) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, headers } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("CRON_SECRET", "cron-test-secret");
  vi.stubEnv("EMPLOYEE_SYNC_SCHEDULE_ENABLED", "");
  mocks.getCurrentUser.mockResolvedValue(HR);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("fetching from Dynamics", () => {
  it("follows every page as a path on the configured host and never caps the result with $top", async () => {
    seed();
    const { fetchPage, urls } = pages([BOSS, person("A")], [person("B")], [person("C")]);
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage, sleep });
    expect(outcome.kind).toBe("completed");
    expect(urls).toHaveLength(3);
    expect(urls[0]).not.toContain("$top");
    expect(urls.slice(1).every((u) => u.startsWith("/xrm1_employees?skiptoken="))).toBe(true);
    expect(db.tables.employees.map((e) => e.employee_id).sort()).toEqual(["A", "B", "BOSS", "C"]);
    expect(log()).toMatchObject({ status: "completed", source_count: 4, pages_fetched: 3 });
  });

  it("retries a throttled or failing page, honouring Retry-After", async () => {
    seed();
    const { fetchPage } = pages([BOSS], [person("A")]);
    const real = fetchPage.getMockImplementation()!;
    let failures = 0;
    fetchPage.mockImplementation(async (url) => {
      if (url.includes("skiptoken=1") && failures < 2) {
        failures++;
        throw failures === 1 ? httpError(429, { "retry-after": "7" }) : httpError(503);
      }
      return real(url);
    });
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage, sleep });
    expect(outcome.kind).toBe("completed");
    expect(sleep.mock.calls.map((c) => (c as unknown[])[0])).toEqual([7000, 2000]);
    expect(db.tables.employees).toHaveLength(2);
  });

  it("a page that keeps failing fails the run: nothing is written and nobody is deactivated", async () => {
    seed([active("BOSS"), active("A"), active("GONE")]);
    const { fetchPage } = pages([BOSS], [person("A")]);
    const real = fetchPage.getMockImplementation()!;
    fetchPage.mockImplementation(async (url) => {
      if (url.includes("skiptoken=1")) throw httpError(502);
      return real(url);
    });
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage, sleep });
    expect(outcome).toMatchObject({ kind: "failed" });
    expect((outcome as { error: string }).error).toMatch(/page 2 could not be read.*Nothing was written/);
    expect(employeeWrites()).toEqual([]);
    expect(db.tables.employees.every((e) => e.is_active === true)).toBe(true);
    expect(log()).toMatchObject({ status: "failed", pages_fetched: 1 });
    expect(fetchPage.mock.calls.filter((c) => c[0].includes("skiptoken=1"))).toHaveLength(3);
  });

  it("does not retry an authorisation failure", async () => {
    seed();
    const fetchPage = vi.fn(async () => {
      throw httpError(401);
    });
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage, sleep });
    expect(outcome.kind).toBe("failed");
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("treats a page without an employee list as a failed response", async () => {
    seed([active("A")]);
    const fetchPage = vi.fn(async () => ({}) as XrmEmployeeODataPage);
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage, sleep });
    expect(outcome.kind).toBe("failed");
    expect(employeeWrites()).toEqual([]);
  });

  it("classifies retryable failures", () => {
    expect(retryDelayMs(new Error("socket hang up"), 1)).toBe(1000);
    expect(retryDelayMs(httpError(500), 2)).toBe(2000);
    expect(retryDelayMs(httpError(429, { "retry-after": "120" }), 1)).toBe(30000);
    expect(retryDelayMs(httpError(404), 1)).toBeNull();
    expect(retryDelayMs(httpError(403), 1)).toBeNull();
  });
});

describe("idempotent, incremental writes", () => {
  it("a second identical run rewrites nobody, deactivates nobody and only refreshes last_synced_at", async () => {
    seed();
    const source = [BOSS, person("A"), person("B")];
    await runEmployeeSync(db as never, "manual", { fetchPage: pages(source).fetchPage, sleep });
    const firstWrites = employeeWrites().length;
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage: pages(source).fetchPage, sleep });
    const second = employeeWrites().slice(firstWrites);
    expect(second.filter((w) => w.op === "upsert")).toEqual([]);
    expect(second.map((w) => w.payload)).toEqual([{ last_synced_at: expect.any(String) }]);
    expect(outcome).toMatchObject({ kind: "completed", summary: { employees_synced: 3, employees_added: 0, employees_deactivated: 0 } });
  });

  it("rewrites only the employee whose details changed", async () => {
    seed();
    await runEmployeeSync(db as never, "manual", { fetchPage: pages([BOSS, person("A"), person("B")]).fetchPage, sleep });
    const before = employeeWrites().length;
    await runEmployeeSync(db as never, "manual", {
      fetchPage: pages([BOSS, person("A", { xrm1_job_title: "Senior Officer" }), person("B")]).fetchPage,
      sleep,
    });
    const upserts = employeeWrites().slice(before).filter((w) => w.op === "upsert");
    expect(upserts.map((w) => (w.payload as { employee_id: string }).employee_id)).toEqual(["A"]);
    expect(db.tables.employees.find((e) => e.employee_id === "A")).toMatchObject({ job_title: "Senior Officer" });
  });

  it("a failed employee write fails the run and deactivates nobody", async () => {
    seed([active("BOSS"), active("GONE")]);
    const from = db.from.bind(db);
    db.from = ((table: string) => {
      const q = from(table);
      if (table === "employees") {
        const upsert = q.upsert.bind(q);
        q.upsert = ((row: { employee_id: string }, o?: { onConflict?: string }) =>
          row.employee_id === "A" ? Promise.resolve({ data: null, error: { message: "connection reset" } }) : upsert(row, o)) as never;
      }
      return q;
    }) as never;
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage: pages([BOSS, person("A")]).fetchPage, sleep });
    expect(outcome).toMatchObject({ kind: "failed", error: "1 employee record(s) could not be saved. No employees were deactivated." });
    expect(db.tables.employees.find((e) => e.employee_id === "GONE")).toMatchObject({ is_active: true });
    expect(log()).toMatchObject({ status: "failed" });
  });

  it("matches an email containing _ exactly when resolving an email conflict", async () => {
    seed([
      { employee_id: "OLD", is_active: true, full_name: "Old", email: "a_b@dbankjm.com" },
      { employee_id: "OTHER", is_active: true, full_name: "Other Person", email: "axb@dbankjm.com" },
    ]);
    db.tables.appraisals.push({ id: "ap-1", employee_id: "OLD", cycle_id: "cycle-1", status: "DRAFT" });
    await runEmployeeSync(db as never, "manual", {
      fetchPage: pages([person("NEW", { emailaddress: "a_b@dbankjm.com", xrm1_fullname: "New Name" })]).fetchPage,
      sleep,
    });
    expect(db.tables.employees.find((e) => e.employee_id === "OLD")).toMatchObject({ full_name: "New Name" });
    expect(db.tables.employees.find((e) => e.employee_id === "OTHER")).toMatchObject({ full_name: "Other Person" });
  });
});

describe("deactivation guard", () => {
  const staff = (n: number) => Array.from({ length: n }, (_, i) => `E${i + 1}`);

  it("limits an unconfirmed run to max(floor, 10% of active employees)", () => {
    expect(deactivationLimit(20)).toBe(DEACTIVATION_GUARD_FLOOR);
    expect(deactivationLimit(200)).toBe(20);
    expect(deactivationLimit(201)).toBe(21);
  });

  it("holds a large deactivation for HR and reports it as a warning", async () => {
    const ids = staff(20);
    seed([active("BOSS"), ...ids.map((id) => active(id))]);
    const outcome = await runEmployeeSync(db as never, "manual", {
      fetchPage: pages([BOSS, ...ids.slice(0, 10).map((id) => person(id))]).fetchPage,
      sleep,
    });
    expect(outcome).toMatchObject({ kind: "completed", summary: { status: "completed_with_warnings", employees_deactivated: 0 } });
    expect(db.tables.employees.filter((e) => e.is_active === false)).toEqual([]);
    expect(log().warnings).toContainEqual({ code: "DEACTIVATION_HELD", count: 10 });
  });

  it("deactivates them when HR confirms", async () => {
    const ids = staff(20);
    seed([active("BOSS"), ...ids.map((id) => active(id))]);
    const outcome = await runEmployeeSync(db as never, "manual", {
      fetchPage: pages([BOSS, ...ids.slice(0, 10).map((id) => person(id))]).fetchPage,
      sleep,
      confirmDeactivations: true,
    });
    expect(outcome).toMatchObject({ kind: "completed", summary: { employees_deactivated: 10 } });
    expect(db.tables.employees.filter((e) => e.is_active === false).map((e) => e.employee_id).sort()).toEqual(ids.slice(10).sort());
  });

  it("deactivates a normal number of leavers without confirmation", async () => {
    seed([active("BOSS"), active("A"), active("LEFT")]);
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage: pages([BOSS, person("A")]).fetchPage, sleep });
    expect(outcome).toMatchObject({ kind: "completed", summary: { status: "completed", employees_deactivated: 1 } });
    expect(db.tables.employees.find((e) => e.employee_id === "LEFT")).toMatchObject({ is_active: false });
  });
});

describe("organisation exceptions", () => {
  it("records missing supervisor, inactive supervisor and missing organisation data as warnings and changes nothing else", async () => {
    seed();
    db.tables.appraisals.push({ id: "ap-1", employee_id: "A", cycle_id: "cycle-1", status: "DRAFT", manager_employee_id: "OLD-MGR" });
    const outcome = await runEmployeeSync(db as never, "manual", {
      fetchPage: pages([
        BOSS,
        person("A", { _xrm1_manager_employee_id_value: null }),
        person("B", { _xrm1_manager_employee_id_value: "x-LEAVER" }),
        person("C", { _dbjhr_divisions_value: null, _xrm1_employee_department_id_value: null }),
      ]).fetchPage,
      sleep,
    });
    expect(outcome).toMatchObject({ kind: "completed", summary: { status: "completed_with_warnings", warnings: 4 } });
    expect(log().warnings).toEqual([
      { code: "MISSING_SUPERVISOR", employee_id: "A", full_name: "Person A" },
      { code: "SUPERVISOR_NOT_ACTIVE", employee_id: "B", full_name: "Person B" },
      { code: "MISSING_DIVISION", employee_id: "C", full_name: "Person C" },
      { code: "MISSING_DEPARTMENT", employee_id: "C", full_name: "Person C" },
    ]);
    expect(JSON.stringify(log().warnings)).not.toContain("@");
    expect(db.tables.employees).toHaveLength(4);
    expect(db.writes.filter((w) => w.table === "appraisals")).toEqual([]);
    expect(db.tables.appraisals[0]).toMatchObject({ manager_employee_id: "OLD-MGR", status: "DRAFT" });
  });

  it("stores the division key appraisals use and the department separately", async () => {
    seed();
    await runEmployeeSync(db as never, "manual", {
      fetchPage: pages([BOSS, person("A", { _dbjhr_divisions_value: "div-9", _xrm1_employee_department_id_value: "dept-4" })]).fetchPage,
      sleep,
    });
    expect(db.tables.employees.find((e) => e.employee_id === "A")).toMatchObject({ division_id: "div-9", department_id: "dept-4" });
  });
});

describe("one run at a time", () => {
  it("refuses while another run is active and does not call Dynamics", async () => {
    seed([], { running: true });
    const { fetchPage } = pages([BOSS]);
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage, sleep });
    expect(outcome).toEqual({ kind: "busy", runningId: "run-busy" });
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("two simultaneous starts produce exactly one run", async () => {
    seed();
    const [a, b] = await Promise.all([
      runEmployeeSync(db as never, "manual", { fetchPage: pages([BOSS]).fetchPage, sleep }),
      runEmployeeSync(db as never, "cron", { fetchPage: pages([BOSS]).fetchPage, sleep }),
    ]);
    expect([a.kind, b.kind].sort()).toEqual(["busy", "completed"]);
    expect(db.tables.employee_sync_log).toHaveLength(1);
  });

  it("records a heartbeat as pages arrive", async () => {
    seed();
    await runEmployeeSync(db as never, "manual", { fetchPage: pages([BOSS], [person("A")]).fetchPage, sleep });
    const beats = db.writes.filter((w) => w.table === "employee_sync_log" && "heartbeat_at" in (w.payload as object) && !("status" in (w.payload as object)));
    expect(beats.map((w) => (w.payload as { pages_fetched: number }).pages_fetched)).toEqual([1, 2]);
  });
});

describe("routes", () => {
  const cronReq = (headers: Record<string, string> = {}) => new NextRequest("http://localhost/api/cron/employee-sync", { headers });

  beforeEach(() => {
    mocks.dataverseGet.mockResolvedValue({ data: { value: [BOSS] } });
  });

  it.each([
    ["no secret", {}],
    ["a wrong secret", { authorization: "Bearer nope" }],
  ])("the scheduled route refuses %s", async (_l, headers) => {
    seed();
    const res = await scheduledSync(cronReq(headers));
    expect(res.status).toBe(401);
    expect(db.rpcCalls).toEqual([]);
  });

  it("the scheduled route does nothing until EMPLOYEE_SYNC_SCHEDULE_ENABLED is true", async () => {
    seed();
    const res = await scheduledSync(cronReq({ authorization: "Bearer cron-test-secret" }));
    expect(await res.json()).toEqual({ ok: true, skipped: "disabled" });
    expect(db.rpcCalls).toEqual([]);
    expect(mocks.dataverseGet).not.toHaveBeenCalled();
  });

  it("the scheduled route runs as cron when enabled", async () => {
    seed();
    vi.stubEnv("EMPLOYEE_SYNC_SCHEDULE_ENABLED", "true");
    const res = await scheduledSync(cronReq({ authorization: "Bearer cron-test-secret" }));
    expect(res.status).toBe(200);
    expect(db.rpcCalls[0]).toMatchObject({ name: "claim_employee_sync_run", args: { p_triggered_by: "cron" } });
    expect(mocks.dataverseGet.mock.calls[0][1]).toEqual({ headers: { Prefer: expect.stringContaining("odata.maxpagesize=500") } });
  });

  it("the scheduled route reports a run in progress as 409", async () => {
    seed([], { running: true });
    vi.stubEnv("EMPLOYEE_SYNC_SCHEDULE_ENABLED", "true");
    const res = await scheduledSync(cronReq({ "x-cron-secret": "cron-test-secret" }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("RUN_IN_PROGRESS");
  });

  it("the manual route is HR/Admin only and no longer accepts the scheduler secret", async () => {
    seed();
    mocks.getCurrentUser.mockResolvedValue({ id: "e-1", roles: ["employee"] });
    const res = await manualSync(
      new NextRequest("http://localhost/api/sync/employees", { method: "POST", headers: { "x-cron-secret": "cron-test-secret" } })
    );
    expect(res.status).toBe(401);
    expect(db.rpcCalls).toEqual([]);
  });

  it("the manual route passes HR's deactivation confirmation", async () => {
    seed([active("BOSS"), ...Array.from({ length: 20 }, (_, i) => active(`E${i}`))]);
    const res = await manualSync(
      new NextRequest("http://localhost/api/sync/employees", { method: "POST", body: JSON.stringify({ confirmDeactivations: true }) })
    );
    expect(await res.json()).toMatchObject({ ok: true, employees_deactivated: 20 });
    expect(db.rpcCalls[0].args).toMatchObject({ p_triggered_by: "manual" });
  });
});

describe("local employee snapshot", () => {
  it("reads every local employee page, so a leaver past the first thousand is still deactivated", async () => {
    const leavers = Array.from({ length: 1001 }, (_, i) => active(`L${String(i).padStart(4, "0")}`));
    seed([active("BOSS"), active("A"), ...leavers]);
    // PostgREST returns at most 1000 rows unless the query asks for a range.
    const from = db.from.bind(db);
    db.from = ((table: string) => {
      const query = from(table);
      if (table !== "employees") return query;
      let ranged = false;
      const range = query.range.bind(query);
      query.range = (start: number, end: number) => {
        ranged = true;
        return range(start, end);
      };
      const then = query.then.bind(query);
      query.then = ((onfulfilled: ((value: { data: unknown; error: unknown }) => unknown) | null | undefined, onrejected: ((reason: unknown) => unknown) | null | undefined) =>
        then((result) => {
          const capped =
            !ranged && Array.isArray(result.data) && result.data.length > 1000
              ? { ...result, data: result.data.slice(0, 1000) }
              : result;
          return onfulfilled ? onfulfilled(capped) : capped;
        }, onrejected)) as typeof query.then;
      return query;
    }) as typeof db.from;
    const { fetchPage } = pages([BOSS, person("A")]);
    const outcome = await runEmployeeSync(db as never, "manual", { fetchPage, sleep, confirmDeactivations: true });
    expect(outcome.kind).toBe("completed");
    expect(db.tables.employees.filter((e) => e.is_active === false)).toHaveLength(1001);
    expect(db.tables.employees.find((e) => e.employee_id === "A")?.is_active).toBe(true);
  });
});

describe("activation stays a deployment step", () => {
  const root = process.cwd();

  it("the scheduled route is not in vercel.json", () => {
    expect(readFileSync(path.join(root, "vercel.json"), "utf8")).not.toContain("employee-sync");
  });

  it("no Frappe integration is used", () => {
    for (const file of ["lib/employee-sync.ts", "app/api/sync/employees/route.ts", "app/api/cron/employee-sync/route.ts"]) {
      expect(readFileSync(path.join(root, file), "utf8").toLowerCase()).not.toContain("frappe");
    }
  });
});
