import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), eligible: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/dynamics-org-service", () => ({ getEligibleEmployeesForAppraisal: mocks.eligible }));

import { generateAppraisalsForCycle, resolveAppraisalTargets } from "@/lib/appraisal-generator";

/** Dynamics row: xrm id, system user id (our employee_id), division and the supervisor's xrm id. */
const xrm = (systemUserId: string | null, managerXrm: string | null = null, division: string | null = "div-1") => ({
  xrm1_employeeid: `x-${systemUserId}`,
  _xrm1_employee_user_id_value: systemUserId,
  _dbjhr_divisions_value: division,
  _xrm1_manager_employee_id_value: managerXrm,
});

let db: FakeSupabase;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  db = new FakeSupabase({
    appraisal_cycles: [{ id: "c-1", name: "FY 2026" }],
    employees: ["emp-1", "emp-2", "emp-3", "mgr-1"].map((employee_id) => ({ employee_id })),
    appraisals: [{ id: "a-old", cycle_id: "c-1", employee_id: "emp-3", review_type: "annual", status: "IN_PROGRESS", manager_employee_id: "mgr-1" }],
  });
  mocks.createClient.mockReturnValue(db);
  mocks.eligible.mockResolvedValue([
    xrm("emp-1", "x-mgr-1"),
    xrm("emp-2", null, "div-2"),
    xrm("emp-3", "x-mgr-1"),
    xrm("mgr-1"),
    xrm("not-in-employees", "x-mgr-1"),
    xrm(null, "x-mgr-1"),
  ]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("cycle generation", () => {
  it("creates a Draft appraisal per eligible employee with the HRMIS supervisor and division, and reports those without a supervisor", async () => {
    const result = await generateAppraisalsForCycle("c-1");
    expect(result).toEqual({ cycleName: "FY 2026", appraisalsCreated: 3, createdWithoutSupervisor: ["emp-2", "mgr-1"] });
    const created = db.tables.appraisals.filter((a) => a.id !== "a-old");
    expect(created.map((a) => [a.employee_id, a.manager_employee_id, a.division_id, a.status, a.review_type])).toEqual([
      ["emp-1", "mgr-1", "div-1", "DRAFT", "annual"],
      ["emp-2", null, "div-2", "DRAFT", "annual"],
      ["mgr-1", null, "div-1", "DRAFT", "annual"],
    ]);
  });

  it("leaves an existing appraisal untouched", async () => {
    const before = { ...db.tables.appraisals[0] };
    await generateAppraisalsForCycle("c-1");
    expect(db.tables.appraisals.filter((a) => a.employee_id === "emp-3")).toEqual([before]);
  });

  it("creates nothing when HRMIS cannot be read", async () => {
    mocks.eligible.mockRejectedValue(new Error("Dataverse unavailable"));
    await expect(generateAppraisalsForCycle("c-1")).rejects.toThrow("Dataverse unavailable");
    expect(db.tables.appraisals).toHaveLength(1);
  });
});

describe("resolveAppraisalTargets for joiners", () => {
  it("resolves the same supervisor as cycle generation and lists requested employees that are not eligible", async () => {
    const { targets, notEligible } = await resolveAppraisalTargets(db as unknown as SupabaseClient, {
      onlyEmployeeIds: ["emp-1", "emp-2", "not-in-employees", "unknown"],
    });
    expect(targets).toEqual([
      { employee_id: "emp-1", division_id: "div-1", manager_employee_id: "mgr-1" },
      { employee_id: "emp-2", division_id: "div-2", manager_employee_id: null },
    ]);
    expect(notEligible).toEqual(["not-in-employees", "unknown"]);
  });
});
