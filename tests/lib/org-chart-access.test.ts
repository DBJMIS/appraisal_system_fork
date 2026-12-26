import { beforeEach, describe, expect, it, vi } from "vitest";
import { withoutAppraisalDetails, withholdUnopenableAppraisals } from "@/lib/org-chart-access";
import type { OrgChartPerson } from "@/lib/org-chart";
import type { AuthUser } from "@/lib/auth";

const access = vi.hoisted(() => ({
  resolveAppraisalRelation: vi.fn(),
  decideAppraisalAction: vi.fn(),
}));

vi.mock("@/lib/appraisal-access", () => ({
  resolveAppraisalRelation: access.resolveAppraisalRelation,
  decideAppraisalAction: access.decideAppraisalAction,
}));

const person = (id: string, appraisalId: string | null): OrgChartPerson => ({
  hrEmployeeId: id,
  systemUserId: id,
  name: id,
  jobTitle: "Officer",
  inactive: false,
  appraisal: appraisalId
    ? { appraisalId, status: "DRAFT", access: "direct", cycleName: "FY 2026" }
    : null,
  reports: [],
});

const user = { id: "u1", roles: ["manager"], employee_id: "SYN-MGR-01" } as AuthUser;

function supabaseWith(rows: Array<Record<string, string | null>>) {
  return {
    from: () => ({
      select: () => ({
        in: async () => ({ data: rows }),
      }),
    }),
  };
}

beforeEach(() => {
  access.resolveAppraisalRelation.mockReset();
  access.decideAppraisalAction.mockReset();
});

describe("withoutAppraisalDetails", () => {
  it("removes the appraisal id and status", () => {
    const [row] = withoutAppraisalDetails([person("a", "secret-a")]);
    expect(row.name).toBe("a");
    expect(row.appraisal).toBeNull();
    expect(row.appraisalWithheld).toBe(true);
    expect(JSON.stringify(row)).not.toContain("secret-a");
    expect(JSON.stringify(row)).not.toContain("DRAFT");
  });
});

describe("withholdUnopenableAppraisals", () => {
  it("keeps status and the appraisal id only when the view rule allows it", async () => {
    access.decideAppraisalAction.mockImplementation((_action: string, relation: { isPrimaryManager?: boolean }) => ({
      allowed: relation.isPrimaryManager === true,
    }));
    access.resolveAppraisalRelation
      .mockResolvedValueOnce({ isPrimaryManager: true })
      .mockResolvedValueOnce({ isPrimaryManager: false });
    const decided = await withholdUnopenableAppraisals(
      user,
      [person("open", "ap-open"), person("closed", "ap-closed"), person("none", null)],
      supabaseWith([
        { id: "ap-open", employee_id: "open", manager_employee_id: "SYN-MGR-01", division_id: "SYN-FIN", status: "DRAFT" },
        { id: "ap-closed", employee_id: "closed", manager_employee_id: "other", division_id: "SYN-OPS", status: "IN_PROGRESS" },
      ]) as never
    );
    expect(decided[0].appraisal?.appraisalId).toBe("ap-open");
    expect(decided[0].appraisal?.status).toBe("DRAFT");
    expect(decided[1].appraisal).toBeNull();
    expect(decided[1].appraisalWithheld).toBe(true);
    expect(JSON.stringify(decided[1])).not.toContain("ap-closed");
    expect(JSON.stringify(decided[1])).not.toContain("IN_PROGRESS");
    expect(decided[2].appraisal).toBeNull();
    expect(decided[2].appraisalWithheld).toBeFalsy();
  });

  it("strips every appraisal when the view rule refuses an administrator without HR", async () => {
    access.resolveAppraisalRelation.mockResolvedValue({ isSystemAdmin: true, isHr: false });
    access.decideAppraisalAction.mockReturnValue({ allowed: false });
    const [row] = await withholdUnopenableAppraisals(
      { id: "a1", roles: ["admin"], employee_id: "SYN-ADM-01" } as AuthUser,
      [person("emp", "ap-secret")],
      supabaseWith([
        { id: "ap-secret", employee_id: "emp", manager_employee_id: "SYN-MGR-01", division_id: "SYN-FIN", status: "DRAFT" },
      ]) as never
    );
    expect(row.appraisal).toBeNull();
    expect(row.appraisalWithheld).toBe(true);
    expect(JSON.stringify(row)).not.toContain("ap-secret");
    expect(JSON.stringify(row)).not.toContain("DRAFT");
  });
});
