import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FakeSupabase } from "../helpers/fake-supabase";
import { loadActionItems as loadWith } from "@/lib/action-items";

const loadActionItems = (db: FakeSupabase, user: { employee_id: string | null }, opts: { isHR: boolean }) =>
  loadWith(db as unknown as SupabaseClient, user, opts);

const appraisal = (id: string, employee_id: string, status: string, manager_employee_id: string | null = "mgr-1") => ({
  id,
  employee_id,
  manager_employee_id,
  status,
  is_active: true,
});

function seed(extra: Record<string, Record<string, unknown>[]> = {}) {
  return new FakeSupabase({
    employees: [
      { employee_id: "emp-1", full_name: "Erin Employee" },
      { employee_id: "emp-2", full_name: "Ravi Returned" },
      { employee_id: "emp-3", full_name: "Mia Midyear" },
      { employee_id: "emp-4", full_name: "Noor Assessed" },
      { employee_id: "mgr-1", full_name: "Sam Supervisor" },
    ],
    appraisals: [
      appraisal("a-plan", "emp-1", "PENDING_APPROVAL"),
      appraisal("a-approved-by-mgr", "emp-2", "PENDING_APPROVAL"),
      appraisal("a-mid", "emp-3", "IN_PROGRESS"),
      appraisal("a-assess", "emp-4", "MANAGER_REVIEW"),
      appraisal("a-own", "mgr-1", "SELF_ASSESSMENT", "hod-1"),
      appraisal("a-hr", "emp-9", "HR_REVIEW", "mgr-9"),
      { ...appraisal("a-old", "emp-1", "MANAGER_REVIEW"), is_active: false },
    ],
    appraisal_approvals: [
      { appraisal_id: "a-plan", role: "EMPLOYEE" },
      { appraisal_id: "a-approved-by-mgr", role: "MANAGER" },
    ],
    check_ins: [
      { id: "ci-1", appraisal_id: "a-mid", status: "EMPLOYEE_SUBMITTED", review_mode: "FORMAL_SCORED", check_in_type: "MIDYEAR" },
      { id: "ci-2", appraisal_id: "a-mid", status: "COMPLETE", review_mode: "INFORMAL", check_in_type: "QUARTERLY" },
    ],
    appraisal_timeline: [],
    appraisal_corrections: [],
    ...extra,
  });
}

const keys = (items: { key: string }[]) => items.map((i) => i.key).sort();

describe("action items (Batch 6 §13)", () => {
  it("a supervisor sees each workplan still needing their approval, assessments and submitted Mid-Year Reviews, with direct links", async () => {
    const items = await loadActionItems(seed(), { employee_id: "mgr-1" }, { isHR: false });
    expect(keys(items.supervisor)).toEqual(["assess:a-assess", "checkin:ci-1", "plan-approve:a-plan"]);
    const approve = items.supervisor.find((i) => i.key === "plan-approve:a-plan")!;
    expect(approve).toMatchObject({ title: "Approve Erin Employee's workplan", href: "/appraisals/a-plan?tab=workplan" });
    expect(items.supervisor.find((i) => i.key === "checkin:ci-1")).toMatchObject({ title: "Review Mia Midyear's Mid-Year Review", href: "/appraisals/a-mid?tab=checkins" });
    // An approval already recorded for the supervisor, and an inactive appraisal, ask nothing more of them
    expect(items.supervisor.some((i) => i.appraisalId === "a-approved-by-mgr" || i.appraisalId === "a-old")).toBe(false);
    expect(keys(items.employee)).toEqual(["self-assessment:a-own"]);
    expect(items.hr).toEqual([]);
  });

  it("an employee sees only their own steps: approving their plan only until they have approved it", async () => {
    expect(keys((await loadActionItems(seed(), { employee_id: "emp-2" }, { isHR: false })).employee)).toEqual(["plan-approve:a-approved-by-mgr"]);
    const erin = await loadActionItems(seed(), { employee_id: "emp-1" }, { isHR: false });
    expect(erin.employee).toEqual([]);
    expect(erin.supervisor).toEqual([]);
  });

  it("a returned workplan is named as returned; a draft that was reopened is not", async () => {
    const db = seed({
      appraisals: [appraisal("a-ret", "emp-2", "DRAFT"), appraisal("a-reopen", "emp-2", "DRAFT")],
      appraisal_timeline: [
        { appraisal_id: "a-ret", from_status: "PENDING_APPROVAL", to_status: "DRAFT", changed_at: "2026-04-02T10:00:00Z" },
        { appraisal_id: "a-reopen", from_status: "PENDING_APPROVAL", to_status: "DRAFT", changed_at: "2026-04-01T10:00:00Z" },
        { appraisal_id: "a-reopen", from_status: "IN_PROGRESS", to_status: "DRAFT", changed_at: "2026-05-01T10:00:00Z" },
      ],
    });
    const items = await loadActionItems(db, { employee_id: "emp-2" }, { isHR: false });
    expect(keys(items.employee)).toEqual(["plan-draft:a-reopen", "plan-returned:a-ret"]);
  });

  it("HR sees appraisals to finalise, and an open correction instead where there is one", async () => {
    const db = seed({ appraisal_corrections: [{ appraisal_id: "a-hr", status: "OPEN" }] });
    const items = await loadActionItems(db, { employee_id: null }, { isHR: true });
    expect(items.hr.map((i) => i.title)).toEqual(["Resolve the correction on Employee's appraisal"]);
    const noCorrection = await loadActionItems(seed(), { employee_id: null }, { isHR: true });
    expect(noCorrection.hr.map((i) => i.key)).toEqual(["finalise:a-hr"]);
  });

  it("a supervisor is told when HR returned an appraisal for correction; an open correction HR kept is not theirs", async () => {
    const returned = seed({ appraisal_corrections: [{ appraisal_id: "a-assess", status: "OPEN", returned_to_status: "MANAGER_REVIEW" }] });
    const items = await loadActionItems(returned, { employee_id: "mgr-1" }, { isHR: false });
    expect(keys(items.supervisor)).toEqual(["checkin:ci-1", "hr-returned:a-assess", "plan-approve:a-plan"]);
    expect(items.supervisor.find((i) => i.key === "hr-returned:a-assess")).toMatchObject({
      title: "Correct Noor Assessed's appraisal — returned by HR",
      href: "/appraisals/a-assess?tab=workplan",
    });
    const resolved = seed({ appraisal_corrections: [{ appraisal_id: "a-assess", status: "RESOLVED", returned_to_status: "MANAGER_REVIEW" }] });
    expect(keys((await loadActionItems(resolved, { employee_id: "mgr-1" }, { isHR: false })).supervisor)).toContain("assess:a-assess");
    const keptByHr = seed({ appraisal_corrections: [{ appraisal_id: "a-assess", status: "OPEN", returned_to_status: null }] });
    expect(keys((await loadActionItems(keptByHr, { employee_id: "mgr-1" }, { isHR: false })).supervisor)).toContain("assess:a-assess");
  });

  it("reads only", async () => {
    const db = seed();
    await loadActionItems(db, { employee_id: "mgr-1" }, { isHR: true });
    expect(db.writes).toEqual([]);
  });
});
