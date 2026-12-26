import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { existsSync } from "node:fs";
import { join } from "node:path";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  generateAppraisalsForCycle: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: (u: { id?: string } | null) => u?.id === "placeholder-user-id",
}));
vi.mock("@/lib/appraisal-generator", () => ({
  generateAppraisalsForCycle: mocks.generateAppraisalsForCycle,
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));
vi.mock("@/lib/hrmis-approval-auth", () => ({ resolveDepartmentHeadSystemUserId: async () => null }));
vi.mock("@/lib/appraisal-oversight", () => ({ hasOversightReadAccess: async () => false }));
vi.mock("@/lib/appraisal-test-bypass", () => ({ allowAppraisalTestBypass: () => false }));
import { FakeSupabase } from "../helpers/fake-supabase";

import { PATCH as statusPATCH } from "@/app/api/appraisals/[id]/status/route";
import { POST as generatePOST } from "@/app/api/cycles/[cycleId]/generate-appraisals/route";
import { POST as calculateScorePOST } from "@/app/api/appraisals/[id]/calculate-score/route";
import { POST as recommendationPOST } from "@/app/api/appraisals/[id]/recommendation/route";
import { POST as copyPreviousPOST } from "@/app/api/workplans/copy-previous/route";
import { PATCH as hrRecommendationsPATCH } from "@/app/api/hr/recommendations/route";

const USERS = {
  unauthenticated: null,
  placeholder: { id: "placeholder-user-id", email: "user@company.com", name: "Placeholder User", roles: ["employee"] },
  employee: { id: "emp-1", email: "emp@dbj.test", name: "Employee", roles: ["employee"], employee_id: "emp-1" },
  manager: { id: "mgr-1", email: "mgr@dbj.test", name: "Manager", roles: ["manager"], employee_id: "mgr-1" },
  gm: { id: "gm-1", email: "gm@dbj.test", name: "GM", roles: ["gm"], employee_id: "gm-1" },
  hr: { id: "hr-1", email: "hr@dbj.test", name: "HR", roles: ["hr"], employee_id: "hr-emp" },
  admin: { id: "admin-1", email: "admin@dbj.test", name: "Admin", roles: ["admin"], employee_id: "admin-emp" },
} as const;

type UserKey = keyof typeof USERS;

const DENIED: [UserKey, number][] = [
  ["unauthenticated", 401],
  ["placeholder", 401],
  ["employee", 403],
  ["manager", 403],
  ["gm", 403],
];
const ALLOWED: UserKey[] = ["hr", "admin"];

function asUser(key: UserKey) {
  mocks.getCurrentUser.mockResolvedValue(USERS[key]);
}

function post(url: string) {
  return new NextRequest(url, { method: "POST" });
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("PATCH /api/appraisals/[id]/status (retired)", () => {
  it.each(Object.keys(USERS) as UserKey[])("returns 410 for %s and writes nothing", async (key) => {
    asUser(key);
    const res = await statusPATCH();
    expect(res.status).toBe(410);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});

describe("POST /api/workplans/copy-previous (retired)", () => {
  it.each(Object.keys(USERS) as UserKey[])("returns 410 for %s and copies nothing", async (key) => {
    asUser(key);
    const res = await copyPreviousPOST();
    expect(res.status).toBe(410);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("has no copy implementation left to re-enable", () => {
    expect(existsSync(join(process.cwd(), "lib", "workplan-copy.ts"))).toBe(false);
  });
});

describe("POST /api/cycles/[cycleId]/generate-appraisals", () => {
  const call = () =>
    generatePOST(post("http://localhost/api/cycles/cycle-1/generate-appraisals"), {
      params: Promise.resolve({ cycleId: "cycle-1" }),
    });

  it.each(DENIED)("rejects %s with %i", async (key, status) => {
    asUser(key);
    const res = await call();
    expect(res.status).toBe(status);
    expect(mocks.generateAppraisalsForCycle).not.toHaveBeenCalled();
  });

  it.each(ALLOWED)("allows %s", async (key) => {
    asUser(key);
    mocks.generateAppraisalsForCycle.mockResolvedValue({ cycleName: "FY 2026", appraisalsCreated: 3, createdWithoutSupervisor: ["emp-9"] });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ cycle: "FY 2026", appraisals_created: 3, created_without_supervisor: ["emp-9"] });
    expect(mocks.generateAppraisalsForCycle).toHaveBeenCalledWith("cycle-1");
  });
});

describe.each([
  ["calculate-score", () => calculateScorePOST()],
  ["recommendation", () => recommendationPOST()],
] as const)("POST /api/appraisals/[id]/%s (retired second scoring engine)", (_name, call) => {
  let db: FakeSupabase;
  beforeEach(() => {
    db = new FakeSupabase({
      appraisals: [{ id: "a-1", employee_id: "emp-9", manager_employee_id: "mgr-1", division_id: null, status: "HR_REVIEW" }],
      appraisal_section_scores: [{ appraisal_id: "a-1", total_score: 71 }],
    });
    mocks.createClient.mockReturnValue(db);
  });

  it("requires sign-in", async () => {
    asUser("unauthenticated");
    expect((await call()).status).toBe(401);
  });

  it.each(["employee", "manager", "hr", "admin"] as const)("returns 410 to %s and computes or writes nothing", async (key) => {
    asUser(key);
    const res = await call();
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ code: "SCORING_ENGINE_RETIRED" });
    expect(db.writes).toEqual([]);
    expect(db.tables.appraisal_section_scores).toEqual([{ appraisal_id: "a-1", total_score: 71 }]);
  });
});

describe("PATCH /api/hr/recommendations", () => {
  function fakeSupabase(existing: boolean, status = "HR_REVIEW", employeeId = "emp-9") {
    const db = new FakeSupabase({
      appraisals: [{ id: "a-1", employee_id: employeeId, status }],
      appraisal_recommendations: existing ? [{ appraisal_id: "a-1", hr_final_decision: null }] : [],
      appraisal_audit: [],
    });
    return { client: db, insert: db, update: db, db };
  }

  const call = () =>
    hrRecommendationsPATCH(
      new NextRequest("http://localhost/api/hr/recommendations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appraisalId: "a-1", hrFinalDecision: "Promote" }),
      })
    );

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  });

  it.each(DENIED)("rejects %s with %i and never touches the database", async (key, status) => {
    asUser(key);
    const res = await call();
    expect(res.status).toBe(status);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("allows HR to update an existing decision and writes an audit row", async () => {
    asUser("hr");
    const fake = fakeSupabase(true);
    mocks.createClient.mockReturnValue(fake.client);
    const res = await call();
    expect(res.status).toBe(200);
    expect(mocks.createClient).toHaveBeenCalledWith("https://example.supabase.co", "service-role-key");
    expect(fake.db.tables.appraisal_recommendations[0]).toMatchObject({ hr_final_decision: "Promote", hr_decided_by: "hr-1" });
    expect(fake.db.tables.appraisal_audit).toEqual([
      expect.objectContaining({ appraisal_id: "a-1", action_type: "hr_final_decision_saved", actor_id: "hr-1" }),
    ]);
  });

  it("refuses an administrator who does not have the HR role", async () => {
    asUser("admin");
    const res = await call();
    expect(res.status).toBe(403);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("allows HR to insert a new decision", async () => {
    asUser("hr");
    const fake = fakeSupabase(false);
    mocks.createClient.mockReturnValue(fake.client);
    const res = await call();
    expect(res.status).toBe(200);
    expect(fake.db.tables.appraisal_recommendations).toEqual([
      expect.objectContaining({ appraisal_id: "a-1", hr_final_decision: "Promote", hr_decided_by: "hr-1" }),
    ]);
  });

  it.each(["COMPLETE", "CANCELLED", "MANAGER_REVIEW"])("refuses a write when the appraisal is %s", async (status) => {
    asUser("hr");
    const fake = fakeSupabase(true, status);
    mocks.createClient.mockReturnValue(fake.client);
    const res = await call();
    expect(res.status).toBe(409);
    expect(fake.db.tables.appraisal_recommendations[0].hr_final_decision).toBeNull();
    expect(fake.db.tables.appraisal_audit).toEqual([]);
  });

  it("refuses HR on their own appraisal", async () => {
    asUser("hr");
    const fake = fakeSupabase(true, "HR_REVIEW", "hr-emp");
    mocks.createClient.mockReturnValue(fake.client);
    expect((await call()).status).toBe(403);
    expect(fake.db.tables.appraisal_audit).toEqual([]);
  });

  it("fails closed instead of using the anon key when the service-role key is missing", async () => {
    asUser("hr");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
    const res = await call();
    expect(res.status).toBe(500);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
