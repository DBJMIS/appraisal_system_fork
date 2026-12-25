import { describe, expect, it } from "vitest";
import {
  classifyWorkflowExceptions,
  WORKFLOW_EXCEPTION_RECOVERY,
  type ExceptionAppraisal,
  type ExceptionInputs,
  type WorkflowExceptionKind,
} from "@/lib/workflow-exceptions";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const appraisal = (id: string, status: string, extra: Partial<ExceptionAppraisal> = {}): ExceptionAppraisal => ({
  id,
  employee_id: `emp-${id}`,
  manager_employee_id: "mgr-1",
  status,
  cycle_id: "c-1",
  ...extra,
});
const inputs = (overrides: Partial<ExceptionInputs>): ExceptionInputs => ({
  appraisals: [],
  inactiveEmployeeIds: new Set(),
  scoredMidyearAppraisalIds: new Set(),
  withTechnical: new Set((overrides.appraisals ?? []).map((a) => a.id)),
  activeScoredCheckins: [],
  openAgreements: [],
  hrmisSupervisor: null,
  now: NOW,
  ...overrides,
});
const kinds = (i: ExceptionInputs) => classifyWorkflowExceptions(i).map((e) => `${e.kind}:${e.appraisalId}`);

describe("classifyWorkflowExceptions", () => {
  it("every kind has a recovery instruction", () => {
    const all: WorkflowExceptionKind[] = [
      "NO_SUPERVISOR",
      "SUPERVISOR_DIFFERS_FROM_HRMIS",
      "INACTIVE_EMPLOYEE_OPEN_APPRAISAL",
      "NO_TECHNICAL_COMPETENCIES",
      "ANNUAL_SCORE_NO_TECHNICAL",
      "MIDYEAR_WITHOUT_TECHNICAL",
      "AGREEMENT_OPEN_OUTSIDE_SIGNOFF",
      "AGREEMENT_OPEN_TOO_LONG",
    ];
    for (const k of all) expect(WORKFLOW_EXCEPTION_RECOVERY[k].length).toBeGreaterThan(20);
  });

  it("reports an open appraisal without a supervisor, but not a closed one", () => {
    const i = inputs({
      appraisals: [
        appraisal("a1", "DRAFT", { manager_employee_id: null }),
        appraisal("a2", "COMPLETE", { manager_employee_id: null }),
        appraisal("a3", "CANCELLED", { manager_employee_id: null }),
      ],
    });
    expect(kinds(i)).toEqual(["NO_SUPERVISOR:a1"]);
  });

  it("reports a leaver's open appraisal without proposing cancellation", () => {
    const i = inputs({ appraisals: [appraisal("a1", "IN_PROGRESS")], inactiveEmployeeIds: new Set(["emp-a1"]) });
    expect(kinds(i)).toEqual(["INACTIVE_EMPLOYEE_OPEN_APPRAISAL:a1"]);
    expect(WORKFLOW_EXCEPTION_RECOVERY.INACTIVE_EMPLOYEE_OPEN_APPRAISAL).toContain("not cancelled automatically");
  });

  it("compares the stored supervisor with HRMIS only when HRMIS was read and has a supervisor", () => {
    const appraisals = [appraisal("a1", "IN_PROGRESS"), appraisal("a2", "IN_PROGRESS"), appraisal("a3", "IN_PROGRESS")];
    const hrmis = new Map<string, string | null>([
      ["emp-a1", "mgr-2"],
      ["emp-a2", "mgr-1"],
      ["emp-a3", null],
    ]);
    const [diff] = classifyWorkflowExceptions(inputs({ appraisals, hrmisSupervisor: hrmis }));
    expect(diff).toMatchObject({ kind: "SUPERVISOR_DIFFERS_FROM_HRMIS", appraisalId: "a1", detail: "HRMIS supervisor: mgr-2" });
    expect(kinds(inputs({ appraisals, hrmisSupervisor: hrmis }))).toHaveLength(1);
    expect(kinds(inputs({ appraisals, hrmisSupervisor: null }))).toEqual([]);
  });

  it("reports missing technical competencies in a scored Mid-Year cycle only before self-assessment", () => {
    const appraisals = ["DRAFT", "PENDING_APPROVAL", "IN_PROGRESS", "SELF_ASSESSMENT", "MANAGER_REVIEW"].map((s, n) => appraisal(`a${n}`, s));
    const scored = new Set(appraisals.map((a) => a.id));
    const none = new Set<string>();
    expect(kinds(inputs({ appraisals, scoredMidyearAppraisalIds: scored, withTechnical: none }))).toEqual([
      "NO_TECHNICAL_COMPETENCIES:a0",
      "NO_TECHNICAL_COMPETENCIES:a1",
      "NO_TECHNICAL_COMPETENCIES:a2",
      "ANNUAL_SCORE_NO_TECHNICAL:a3",
      "ANNUAL_SCORE_NO_TECHNICAL:a4",
    ]);
    expect(kinds(inputs({ appraisals, scoredMidyearAppraisalIds: scored, withTechnical: scored }))).toEqual([]);
    expect(kinds(inputs({ appraisals }))).toEqual([]);
  });

  it("reports an appraisal whose annual score cannot be calculated for lack of a technical competency, from approval to HR review", () => {
    const statuses = ["DRAFT", "PENDING_APPROVAL", "IN_PROGRESS", "SELF_ASSESSMENT", "MANAGER_REVIEW", "PENDING_SIGNOFF", "HR_REVIEW", "COMPLETE", "CANCELLED"];
    const appraisals = statuses.map((s, n) => appraisal(`a${n}`, s));
    expect(kinds(inputs({ appraisals, withTechnical: new Set() }))).toEqual(
      ["a1", "a2", "a3", "a4", "a5", "a6"].map((id) => `ANNUAL_SCORE_NO_TECHNICAL:${id}`)
    );
    expect(WORKFLOW_EXCEPTION_RECOVERY.ANNUAL_SCORE_NO_TECHNICAL).toContain("reopen planning");
  });

  it("reports an active scored Mid-Year without a technical section; finished or cancelled ones are ignored", () => {
    const i = inputs({
      appraisals: [appraisal("a1", "IN_PROGRESS"), appraisal("a2", "IN_PROGRESS"), appraisal("a3", "IN_PROGRESS")],
      withTechnical: new Set(["a1", "a2", "a3"]),
      activeScoredCheckins: [
        { appraisal_id: "a1", status: "OPEN", hasTechnical: false },
        { appraisal_id: "a2", status: "EMPLOYEE_SUBMITTED", hasTechnical: true },
        { appraisal_id: "a3", status: "COMPLETE", hasTechnical: false },
      ],
    });
    const [only, ...rest] = classifyWorkflowExceptions(i);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ kind: "MIDYEAR_WITHOUT_TECHNICAL", appraisalId: "a1", detail: "Mid-Year status: OPEN" });
  });

  it("reports e-signature requests open outside sign-off, or open longer than the limit", () => {
    const i = inputs({
      appraisals: [appraisal("a1", "MANAGER_REVIEW"), appraisal("a2", "PENDING_SIGNOFF"), appraisal("a3", "PENDING_SIGNOFF")],
      openAgreements: [
        { appraisal_id: "a1", created_at: "2026-11-30T00:00:00.000Z" },
        { appraisal_id: "a2", created_at: "2026-11-01T00:00:00.000Z" },
        { appraisal_id: "a3", created_at: "2026-11-25T00:00:00.000Z" },
        { appraisal_id: "unknown", created_at: "2026-01-01T00:00:00.000Z" },
      ],
    });
    expect(kinds(i)).toEqual(["AGREEMENT_OPEN_OUTSIDE_SIGNOFF:a1", "AGREEMENT_OPEN_TOO_LONG:a2"]);
    expect(classifyWorkflowExceptions(i)[1].detail).toBe("Sent 2026-11-01");
    expect(kinds({ ...i, agreementMaxAgeDays: 40 })).toEqual(["AGREEMENT_OPEN_OUTSIDE_SIGNOFF:a1"]);
  });

  it("an appraisal can carry several exceptions at once", () => {
    const i = inputs({
      appraisals: [appraisal("a1", "IN_PROGRESS", { manager_employee_id: null })],
      inactiveEmployeeIds: new Set(["emp-a1"]),
      scoredMidyearAppraisalIds: new Set(["a1"]),
      withTechnical: new Set(),
    });
    expect(kinds(i)).toEqual(["NO_SUPERVISOR:a1", "INACTIVE_EMPLOYEE_OPEN_APPRAISAL:a1", "NO_TECHNICAL_COMPETENCIES:a1"]);
  });
});
