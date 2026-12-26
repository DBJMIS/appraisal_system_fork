import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getReportingStructureFromDynamics: vi.fn(),
  getDirectReportsForEmployee: vi.fn(),
  loadOrgChartChildren: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: () => false,
}));
vi.mock("@/lib/reporting-structure", () => ({
  getReportingStructureFromDynamics: mocks.getReportingStructureFromDynamics,
  getDirectReportsForEmployee: mocks.getDirectReportsForEmployee,
}));
vi.mock("@/lib/org-chart-data", () => ({
  loadOrgChartChildren: mocks.loadOrgChartChildren,
}));

import { GET } from "@/app/api/reporting/direct-reports/route";

const child = {
  hrEmployeeId: "SYN-EMP-01",
  systemUserId: "SYN-EMP-01",
  name: "SYNTHETIC Employee One",
  jobTitle: "Officer",
  inactive: false,
  appraisal: { appraisalId: "appraisal-secret", status: "DRAFT", access: "direct", cycleName: "FY 2026" },
  reports: [],
};

function chart(employeeId: string) {
  return GET(new NextRequest(`http://x/api/reporting/direct-reports?employeeId=${employeeId}&chart=1`));
}

beforeEach(() => {
  mocks.loadOrgChartChildren.mockResolvedValue([child]);
  mocks.getDirectReportsForEmployee.mockResolvedValue([]);
});

describe("profile and team lookup visibility", () => {
  it("stops an employee from opening a supervisor or colleague lookup", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "e1", roles: ["individual"], employee_id: "SYN-EMP-01", email: "e@x" });
    mocks.getReportingStructureFromDynamics.mockResolvedValue({
      employee_id: "SYN-EMP-01",
      directReports: [],
    });
    expect((await chart("SYN-MGR-01")).status).toBe(403);
    expect((await chart("SYN-EMP-02")).status).toBe(403);
    expect(mocks.loadOrgChartChildren).not.toHaveBeenCalled();
  });

  it("stops a supervisor from looking up another supervisor", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "m1", roles: ["manager"], employee_id: "SYN-MGR-01", email: "m@x" });
    mocks.getReportingStructureFromDynamics.mockResolvedValue({
      employee_id: "SYN-MGR-01",
      directReports: [{ employee_id: "SYN-EMP-01" }],
    });
    expect((await chart("SYN-MGR-OPS")).status).toBe(403);
    expect(mocks.loadOrgChartChildren).not.toHaveBeenCalled();
  });

  it("stops a department head from looking up someone outside the department line", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "h1", roles: ["manager"], employee_id: "SYN-HOD-01", email: "h@x" });
    mocks.getReportingStructureFromDynamics.mockResolvedValue({
      employee_id: "SYN-HOD-01",
      directReports: [{ employee_id: "SYN-MGR-01" }],
    });
    expect((await chart("SYN-MGR-OPS")).status).toBe(403);
    expect(mocks.loadOrgChartChildren).not.toHaveBeenCalled();
  });

  it("keeps status on a supervisor lookup of their own team", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "m1", roles: ["manager"], employee_id: "SYN-MGR-01", email: "m@x" });
    mocks.getReportingStructureFromDynamics.mockResolvedValue({
      employee_id: "SYN-MGR-01",
      directReports: [{ employee_id: "SYN-EMP-02" }],
    });
    const res = await chart("SYN-EMP-02");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body[0].appraisal.appraisalId).toBe("appraisal-secret");
    expect(body[0].appraisal.status).toBe("DRAFT");
  });

  it("does not add status or an appraisal id when an administrator looks up another team", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "a1", roles: ["admin"], employee_id: "SYN-ADM-01", email: "a@x" });
    mocks.getReportingStructureFromDynamics.mockResolvedValue({
      employee_id: "SYN-ADM-01",
      directReports: [],
    });
    const res = await chart("SYN-MGR-01");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body[0].name).toBe("SYNTHETIC Employee One");
    expect(body[0].appraisal).toBeNull();
    expect(JSON.stringify(body)).not.toContain("appraisal-secret");
    expect(JSON.stringify(body)).not.toContain("DRAFT");
  });

  it("does not add status or an appraisal id when HR looks up another team", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "h1", roles: ["hr"], employee_id: "SYN-HR-01", email: "h@x" });
    mocks.getReportingStructureFromDynamics.mockResolvedValue({
      employee_id: "SYN-HR-01",
      directReports: [],
    });
    const res = await chart("SYN-MGR-01");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body[0].appraisal).toBeNull();
    expect(JSON.stringify(body)).not.toContain("appraisal-secret");
    expect(JSON.stringify(body)).not.toContain("DRAFT");
  });
});
