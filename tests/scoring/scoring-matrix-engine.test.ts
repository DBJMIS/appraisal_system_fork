/**
 * Batch 5 scoring matrix, calculation cases (M01-M03, M05-M17). Every expected value is calculated by hand in the
 * comment above it from the published rules (docs/scoring-specification.md), never by calling the engine twice.
 *
 * Rules used: non-management weights core 10, productivity 10, technical 10, workplan 70; management adds
 * leadership 10 and workplan 60. Rating code n scores n × 10%. Section % = Σ(weight × value) / Σweight, rounded to a
 * whole percent (half up). Section points = section weight × max(20, min(100, %)) / 100, one decimal. Total = sum of
 * section points, one decimal. Grade from the total: A ≥ 95, B ≥ 90, C ≥ 80, D ≥ 70, else E.
 */
import { afterAll, describe, expect, it } from "vitest";
import { FakeSupabase } from "../helpers/fake-supabase";
import { matrixRecorder } from "./matrix-report";
import {
  calcPoints,
  calcSummary,
  deriveGrade,
  formatScore,
  roundHalfUp,
  type SummaryCalcProps,
  type SummaryResult,
  type WeightedRatingItem,
  type WorkplanItemSummary,
} from "@/lib/summary-calc";
import { calcKpiResult, kpiInputError } from "@/lib/metric-calc";
import { annualWorkplanItem } from "@/lib/appraisal-summary-input";
import { midyearRatingItem, midyearWorkplanItem } from "@/lib/midyear-summary-input";
import { persistScoreSnapshot } from "@/lib/appraisal-score-snapshot";

const report = matrixRecorder("engine");
afterAll(() => report.flush());

const r = (manager_rating: string | null, self_rating: string | null = null, weight = 100): WeightedRatingItem => ({ manager_rating, self_rating, weight });
const wp = (weight: number, supervisor: number | null, employee: number | null = supervisor): WorkplanItemSummary => ({
  weight,
  actual_result: supervisor,
  employee_result: employee,
});
const input = (over: Partial<SummaryCalcProps>): SummaryCalcProps => ({
  workplanItems: [wp(100, 80)],
  competencies: [r("8", "8")],
  productivity: [r("8", "8")],
  technical: [r("8", "8")],
  leadership: [],
  isManagementTrack: false,
  ...over,
});
const sections = (res: SummaryResult) => Object.fromEntries(res.components.map((c) => [c.key, [c.actual, c.points]]));
const headline = (res: SummaryResult) => ({ total: res.totalPoints, grade: res.overallGrade, complete: res.complete });

// M01/M02 share their assessment data
const CORE = [r("8", "7", 60), r("9", "7", 40)];
const PROD = [r("7", "8", 100)];
const TECH = [r("6", "7", 50), r("9", "7", 50)];
const WORKPLAN = [wp(50, 90, 95), wp(30, 100, 100), wp(20, 65, 70)];

describe("scoring matrix: calculation", () => {
  it("M01 complete non-management appraisal", () => {
    const props = input({ competencies: CORE, productivity: PROD, technical: TECH, workplanItems: WORKPLAN });
    const official = calcSummary(props);
    const employee = calcSummary(props, { perspective: "employee" });
    // Supervisor: core (60×0.8 + 40×0.9)/100 = 84% → 8.4; productivity 70% → 7.0; technical (50×0.6 + 50×0.9)/100 = 75% → 7.5;
    // workplan (50×90 + 30×100 + 20×65)/100 = 88% → 70 × 0.88 = 61.6. Total 84.5 → C.
    const expected = { sections: { cc: [84, 8.4], prod: [70, 7], technical: [75, 7.5], workplan: [88, 61.6] }, total: 84.5, grade: "C" };
    // Employee: core 70% → 7.0; productivity 80% → 8.0; technical 70% → 7.0; workplan (50×95 + 30×100 + 20×70)/100 = 91.5 → 92% → 64.4. Total 86.4 → C.
    const expectedEmployee = { total: 86.4, grade: "C" };
    const actual = { sections: sections(official), total: official.totalPoints, grade: official.overallGrade };
    report.record({ id: "M01", title: "Complete non-management appraisal", inputs: props, expected: { ...expected, employee: expectedEmployee }, actual: { ...actual, employee: { total: employee.totalPoints, grade: employee.overallGrade } } });
    expect(actual).toEqual(expected);
    expect({ total: employee.totalPoints, grade: employee.overallGrade }).toEqual(expectedEmployee);
    expect(official.gradeBand).toBe("Meets Expectations");
    expect(formatScore(official.totalPoints)).toBe("84.5");
  });

  it("M02 complete management appraisal", () => {
    const props = input({ competencies: CORE, productivity: PROD, technical: TECH, leadership: [r("6", "8", 100)], workplanItems: WORKPLAN, isManagementTrack: true });
    const official = calcSummary(props);
    const employee = calcSummary(props, { perspective: "employee" });
    // As M01 plus leadership 60% → 6.0; workplan weight 60: 60 × 0.88 = 52.8. Total 8.4 + 7.0 + 7.5 + 6.0 + 52.8 = 81.7 → C.
    const expected = { sections: { cc: [84, 8.4], prod: [70, 7], technical: [75, 7.5], leadership: [60, 6], workplan: [88, 52.8] }, total: 81.7, grade: "C" };
    // Employee: 7.0 + 8.0 + 7.0 + leadership 80% → 8.0 + 60 × 0.92 = 55.2 → 85.2 → C.
    const expectedEmployee = { total: 85.2, grade: "C" };
    const actual = { sections: sections(official), total: official.totalPoints, grade: official.overallGrade };
    report.record({ id: "M02", title: "Complete management appraisal", inputs: props, expected: { ...expected, employee: expectedEmployee }, actual: { ...actual, employee: { total: employee.totalPoints, grade: employee.overallGrade } } });
    expect(actual).toEqual(expected);
    expect({ total: employee.totalPoints, grade: employee.overallGrade }).toEqual(expectedEmployee);
  });

  it("M03 employee and supervisor results differ: the supervisor's is official, the employee's is kept", () => {
    // Stored row: the employee reported 100%, the supervisor verified 60%.
    const item = annualWorkplanItem({ weight: 100, actual_result: 100, employee_actual_result: 100, mgr_result: 60 });
    const props = input({ workplanItems: [item] });
    const official = calcSummary(props);
    const employee = calcSummary(props, { perspective: "employee" });
    // Competencies 8.0 × 3 = 24.0. Supervisor workplan 70 × 0.60 = 42.0 → 66.0 E. Employee 70 × 1.00 = 70.0 → 94.0 B.
    const expected = { item: { weight: 100, actual_result: 60, employee_result: 100 }, official: { total: 66, grade: "E" }, employee: { total: 94, grade: "B" } };
    const actual = { item, official: { total: official.totalPoints, grade: official.overallGrade }, employee: { total: employee.totalPoints, grade: employee.overallGrade } };
    report.record({ id: "M03", title: "Employee and supervisor results differ", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M05 an explicit zero is a valid assessed result (the 20% floor applies to it)", () => {
    const props = input({ workplanItems: [wp(100, 0, 50), wp(0, null, null)] });
    const res = calcSummary(props);
    // Workplan 0% is assessed: 70 × max(20, 0)/100 = 14.0. The zero-weight objective is not counted. 24.0 + 14.0 = 38.0 → E.
    const expected = { complete: true, workplan: [0, 14], total: 38, grade: "E" };
    const actual = { complete: res.complete, workplan: sections(res).workplan, total: res.totalPoints, grade: res.overallGrade };
    report.record({ id: "M05", title: "Explicit zero", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M06 a missing employee result leaves only the employee view incomplete", () => {
    const props = input({ workplanItems: [wp(60, 80, null), wp(40, 70, 90)] });
    const official = calcSummary(props);
    const employee = calcSummary(props, { perspective: "employee" });
    // Supervisor: (60×80 + 40×70)/100 = 76% → 53.2; 24.0 + 53.2 = 77.2 → D. Employee view: no total.
    const expected = {
      official: { total: 77.2, grade: "D", complete: true },
      employee: { total: null, grade: null, complete: false, missing: ["Workplan: 1 of 2 objective(s) without an employee result"] },
    };
    const actual = { official: headline(official), employee: { ...headline(employee), missing: employee.missing } };
    report.record({ id: "M06", title: "Missing employee result", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M07 a missing supervisor result gives no official total and no floor points", () => {
    const props = input({ workplanItems: [wp(60, null, 80), wp(40, 70, 90)] });
    const res = calcSummary(props);
    const expected = {
      total: null,
      grade: null,
      complete: false,
      gradeBand: null,
      workplan: [null, null],
      otherSections: [8, 8, 8],
      missing: ["Workplan: 1 of 2 objective(s) without a supervisor-verified result"],
    };
    const actual = {
      ...headline(res),
      gradeBand: res.gradeBand,
      workplan: sections(res).workplan,
      otherSections: ["cc", "prod", "technical"].map((k) => sections(res)[k][1]),
      missing: res.missing,
    };
    report.record({ id: "M07", title: "Missing supervisor result", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M08 a missing mandatory competency rating (or an empty section) leaves the appraisal unscored", () => {
    const props = input({ competencies: [r("8", null, 50), r(null, "7", 50)], technical: [] });
    const res = calcSummary(props);
    const invalidCode = calcSummary(input({ productivity: [r("11")] }));
    const expected = {
      total: null,
      complete: false,
      missing: ["Core Competencies: 1 of 2 supervisor rating(s) missing", "Technical Competency: no items to assess"],
      invalidCodeMissing: ["Productivity: 1 of 1 supervisor rating(s) missing"],
    };
    const actual = { total: res.totalPoints, complete: res.complete, missing: res.missing, invalidCodeMissing: invalidCode.missing };
    report.record({ id: "M08", title: "Missing mandatory competency rating", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M09 workplan weights that do not total 100 are scored as a weighted average and flagged; out-of-range results are refused", () => {
    const props = input({ workplanItems: [wp(50, 100), wp(30, 60)] });
    const res = calcSummary(props);
    const over = calcSummary(input({ workplanItems: [wp(100, 120)] }));
    const negative = calcSummary(input({ workplanItems: [wp(100, -5)] }));
    // (50×100 + 30×60) / 80 = 85% → 59.5; 24.0 + 59.5 = 83.5 → C, with a warning.
    const expected = {
      total: 83.5,
      grade: "C",
      warnings: ["Workplan: weights total 80, not 100"],
      overMissing: ["Workplan: 1 objective(s) with a result outside 0-100"],
      negativeTotal: null,
    };
    const actual = { total: res.totalPoints, grade: res.overallGrade, warnings: res.warnings, overMissing: over.missing, negativeTotal: negative.totalPoints };
    report.record({ id: "M09", title: "Invalid workplan weights", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M10 competency weights that do not total 100 are flagged; legacy unweighted rows count equally; zero-weight items are ignored", () => {
    const props = input({ competencies: [r("8", null, 70), r("5", null, 20)] });
    const res = calcSummary(props);
    const legacy = calcSummary(input({ competencies: [r("8", null, 0), r("6", null, 0)] }));
    const zeroWeight = calcSummary(input({ competencies: [r("8", null, 100), r(null, null, 0)] }));
    // (70×0.8 + 20×0.5) / 90 = 73.3% → 73% → 7.3. Legacy: (0.8 + 0.6)/2 = 70% → 7.0. Zero-weight unrated item: 80% → 8.0.
    const expected = { core: [73, 7.3], warnings: ["Core Competencies: weights total 90, not 100"], legacy: [70, 7], zeroWeight: [80, 8], zeroWeightComplete: true };
    const actual = {
      core: sections(res).cc,
      warnings: res.warnings,
      legacy: sections(legacy).cc,
      zeroWeight: sections(zeroWeight).cc,
      zeroWeightComplete: zeroWeight.complete,
    };
    report.record({ id: "M10", title: "Invalid competency weights", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M11 values above KPI targets are capped at 100%", () => {
    const cases = {
      number130of100: calcKpiResult({ type: "NUMBER", raw: 130, target: 100 }),
      number45of60: calcKpiResult({ type: "NUMBER", raw: 45, target: 60 }),
      number1of3: calcKpiResult({ type: "NUMBER", raw: 1, target: 3 }),
      numberNoTarget: calcKpiResult({ type: "NUMBER", raw: 10, target: 0 }),
      percent130: calcKpiResult({ type: "PERCENT", raw: 130 }),
      cappedPoints: calcPoints(70, 100),
    };
    // 130/100 → 100; 45/60 = 75%; 1/3 = 33.3 → 33; no target → not scored; 130% → 100; points at 100% = full weight 70.
    const expected = { number130of100: 100, number45of60: 75, number1of3: 33, numberNoTarget: null, percent130: 100, cappedPoints: 70 };
    report.record({ id: "M11", title: "Values above KPI targets", inputs: "see expected keys", expected, actual: cases });
    expect(cases).toEqual(expected);
  });

  it("M12 the 20% floor: assessed sections below 20% earn 20% of their weight; unassessed sections earn nothing", () => {
    const points = { "0%": calcPoints(10, 0), "10%": calcPoints(10, 10), "20%": calcPoints(10, 20), "25%": calcPoints(10, 25), "19% of 70": calcPoints(70, 19), "21% of 70": calcPoints(70, 21) };
    const lowest = calcSummary(input({ competencies: [r("1")], productivity: [r("1")], technical: [r("2")], workplanItems: [wp(100, 0)] }));
    const unassessed = calcSummary(input({ technical: [r(null)] }));
    // 10 × 20% = 2.0 for 0/10/20%; 25% → 2.5; 70 × 20% = 14.0 for 19%; 70 × 21% = 14.7.
    // Lowest complete appraisal: 2.0 + 2.0 + 2.0 + 14.0 = 20.0 → E. Unassessed technical: points null, total null.
    const expected = { points: { "0%": 2, "10%": 2, "20%": 2, "25%": 2.5, "19% of 70": 14, "21% of 70": 14.7 }, lowest: 20, unassessedTechnical: [null, null], unassessedTotal: null };
    const actual = { points, lowest: lowest.totalPoints, unassessedTechnical: sections(unassessed).technical, unassessedTotal: unassessed.totalPoints };
    report.record({ id: "M12", title: "Floor cases", inputs: "see expected keys", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M13 DATE KPI boundaries", () => {
    const due = "2026-06-30";
    const at = (completed: string | null) => calcKpiResult({ type: "DATE", deadline: due, completionDate: completed });
    const actual = {
      early: at("2026-06-01"),
      onTime: at("2026-06-30"),
      late1: at("2026-07-01"),
      late45: at("2026-08-14"),
      late71: at("2026-09-09"),
      late72: at("2026-09-10"),
      late200: at("2027-01-16"),
      missing: at(null),
      invalidDate: at("2026-02-30"),
      invalidDateError: kpiInputError({ type: "DATE", completionDate: "2026-02-30" }),
      timePartIgnored: at("2026-06-30T23:59:00+05:00"),
    };
    // On or before the deadline 100. Late n days: 100 − round(n/90 × 100), never below 20.
    // 1 → 100 − 1 = 99; 45 → 100 − 50 = 50; 71 → 100 − 79 = 21; 72 → 100 − 80 = 20; 200 → 20.
    const expected = {
      early: 100,
      onTime: 100,
      late1: 99,
      late45: 50,
      late71: 21,
      late72: 20,
      late200: 20,
      missing: null,
      invalidDate: null,
      invalidDateError: "Enter a valid completion date.",
      timePartIgnored: 100,
    };
    report.record({ id: "M13", title: "DATE KPI boundaries", inputs: { deadline: due }, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M14 PERCENT KPI boundaries", () => {
    const at = (raw: number | null) => calcKpiResult({ type: "PERCENT", raw });
    const actual = {
      zero: at(0),
      hundred: at(100),
      justOver: at(100.5),
      fraction: at(87.5),
      negative: at(-0.1),
      negativeError: kpiInputError({ type: "PERCENT", raw: -0.1 }),
      notNumberError: kpiInputError({ type: "PERCENT", raw: Number.NaN }),
      missing: at(null),
      missingError: kpiInputError({ type: "PERCENT", raw: null }),
    };
    const expected = {
      zero: 0,
      hundred: 100,
      justOver: 100,
      fraction: 87.5,
      negative: null,
      negativeError: "Actual results cannot be negative.",
      notNumberError: "Actual results must be numbers.",
      missing: null,
      missingError: null,
    };
    report.record({ id: "M14", title: "PERCENT KPI boundaries", inputs: "see expected keys", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M15 grade decimal boundaries and rounding", () => {
    const grades = Object.fromEntries([95, 94.9, 90, 89.9, 80, 79.9, 70, 69.9].map((t) => [String(t), deriveGrade(t)]));
    const rounding = {
      "94.95": roundHalfUp(94.95, 1),
      "94.94": roundHalfUp(94.94, 1),
      "79.95": roundHalfUp(79.95, 1),
      "2.45": roundHalfUp(2.45, 1),
      "1.005@2": roundHalfUp(1.005, 2),
      "0.1+0.2": roundHalfUp(0.1 + 0.2, 1),
    };
    const formatting = { "80": formatScore(80), "84.45": formatScore(84.45), null: formatScore(null) };
    // All ratings 10 → 30.0; workplan 93% → 65.1 → 95.1 A; 92% → 64.4 → 94.4 B.
    const ten = { competencies: [r("10")], productivity: [r("10")], technical: [r("10")] };
    const a = calcSummary(input({ ...ten, workplanItems: [wp(100, 93)] }));
    const b = calcSummary(input({ ...ten, workplanItems: [wp(100, 92)] }));
    const actual = { grades, rounding, formatting, a: [a.totalPoints, a.overallGrade], b: [b.totalPoints, b.overallGrade] };
    const expected = {
      grades: { "95": "A", "94.9": "B", "90": "B", "89.9": "C", "80": "C", "79.9": "D", "70": "D", "69.9": "E" },
      rounding: { "94.95": 95, "94.94": 94.9, "79.95": 80, "2.45": 2.5, "1.005@2": 1.01, "0.1+0.2": 0.3 },
      formatting: { "80": "80.0", "84.45": "84.5", null: "—" },
      a: [95.1, "A"],
      b: [94.4, "B"],
    };
    report.record({ id: "M15", title: "Grade decimal boundaries", inputs: "see expected keys", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M16 Mid-Year scoring: the supervisor's result, else the employee's (HR question Q5)", () => {
    const items = [
      midyearWorkplanItem({ weight_snapshot: 60, mgr_result: null, employee_result: 80 } as never),
      midyearWorkplanItem({ weight_snapshot: 40, mgr_result: 50, employee_result: 90 } as never),
    ];
    const rating = (code: string) => midyearRatingItem({ manager_rating_code: code, employee_rating_code: "5", weight_snapshot: 100 } as never);
    const props = input({ workplanItems: items, competencies: [rating("7")], productivity: [rating("6")], technical: [rating("8")] });
    const res = calcSummary(props);
    const annualEquivalent = calcSummary(input({ ...props, workplanItems: [wp(60, null, 80), wp(40, 50, 90)] }));
    // Workplan (60×80 + 40×50)/100 = 68% → 47.6; 7.0 + 6.0 + 8.0 + 47.6 = 68.6 → E. The annual rule has no fallback: unscored.
    const expected = { items: [[60, 80], [40, 50]], total: 68.6, grade: "E", annualTotal: null };
    const actual = { items: items.map((i) => [i.weight, i.actual_result]), total: res.totalPoints, grade: res.overallGrade, annualTotal: annualEquivalent.totalPoints };
    report.record({ id: "M16", title: "Mid-Year scoring", inputs: props, expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M17 a revised Mid-Year adds revision 2 and keeps revision 1 unchanged", async () => {
    const db = new FakeSupabase(
      { appraisals: [{ id: "a-1", status: "IN_PROGRESS" }], appraisal_score_snapshots: [], appraisal_audit: [] },
      { appraisal_score_snapshots: [["appraisal_id", "score_type", "revision"]] }
    );
    const base = input({ competencies: [r("7")], productivity: [r("6")], technical: [r("8")], workplanItems: [wp(60, 80), wp(40, 50)] });
    const revised = input({ ...base, workplanItems: [wp(60, 90), wp(40, 50)] });
    for (const props of [base, revised]) {
      await persistScoreSnapshot({ supabase: db as never, appraisalId: "a-1", scoreType: "MIDYEAR", checkInId: "ci-1", isManagementTrack: false, input: props, result: calcSummary(props), actor: "u-mgr" });
    }
    // Revision 1: 68.6 (as M16). Revision 2: workplan (60×90 + 40×50)/100 = 74% → 51.8; 21.0 + 51.8 = 72.8 → D.
    const expected = [
      [1, 68.6, "E", false],
      [2, 72.8, "D", true],
    ];
    const actual = db.tables.appraisal_score_snapshots.map((s) => [s.revision, s.total_points, s.overall_grade, s.superseded_at == null]);
    report.record({ id: "M17", title: "Revised Mid-Year", inputs: { revision1: base, revision2: revised }, expected, actual });
    expect(actual).toEqual(expected);
    expect(db.tables.appraisal_score_snapshots[0].inputs).toEqual(JSON.parse(JSON.stringify(base)));
  });
});
