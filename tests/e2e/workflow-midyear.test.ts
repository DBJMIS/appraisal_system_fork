/**
 * Batch 4 end-to-end workflow scenarios 7 and 8 (Mid-Year Review). The real route handlers, access model and
 * status transition run against one in-memory database; HRMIS, e-mail and in-app notifications are mocked and
 * every employee is synthetic. Scenario numbers follow docs/workflow-control-matrix.md, "End-to-end scenarios".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FakeSupabase } from "../helpers/fake-supabase";
import { fakeHr } from "../helpers/fake-dynamics-org";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  notify: vi.fn(),
  email: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser, isPlaceholderUser: () => false }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/dynamics-org-service", async (orig) => ({ ...(await orig<object>()), ...(await import("../helpers/fake-dynamics-org")).fakeDynamicsOrg }));
vi.mock("@/lib/appraisal-test-bypass", () => ({ allowAppraisalTestBypass: () => false }));
vi.mock("@/lib/notifications/create", () => ({ createNotificationForEmployeeId: mocks.notify }));
vi.mock("@/lib/notifications", () => ({
  sendEmail: mocks.email,
  notifyEmployee: mocks.email,
  notifyManager: mocks.email,
  notifyHR: mocks.email,
  sendNotification: mocks.email,
  sendCheckInSubmittedToManager: mocks.email,
  sendCheckInReviewedToEmployee: mocks.email,
}));

import { POST as createCheckIn } from "@/app/api/appraisals/[id]/checkins/route";
import { PATCH as patchCheckIn } from "@/app/api/appraisals/[id]/checkins/[checkinId]/route";
import { POST as startSelfAssessment } from "@/app/api/appraisals/[id]/start-self-assessment/route";
import { POST as reopenPlanning } from "@/app/api/appraisals/[id]/reopen-planning/route";
import { POST as submitPlan } from "@/app/api/appraisals/[id]/submit-for-approval/route";
import { POST as approve } from "@/app/api/appraisals/[id]/approve/route";
import * as technical from "@/app/api/appraisals/[id]/technical-competencies/route";
import { loadWorkflowExceptions } from "@/lib/workflow-exceptions";
import { findScoreSnapshot } from "@/lib/appraisal-score-snapshot";

const id = (n: number) => `e0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EMP = id(1);
const MGR = id(2);
const user = (n: number, roles: string[]) => ({
  id: `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  email: `user${n}@example.test`,
  name: `User ${n}`,
  roles,
  employee_id: id(n),
  division_id: "div-1",
});
const U = {
  employee: user(1, ["employee"]),
  manager: user(2, ["manager"]),
  hr: user(6, ["hr"]),
  otherManager: user(7, ["manager"]),
  admin: { ...user(99, ["admin"]), employee_id: id(99) },
};
const REASON = "Supervisor result for objective one was entered against the wrong target.";

let db: FakeSupabase;

function seed({ technicalCompetencies = true, status = "IN_PROGRESS" } = {}) {
  db = new FakeSupabase(
    {
      appraisals: [
        {
          id: "a-1",
          employee_id: EMP,
          manager_employee_id: MGR,
          division_id: "div-1",
          cycle_id: "c-1",
          status,
          is_management: false,
          management_track: status === "IN_PROGRESS" ? false : null,
          review_type: "annual",
        },
      ],
      appraisal_cycles: [
        {
          id: "c-1",
          name: "FY 2026",
          fiscal_year: "2026",
          status: "open",
          midyear_review_enabled: true,
          midyear_scoring_enabled: true,
          midyear_window_start: null,
          midyear_due_date: null,
        },
      ],
      employees: [
        { id: "uuid-emp", employee_id: EMP, full_name: "Erin Employee", email: "erin@example.test", manager_employee_id: MGR, is_active: true },
        { id: "uuid-mgr", employee_id: MGR, full_name: "Morgan Manager", email: "morgan@example.test", manager_employee_id: null, is_active: true },
      ],
      workplans: [{ id: "wp-1", appraisal_id: "a-1", status: "draft" }],
      workplan_items: [
        { id: "wi-num", workplan_id: "wp-1", major_task: "Deliver reports", key_output: "Reports", performance_standard: "On time", weight: 60, metric_type: "NUMBER", metric_target: 10, metric_deadline: null, created_at: 1 },
        { id: "wi-date", workplan_id: "wp-1", major_task: "Launch portal", key_output: "Portal", performance_standard: "Live", weight: 40, metric_type: "DATE", metric_target: null, metric_deadline: "2026-06-30", created_at: 2 },
      ],
      evaluation_categories: [
        { id: "cat-core", category_type: "core", active: true },
        { id: "cat-prod", category_type: "productivity", active: true },
      ],
      evaluation_factors: [
        { id: "f-core", category_id: "cat-core", name: "Integrity", weight: 100, display_order: 1, active: true },
        { id: "f-prod", category_id: "cat-prod", name: "Quality", weight: 100, display_order: 1, active: true },
      ],
      appraisal_factor_ratings: [
        { id: "r-core", appraisal_id: "a-1", factor_id: "f-core", weight: 100, self_rating_code: null, manager_rating_code: null },
        { id: "r-prod", appraisal_id: "a-1", factor_id: "f-prod", weight: 100, self_rating_code: null, manager_rating_code: null },
      ],
      appraisal_technical_competencies: technicalCompetencies
        ? [{ id: "t-sql", appraisal_id: "a-1", name: "SQL", required_level: "3", weight: 100, display_order: 1 }]
        : [],
      rating_scale: [{ code: "8", label: "Exceeds", factor: 0.8 }],
      appraisal_approvals: [],
      appraisal_delegations: [],
      appraisal_agreements: [],
      appraisal_timeline: [],
      appraisal_audit: [],
      appraisal_score_snapshots: [],
      check_ins: [],
      check_in_responses: [],
      check_in_competency_ratings: [],
      midyear_review_revisions: [],
      app_users: [],
    },
    {
      appraisal_approvals: [["appraisal_id", "role"]],
      appraisal_score_snapshots: [["appraisal_id", "score_type", "revision"]],
      midyear_review_revisions: [["check_in_id", "revision_number"]],
    }
  );
  db.rpcHandlers.reopen_midyear_review = reopenMidyearRpc;
  mocks.createClient.mockReturnValue(db);
}

/** Mirrors reopen_midyear_review (migration 0075). */
function reopenMidyearRpc(args: Record<string, unknown>, fake: FakeSupabase) {
  const checkIn = fake.tables.check_ins.find((c) => c.id === args.p_check_in_id);
  if (!checkIn || checkIn.status !== "COMPLETE") return { data: null, error: { message: "midyear_reopen_not_complete" } };
  const now = new Date().toISOString();
  const current = fake.tables.appraisal_score_snapshots.find(
    (s) => s.appraisal_id === checkIn.appraisal_id && s.score_type === "MIDYEAR" && s.superseded_at == null
  );
  if (current) Object.assign(current, { superseded_at: now, superseded_by: args.p_actor });
  Object.assign(checkIn, { status: "EMPLOYEE_SUBMITTED", updated_at: now });
  fake.tables.midyear_review_revisions.push({
    id: fake.newId(),
    check_in_id: checkIn.id,
    appraisal_id: checkIn.appraisal_id,
    revision_number: 2,
    reopened_at: now,
    reopened_by: args.p_actor,
    reopen_reason: args.p_reason,
    previous_score_revision: current ? current.revision : null,
    completed_at: null,
    score_revision: null,
  });
  return { data: { revision_number: 2, reopened_at: now, previous_score_revision: current ? current.revision : null }, error: null };
}

type AnyUser = Record<string, unknown>;
const req = (body: unknown = {}) =>
  new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as unknown as NextRequest;
const ctx = () => ({ params: Promise.resolve({ id: "a-1" }) });
async function run(u: AnyUser, fn: () => Promise<Response>) {
  mocks.getCurrentUser.mockResolvedValue(u);
  const res = await fn();
  return { status: res.status, body: (await res.clone().json().catch(() => ({}))) as Record<string, unknown> };
}
const patch = (u: AnyUser, checkinId: string, body: Record<string, unknown>) =>
  run(u, () => patchCheckIn(req(body), { params: Promise.resolve({ id: "a-1", checkinId }) }));
const startMidyear = (u: AnyUser = U.manager) => run(u, () => createCheckIn(req({ check_in_type: "MIDYEAR" }), ctx()));
const start = (u: AnyUser = U.employee) => run(u, () => startSelfAssessment(req(), ctx()));
const statusOf = () => db.tables.appraisals[0].status;
const checkIn = (cid: string) => db.tables.check_ins.find((c) => c.id === cid)!;
const midyearSnapshots = () => db.tables.appraisal_score_snapshots.filter((s) => s.score_type === "MIDYEAR");
const compIds = (cid: string) => db.tables.check_in_competency_ratings.filter((r) => r.check_in_id === cid).map((r) => r.id as string);
const client = () => db as unknown as SupabaseClient;
const exceptionKinds = async () => (await loadWorkflowExceptions(client(), "c-1", null)).map((e) => e.kind);

async function employeeSubmitted(cid: string) {
  const res = await patch(U.employee, cid, {
    action: "EMPLOYEE_SUBMIT",
    responses: [
      { workplan_item_id: "wi-num", employee_actual_raw: 8, employee_comment: "On track" },
      { workplan_item_id: "wi-date", employee_completion_date: "2026-06-20" },
    ],
    competencies: compIds(cid).map((c) => ({ id: c, employee_rating_code: "8" })),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}
async function managerCompleted(cid: string, mgrActual: number) {
  const reviewed = await patch(U.manager, cid, {
    action: "MANAGER_COMPLETE",
    responses: [{ workplan_item_id: "wi-num", mgr_actual_raw: mgrActual }],
    competencies: compIds(cid).map((c) => ({ id: c, manager_rating_code: "8" })),
  });
  expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(200);
  const done = await patch(U.manager, cid, { action: "COMPLETE" });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  expect(checkIn(cid).status).toBe("COMPLETE");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.notify.mockResolvedValue(undefined);
  mocks.email.mockResolvedValue(undefined);
  fakeHr.reset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("E2E-07 Mid-Year Review: initiation, completion, HR reopen and the self-assessment gate", () => {
  it("runs end to end; the reopened review blocks self-assessment until it is completed again, and revision 1 is kept", async () => {
    seed();
    expect((await startMidyear(U.otherManager)).status).toBe(403);
    expect((await startMidyear(U.admin)).status).toBe(403);
    expect(db.tables.check_ins).toEqual([]);

    const created = await startMidyear();
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const cid = db.tables.check_ins[0].id as string;
    expect(checkIn(cid).review_mode).toBe("FORMAL_SCORED");
    expect(db.tables.check_in_competency_ratings.some((r) => r.section === "TECHNICAL")).toBe(true);
    expect((await startMidyear()).status).toBe(409);

    const early = await start();
    expect(early.status).toBe(409);
    expect(statusOf()).toBe("IN_PROGRESS");

    await employeeSubmitted(cid);
    expect((await patch(U.employee, cid, { action: "COMPLETE" })).status).toBe(403);
    await managerCompleted(cid, 6);
    const first = { ...midyearSnapshots()[0] };
    expect(first).toMatchObject({ revision: 1 });

    expect((await patch(U.manager, cid, { action: "REOPEN", reason: REASON })).status).toBe(403);
    expect((await patch(U.admin, cid, { action: "REOPEN", reason: REASON })).status).toBe(403);
    const reopened = await patch(U.hr, cid, { action: "REOPEN", reason: REASON });
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    expect(checkIn(cid).status).toBe("EMPLOYEE_SUBMITTED");
    expect(await findScoreSnapshot(client(), "a-1", "MIDYEAR")).toBeNull();

    const blocked = await start();
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe("Complete the Mid-Year Review before starting self-assessment.");
    expect(statusOf()).toBe("IN_PROGRESS");

    await managerCompleted(cid, 10);
    const snapshots = [...midyearSnapshots()].sort((a, b) => Number(a.revision) - Number(b.revision));
    expect(snapshots.map((s) => [s.revision, s.superseded_at == null])).toEqual([
      [1, false],
      [2, true],
    ]);
    const { superseded_at: _a, superseded_by: _b, ...keptFirst } = snapshots[0];
    const { superseded_at: _c, superseded_by: _d, ...originalFirst } = first;
    expect(keptFirst).toEqual(originalFirst);

    const allowed = await start();
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    expect(statusOf()).toBe("SELF_ASSESSMENT");
    expect(db.tables.appraisal_timeline.map((t) => `${t.from_status}>${t.to_status}`)).toEqual(["IN_PROGRESS>SELF_ASSESSMENT"]);

    const late = await patch(U.hr, cid, { action: "REOPEN", reason: REASON });
    expect(late.status).toBe(409);
    expect(checkIn(cid).status).toBe("COMPLETE");
  });
});

describe("E2E-08 scored Mid-Year without technical competencies: no deadlock, documented recovery", () => {
  it("creation is refused with nothing written, and HR sees the exception", async () => {
    seed({ technicalCompetencies: false });
    expect(await exceptionKinds()).toContain("NO_TECHNICAL_COMPETENCIES");
    const writesBefore = db.writes.length;
    const refused = await startMidyear();
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("MIDYEAR_TECHNICAL_MISSING");
    expect(db.tables.check_ins).toEqual([]);
    expect(db.tables.check_in_responses).toEqual([]);
    expect(db.tables.check_in_competency_ratings).toEqual([]);
    expect(db.writes.slice(writesBefore)).toEqual([]);
    expect(db.tables.workplan_items.map((i) => i.weight)).toEqual([60, 40]);
  });

  it("recovery: HR reopens planning, technical competencies are added, the plan is approved again and the Mid-Year starts", async () => {
    seed({ technicalCompetencies: false });
    expect((await startMidyear()).body.code).toBe("MIDYEAR_TECHNICAL_MISSING");

    expect((await run(U.manager, () => reopenPlanning(req({ reason: "Add technical competencies" }), ctx()))).status).toBe(403);
    expect((await run(U.hr, () => reopenPlanning(req({ reason: "short" }), ctx()))).status).toBe(422);
    const reopened = await run(U.hr, () => reopenPlanning(req({ reason: "Add technical competencies for the scored Mid-Year" }), ctx()));
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    expect(statusOf()).toBe("DRAFT");
    expect(db.tables.appraisals[0].management_track).toBeNull();
    expect(db.tables.appraisal_approvals).toEqual([]);

    const added = await run(U.manager, () => technical.POST(req({ name: "SQL", required_level: "3", weight: 100 }), ctx()));
    expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);

    const submitted = await run(U.employee, () => submitPlan(req(), ctx()));
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    expect((await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()))).status).toBe(200);
    const approved = await run(U.manager, () => approve(req({ role: "MANAGER" }), ctx()));
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(statusOf()).toBe("IN_PROGRESS");
    expect(db.tables.appraisals[0].management_track).toBe(false);

    expect(await exceptionKinds()).not.toContain("NO_TECHNICAL_COMPETENCIES");
    const created = await startMidyear();
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(db.tables.appraisal_timeline.map((t) => `${t.from_status}>${t.to_status}`)).toEqual([
      "IN_PROGRESS>DRAFT",
      "DRAFT>PENDING_APPROVAL",
      "PENDING_APPROVAL>IN_PROGRESS",
    ]);
  });

  it("an earlier scored Mid-Year without technical competencies is reported; planning reopens only after HR cancels it, and the cancelled review is kept", async () => {
    seed({ technicalCompetencies: false });
    db.tables.check_ins.push({ id: "ci-legacy", appraisal_id: "a-1", check_in_type: "MIDYEAR", review_mode: "FORMAL_SCORED", status: "OPEN" });
    expect(await exceptionKinds()).toEqual(expect.arrayContaining(["NO_TECHNICAL_COMPETENCIES", "MIDYEAR_WITHOUT_TECHNICAL"]));

    const refused = await run(U.hr, () => reopenPlanning(req({ reason: "Add technical competencies for the scored Mid-Year" }), ctx()));
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("MIDYEAR_ACTIVE");
    expect(statusOf()).toBe("IN_PROGRESS");

    expect((await patch(U.employee, "ci-legacy", { action: "CANCEL" })).status).toBe(403);
    expect((await patch(U.hr, "ci-legacy", { action: "CANCEL" })).status).toBe(200);
    expect(checkIn("ci-legacy").status).toBe("CANCELLED");
    expect(await exceptionKinds()).not.toContain("MIDYEAR_WITHOUT_TECHNICAL");

    const reopened = await run(U.hr, () => reopenPlanning(req({ reason: "Add technical competencies for the scored Mid-Year" }), ctx()));
    expect(reopened.status).toBe(200);
    expect(statusOf()).toBe("DRAFT");
    expect(db.tables.check_ins.map((c) => c.id)).toEqual(["ci-legacy"]);
  });
});
