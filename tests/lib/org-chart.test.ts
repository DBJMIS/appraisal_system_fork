import { describe, expect, it } from "vitest";
import {
  attachOrgReports,
  defaultTeamView,
  jobTitleLabel,
  orgChartLayout,
  type OrgChartPerson,
} from "@/lib/org-chart";

const person = (id: string, extra: Partial<OrgChartPerson> = {}): OrgChartPerson => ({
  hrEmployeeId: id,
  systemUserId: id,
  name: id,
  jobTitle: "Officer",
  inactive: false,
  appraisal: { appraisalId: `ap-${id}`, status: "DRAFT", access: "direct", cycleName: "FY 2026" },
  reports: [],
  ...extra,
});

describe("org chart layout", () => {
  it("uses a row for 0 to 4 direct reports and a stack for 5 or more", () => {
    expect(orgChartLayout(0)).toBe("row");
    expect(orgChartLayout(1)).toBe("row");
    expect(orgChartLayout(4)).toBe("row");
    expect(orgChartLayout(5)).toBe("stack");
    expect(orgChartLayout(10)).toBe("stack");
  });

  it("defaults to List for 5 or more reports or below 768px", () => {
    expect(defaultTeamView(4, 1440)).toBe("chart");
    expect(defaultTeamView(5, 1440)).toBe("list");
    expect(defaultTeamView(1, 390)).toBe("list");
  });

  it("shows Job title not set when the title is missing", () => {
    expect(jobTitleLabel(null)).toBe("Job title not set");
    expect(jobTitleLabel("  ")).toBe("Job title not set");
    expect(jobTitleLabel("Officer")).toBe("Officer");
  });
});

describe("org chart tree", () => {
  it("nests four levels and stops a circular reporting line", () => {
    const reports = new Map<string, OrgChartPerson[]>([
      ["root", [person("a")]],
      ["a", [person("b")]],
      ["b", [person("c")]],
      ["c", [person("d"), person("root")]],
      ["d", [person("e")]],
    ]);
    const tree = attachOrgReports(person("root"), reports, 0, new Set());
    expect(tree.reports[0].name).toBe("a");
    expect(tree.reports[0].reports[0].name).toBe("b");
    expect(tree.reports[0].reports[0].reports[0].name).toBe("c");
    expect(tree.reports[0].reports[0].reports[0].reports[0].name).toBe("d");
    expect(tree.reports[0].reports[0].reports[0].reports[0].reports).toEqual([]);
    expect(tree.reports[0].reports[0].reports[0].reports.map((n) => n.name)).not.toContain("root");
  });
});
