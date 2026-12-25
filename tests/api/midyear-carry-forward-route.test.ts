import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), createClient: vi.fn() }));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/appraisal-manager-access", async (orig) => ({
  ...(await orig<object>()),
  resolveManagerAccessForAppraisal: vi.fn(async ({ currentEmployeeId }: { currentEmployeeId: string | null }) => ({
    hasManagerAccess: currentEmployeeId === "mgr-1",
  })),
}));

import { GET } from "@/app/api/appraisals/[id]/midyear-carry-forward/route";

const review = (overrides: Record<string, unknown> = {}) => ({
  id: "ci-1",
  appraisal_id: "a-1",
  check_in_type: "MIDYEAR",
  review_mode: "FORMAL_SCORED",
  status: "COMPLETE",
  updated_at: "2026-07-10T10:00:00Z",
  ...overrides,
});

const responses = [
  { id: "r-1", check_in_id: "ci-1", workplan_item_id: "i-1", employee_actual_raw: 45, employee_completion_date: null, mgr_actual_raw: 60, employee_result: 45, mgr_result: 60 },
  { id: "r-2", check_in_id: "ci-1", workplan_item_id: "i-2", employee_actual_raw: null, employee_completion_date: "2026-06-30T00:00:00Z", mgr_actual_raw: null, mgr_completion_date: "2026-05-01" },
  { id: "r-3", check_in_id: "ci-1", workplan_item_id: "i-3", employee_actual_raw: null, employee_completion_date: null, mgr_actual_raw: 80 },
];

const ratings = [
  { id: "c-1", check_in_id: "ci-1", section: "CORE", factor_id: "f-1", technical_competency_id: null, employee_rating_code: "7", manager_rating_code: "9" },
  { id: "c-2", check_in_id: "ci-1", section: "TECHNICAL", factor_id: null, technical_competency_id: "t-1", employee_rating_code: "6", manager_rating_code: null },
  { id: "c-3", check_in_id: "ci-1", section: "CORE", factor_id: "f-2", technical_competency_id: null, employee_rating_code: null, manager_rating_code: "8" },
];

let db: FakeSupabase;
function seed(opts: { status?: string; check_ins?: unknown[]; midyearEnabled?: boolean } = {}) {
  db = new FakeSupabase({
    appraisals: [
      { id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", division_id: "d-1", cycle_id: "cy-1", status: opts.status ?? "SELF_ASSESSMENT" },
    ],
    appraisal_cycles: [{ id: "cy-1", fiscal_year: "2026", midyear_review_enabled: opts.midyearEnabled ?? true, midyear_scoring_enabled: true }],
    check_ins: (opts.check_ins ?? [review()]) as Record<string, unknown>[],
    check_in_responses: responses,
    check_in_competency_ratings: ratings,
    appraisal_score_snapshots: [],
  });
  mocks.createClient.mockReturnValue(db);
}

const as = (user: Record<string, unknown>) => mocks.getCurrentUser.mockResolvedValue(user);
const EMPLOYEE = { id: "u-emp", roles: ["employee"], employee_id: "emp-1" };
const get = async () => {
  const res = await GET(new Request("http://localhost") as unknown as NextRequest, { params: Promise.resolve({ id: "a-1" }) });
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  as(EMPLOYEE);
});
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/appraisals/[id]/midyear-carry-forward (Batch 6)", () => {
  it("returns only the employee's own Mid-Year figures, dates and ratings, with the source date, and writes nothing", async () => {
    seed();
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body).toEqual({
      available: true,
      completedAt: "2026-07-10T10:00:00Z",
      workplan: { "i-1": { actual_raw: 45, completion_date: null }, "i-2": { actual_raw: null, completion_date: "2026-06-30" } },
      ratings: { "f-1": "7", "t-1": "6" },
    });
    // Supervisor figures (60, 2026-05-01, 80) and ratings (9, 8) are never offered to the employee's fields
    expect(JSON.stringify(body)).not.toMatch(/"60"|2026-05-01|80|"9"|"8"/);
    expect(db.writes).toEqual([]);
  });

  it.each([
    ["Mid-Year disabled", { midyearEnabled: false }],
    ["review not completed", { check_ins: [review({ status: "MANAGER_REVIEWED" })] }],
    ["informal check-in only", { check_ins: [review({ review_mode: "INFORMAL", check_in_type: "QUARTERLY" })] }],
  ])("%s → nothing to copy", async (_label, opts) => {
    seed(opts);
    expect((await get()).body).toEqual({ available: false, completedAt: null, workplan: {}, ratings: {} });
  });

  it.each([
    ["manager", { id: "u-mgr", roles: ["manager"], employee_id: "mgr-1" }, "SELF_ASSESSMENT", 403],
    ["HR", { id: "u-hr", roles: ["hr"], employee_id: "hr-1" }, "SELF_ASSESSMENT", 403],
    ["unrelated employee", { id: "u-x", roles: ["employee"], employee_id: "emp-9" }, "SELF_ASSESSMENT", 403],
    ["employee after submitting", EMPLOYEE, "MANAGER_REVIEW", 409],
    ["employee before the Final Review", EMPLOYEE, "IN_PROGRESS", 409],
  ])("access: %s (%s) → %s", async (_label, user, status, expected) => {
    seed({ status });
    as(user);
    const res = await get();
    expect(res.status).toBe(expected);
    expect(res.body.workplan).toBeUndefined();
  });

  it("401 without a session", async () => {
    seed();
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });
});
