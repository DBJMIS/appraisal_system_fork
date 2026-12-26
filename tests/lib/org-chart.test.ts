import { describe, expect, it } from "vitest";
import {
  attachOrgReports,
  defaultTeamView,
  jobTitleLabel,
  orgChartLayout,
  splitOrgWings,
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
  appraisalWithheld: extra.appraisalWithheld,
  ...extra,
});

describe("org chart layout", () => {
  it("chooses the layout from the team size and the container width", () => {
    expect(orgChartLayout(1, 1440)).toBe("row");
    expect(orgChartLayout(4, 1024)).toBe("row");
    expect(orgChartLayout(4, 800)).toBe("column");
    expect(orgChartLayout(1, 768)).toBe("column");
    expect(orgChartLayout(5, 1440)).toBe("wings");
    expect(orgChartLayout(10, 1024)).toBe("wings");
    expect(orgChartLayout(10, 900)).toBe("column");
    expect(orgChartLayout(4, 390)).toBe("stack");
    expect(orgChartLayout(10, 390)).toBe("stack");
  });

  it("fills the left wing before the right", () => {
    expect(splitOrgWings(["a", "b", "c", "d", "e"])).toEqual({ left: ["a", "b", "c"], right: ["d", "e"] });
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
