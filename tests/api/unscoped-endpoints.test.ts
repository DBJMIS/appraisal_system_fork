import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Row = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getReportingStructureFromDynamics: vi.fn(),
  getDirectReportsForEmployee: vi.fn(),
  resolveManagerAccessForAppraisal: vi.fn(),
  tables: {} as Record<string, Row[]>,
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: () => false,
}));
vi.mock("@/lib/reporting-structure", () => ({
  getReportingStructureFromDynamics: mocks.getReportingStructureFromDynamics,
  getDirectReportsForEmployee: mocks.getDirectReportsForEmployee,
}));
vi.mock("@/lib/appraisal-manager-access", async (orig) => ({
  ...(await orig<object>()),
  resolveManagerAccessForAppraisal: mocks.resolveManagerAccessForAppraisal,
}));

function query(rows: Row[]) {
  let filtered = [...rows];
  const b = {
    select: () => b,
    order: () => b,
    limit: () => b,
    eq: (c: string, v: unknown) => ((filtered = filtered.filter((r) => r[c] === v)), b),
    in: (c: string, vs: unknown[]) => ((filtered = filtered.filter((r) => vs.includes(r[c]))), b),
    maybeSingle: async () => ({ data: filtered[0] ?? null, error: null }),
    single: async () => (filtered[0] ? { data: filtered[0], error: null } : { data: null, error: { message: "none" } }),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({ data: filtered, error: null }).then(res, rej),
  };
  return b;
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: (t: string) => query(mocks.tables[t] ?? []) }),
}));

import { GET as dashboardGET } from "@/app/api/dashboard/[employeeId]/route";
import { POST as createCheckinPOST } from "@/app/api/appraisals/create-checkin/route";
import { GET as hasDirectReportsGET } from "@/app/api/appraisals/[id]/has-direct-reports/route";
import { GET as directReportsGET } from "@/app/api/reporting/direct-reports/route";
import { GET as devProfileGET } from "@/app/api/development-profile/[employeeId]/route";
import { isGmForDivision } from "@/lib/route-guards";

const EMPLOYEE = { id: "e-1", roles: ["employee"], employee_id: "sys-e1", email: "e1@dbj.test" };
const MANAGER = { id: "m-1", roles: ["manager"], employee_id: "sys-m1", email: "m1@dbj.test" };
const HR = { id: "hr-1", roles: ["hr"], employee_id: "sys-hr", email: "hr@dbj.test" };
const GM_NO_DIVISION = { id: "gm-1", roles: ["gm"], employee_id: "sys-gm", division_id: null };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
  mocks.tables = {
    appraisals: [{ id: "a-1", employee_id: "sys-e1", manager_employee_id: "sys-m1", division_id: null, status: "SELF_ASSESSMENT", cycle_id: "c-1", updated_at: "2026-01-01" }],
    appraisal_cycles: [{ id: "c-1", fiscal_year: "2026" }],
    employees: [{ employee_id: "sys-e1", full_name: "Emp One", division_name: "Ops" }],
    reporting_lines: [{ employee_id: "sys-e1", manager_employee_id: "sys-m1", is_primary: true }],
    employee_development_profiles: [],
    eq_results: [],
    eq_drafts: [{ employee_id: "sys-e1", responses: { q1: 3 }, last_page: 1, updated_at: "2026-01-02" }],
  };
  mocks.resolveManagerAccessForAppraisal.mockImplementation(async ({ currentEmployeeId }: { currentEmployeeId: string }) => ({
    isPrimaryManager: currentEmployeeId === "sys-m1",
    isDelegated: false,
    hasManagerAccess: currentEmployeeId === "sys-m1",
  }));
  mocks.getDirectReportsForEmployee.mockResolvedValue([{ employee_id: "x-sub", full_name: "Sub", email: null, job_title: null }]);
  mocks.getReportingStructureFromDynamics.mockResolvedValue({
    employee_id: "x-self",
    currentUserSystemUserId: "sys-m1",
    currentUserProfile: null,
    directReports: [{ employee_id: "x-report", full_name: "Report", email: null, job_title: null }],
    managers: [],
  });
});

describe("retired endpoints", () => {
  it("GET /api/dashboard/[employeeId] is gone", async () => {
    expect((await dashboardGET()).status).toBe(410);
  });

  it("POST /api/appraisals/create-checkin is gone", async () => {
    expect((await createCheckinPOST()).status).toBe(410);
  });
});

describe("GET /api/appraisals/[id]/has-direct-reports", () => {
  const call = () => hasDirectReportsGET(new Request("http://x"), { params: Promise.resolve({ id: "a-1" }) });

  it("rejects anonymous callers", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(mocks.getReportingStructureFromDynamics).not.toHaveBeenCalled();
  });

  it("rejects a signed-in user with no relationship to the appraisal", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "o-1", roles: ["employee"], employee_id: "sys-other" });
    expect((await call()).status).toBe(403);
  });

  it("rejects a GM without a division for an appraisal without a division", async () => {
    mocks.getCurrentUser.mockResolvedValue(GM_NO_DIVISION);
    expect((await call()).status).toBe(403);
  });

  it.each([
    ["the employee", EMPLOYEE],
    ["the manager", MANAGER],
    ["HR", HR],
  ])("allows %s", async (_label, user) => {
    mocks.getCurrentUser.mockResolvedValue(user);
    const res = await call();
    expect(res.status).toBe(200);
  });
});

describe("GET /api/reporting/direct-reports", () => {
  const call = (employeeId: string) =>
    directReportsGET(new NextRequest(`http://x/api/reporting/direct-reports?employeeId=${employeeId}`));

  it("rejects anonymous callers", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await call("x-report")).status).toBe(401);
    expect(mocks.getDirectReportsForEmployee).not.toHaveBeenCalled();
  });

  it("rejects looking up someone outside the caller's own team", async () => {
    mocks.getCurrentUser.mockResolvedValue(MANAGER);
    expect((await call("x-stranger")).status).toBe(403);
    expect(mocks.getDirectReportsForEmployee).not.toHaveBeenCalled();
  });

  it("fails closed when the caller's reporting line cannot be read", async () => {
    mocks.getCurrentUser.mockResolvedValue(MANAGER);
    mocks.getReportingStructureFromDynamics.mockResolvedValue({ employee_id: null, directReports: [], managers: [] });
    expect((await call("x-report")).status).toBe(403);
  });

  it.each(["x-self", "x-report", "{X-REPORT}"])("allows the caller's own record or direct report (%s)", async (id) => {
    mocks.getCurrentUser.mockResolvedValue(MANAGER);
    expect((await call(id)).status).toBe(200);
  });

  it("lets HR look up anyone without a reporting-line check", async () => {
    mocks.getCurrentUser.mockResolvedValue(HR);
    expect((await call("x-stranger")).status).toBe(200);
    expect(mocks.getReportingStructureFromDynamics).not.toHaveBeenCalled();
  });
});

describe("GET /api/development-profile/[employeeId] EQ draft privacy", () => {
  const call = () => devProfileGET(new NextRequest("http://x"), { params: Promise.resolve({ employeeId: "sys-e1" }) });

  it("returns the in-progress EQ draft to the employee", async () => {
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const body = await (await call()).json();
    expect(body.eqDraft).not.toBeNull();
  });

  it.each([
    ["the manager", MANAGER],
    ["HR", HR],
  ])("does not return the EQ draft to %s", async (_label, user) => {
    mocks.getCurrentUser.mockResolvedValue(user);
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).eqDraft).toBeNull();
  });
});

describe("isGmForDivision", () => {
  it("never matches when either division is missing", () => {
    expect(isGmForDivision({ roles: ["gm"], division_id: null }, null)).toBe(false);
    expect(isGmForDivision({ roles: ["gm"], division_id: undefined }, undefined)).toBe(false);
    expect(isGmForDivision({ roles: ["gm"], division_id: "d1" }, null)).toBe(false);
    expect(isGmForDivision({ roles: ["gm"], division_id: null }, "d1")).toBe(false);
  });

  it("matches a GM in the same division only", () => {
    expect(isGmForDivision({ roles: ["gm"], division_id: "d1" }, "d1")).toBe(true);
    expect(isGmForDivision({ roles: ["gm"], division_id: "d1" }, "d2")).toBe(false);
    expect(isGmForDivision({ roles: ["manager"], division_id: "d1" }, "d1")).toBe(false);
  });
});
