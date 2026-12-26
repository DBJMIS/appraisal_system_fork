import { describe, expect, it } from "vitest";
import { cycleReadiness, cycleStatusChangeError, validateCompetencyTemplate } from "@/lib/cycle-lifecycle";

describe("cycle status changes", () => {
  it("allows only the pairs migration 0085 allows", () => {
    expect(cycleStatusChangeError("draft", "open")).toBeNull();
    expect(cycleStatusChangeError("draft", "closed")).toBeNull();
    expect(cycleStatusChangeError("open", "closed")).toBeNull();
    expect(cycleStatusChangeError("closed", "open")).toBeNull();
    expect(cycleStatusChangeError("closed", "archived")).toBeNull();
    expect(cycleStatusChangeError("open", "draft")).toMatch(/cannot/);
    expect(cycleStatusChangeError("archived", "open")).toMatch(/cannot/);
    expect(cycleStatusChangeError("open", "deleted")).toMatch(/Unknown/);
    expect(cycleStatusChangeError("open", "open")).toBeNull();
  });
});

describe("competency template", () => {
  const cats = [{ id: "c1", name: "Core", active: true }];
  it("accepts named competencies in active categories, without inventing weights", () => {
    expect(validateCompetencyTemplate(cats, [{ id: "f1", category_id: "c1", name: "Integrity", active: true, weight: null }])).toEqual({ ok: true, problems: [] });
  });
  it("reports an empty set, an orphan, a bad weight and a duplicate name", () => {
    expect(validateCompetencyTemplate([], []).ok).toBe(false);
    const bad = validateCompetencyTemplate(cats, [
      { id: "f1", category_id: "missing", name: "Integrity", active: true, weight: null },
      { id: "f2", category_id: "c1", name: "Integrity", active: true, weight: 0 },
      { id: "f3", category_id: "c1", name: "  ", active: true, weight: null },
    ]);
    expect(bad.ok).toBe(false);
    expect(bad.problems.join(" ")).toMatch(/not in an active category/);
    expect(bad.problems.join(" ")).toMatch(/not a positive number/);
    expect(bad.problems.join(" ")).toMatch(/no name/);
  });
});

describe("cycle readiness", () => {
  const base = {
    status: "draft",
    start_date: "2026-04-01",
    end_date: "2027-03-31",
    midyear_review_enabled: true,
    midyear_window_start: "2026-10-01",
    midyear_due_date: "2026-12-15",
    otherOpenCycleNames: [] as string[],
    activeEmployees: 10,
    employeesWithoutSupervisor: 0,
    template: { ok: true, problems: [] as string[] },
  };
  it("is ready when dates, Mid-Year dates and the competency set are in order", () => {
    expect(cycleReadiness(base)).toEqual({ ready: true, blockers: [], warnings: [] });
  });
  it("blocks a Mid-Year due date outside the cycle and warns about another open cycle", () => {
    const r = cycleReadiness({ ...base, midyear_due_date: "2027-06-01", otherOpenCycleNames: ["FY 2026"] });
    expect(r.ready).toBe(false);
    expect(r.blockers).toContain("The Mid-Year due date is outside the cycle.");
    expect(r.warnings[0]).toMatch(/FY 2026/);
  });
  it("names employees without a supervisor and the corrective action, without blocking the open", () => {
    const r = cycleReadiness({
      ...base,
      employeesWithoutSupervisor: 2,
      employeesWithoutSupervisorNames: ["Ada Lovelace", "Grace Hopper"],
    });
    expect(r.ready).toBe(true);
    expect(r.warnings[0]).toMatch(/Ada Lovelace, Grace Hopper/);
    expect(r.warnings[0]).toMatch(/cannot be submitted until HR assigns one/);
  });
});
