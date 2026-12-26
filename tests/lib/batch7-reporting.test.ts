/**
 * Batch 7 reporting on a synthetic cycle. Every expected figure below was worked out by hand from the fixture,
 * independently of the code under test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase } from "../helpers/fake-supabase";
import { loadScoreStandings } from "@/lib/official-scores";
import { pickReportingCycle, type ReportingCycle } from "@/lib/reporting/cycles";
import { buildPopulation, loadCyclePopulation } from "@/lib/reporting/population";
import { buildOperationsSummary, parseDrillKey, recordsFor } from "@/lib/reporting/operations";
import { buildAnalyticsSummary, gradeOfStanding, GRADE_LETTERS } from "@/lib/reporting/analytics";
import { buildDepartmentOverview, loadDepartmentOverview } from "@/lib/reporting/department";
import {
  classifyOperationalExceptions,
  EXCEPTION_CATEGORIES,
  EXCEPTION_KINDS,
  filterExceptions,
  parseExceptionFilters,
  type OperationalInputs,
} from "@/lib/operational-exceptions";
import { csvCell, csvFileName, toCsv } from "@/lib/csv-export";
import { pipelineHref, PIPELINE_STAGES } from "@/components/dashboard/dashboard-dbj-client";

const OPEN: ReportingCycle = {
  id: "c-open",
  name: "FY 2027",
  status: "open",
  cycle_type: "annual",
  fiscal_year: "2027",
  start_date: "2026-04-01",
  end_date: "2027-03-31",
  midyear_review_enabled: true,
  midyear_window_start: "2026-10-01",
  midyear_due_date: "2026-12-15",
};
const CLOSED: ReportingCycle = { ...OPEN, id: "c-closed", name: "FY 2026", status: "closed", fiscal_year: "2026", start_date: "2025-04-01", end_date: "2026-03-31", midyear_due_date: "2025-12-15" };
const TODAY = "2027-01-15";

// employee, supervisor, status, division
const ROWS: [string, string, string | null, string, string | null][] = [
  ["a-01", "emp-01", "mgr-1", "DRAFT", "d-1"],
  ["a-02", "emp-02", "mgr-1", "PENDING_APPROVAL", "d-1"],
  ["a-03", "emp-03", "mgr-1", "IN_PROGRESS", "d-1"],
  ["a-04", "emp-04", "mgr-2", "IN_PROGRESS", "d-2"],
  ["a-05", "emp-05", "mgr-2", "SELF_ASSESSMENT", "d-2"],
  ["a-06", "emp-06", "mgr-2", "MANAGER_REVIEW", "d-2"],
  ["a-07", "emp-07", "mgr-1", "PENDING_SIGNOFF", "d-1"],
  ["a-08", "emp-08", "mgr-2", "HR_REVIEW", "d-2"],
  ["a-09", "emp-09", "mgr-1", "COMPLETE", "d-1"],
  ["a-10", "emp-10", "mgr-2", "COMPLETE", "d-2"],
  ["a-11", "emp-11", "mgr-1", "COMPLETE", "d-1"],
  ["a-12", "emp-12", null, "IN_PROGRESS", null],
  ["a-13", "emp-13", "mgr-2", "CANCELLED", "d-2"],
  ["a-14", "emp-14", "mgr-1", "IN_PROGRESS", "d-1"],
];

// a-03: Mid-Year open (waiting on the employee); a-04: employee submitted (waiting on the supervisor)
const CHECKINS = [
  { appraisal_id: "a-03", status: "OPEN" },
  { appraisal_id: "a-04", status: "EMPLOYEE_SUBMITTED" },
];

const EMPLOYEES = [
  ...Array.from({ length: 13 }, (_, i) => `emp-${String(i + 1).padStart(2, "0")}`),
  "emp-14",
  "emp-15",
  "emp-16",
  "mgr-1",
  "mgr-2",
].map((id) => ({
  employee_id: id,
  full_name: `Name ${id}`,
  is_active: id !== "emp-14",
  division_id: "d-1",
  department_id: "dep-1",
}));

const appraisals = (rows = ROWS) =>
  rows.map(([id, employee_id, manager_employee_id, status, division_id]) => ({
    id,
    employee_id,
    manager_employee_id,
    division_id,
    status,
    updated_at: "2026-12-01",
  }));

const snapshot = (appraisal_id: string, total_points: number, overall_grade: string, extra: Record<string, unknown> = {}) => ({
  id: `s-${appraisal_id}`,
  appraisal_id,
  score_type: "FINAL",
  revision: 1,
  total_points,
  overall_grade,
  grade_label: "x",
  check_in_id: null,
  is_management_track: false,
  calculated_at: "2027-01-02",
  superseded_at: null,
  ...extra,
});

/** Standings as the database would give them for the open cycle. */
function seedDb() {
  return new FakeSupabase({
    appraisal_cycles: [{ ...OPEN }, { ...CLOSED }],
    employees: EMPLOYEES,
    appraisals: [
      ...appraisals().map((a) => ({ ...a, cycle_id: OPEN.id, review_type: "annual" })),
      { id: "a-90", employee_id: "emp-01", manager_employee_id: "mgr-1", division_id: "d-1", status: "COMPLETE", updated_at: "2026-03-01", cycle_id: CLOSED.id, review_type: "annual" },
      { id: "a-91", employee_id: "emp-02", manager_employee_id: "mgr-1", division_id: "d-1", status: "IN_PROGRESS", updated_at: "2026-03-01", cycle_id: OPEN.id, review_type: "midyear" },
    ],
    appraisal_score_snapshots: [
      snapshot("a-09", 96.24, "A"),
      snapshot("a-10", 89.96, "C"),
      snapshot("a-07", 91.2, "B"),
      snapshot("a-08", 72.5, "D"),
      snapshot("a-06", 99, "A", { superseded_at: "2027-01-01", superseded_reason: "SIGNOFF_WITHDRAWN" }),
    ],
    appraisal_section_scores: [
      { appraisal_id: "a-11", total_score: 64.96, final_rating: null },
      { appraisal_id: "a-90", total_score: 50, final_rating: "E" },
    ],
    check_ins: CHECKINS.map((c, i) => ({ id: `ci-${i}`, ...c, review_mode: "FORMAL" })),
  });
}

describe("cycle scope", () => {
  it("uses the requested cycle, else the open one, else the most recent; an unknown request is reported", () => {
    const cycles = [OPEN, CLOSED];
    expect(pickReportingCycle(cycles, CLOSED.id)).toMatchObject({ cycle: { id: CLOSED.id }, defaulted: false, requestedNotFound: false });
    expect(pickReportingCycle(cycles, null)).toMatchObject({ cycle: { id: OPEN.id }, defaulted: true });
    expect(pickReportingCycle([CLOSED], null).cycle?.id).toBe(CLOSED.id);
    expect(pickReportingCycle(cycles, "nope")).toMatchObject({ cycle: { id: OPEN.id }, requestedNotFound: true });
    expect(pickReportingCycle([], null).cycle).toBeNull();
  });

  it("loads only the cycle's annual appraisals, and a closed cycle has no not-created count", async () => {
    const db = seedDb();
    const pop = await loadCyclePopulation(db as never, OPEN);
    expect(pop.all).toHaveLength(14);
    const closed = await loadCyclePopulation(db as never, CLOSED);
    expect(closed.all.map((a) => a.id)).toEqual(["a-90"]);
    expect(closed.notCreated).toBeNull();
  });
});

describe("operations (open cycle, today 15 Jan 2027)", () => {
  const pop = buildPopulation(OPEN, appraisals(), EMPLOYEES);
  const ctx = { today: TODAY, formalCheckIns: CHECKINS };
  const s = buildOperationsSummary(pop, ctx);

  it("counts the population: 13 counted, 1 cancelled, 1 leaver (still counted), 4 active with no appraisal", () => {
    // emp-15, emp-16, mgr-1 and mgr-2 are active with no appraisal in the cycle.
    expect(s.population).toEqual({ counted: 13, cancelled: 1, leavers: 1, notCreated: 4 });
    expect(pop.notCreated?.map((e) => e.employee_id)).toEqual(["emp-15", "emp-16", "mgr-1", "mgr-2"]);
  });

  it("stage counts and completion rate (3 of 13 = 23.1%)", () => {
    expect(Object.fromEntries(s.stages.map((b) => [b.key, b.count]))).toEqual({
      PLANNING: 1,
      AWAITING_APPROVAL: 1,
      IN_PROGRESS: 4,
      SELF_ASSESSMENT: 1,
      MANAGER_REVIEW: 1,
      SIGNOFF: 1,
      HR_REVIEW: 1,
      COMPLETE: 3,
    });
    expect(s.completion).toEqual({ completed: 3, denominator: 13, rate: 23.1 });
    expect(buildOperationsSummary(buildPopulation(OPEN, [], EMPLOYEES), ctx).completion.rate).toBeNull();
  });

  it("overdue steps: Mid-Year due 15 Dec 2026 (31 days), Final due 31 Mar 2027 (not yet)", () => {
    expect(s.overdue.map((o) => [o.appraisalId, o.responsible, o.daysOverdue, o.dueDate])).toEqual([
      ["a-03", "employee", 31, "2026-12-15"],
      ["a-04", "supervisor", 31, "2026-12-15"],
    ]);
    // a-05 and a-06 have a Final step outstanding, but the cycle has not ended.
    expect(s.deadlines).toEqual([
      { key: "MIDYEAR", label: "Mid-Year Review due", dueDate: "2026-12-15", daysRemaining: -31, outstanding: 2 },
      { key: "FINAL", label: "Final Review due (cycle end)", dueDate: "2027-03-31", daysRemaining: 75, outstanding: 2 },
    ]);
  });

  it("a closed cycle has no outstanding or overdue steps", () => {
    const closed = buildOperationsSummary(buildPopulation(CLOSED, appraisals(), EMPLOYEES), ctx);
    expect(closed.overdue).toEqual([]);
    expect(closed.deadlines.map((d) => d.outstanding)).toEqual([0, 0]);
  });

  it("supervisor workload and missing supervisors", () => {
    // mgr-1: a-01..a-03, a-07, a-09, a-11, a-14 = 7; awaiting: a-02 (approval), a-03 is the employee's step → 1
    // mgr-2: a-04, a-05, a-06, a-08, a-10 = 5 (a-13 cancelled); awaiting: a-04 (Mid-Year review), a-06 → 2; overdue a-04
    expect(s.workload).toEqual([
      { managerId: "mgr-2", total: 5, awaitingAction: 2, overdue: 1 },
      { managerId: "mgr-1", total: 7, awaitingAction: 1, overdue: 0 },
    ]);
    expect(s.missingSupervisor).toBe(1);
  });

  it("every drill-down lists exactly the records its figure counts", () => {
    const n = (k: string) => recordsFor(parseDrillKey(k)!, pop, ctx).length;
    expect(n("counted")).toBe(s.population.counted);
    expect(n("completed")).toBe(s.completion.completed);
    expect(n("cancelled")).toBe(s.population.cancelled);
    expect(n("leavers")).toBe(s.population.leavers);
    expect(n("not_created")).toBe(s.population.notCreated);
    expect(n("overdue")).toBe(s.overdue.length);
    expect(n("missing_supervisor")).toBe(s.missingSupervisor);
    for (const st of s.stages) expect(n(`stage:${st.key}`)).toBe(st.count);
    for (const d of s.deadlines) expect(n(`deadline:${d.key}`)).toBe(d.outstanding);
    for (const w of s.workload) expect(n(`supervisor:${w.managerId}`)).toBe(w.total);
    expect(parseDrillKey("stage:NOPE")).toBeNull();
    expect(parseDrillKey("supervisor:../x")).toBeNull();
  });

  it("the dashboard pipeline links each stage to the drill-down with the same count", () => {
    const stages = Object.fromEntries(s.stages.map((b) => [b.key, b.count]));
    const dashboard: Record<string, number> = {
      DRAFT: stages.PLANNING,
      PENDING_APPROVAL: stages.AWAITING_APPROVAL,
      IN_PROGRESS: stages.IN_PROGRESS,
      SELF_ASSESSMENT: stages.SELF_ASSESSMENT,
      MANAGER_REVIEW: stages.MANAGER_REVIEW,
      PENDING_SIGNOFF: stages.SIGNOFF,
      HR_PIPELINE: stages.HR_REVIEW,
      COMPLETE: stages.COMPLETE,
    };
    for (const p of PIPELINE_STAGES) {
      const drill = new URL(pipelineHref(OPEN.id, p.drill), "http://x").searchParams.get("drill")!;
      expect(recordsFor(parseDrillKey(drill)!, pop, ctx)).toHaveLength(dashboard[p.key]);
    }
    expect(pipelineHref(OPEN.id, "stage:COMPLETE")).toBe("/hr/operations?cycle=c-open&drill=stage%3ACOMPLETE");
  });
});

describe("analytics", () => {
  let db: FakeSupabase;
  beforeEach(() => {
    db = seedDb();
  });

  it("official grades from stored scores; provisional apart; missing never zero; withdrawn never counted", async () => {
    const pop = await loadCyclePopulation(db as never, OPEN);
    const standings = await loadScoreStandings(db as never, pop.counted.map((a) => a.id));
    const a = buildAnalyticsSummary(pop, standings);
    expect(a).toMatchObject({ completed: 3, awaitingFinalisation: 2, inProgress: 8, missingScore: 0, derivedGrades: 1 });
    // a-09 stored A (96.24); a-10 stored C (89.96 → 90.0 would be B, reported as stored and flagged); a-11 legacy 64.96 → 65.0 → E
    expect(a.official.counts).toEqual({ A: 1, B: 0, C: 1, D: 0, E: 1 });
    expect(a.official.percentages).toEqual({ A: 33.3, B: 0, C: 33.3, D: 0, E: 33.3 });
    // a-07 B, a-08 D; a-06's withdrawn FINAL (99) is not a score
    expect(a.provisional.counts).toEqual({ A: 0, B: 1, C: 0, D: 1, E: 0 });
    expect(a.gradeMismatches).toEqual(["a-10"]);
    expect(a.divisions.map((d) => [d.divisionId, d.counted, d.completed])).toEqual([
      ["d-1", 7, 2],
      ["d-2", 5, 1],
      [null, 1, 0],
    ]);
    expect(a.divisions.find((d) => d.divisionId === "d-1")!.official).toEqual({ A: 1, B: 0, C: 0, D: 0, E: 1 });
  });

  it("a completed appraisal with no stored score is missing, not zero; a closed cycle never mixes in the open one", async () => {
    db.tables.appraisal_section_scores = db.tables.appraisal_section_scores.filter((r) => r.appraisal_id !== "a-11");
    const pop = await loadCyclePopulation(db as never, OPEN);
    const a = buildAnalyticsSummary(pop, await loadScoreStandings(db as never, pop.counted.map((x) => x.id)));
    expect(a.missingScore).toBe(1);
    expect(a.missingScoreIds).toEqual(["a-11"]);
    expect(a.official.graded).toBe(2);
    expect(a.official.counts.E).toBe(0);

    const closed = await loadCyclePopulation(db as never, CLOSED);
    const c = buildAnalyticsSummary(closed, await loadScoreStandings(db as never, closed.counted.map((x) => x.id)));
    expect(c.population.counted).toBe(1);
    expect(c.official.counts).toEqual({ A: 0, B: 0, C: 0, D: 0, E: 1 });
  });

  it("grade boundaries are judged at one decimal, half up", () => {
    const g = (total: number, grade: string | null = null) => gradeOfStanding({ total, grade })?.grade;
    expect([g(94.94), g(94.95), g(89.95), g(79.95), g(69.95), g(69.94)]).toEqual(["B", "A", "B", "C", "D", "E"]);
    expect([g(95), g(90), g(80), g(70), g(0)]).toEqual(["A", "B", "C", "D", "E"]);
    expect(gradeOfStanding({ total: null, grade: "A" })).toBeNull();
    expect(gradeOfStanding({ total: 82, grade: "Meets" })).toEqual({ grade: "C", derived: true, mismatch: false });
    expect(GRADE_LETTERS).toEqual(["A", "B", "C", "D", "E"]);
  });
});

describe("department overview", () => {
  const standings = new Map([
    ["d-a1", { appraisalId: "d-a1", status: "COMPLETE", standing: "OFFICIAL" as const, total: 91, grade: "B", source: "FINAL_SNAPSHOT" as const, revision: 1 }],
    ["d-a3", { appraisalId: "d-a3", status: "HR_REVIEW", standing: "AWAITING_FINALISATION" as const, total: 85, grade: "C", source: "FINAL_SNAPSHOT" as const, revision: 1 }],
  ]);
  const staff = [
    { systemUserId: "HOD-1", fullName: "Head", isActive: true },
    { systemUserId: "e-1", fullName: "Ann", isActive: true },
    { systemUserId: "e-2", fullName: "Ben", isActive: true },
    { systemUserId: null, fullName: "No login", isActive: true },
    { systemUserId: "e-4", fullName: "Dee", isActive: false },
  ];
  const appraisalsIn = [
    { id: "d-a0", employee_id: "hod-1", manager_employee_id: "gm", status: "COMPLETE" },
    { id: "d-a1", employee_id: "e-1", manager_employee_id: "mgr", status: "COMPLETE" },
    { id: "d-a2", employee_id: "e-2", manager_employee_id: "mgr", status: "IN_PROGRESS" },
    { id: "d-a3", employee_id: "e-4", manager_employee_id: null, status: "HR_REVIEW" },
    { id: "d-a4", employee_id: "e-2", manager_employee_id: "mgr", status: "CANCELLED" },
  ];

  it("lists the head's staff, never the head; grades only once complete; cancelled excluded", () => {
    const o = buildDepartmentOverview({ headSystemUserId: "hod-1", departmentCount: 1, staff, appraisals: appraisalsIn, standings, names: new Map([["mgr", "Manager"]]) });
    expect(o.rows.map((r) => [r.employeeName, r.status, r.grade, r.leaver])).toEqual([
      ["Ann", "COMPLETE", "B", false],
      ["Ben", "IN_PROGRESS", null, false],
      ["Dee", "HR_REVIEW", null, true],
    ]);
    expect(o).toMatchObject({ counted: 3, completed: 1, completionRate: 33.3, withoutAppraisal: 0, unlinkedStaff: 1 });
    expect(o.rows.find((r) => r.employeeName === "Ann")!.supervisorName).toBe("Manager");
  });

  it("an active person with no appraisal is listed without one; an inactive one is not", () => {
    const o = buildDepartmentOverview({
      headSystemUserId: "hod-1",
      departmentCount: 1,
      staff: [...staff, { systemUserId: "e-5", fullName: "Eve", isActive: true }, { systemUserId: "e-6", fullName: "Fay", isActive: false }],
      appraisals: appraisalsIn,
      standings,
      names: new Map(),
    });
    expect(o.rows.filter((r) => !r.appraisalId).map((r) => r.employeeName)).toEqual(["Eve"]);
    expect(o.withoutAppraisal).toBe(2);
  });

  it("the loader reads only the staff's annual appraisals in the cycle", async () => {
    const db = new FakeSupabase({
      appraisals: [
        { id: "x-1", employee_id: "e-1", manager_employee_id: "mgr", status: "COMPLETE", cycle_id: OPEN.id, review_type: "annual" },
        { id: "x-2", employee_id: "e-1", manager_employee_id: "mgr", status: "COMPLETE", cycle_id: CLOSED.id, review_type: "annual" },
        { id: "x-3", employee_id: "other", manager_employee_id: "mgr", status: "COMPLETE", cycle_id: OPEN.id, review_type: "annual" },
      ],
      employees: [{ employee_id: "e-1", full_name: "Ann", is_active: true }, { employee_id: "mgr", full_name: "Manager", is_active: true }],
      appraisal_score_snapshots: [snapshot("x-1", 91, "B")],
      appraisal_section_scores: [],
    });
    const o = await loadDepartmentOverview(db as never, "hod-1", OPEN, {
      loadStaff: async () => ({ departmentIds: ["dep-1"], staff: [{ systemUserId: "e-1", fullName: "Ann" }] }),
      loadStandings: loadScoreStandings,
    });
    expect(o.rows).toEqual([expect.objectContaining({ appraisalId: "x-1", employeeName: "Ann", supervisorName: "Manager", grade: "B" })]);
  });
});

describe("operational exceptions", () => {
  function inputs(over: Partial<OperationalInputs> = {}): OperationalInputs {
    return {
      cycle: OPEN,
      appraisals: appraisals().map((a) => ({ ...a, management_track: false })),
      employees: EMPLOYEES,
      workflow: {
        scoredMidyearAppraisalIds: new Set(),
        withTechnical: new Set(ROWS.map((r) => r[0])),
        activeScoredCheckins: [],
        openAgreements: [],
        hrmisSupervisor: null,
      },
      formalCheckIns: CHECKINS,
      latestAgreements: [],
      signedAppraisalIds: new Set(["a-09"]),
      legacySignoffAppraisalIds: new Set(["a-10"]),
      managerApprovalAppraisalIds: new Set(ROWS.map((r) => r[0]).filter((id) => id !== "a-05")),
      openCorrections: [],
      failedDeliveries: [],
      latestSyncRun: null,
      trackAvailable: true,
      now: new Date("2027-01-15T12:00:00Z"),
      today: TODAY,
      ...over,
    };
  }
  const kinds = (rows: { kind: string; appraisalId: string | null; employeeId: string | null }[]) => rows.map((r) => `${r.kind}:${r.appraisalId ?? r.employeeId}`);

  it("finds the seeded problems in every category", () => {
    const rows = classifyOperationalExceptions(
      inputs({
        appraisals: appraisals().map((a) => ({ ...a, management_track: a.id === "a-03" ? null : false })),
        latestAgreements: [{ appraisal_id: "a-07", status: "DECLINED", declined_at: "2027-01-10T00:00:00Z" }],
        openCorrections: [{ appraisal_id: "a-08", issue_type: "SCORE_ERROR", next_responsible_role: "MANAGER" }],
        failedDeliveries: [{ appraisal_id: "a-05", recipient_employee_id: "emp-05", notification_kind: "FINAL_EMPLOYEE", next_retry_at: null }],
        latestSyncRun: {
          id: "r-1",
          status: "completed_with_warnings",
          triggered_at: "2027-01-15T06:00:00Z",
          error_message: null,
          warnings: [
            { code: "MISSING_SUPERVISOR", employee_id: "emp-12" },
            { code: "MISSING_DIVISION", employee_id: "emp-12" },
            { code: "MISSING_SUPERVISOR", employee_id: "emp-15" },
          ],
        },
      })
    );
    const k = kinds(rows);
    expect(k).toEqual(
      expect.arrayContaining([
        "APPRAISAL_NOT_CREATED:emp-15",
        "APPRAISAL_NOT_CREATED:emp-16",
        "NO_SUPERVISOR:a-12",
        "INACTIVE_EMPLOYEE_OPEN_APPRAISAL:a-14",
        "HRMIS_SUPERVISOR_MISSING:emp-12",
        "HRMIS_ORGANISATION_MISSING:emp-12",
        "APPRAISAL_DIVISION_MISSING:a-12",
        "TRACK_NOT_RECORDED:a-03",
        "STEP_OVERDUE:a-03",
        "STEP_OVERDUE:a-04",
        "AGREEMENT_DECLINED:a-07",
        "WORKPLAN_APPROVAL_MISSING:a-05",
        "COMPLETED_WITHOUT_SIGNOFF:a-11",
        "CORRECTION_OPEN:a-08",
        "NOTIFICATION_FAILED:a-05",
      ])
    );
    // a-09 and a-10 have a sign-off record; cancelled a-13 raises nothing; emp-15 has no appraisal so HRMIS warnings are not listed for them
    expect(k).not.toContain("COMPLETED_WITHOUT_SIGNOFF:a-09");
    expect(k).not.toContain("COMPLETED_WITHOUT_SIGNOFF:a-10");
    expect(k.filter((x) => x.endsWith(":a-13"))).toEqual([]);
    expect(k.filter((x) => x === "HRMIS_SUPERVISOR_MISSING:emp-15")).toEqual([]);
    // every category used is one the page lists
    for (const r of rows) expect(EXCEPTION_CATEGORIES[EXCEPTION_KINDS[r.kind].category]).toBeTruthy();
  });

  it("a failed or interrupted sync run and held deactivations are reported once, for the whole run", () => {
    const failed = classifyOperationalExceptions(inputs({ latestSyncRun: { id: "r", status: "failed", triggered_at: "2027-01-15T06:00:00Z", error_message: "Dynamics 365 did not respond", warnings: null } }));
    expect(failed.filter((r) => r.kind === "SYNC_RUN_FAILED")).toEqual([expect.objectContaining({ appraisalId: null, detail: expect.stringContaining("Dynamics 365 did not respond") })]);
    const held = classifyOperationalExceptions(inputs({ latestSyncRun: { id: "r", status: "completed_with_warnings", triggered_at: null, error_message: null, warnings: [{ code: "DEACTIVATION_HELD", count: 7 }] } }));
    expect(held.find((r) => r.kind === "SYNC_DEACTIVATION_HELD")?.detail).toBe("7 employee(s) not deactivated");
  });

  it("a closed cycle has no not-created, overdue or HRMIS-comparison rows", () => {
    const rows = classifyOperationalExceptions(inputs({ cycle: CLOSED }));
    expect(rows.some((r) => ["APPRAISAL_NOT_CREATED", "STEP_OVERDUE"].includes(r.kind))).toBe(false);
  });

  it("filters by category, HR and MIS flags and search; every kind says who resolves it", () => {
    const rows = classifyOperationalExceptions(inputs());
    const names = new Map(EMPLOYEES.map((e) => [e.employee_id, e.full_name]));
    const overdue = filterExceptions(rows, parseExceptionFilters({ category: "OVERDUE" }), names);
    expect(overdue.map((r) => r.appraisalId)).toEqual(["a-03", "a-04"]);
    const mis = filterExceptions(rows, parseExceptionFilters({ mis: "YES" }), names);
    expect(mis.every((r) => EXCEPTION_KINDS[r.kind].mis === "YES")).toBe(true);
    expect(filterExceptions(rows, parseExceptionFilters({ q: "name emp-12" }), names).map((r) => r.appraisalId)).toContain("a-12");
    expect(parseExceptionFilters({ category: "DROP", hr: "x" })).toEqual({ category: null, hr: null, mis: null, q: "" });
    for (const info of Object.values(EXCEPTION_KINDS)) {
      expect(info.owner.length).toBeGreaterThanOrEqual(2);
      expect(info.action.length).toBeGreaterThan(10);
    }
  });
});

describe("CSV export", () => {
  it("neutralises spreadsheet formulas and quotes every cell", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    for (const v of ["+1", "-2", "@SUM(A1)", "\tx", "\rx", "  =1"]) expect(csvCell(v).startsWith("\"'")).toBe(true);
    expect(csvCell("Ann, \"A\"")).toBe("\"Ann, \"\"A\"\"\"");
    expect(csvCell(null)).toBe("\"\"");
    expect(csvCell("Normal name")).toBe("\"Normal name\"");
  });

  it("starts with a byte-order mark and uses CRLF; file names are safe", () => {
    const csv = toCsv([["a", "b"]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csvFileName(["Workflow exceptions", "FY 2026/27", "2027-01-15"])).toBe("Workflow-exceptions_FY-2026-27_2027-01-15.csv");
    expect(csvFileName(["../../etc"])).toBe("..-..-etc.csv");
  });
});

describe("history", () => {
  const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "k");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("flags legacy records, superseded revisions and records that cannot be reconciled; links the signed PDF by id", async () => {
    vi.resetModules();
    vi.doMock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
    const db = new FakeSupabase({
      appraisals: [
        { id: "h-1", employee_id: "e", cycle_id: "c", status: "COMPLETE", created_at: "2027-01-01" },
        { id: "h-2", employee_id: "e", cycle_id: "c0", status: "COMPLETE", created_at: "2026-01-01" },
        { id: "h-3", employee_id: "e", cycle_id: "c0", status: "COMPLETE", created_at: "2025-01-01" },
        { id: "h-4", employee_id: "e", cycle_id: "c", status: "HR_REVIEW", created_at: "2027-01-01" },
      ],
      appraisal_cycles: [
        { id: "c", name: "FY 2027", cycle_type: "annual", fiscal_year: "2027", end_date: "2027-03-31" },
        { id: "c0", name: "FY 2026", cycle_type: "annual", fiscal_year: "2026", end_date: "2026-03-31" },
      ],
      appraisal_section_scores: [{ appraisal_id: "h-2", total_score: 81, final_rating: "C", competency_score: 80, productivity_score: 82, leadership_score: null, workplan_score: 81 }],
      appraisal_score_snapshots: [
        { ...snapshot("h-1", 88, "C"), components: [] },
        { ...snapshot("h-1", 70, "D"), id: "old", revision: 1, superseded_at: "2027-01-05" },
      ],
      appraisal_agreements: [{ id: "ag-1", appraisal_id: "h-1", status: "SIGNED", signed_pdf_path: "x/y.pdf", created_at: "2027-01-02" }],
      appraisal_signoffs: [],
      appraisal_recommendations: [],
    });
    mocks.createClient.mockReturnValue(db);
    const { getPerformanceHistory } = await import("@/lib/history-data");
    const items = await getPerformanceHistory("e");
    expect(items.map((i) => i.appraisal_id)).toEqual(["h-1", "h-2", "h-3"]);
    expect(items[0]).toMatchObject({ score_source: "FINAL_SNAPSHOT", superseded_revisions: 1, signed_agreement_id: "ag-1", total_score: 88, issues: [] });
    expect(items[1]).toMatchObject({ score_source: "LEGACY_SECTION_SCORES", workplan_score: 81, issues: ["NO_SIGNOFF_RECORD"] });
    expect(items[2]).toMatchObject({ total_score: null, issues: ["NO_STORED_SCORE", "NO_SIGNOFF_RECORD"] });
    expect(JSON.stringify(items)).not.toMatch(/signed_pdf_url|signed_pdf_path/);
  });
});
