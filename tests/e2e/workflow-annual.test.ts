/**
 * Batch 4 end-to-end workflow scenarios (annual appraisal). The real route handlers run against one in-memory
 * database; Adobe Sign, HRMIS (Dataverse), e-mail and in-app notifications are mocked, and every employee is
 * synthetic. Scenario numbers follow docs/workflow-control-matrix.md, section "End-to-end scenarios".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FakeSupabase } from "../helpers/fake-supabase";
import type { ProviderAgreementState } from "@/lib/adobe-sign";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  generateAppraisalPDFWithScore: vi.fn(),
  uploadTransientDocument: vi.fn(),
  createAgreement: vi.fn(),
  cancelAgreement: vi.fn(),
  getAgreementState: vi.fn(),
  downloadSignedPDF: vi.fn(),
  notify: vi.fn(),
  email: vi.fn(),
  hodOf: vi.fn(),
  oversight: vi.fn(),
  eligible: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser, isPlaceholderUser: () => false }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/appraisal-pdf", () => ({ generateAppraisalPDFWithScore: mocks.generateAppraisalPDFWithScore }));
import { buildSummaryInput } from "@/lib/appraisal-summary-input";
import { calcSummary } from "@/lib/summary-calc";
vi.mock("@/lib/adobe-sign", async (orig) => ({
  ...(await orig<typeof import("@/lib/adobe-sign")>()),
  uploadTransientDocument: mocks.uploadTransientDocument,
  createAgreement: mocks.createAgreement,
  cancelAgreement: mocks.cancelAgreement,
  getAgreementState: mocks.getAgreementState,
  downloadSignedPDF: mocks.downloadSignedPDF,
}));
vi.mock("@/lib/hrmis-approval-auth", () => ({
  resolveDepartmentHeadSystemUserId: mocks.hodOf,
  resolveManagerSystemUserId: async () => null,
}));
vi.mock("@/lib/appraisal-oversight", async (orig) => ({ ...(await orig<object>()), hasOversightReadAccess: mocks.oversight }));
vi.mock("@/lib/dynamics-org-service", async (orig) => ({ ...(await orig<object>()), getEligibleEmployeesForAppraisal: mocks.eligible }));
vi.mock("@/lib/management-track", async (orig) => ({
  ...(await orig<object>()),
  resolveAppraisalManagementTrack: async (a: { management_track?: boolean | null }) =>
    typeof a.management_track === "boolean" ? a.management_track : false,
}));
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

import { POST as submitPlan } from "@/app/api/appraisals/[id]/submit-for-approval/route";
import { POST as approve } from "@/app/api/appraisals/[id]/approve/route";
import { POST as requestChanges } from "@/app/api/appraisals/[id]/request-changes/route";
import { GET as getCompletion } from "@/app/api/appraisals/[id]/completion/route";
import * as workplan from "@/app/api/appraisals/[id]/workplan/route";
import * as factorRatings from "@/app/api/appraisals/[id]/factor-ratings/route";
import * as technical from "@/app/api/appraisals/[id]/technical-competencies/route";
import { POST as startSelfAssessment } from "@/app/api/appraisals/[id]/start-self-assessment/route";
import { POST as submitSelfAssessment } from "@/app/api/appraisals/[id]/submit-self-assessment/route";
import { POST as recall } from "@/app/api/appraisals/[id]/recall/route";
import { PATCH as managerResult } from "@/app/api/workplan-items/[id]/manager/route";
import { POST as submitSignoff } from "@/app/api/appraisals/[id]/signoff/submit/route";
import { POST as cancelSignoff } from "@/app/api/appraisals/[id]/signoff/cancel/route";
import { POST as dispute } from "@/app/api/appraisals/[id]/dispute/route";
import { POST as reconcile } from "@/app/api/appraisals/[id]/check-adobe-status/route";
import { POST as complete } from "@/app/api/appraisals/[id]/complete/route";
import * as corrections from "@/app/api/appraisals/[id]/corrections/route";
import { POST as resolveCorrection } from "@/app/api/appraisals/[id]/corrections/[correctionId]/resolve/route";
import * as hrRecommendations from "@/app/api/appraisals/[id]/hr-recommendations/route";
import * as delegation from "@/app/api/appraisals/[id]/delegation/route";
import { POST as reassign } from "@/app/api/appraisals/[id]/reassign-supervisor/route";
import { POST as reopenPlanning } from "@/app/api/appraisals/[id]/reopen-planning/route";
import { POST as cancelAppraisal } from "@/app/api/appraisals/[id]/cancel/route";
import { POST as createMissing } from "@/app/api/appraisals/create-missing/route";
import { GET as getSummary } from "@/app/api/appraisals/[id]/summary/route";
import { syncAgreementWithProvider } from "@/lib/signoff-agreements";
import { loadWorkflowExceptions } from "@/lib/workflow-exceptions";
import { appraisalPermissions, resolveAppraisalRelation, type AppraisalAction } from "@/lib/appraisal-access";
import type { UserRole } from "@/types";

/* ------------------------------------------------------------------ */
/* Synthetic people                                                    */
/* ------------------------------------------------------------------ */

const id = (n: number) => `e0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EMP = id(1);
const MGR = id(2);
const MGR2 = id(3);
const DEL = id(4);
const HOD = id(5);
const HRP = id(6);
const OTHER = id(7);
const SENIOR = id(8);
const GMP = id(9);
const NEW1 = id(10);
const NEW2 = id(11);

const user = (n: number, roles: UserRole[], extra: Record<string, unknown> = {}) => ({
  id: `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  email: `user${n}@example.test`,
  name: `User ${n}`,
  roles,
  employee_id: id(n),
  division_id: "div-1",
  ...extra,
});
const U = {
  employee: user(1, ["employee"]),
  manager: user(2, ["manager"]),
  manager2: user(3, ["manager"]),
  delegate: user(4, ["manager"]),
  hod: user(5, ["manager"]),
  hr: user(6, ["hr"]),
  other: user(7, ["employee"], { division_id: "div-2" }),
  senior: user(8, ["manager"]),
  gm: user(9, ["gm"]),
  gmOtherDivision: user(9, ["gm"], { division_id: "div-2" }),
  admin: { id: "a0000000-0000-4000-8000-0000000000ad", email: "admin@example.test", name: "Admin", roles: ["admin"] as UserRole[], employee_id: id(99), division_id: "div-1" },
  hrSelf: user(1, ["hr", "employee"]),
};

/* ------------------------------------------------------------------ */
/* World                                                               */
/* ------------------------------------------------------------------ */

let db: FakeSupabase;

const item = (itemId: string, weight: number, extra: Record<string, unknown> = {}) => ({
  id: itemId,
  workplan_id: "wp-1",
  major_task: `Task ${itemId}`,
  key_output: `Output ${itemId}`,
  performance_standard: `Standard ${itemId}`,
  weight,
  metric_type: "PERCENT",
  metric_target: 100,
  actual_result: null,
  points: null,
  mgr_actual_raw: null,
  mgr_result: null,
  created_at: itemId,
  ...extra,
});

function seed(status = "DRAFT", overrides: Record<string, unknown> = {}) {
  const employee = (eid: string, name: string, extra: Record<string, unknown> = {}) => ({
    employee_id: eid,
    full_name: name,
    email: `${name.toLowerCase().replace(/ /g, ".")}@example.test`,
    is_active: true,
    division_id: "div-1",
    ...extra,
  });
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
          management_track: status === "DRAFT" || status === "PENDING_APPROVAL" ? null : false,
          review_type: "annual",
          is_active: true,
          manager_comments: null,
          ...overrides,
        },
      ],
      appraisal_cycles: [
        { id: "c-1", name: "FY 2026", status: "open", midyear_review_enabled: false, midyear_scoring_enabled: false },
      ],
      employees: [
        employee(EMP, "Erin Employee"),
        employee(MGR, "Morgan Manager"),
        employee(MGR2, "Max Manager"),
        employee(DEL, "Dana Delegate"),
        employee(HOD, "Hana Head"),
        employee(HRP, "Harper HR"),
        employee(OTHER, "Olive Other", { division_id: "div-2" }),
        employee(SENIOR, "Sam Senior"),
      ],
      workplans: [{ id: "wp-1", appraisal_id: "a-1", status: "draft" }],
      workplan_items: [item("it-1", 60), item("it-2", 40)],
      evaluation_categories: [
        { id: "cat-core", category_type: "core", active: true, name: "Core", display_order: 1 },
        { id: "cat-prod", category_type: "productivity", active: true, name: "Productivity", display_order: 2 },
      ],
      evaluation_factors: [
        { id: "f-core", category_id: "cat-core", name: "Integrity", weight: 100, display_order: 1, active: true },
        { id: "f-prod", category_id: "cat-prod", name: "Output", weight: 100, display_order: 1, active: true },
      ],
      appraisal_factor_ratings: [
        { id: "r-1", appraisal_id: "a-1", factor_id: "f-core", weight: 100, self_rating_code: null, manager_rating_code: null, self_comments: null, manager_comments: null },
        { id: "r-2", appraisal_id: "a-1", factor_id: "f-prod", weight: 100, self_rating_code: null, manager_rating_code: null, self_comments: null, manager_comments: null },
      ],
      rating_scale: Array.from({ length: 10 }, (_, i) => ({ id: `rs-${i + 1}`, code: String(i + 1), factor: (i + 1) / 10, label: `L${i + 1}` })),
      appraisal_technical_competencies: [
        { id: "tc-1", appraisal_id: "a-1", name: "Spreadsheets", required_level: "2", weight: 100, display_order: 0, self_rating: null, self_comments: null, manager_rating: null, manager_comments: null },
      ],
      appraisal_approvals: [],
      appraisal_delegations: [],
      appraisal_agreements: [],
      appraisal_signoffs: [],
      appraisal_timeline: [],
      appraisal_audit: [],
      appraisal_score_snapshots: [],
      appraisal_hr_recommendations: [],
      app_users: [],
      check_ins: [],
      employee_development_profiles: [],
      employee_sync_log: [],
    },
    {
      appraisal_approvals: [["appraisal_id", "role"]],
      appraisal_score_snapshots: [["appraisal_id", "score_type", "revision"]],
    }
  );
  Object.assign(db, {
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        createSignedUrl: vi.fn(async (p: string) => ({ data: { signedUrl: `https://signed/${p}` } })),
      }),
    },
  });
  mocks.createClient.mockReturnValue(db);
}

/* ------------------------------------------------------------------ */
/* Calls                                                               */
/* ------------------------------------------------------------------ */

type AnyUser = Record<string, unknown> | null;
const as = (u: AnyUser) => mocks.getCurrentUser.mockResolvedValue(u);
const req = (body: unknown = {}, method = "POST") =>
  new Request("http://localhost/x", {
    method,
    ...(method === "GET" ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }) as unknown as NextRequest;
const ctx = (appraisalId = "a-1") => ({ params: Promise.resolve({ id: appraisalId }) });
const appraisal = () => db.tables.appraisals.find((a) => a.id === "a-1")!;
const row = (itemId: string) => db.tables.workplan_items.find((r) => r.id === itemId)!;
const statusOf = () => appraisal().status;
const transitions = () => db.tables.appraisal_timeline.map((t) => `${t.from_status}>${t.to_status}`);
const snapshotOf = () => JSON.stringify(db.tables);
const client = () => db as unknown as SupabaseClient;

async function run(u: AnyUser, fn: () => Promise<Response>) {
  as(u);
  const res = await fn();
  const body = await res.clone().json().catch(() => ({}));
  return { status: res.status, body: body as Record<string, unknown> };
}

const saveResults = (u: AnyUser, items: Record<string, unknown>[]) =>
  run(u, () => workplan.POST(req({ workplanId: "wp-1", items, idsToDelete: [] }), ctx()));
const rate = (u: AnyUser, ratings: Record<string, unknown>[]) => run(u, () => factorRatings.POST(req({ ratings }), ctx()));
const rateTechnical = (u: AnyUser, values: Record<string, unknown>) =>
  run(u, () => technical.PUT(req({ competencies: [{ id: "tc-1", ...values }] }, "PUT"), ctx()));
/** The supervisor's competency ratings (core 8, productivity 7, technical 7). */
async function supervisorRatings() {
  expect((await rate(U.manager, [{ factor_id: "f-core", manager_rating_code: "8" }, { factor_id: "f-prod", manager_rating_code: "7" }])).status).toBe(200);
  expect((await rateTechnical(U.manager, { manager_rating: "7" })).status).toBe(200);
}
/** The employee's competency ratings (core 7, productivity 6, technical 6). */
async function employeeRatings() {
  expect((await rate(U.employee, [{ factor_id: "f-core", self_rating_code: "7" }, { factor_id: "f-prod", self_rating_code: "6" }])).status).toBe(200);
  expect((await rateTechnical(U.employee, { self_rating: "6" })).status).toBe(200);
}
const verify = (u: AnyUser, itemId: string, value: number | null) =>
  run(u, () => managerResult(req({ mgr_actual_raw: value }, "PATCH"), { params: Promise.resolve({ id: itemId }) }));

const providerState = (
  lifecycle: ProviderAgreementState["lifecycle"],
  participants: { email: string; at?: string | null; completed?: boolean }[] = []
): ProviderAgreementState => ({
  lifecycle,
  rawStatus: lifecycle,
  participants: participants.map((p, i) => ({ order: i + 1, email: p.email, completedAt: p.at ?? null, completed: p.completed ?? Boolean(p.at) })),
  decline: null,
});
const ALL_SIGNED = providerState("SIGNED", [
  { email: "erin.employee@example.test", at: "2026-11-01T10:00:00.000Z" },
  { email: "morgan.manager@example.test", at: "2026-11-02T10:00:00.000Z" },
  { email: "hana.head@example.test", at: "2026-11-03T10:00:00.000Z" },
]);

/** Drives the appraisal from DRAFT to IN_PROGRESS through the real routes. */
async function approvedPlan() {
  expect((await run(U.employee, () => submitPlan(req(), ctx()))).status).toBe(200);
  expect((await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()))).status).toBe(200);
  expect((await run(U.manager, () => approve(req({ role: "MANAGER" }), ctx()))).status).toBe(200);
  expect(statusOf()).toBe("IN_PROGRESS");
}

/** From IN_PROGRESS to MANAGER_REVIEW with the employee's results. */
async function submittedSelfAssessment() {
  expect((await run(U.employee, () => startSelfAssessment(req(), ctx()))).status).toBe(200);
  expect((await saveResults(U.employee, [{ id: "it-1", actual_result: 80 }, { id: "it-2", actual_result: 50 }])).status).toBe(200);
  await employeeRatings();
  expect((await run(U.employee, () => submitSelfAssessment(req(), ctx()))).status).toBe(200);
  expect(statusOf()).toBe("MANAGER_REVIEW");
}

/** Supervisor verifies every objective and rates every competency. */
async function supervisorAssessed() {
  expect((await verify(U.manager, "it-1", 70)).status).toBe(200);
  expect((await verify(U.manager, "it-2", 50)).status).toBe(200);
  await supervisorRatings();
}

async function sentForSignature() {
  const res = await run(U.manager, () => submitSignoff(req({}), ctx()));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(statusOf()).toBe("PENDING_SIGNOFF");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  mocks.notify.mockResolvedValue(undefined);
  mocks.email.mockResolvedValue(undefined);
  mocks.hodOf.mockResolvedValue(HOD);
  mocks.oversight.mockResolvedValue(false);
  mocks.generateAppraisalPDFWithScore.mockImplementation(async (appraisalId: string) => {
    const isManagementTrack = db.tables.appraisals.find((a) => a.id === appraisalId)?.management_track === true;
    const input = await buildSummaryInput(appraisalId, client(), { showLeadership: isManagementTrack });
    return { pdf: Buffer.from("%PDF"), scoreSource: { isManagementTrack, input, result: calcSummary(input) } };
  });
  mocks.uploadTransientDocument.mockResolvedValue("transient-1");
  mocks.createAgreement.mockResolvedValueOnce("adobe-1").mockResolvedValueOnce("adobe-2").mockResolvedValue("adobe-n");
  mocks.cancelAgreement.mockResolvedValue(undefined);
  mocks.downloadSignedPDF.mockResolvedValue(Buffer.from("%PDF"));
  seed();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

describe("E2E-01 full planning", () => {
  it("submits, records both approvals of the same plan, then moves to In progress and freezes the track", async () => {
    await approvedPlan();
    expect(transitions()).toEqual(["DRAFT>PENDING_APPROVAL", "PENDING_APPROVAL>IN_PROGRESS"]);
    const approvals = db.tables.appraisal_approvals;
    expect(approvals.map((a) => a.role).sort()).toEqual(["EMPLOYEE", "MANAGER"]);
    expect(approvals[0].workplan_fingerprint).toBe(approvals[1].workplan_fingerprint);
    expect(appraisal()).toMatchObject({ management_track: false });
    expect(appraisal().management_track_frozen_at).toBeTruthy();
    expect(db.tables.appraisal_audit.filter((a) => a.action_type === "status_change")).toHaveLength(2);
  });

  it("readiness shown to the user equals submit validation: weights must total 100%", async () => {
    row("it-2").weight = 30;
    const readiness = await run(U.employee, () => getCompletion(req({}, "GET"), ctx()));
    expect(readiness.body.canSubmit).toBe(false);
    const blocker = (readiness.body.blockers as string[]).find((b) => b.includes("90%"));
    expect(blocker).toBeTruthy();

    const refused = await run(U.employee, () => submitPlan(req(), ctx()));
    expect(refused.status).toBe(422);
    expect(refused.body.blockers).toContain(blocker);
    expect(statusOf()).toBe("DRAFT");

    expect((await saveResults(U.employee, [item("it-2", 40)])).status).toBe(200);
    expect((await run(U.employee, () => getCompletion(req({}, "GET"), ctx()))).body.canSubmit).toBe(true);
    expect((await run(U.employee, () => submitPlan(req(), ctx()))).status).toBe(200);
  });

  it("submitting does not approve on the submitter's behalf", async () => {
    await run(U.manager, () => submitPlan(req(), ctx()));
    expect(statusOf()).toBe("PENDING_APPROVAL");
    expect(db.tables.appraisal_approvals).toEqual([]);
  });

  it("the plan is locked while approval is pending", async () => {
    await run(U.employee, () => submitPlan(req(), ctx()));
    const before = JSON.stringify(db.tables.workplan_items);
    const res = await saveResults(U.employee, [item("it-1", 50)]);
    expect(res.status).toBe(409);
    expect(JSON.stringify(db.tables.workplan_items)).toBe(before);
  });
});

describe("E2E-01b agreement recorded at submission (Batch 6, switched)", () => {
  const agreeSubmit = (u: AnyUser) => run(u, () => submitPlan(req({ agreeToPlan: true }), ctx()));

  it("is ignored while WORKPLAN_SUBMIT_APPROVAL_ENABLED is off", async () => {
    const res = await agreeSubmit(U.employee);
    expect(res.status).toBe(200);
    expect(res.body.approvalRecorded).toBe(false);
    expect(statusOf()).toBe("PENDING_APPROVAL");
    expect(db.tables.appraisal_approvals).toEqual([]);
  });

  describe("with the switch on", () => {
    beforeEach(() => vi.stubEnv("WORKPLAN_SUBMIT_APPROVAL_ENABLED", "true"));

    it("records the submitter's approval of exactly the submitted plan; only the other party still approves", async () => {
      const res = await agreeSubmit(U.employee);
      expect(res.status).toBe(200);
      expect(res.body.approvalRecorded).toBe(true);
      expect(statusOf()).toBe("PENDING_APPROVAL");
      expect(db.tables.appraisal_approvals.map((a) => a.role)).toEqual(["EMPLOYEE"]);
      const audit = db.tables.appraisal_audit.find((a) => a.action_type === "approval")!;
      expect(audit.summary).toBe("Employee approved workplan when submitting it");
      expect((audit.detail as Record<string, unknown>).source).toBe("submit");

      expect((await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()))).body.code).toBe("ALREADY_APPROVED");
      expect((await run(U.manager, () => approve(req({ role: "MANAGER" }), ctx()))).status).toBe(200);
      expect(statusOf()).toBe("IN_PROGRESS");
      const [a, b] = db.tables.appraisal_approvals;
      expect(a.workplan_fingerprint).toBe(b.workplan_fingerprint);
      expect(transitions()).toEqual(["DRAFT>PENDING_APPROVAL", "PENDING_APPROVAL>IN_PROGRESS"]);
    });

    it("the supervisor can agree when submitting too", async () => {
      expect((await agreeSubmit(U.manager)).body.approvalRecorded).toBe(true);
      expect(db.tables.appraisal_approvals.map((a) => a.role)).toEqual(["MANAGER"]);
      expect((await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()))).status).toBe(200);
      expect(statusOf()).toBe("IN_PROGRESS");
    });

    it("without the explicit agreement, submitting still approves nothing", async () => {
      expect((await run(U.employee, () => submitPlan(req(), ctx()))).body.approvalRecorded).toBe(false);
      expect((await run(U.employee, () => submitPlan(req({ agreeToPlan: "yes" }), ctx()))).status).toBe(409);
      expect(db.tables.appraisal_approvals).toEqual([]);
    });

    it("a return clears the submitter's approval; the revised plan needs both approvals again", async () => {
      await agreeSubmit(U.employee);
      expect((await run(U.manager, () => requestChanges(req({ reason: "Split the second objective" }), ctx()))).status).toBe(200);
      expect(statusOf()).toBe("DRAFT");
      expect(db.tables.appraisal_approvals).toEqual([]);
      expect((await run(U.employee, () => submitPlan(req(), ctx()))).status).toBe(200);
      expect((await run(U.manager, () => approve(req({ role: "MANAGER" }), ctx()))).body.bothApproved).toBe(false);
      expect(statusOf()).toBe("PENDING_APPROVAL");
    });

    it("an incomplete plan is refused before anything is recorded", async () => {
      row("it-2").weight = 30;
      expect((await agreeSubmit(U.employee)).status).toBe(422);
      expect(statusOf()).toBe("DRAFT");
      expect(db.tables.appraisal_approvals).toEqual([]);
    });
  });
});

describe("E2E-02 workplan return and revised approval", () => {
  it("a return clears both approvals; the revised plan needs both approvals again", async () => {
    await run(U.employee, () => submitPlan(req(), ctx()));
    await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()));
    const returned = await run(U.manager, () => requestChanges(req({ reason: "Split the second objective" }), ctx()));
    expect(returned.status).toBe(200);
    expect(statusOf()).toBe("DRAFT");
    expect(db.tables.appraisal_approvals).toEqual([]);
    expect(appraisal().management_track).toBeNull();

    expect((await saveResults(U.manager, [item("it-1", 50), item("it-2", 50)])).status).toBe(200);
    await approvedPlan();
    expect(row("it-1").weight).toBe(50);
    expect(transitions()).toEqual([
      "DRAFT>PENDING_APPROVAL",
      "PENDING_APPROVAL>DRAFT",
      "DRAFT>PENDING_APPROVAL",
      "PENDING_APPROVAL>IN_PROGRESS",
    ]);
  });

  it("an approval of an older version of the plan cannot complete approval", async () => {
    await run(U.employee, () => submitPlan(req(), ctx()));
    await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()));
    // the plan changes underneath (for example through a legacy path): the employee's approval is now stale
    row("it-1").performance_standard = "Changed after approval";
    const res = await run(U.manager, () => approve(req({ role: "MANAGER" }), ctx()));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("STALE_APPROVAL");
    expect(statusOf()).toBe("PENDING_APPROVAL");
    expect(db.tables.appraisal_approvals).toHaveLength(1);
  });

  it("the same party cannot approve twice", async () => {
    await run(U.employee, () => submitPlan(req(), ctx()));
    await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()));
    const again = await run(U.employee, () => approve(req({ role: "EMPLOYEE" }), ctx()));
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ALREADY_APPROVED");
  });
});

describe("E2E-03 self-assessment", () => {
  beforeEach(() => seed("IN_PROGRESS"));

  it("starts, refuses an incomplete submission, then submits with the employee's figures kept", async () => {
    expect((await run(U.employee, () => startSelfAssessment(req(), ctx()))).status).toBe(200);
    const incomplete = await run(U.employee, () => submitSelfAssessment(req(), ctx()));
    expect(incomplete.status).toBe(422);
    expect(statusOf()).toBe("SELF_ASSESSMENT");

    await saveResults(U.employee, [{ id: "it-1", actual_result: 80 }, { id: "it-2", actual_result: 50 }]);
    await employeeRatings();
    expect((await run(U.employee, () => submitSelfAssessment(req(), ctx()))).status).toBe(200);
    expect(statusOf()).toBe("MANAGER_REVIEW");
    expect(row("it-1")).toMatchObject({ actual_result: 80, employee_actual_result: 80 });
  });

  it("only the employee enters self-assessment results, and the plan stays locked", async () => {
    await run(U.employee, () => startSelfAssessment(req(), ctx()));
    expect((await saveResults(U.manager, [{ id: "it-1", actual_result: 10 }])).status).toBe(403);
    expect((await saveResults(U.hr, [{ id: "it-1", actual_result: 10 }])).status).toBe(403);
    const planChange = await saveResults(U.employee, [{ id: "it-1", weight: 90, actual_result: 10 }]);
    expect(planChange.status).toBe(409);
    expect(planChange.body.code).toBe("FIELD_LOCKED");
    expect(row("it-1")).toMatchObject({ weight: 60, actual_result: null });
  });
});

describe("E2E-04 recall before and after supervisor work", () => {
  beforeEach(async () => {
    seed("IN_PROGRESS");
    await submittedSelfAssessment();
  });

  it("recall before the supervisor starts returns to self-assessment without losing anything", async () => {
    const res = await run(U.employee, () => recall(req(), ctx()));
    expect(res.status).toBe(200);
    expect(statusOf()).toBe("SELF_ASSESSMENT");
    expect(row("it-1")).toMatchObject({ actual_result: 80, employee_actual_result: 80 });
    expect(db.tables.appraisal_factor_ratings[0].self_rating_code).toBe("7");
    expect((await run(U.employee, () => submitSelfAssessment(req(), ctx()))).status).toBe(200);
  });

  it("recall after the supervisor records a result is refused and changes nothing", async () => {
    await verify(U.manager, "it-1", 70);
    const before = snapshotOf();
    const res = await run(U.employee, () => recall(req(), ctx()));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("RECALL_BLOCKED");
    expect(snapshotOf()).toBe(before);
  });

  it("a supervisor comment alone also blocks recall", async () => {
    await rate(U.manager, [{ factor_id: "f-core", manager_comments: "Discussed in 1:1" }]);
    expect((await run(U.employee, () => recall(req(), ctx()))).status).toBe(409);
  });
});

describe("E2E-05 supervisor assessment with explicit KPI verification", () => {
  beforeEach(async () => {
    seed("IN_PROGRESS");
    await submittedSelfAssessment();
  });

  it("sign-off is refused until every objective is verified; zero is a valid verified result", async () => {
    await supervisorRatings();
    const refused = await run(U.manager, () => submitSignoff(req({}), ctx()));
    expect(refused.status).toBe(422);
    expect(refused.body.blockers).toContain("Workplan: 2 objective(s) not yet verified by the supervisor");
    expect(mocks.createAgreement).not.toHaveBeenCalled();

    expect((await verify(U.manager, "it-1", 0)).body).toMatchObject({ mgr_result: 0 });
    const oneLeft = await run(U.manager, () => submitSignoff(req({}), ctx()));
    expect(oneLeft.body.blockers).toContain("Workplan: 1 objective(s) not yet verified by the supervisor");

    await verify(U.manager, "it-2", 50);
    await sentForSignature();
    // the employee's and the supervisor's figures stay distinguishable
    expect(row("it-1")).toMatchObject({ employee_actual_result: 80, mgr_result: 0 });
    // Hand-calculated: workplan (60×0 + 40×50)/100 = 20% → 70 × 20% = 14.0 (the 20% floor is reached, not exceeded);
    // core 8 → 8.0, productivity 7 → 7.0, technical 7 → 7.0. Total 36.0, grade E.
    const final = db.tables.appraisal_score_snapshots.find((r) => r.score_type === "FINAL")!;
    expect(final).toMatchObject({ workplan_actual: 20, workplan_points: 14, total_points: 36, overall_grade: "E" });
  });

  it("the employee cannot enter supervisor results", async () => {
    expect((await verify(U.employee, "it-1", 100)).status).toBe(403);
    expect(row("it-1").mgr_result).toBeNull();
  });
});

describe("E2E-06 missing mandatory supervisor results", () => {
  beforeEach(async () => {
    seed("IN_PROGRESS");
    await submittedSelfAssessment();
  });

  it("a missing competency rating blocks sign-off before anything is sent", async () => {
    await verify(U.manager, "it-1", 70);
    await verify(U.manager, "it-2", 50);
    const res = await run(U.manager, () => submitSignoff(req({}), ctx()));
    expect(res.status).toBe(422);
    expect(res.body.blockers).toContain("Core Competencies: 1 rating(s) missing");
    expect(statusOf()).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_agreements).toEqual([]);
    expect(mocks.uploadTransientDocument).not.toHaveBeenCalled();
  });

  it("an invalid rating code is refused before it is stored", async () => {
    const res = await rate(U.manager, [{ factor_id: "f-core", manager_rating_code: "11" }]);
    expect(res.status).toBe(422);
    expect(db.tables.appraisal_factor_ratings[0].manager_rating_code).toBeNull();
  });
});

describe("E2E-09 authorised and unauthorised delegation", () => {
  const grant = (u: AnyUser, body: Record<string, unknown> = { delegated_to: DEL, delegated_to_name: "Dana Delegate" }) =>
    run(u, () => delegation.POST(req(body), ctx()));

  it("is unavailable while the feature switch is off, and a stored delegation grants nothing", async () => {
    seed("MANAGER_REVIEW");
    db.tables.appraisal_delegations.push({ id: "d-old", appraisal_id: "a-1", delegated_to: DEL, revoked_at: null, expires_at: null });
    expect((await grant(U.manager)).status).toBe(410);
    expect((await verify(U.delegate, "it-1", 50)).status).toBe(403);
  });

  describe("with the switch on", () => {
    beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED", "true");
      seed("MANAGER_REVIEW");
    });

    it("the supervisor delegates; the delegate enters supervisor results but cannot sign, send, approve or advise HR", async () => {
      expect((await grant(U.manager)).status).toBe(200);
      expect(db.tables.appraisal_audit.some((a) => a.action_type === "delegation_granted")).toBe(true);

      expect((await verify(U.delegate, "it-1", 60)).status).toBe(200);
      expect((await rate(U.delegate, [{ factor_id: "f-core", manager_rating_code: "6" }])).status).toBe(200);

      expect((await run(U.delegate, () => submitSignoff(req({}), ctx()))).status).toBe(403);
      expect((await run(U.delegate, () => hrRecommendations.POST(req({ recommendations: [] }), ctx()))).status).toBe(403);
      expect((await run(U.delegate, () => complete(req({}), ctx()))).status).toBe(403);
      expect(mocks.createAgreement).not.toHaveBeenCalled();

      appraisal().status = "PENDING_APPROVAL";
      expect((await run(U.delegate, () => approve(req({ role: "MANAGER" }), ctx()))).status).toBe(403);
    });

    it("refuses delegation by the employee, an unrelated manager and HR, and to the appraisee", async () => {
      expect((await grant(U.employee)).status).toBe(403);
      expect((await grant(U.other)).status).toBe(403);
      expect((await grant(U.hr)).status).toBe(403);
      expect((await grant(U.manager, { delegated_to: EMP, delegated_to_name: "Erin" })).status).toBe(400);
      expect(db.tables.appraisal_delegations).toEqual([]);
    });

    it("an expired delegation grants nothing", async () => {
      db.tables.appraisal_delegations.push({ id: "d-x", appraisal_id: "a-1", delegated_to: DEL, revoked_at: null, expires_at: "2020-01-01T00:00:00Z" });
      expect((await verify(U.delegate, "it-1", 50)).status).toBe(403);
    });

    it("revocation ends access immediately; the revoked row is kept as history", async () => {
      await grant(U.manager);
      expect((await run(U.manager, () => delegation.DELETE(req({ reason: "Back from leave" }, "DELETE"), ctx()))).status).toBe(200);
      expect((await verify(U.delegate, "it-1", 50)).status).toBe(403);
      expect(db.tables.appraisal_delegations).toHaveLength(1);
      expect(db.tables.appraisal_delegations[0]).toMatchObject({ revoke_reason: "Back from leave" });
      expect(db.tables.appraisal_delegations[0].revoked_at).toBeTruthy();
    });

    it("a delegate keeps no access after the appraisal completes", async () => {
      await grant(U.manager);
      appraisal().status = "COMPLETE";
      expect((await verify(U.delegate, "it-1", 50)).status).toBe(409);
      expect((await grant(U.manager, { delegated_to: MGR2, delegated_to_name: "Max" })).status).toBe(409);
    });
  });
});

describe("E2E-10 head of department access", () => {
  beforeEach(() => seed("MANAGER_REVIEW"));

  it("the HOD reads their own department's appraisal but cannot change inputs or complete it", async () => {
    expect((await run(U.hod, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(200);
    expect((await run(U.hod, () => getSummary(req({}, "GET"), ctx()))).status).toBe(200);
    const before = snapshotOf();
    expect((await verify(U.hod, "it-1", 10)).status).toBe(403);
    expect((await rate(U.hod, [{ factor_id: "f-core", manager_rating_code: "2" }])).status).toBe(403);
    expect((await run(U.hod, () => submitSignoff(req({}), ctx()))).status).toBe(403);
    expect(snapshotOf()).toBe(before);
  });

  it("an HOD of another department has no access", async () => {
    mocks.hodOf.mockResolvedValue(id(55));
    expect((await run(U.hod, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(403);
  });

  it("HRMIS being unavailable fails closed", async () => {
    mocks.hodOf.mockRejectedValue(new Error("Dataverse down"));
    const res = await run(U.hod, () => workplan.GET(req({}, "GET"), ctx()));
    expect([403, 500]).toContain(res.status);
    expect(res.status).not.toBe(200);
  });
});

describe("E2E-11 read-only oversight", () => {
  beforeEach(() => {
    seed("SELF_ASSESSMENT");
    mocks.hodOf.mockResolvedValue(null);
    mocks.oversight.mockImplementation(async (u: { employee_id?: string }) => u.employee_id === SENIOR);
  });

  it("a manager higher in the reporting line reads but writes nothing anywhere", async () => {
    expect((await run(U.senior, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(200);
    expect((await run(U.senior, () => factorRatings.GET(req({}, "GET"), ctx()))).status).toBe(200);
    const before = snapshotOf();
    expect((await saveResults(U.senior, [{ id: "it-1", actual_result: 1 }])).status).toBe(403);
    expect((await rate(U.senior, [{ factor_id: "f-core", self_rating_code: "1" }])).status).toBe(403);
    expect((await run(U.senior, () => technical.POST(req({ name: "X", required_level: "2" }), ctx()))).status).toBe(403);
    expect((await run(U.senior, () => submitSelfAssessment(req(), ctx()))).status).toBe(403);
    expect(snapshotOf()).toBe(before);
  });

  it("the page shows oversight viewers no actions (same rules as the API)", async () => {
    const relation = await resolveAppraisalRelation(client(), U.senior, appraisal() as never);
    const allowed = Object.entries(appraisalPermissions(relation, "SELF_ASSESSMENT")).filter(([, v]) => v).map(([k]) => k);
    expect(allowed.every((a) => a.startsWith("view"))).toBe(true);
  });
});

describe("E2E-12 supervisor reassignment", () => {
  const body = (extra: Record<string, unknown> = {}) => ({
    newManagerEmployeeId: MGR2,
    expectedManagerEmployeeId: MGR,
    reason: "Restructure: team moved to Max",
    ...extra,
  });

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED", "true");
    seed("MANAGER_REVIEW");
    db.tables.appraisal_delegations.push({ id: "d-1", appraisal_id: "a-1", delegated_to: DEL, delegated_to_name: "Dana", revoked_at: null, expires_at: null });
  });

  it("HR moves the appraisal with a reason; access follows the record and delegations end", async () => {
    const res = await run(U.hr, () => reassign(req(body()), ctx()));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ managerEmployeeId: MGR2, revokedDelegations: 1 });
    expect(appraisal().manager_employee_id).toBe(MGR2);
    expect(db.tables.appraisal_audit.find((a) => a.action_type === "supervisor_reassigned")?.detail).toMatchObject({
      from_manager: MGR,
      to_manager: MGR2,
    });
    expect((await verify(U.manager, "it-1", 10)).status).toBe(403);
    expect((await verify(U.delegate, "it-1", 10)).status).toBe(403);
    expect((await verify(U.manager2, "it-1", 10)).status).toBe(200);
  });

  it("refuses a stale page, a missing reason, a non-HR user and HR on their own appraisal", async () => {
    expect((await run(U.hr, () => reassign(req(body({ expectedManagerEmployeeId: MGR2 })), ctx()))).status).toBe(409);
    expect((await run(U.hr, () => reassign(req(body({ reason: "short" })), ctx()))).status).toBe(422);
    expect((await run(U.manager, () => reassign(req(body()), ctx()))).status).toBe(403);
    expect((await run(U.admin, () => reassign(req(body()), ctx()))).status).toBe(403);
    expect((await run(U.hrSelf, () => reassign(req(body()), ctx()))).status).toBe(403);
    expect(appraisal().manager_employee_id).toBe(MGR);
  });

  it("is refused while an e-signature request is open", async () => {
    appraisal().status = "PENDING_SIGNOFF";
    db.tables.appraisal_agreements.push({ id: "ag-1", appraisal_id: "a-1", status: "OUT_FOR_SIGNATURE", created_at: "2026-11-01" });
    const res = await run(U.hr, () => reassign(req(body()), ctx()));
    expect(res.status).toBe(409);
    expect(appraisal().manager_employee_id).toBe(MGR);
  });

  it("a different supervisor in HRMIS changes nothing by itself", async () => {
    // HRMIS naming MGR2 is not consulted for access: only the stored supervisor counts
    expect((await verify(U.manager2, "it-1", 10)).status).toBe(403);
    expect((await verify(U.manager, "it-1", 10)).status).toBe(200);
  });
});

describe("E2E-13 new employee creation", () => {
  const eligible = (eid: string, manager: string | null) => ({
    xrm1_employeeid: `x-${eid}`,
    _xrm1_employee_user_id_value: eid,
    _dbjhr_divisions_value: "div-1",
    _xrm1_manager_employee_id_value: manager ? `x-${manager}` : null,
  });

  beforeEach(() => {
    seed("IN_PROGRESS");
    db.tables.employees.push(
      { employee_id: NEW1, full_name: "Nia New", email: "nia@example.test", is_active: true },
      { employee_id: NEW2, full_name: "Noor New", email: "noor@example.test", is_active: true }
    );
    db.tables.employee_sync_log.push({ id: "sync-1", status: "completed", triggered_at: "2026-12-01", new_employee_ids: [NEW1, NEW2, EMP] });
    mocks.eligible.mockResolvedValue([eligible(EMP, MGR), eligible(MGR, null), eligible(NEW1, MGR), eligible(NEW2, null)]);
  });

  const createFor = (ids: string[], u: AnyUser = U.hr) =>
    run(u, () => createMissing(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ employee_ids: ids }) }) as unknown as NextRequest));

  it("uses the generator's supervisor resolution, reports managerless joiners, and creates no duplicates", async () => {
    const res = await createFor([NEW1, NEW2, EMP, NEW1]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ created: 2, createdWithoutSupervisor: [NEW2], alreadyExisted: [EMP], failed: [] });
    const created = db.tables.appraisals.filter((a) => a.employee_id === NEW1 || a.employee_id === NEW2);
    expect(created.map((a) => [a.employee_id, a.manager_employee_id, a.status])).toEqual([
      [NEW1, MGR, "DRAFT"],
      [NEW2, null, "DRAFT"],
    ]);
    expect(db.tables.employee_sync_log[0].new_employee_ids).toEqual([]);

    const again = await createFor([NEW1, NEW2]);
    expect(again.body).toMatchObject({ created: 0, alreadyExisted: [NEW1, NEW2] });
    expect(db.tables.appraisals).toHaveLength(3);
  });

  it("writes nothing when HRMIS cannot be read", async () => {
    mocks.eligible.mockRejectedValue(new Error("Dataverse down"));
    const before = snapshotOf();
    const res = await createFor([NEW1]);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("HRMIS_UNAVAILABLE");
    expect(snapshotOf()).toBe(before);
  });

  it("is refused for managers and employees", async () => {
    expect((await createFor([NEW1], U.manager)).status).toBe(403);
    expect((await createFor([NEW1], U.employee)).status).toBe(403);
    expect(db.tables.appraisals).toHaveLength(1);
  });
});

describe("E2E-14 managerless exceptions", () => {
  it("are listed for HR, and HR assigns the supervisor with the usual checks", async () => {
    seed("DRAFT", { manager_employee_id: null });
    const exceptions = await loadWorkflowExceptions(client(), "c-1", null);
    expect(exceptions.map((e) => e.kind)).toEqual(["NO_SUPERVISOR"]);

    // nobody could approve as supervisor, so the plan cannot be submitted; readiness and the route say the same
    const readiness = await run(U.employee, () => getCompletion(req({}, "GET"), ctx()));
    expect(readiness.body.canSubmit).toBe(false);
    const refused = await run(U.employee, () => submitPlan(req(), ctx()));
    expect(refused.status).toBe(422);
    expect(refused.body.blockers).toEqual(readiness.body.blockers);
    expect(String((refused.body.blockers as string[]).join(" "))).toContain("no supervisor is assigned");
    expect(statusOf()).toBe("DRAFT");

    const assigned = await run(U.hr, () =>
      reassign(req({ newManagerEmployeeId: MGR, expectedManagerEmployeeId: null, reason: "New joiner: supervisor confirmed" }), ctx())
    );
    expect(assigned.status).toBe(200);
    expect(await loadWorkflowExceptions(client(), "c-1", null)).toEqual([]);
    await approvedPlan();
  });

  it("flags an inactive employee's open appraisal without cancelling it", async () => {
    seed("SELF_ASSESSMENT");
    db.tables.employees.find((e) => e.employee_id === EMP)!.is_active = false;
    const exceptions = await loadWorkflowExceptions(client(), "c-1", null);
    expect(exceptions.map((e) => e.kind)).toEqual(["INACTIVE_EMPLOYEE_OPEN_APPRAISAL"]);
    expect(statusOf()).toBe("SELF_ASSESSMENT");
  });

  it("cancellation stays switched off", async () => {
    seed("DRAFT");
    const res = await run(U.hr, () => cancelAppraisal(req({ reason: "Employee left the bank" }), ctx()));
    expect(res.status).toBe(410);
    expect(statusOf()).toBe("DRAFT");
  });
});

describe("E2E-15 signature cancellation, disputes and resubmission", () => {
  beforeEach(async () => {
    seed("IN_PROGRESS");
    await submittedSelfAssessment();
    await supervisorAssessed();
    await sentForSignature();
  });

  it("a dispute withdraws the agreement and returns the appraisal; the old agreement can never advance it", async () => {
    const disputed = await run(U.employee, () => dispute(req({ comment: "Objective 1 result is wrong" }), ctx()));
    expect(disputed.status).toBe(200);
    expect(mocks.cancelAgreement).toHaveBeenCalledWith("adobe-1", "Disputed by the employee");
    expect(statusOf()).toBe("MANAGER_REVIEW");

    await verify(U.manager, "it-1", 80);
    await sentForSignature();
    expect(db.tables.appraisal_agreements.map((a) => [a.adobe_agreement_id, a.status])).toEqual([
      ["adobe-1", "CANCELLED"],
      ["adobe-2", "OUT_FOR_SIGNATURE"],
    ]);

    // a late "signed" event for the withdrawn agreement is ignored
    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    const late = await syncAgreementWithProvider(client(), "adobe-1", { source: "webhook" });
    expect(late.outcome).toBe("conflict");
    expect(statusOf()).toBe("PENDING_SIGNOFF");
  });

  it("the supervisor cancels a request and can send a corrected one", async () => {
    const res = await run(U.manager, () => cancelSignoff(req({ reason: "Wrong rating" }), ctx()));
    expect(res.status).toBe(200);
    expect(statusOf()).toBe("MANAGER_REVIEW");
    await rate(U.manager, [{ factor_id: "f-core", manager_rating_code: "9" }]);
    await sentForSignature();
    expect(db.tables.appraisal_agreements).toHaveLength(2);
  });

  it("a declined agreement returns the appraisal to the supervisor for a fresh request", async () => {
    mocks.getAgreementState.mockResolvedValue(providerState("DECLINED"));
    const res = await run(U.manager, () => reconcile(req({}), ctx()));
    expect(res.status).toBe(200);
    expect(statusOf()).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_agreements[0].status).toBe("DECLINED");
    await sentForSignature();
  });

  it("only the employee can dispute", async () => {
    expect((await run(U.manager, () => dispute(req({ comment: "x" }), ctx()))).status).toBe(403);
    expect((await run(U.hr, () => dispute(req({ comment: "x" }), ctx()))).status).toBe(403);
    expect(statusOf()).toBe("PENDING_SIGNOFF");
  });
});

describe("E2E-16 HR finalisation", () => {
  beforeEach(async () => {
    seed("IN_PROGRESS");
    db.tables.appraisal_approvals.push(
      { id: "ap-e", appraisal_id: "a-1", role: "EMPLOYEE", workplan_fingerprint: "fp" },
      { id: "ap-m", appraisal_id: "a-1", role: "MANAGER", workplan_fingerprint: "fp" }
    );
    await submittedSelfAssessment();
    await supervisorAssessed();
    await sentForSignature();
  });

  it("HR cannot complete before every signature; completes once signed; the FINAL snapshot is kept", async () => {
    const early = await run(U.hr, () => complete(req({}), ctx()));
    expect(early.status).toBe(409);
    expect(statusOf()).toBe("PENDING_SIGNOFF");

    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    expect((await run(U.manager, () => reconcile(req({}), ctx()))).status).toBe(200);
    expect(statusOf()).toBe("HR_REVIEW");

    expect((await run(U.admin, () => complete(req({}), ctx()))).status).toBe(403);
    expect((await run(U.manager, () => complete(req({}), ctx()))).status).toBe(403);
    const done = await run(U.hr, () => complete(req({ note: "Filed" }), ctx()));
    expect(done.status).toBe(200);
    expect(statusOf()).toBe("COMPLETE");
    expect(transitions().slice(-2)).toEqual(["PENDING_SIGNOFF>HR_REVIEW", "HR_REVIEW>COMPLETE"]);
    // Hand-calculated: core 8.0 + productivity 7.0 + technical 7.0 + workplan 70 × 62% = 43.4 → 65.4, grade E
    const finals = db.tables.appraisal_score_snapshots.filter((r) => r.score_type === "FINAL");
    expect(finals).toHaveLength(1);
    expect(finals[0]).toMatchObject({ total_points: 65.4, overall_grade: "E" });
    expect(finals[0].superseded_at ?? null).toBeNull();
    expect(db.tables.appraisal_agreements[0].score_snapshot_id).toBe(finals[0].id);
  });

  it("refuses to complete when the signed agreement has no official score snapshot link", async () => {
    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    await run(U.manager, () => reconcile(req({}), ctx()));
    expect(statusOf()).toBe("HR_REVIEW");
    db.tables.appraisal_agreements[0].score_snapshot_id = null;
    const res = await run(U.hr, () => complete(req({}), ctx()));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SCORE_SNAPSHOT_MISMATCH");
    expect(statusOf()).toBe("HR_REVIEW");
  });

  it("refuses to complete when the agreement was sent with a different score snapshot", async () => {
    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    await run(U.manager, () => reconcile(req({}), ctx()));
    expect(statusOf()).toBe("HR_REVIEW");
    db.tables.appraisal_agreements[0].score_snapshot_id = "some-other-snapshot";
    const res = await run(U.hr, () => complete(req({}), ctx()));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SCORE_SNAPSHOT_MISMATCH");
    expect(statusOf()).toBe("HR_REVIEW");
  });

  it("refuses to complete when the stored agreement is not signed, even in HR Review", async () => {
    appraisal().status = "HR_REVIEW";
    const res = await run(U.hr, () => complete(req({}), ctx()));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SIGNATURES_INCOMPLETE");
    expect(statusOf()).toBe("HR_REVIEW");
  });

  it("HR cannot complete their own appraisal", async () => {
    appraisal().status = "HR_REVIEW";
    db.tables.appraisal_agreements[0].status = "SIGNED";
    expect((await run(U.hrSelf, () => complete(req({}), ctx()))).status).toBe(403);
  });

  it("refuses to complete when the workplan approvals are not on record", async () => {
    appraisal().status = "HR_REVIEW";
    db.tables.appraisal_agreements[0].status = "SIGNED";
    db.tables.appraisal_approvals = db.tables.appraisal_approvals.filter((a) => a.role !== "MANAGER");
    const res = await run(U.hr, () => complete(req({}), ctx()));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("APPROVALS_MISSING");
    expect(statusOf()).toBe("HR_REVIEW");
  });

  it("a workplan approved through the retired database function still counts as approved", async () => {
    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    expect((await run(U.manager, () => reconcile(req({}), ctx()))).status).toBe(200);
    expect(statusOf()).toBe("HR_REVIEW");
    db.tables.appraisal_approvals = [];
    db.tables.workplans[0].status = "approved";
    expect((await run(U.hr, () => complete(req({}), ctx()))).status).toBe(200);
    expect(statusOf()).toBe("COMPLETE");
  });
});

describe("E2E-16b HR correction in HR Review (Batch 6)", () => {
  const raise = (u: AnyUser, body: Record<string, unknown>) => run(u, () => corrections.POST(req(body), ctx()));
  const listCorrections = (u: AnyUser) => run(u, () => corrections.GET(req({}, "GET"), ctx()));
  const resolve = (u: AnyUser, correctionId: string, note: string) =>
    run(u, () => resolveCorrection(req({ note }), { params: Promise.resolve({ id: "a-1", correctionId }) }));
  const openCorrection = () => (db.tables.appraisal_corrections ?? []).find((c) => c.status === "OPEN");

  beforeEach(async () => {
    seed("IN_PROGRESS");
    db.tables.appraisal_corrections = [];
    db.tables.appraisal_approvals.push(
      { id: "ap-e", appraisal_id: "a-1", role: "EMPLOYEE", workplan_fingerprint: "fp" },
      { id: "ap-m", appraisal_id: "a-1", role: "MANAGER", workplan_fingerprint: "fp" }
    );
    await submittedSelfAssessment();
    await supervisorAssessed();
    await sentForSignature();
    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    expect((await run(U.manager, () => reconcile(req({}), ctx()))).status).toBe(200);
    expect(statusOf()).toBe("HR_REVIEW");
  });

  it("only HR (not on their own appraisal) records a correction; it needs a type and a reason", async () => {
    expect((await raise(U.manager, { issueType: "ADMINISTRATIVE", reason: "HR recommendation missing" })).status).toBe(403);
    expect((await raise(U.employee, { issueType: "ADMINISTRATIVE", reason: "HR recommendation missing" })).status).toBe(403);
    expect((await raise(U.hrSelf, { issueType: "ADMINISTRATIVE", reason: "HR recommendation missing" })).status).toBe(403);
    expect((await raise(U.hr, { issueType: "OTHER", reason: "HR recommendation missing" })).status).toBe(422);
    expect((await raise(U.hr, { issueType: "ADMINISTRATIVE", reason: "short" })).status).toBe(422);
    expect(db.tables.appraisal_corrections).toEqual([]);
  });

  it("an open correction blocks completion until HR resolves it with a note; everything is audited", async () => {
    const raised = await raise(U.hr, { issueType: "ADMINISTRATIVE", reason: "HR recommendation missing", blocker: "No recommendation" });
    expect(raised.status, JSON.stringify(raised.body)).toBe(200);
    expect(raised.body.returned).toBe(false);
    expect(statusOf()).toBe("HR_REVIEW");
    const c = openCorrection()!;
    expect(c).toMatchObject({ issue_type: "ADMINISTRATIVE", original_status: "HR_REVIEW", next_responsible_role: "HR", returned_to_status: null });
    expect(c.agreement_id).toBe(db.tables.appraisal_agreements[0].id);
    expect(c.score_snapshot_id).toBe(db.tables.appraisal_score_snapshots.find((s) => s.score_type === "FINAL")!.id);

    expect((await raise(U.hr, { issueType: "ASSESSMENT", reason: "A second correction" })).status).toBe(409);

    const blocked = await run(U.hr, () => complete(req({}), ctx()));
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("CORRECTION_OPEN");
    expect(statusOf()).toBe("HR_REVIEW");

    const listed = await listCorrections(U.hr);
    expect(listed.status).toBe(200);
    expect((listed.body.blockers as { code: string }[]).map((b) => b.code)).toEqual(["CORRECTION_OPEN"]);
    expect(listed.body.returnEnabled).toBe(false);

    expect((await resolve(U.manager, c.id as string, "Recommendation entered")).status).toBe(403);
    expect((await resolve(U.hr, c.id as string, "ok")).status).toBe(422);
    expect((await resolve(U.hr, c.id as string, "Recommendation entered by HR")).status).toBe(200);
    expect((await resolve(U.hr, c.id as string, "Recommendation entered by HR")).status).toBe(409);

    expect((await run(U.hr, () => complete(req({}), ctx()))).status).toBe(200);
    expect(statusOf()).toBe("COMPLETE");
    const audit = db.tables.appraisal_audit.map((a) => a.action_type);
    expect(audit).toEqual(expect.arrayContaining(["correction_opened", "correction_resolved"]));
  });

  it("returning to the supervisor is refused while the switch is off, and nothing is recorded", async () => {
    const res = await raise(U.hr, { issueType: "ASSESSMENT", reason: "Rating for objective 2 is wrong", returnToSupervisor: true });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("RETURN_DISABLED");
    expect(statusOf()).toBe("HR_REVIEW");
    expect(db.tables.appraisal_corrections).toEqual([]);
  });

  it("with the switch on, an assessment correction returns to the supervisor, supersedes the FINAL record and needs a new signature", async () => {
    vi.stubEnv("HR_RETURN_FOR_CORRECTION_ENABLED", "true");
    const adminReturn = await raise(U.hr, { issueType: "ADMINISTRATIVE", reason: "Cannot be returned to supervisor", returnToSupervisor: true });
    expect(adminReturn.status).toBe(400);

    db.tables.appraisal_agreements[0].created_at = "2026-11-01T09:00:00.000Z";
    const firstAgreement = { ...db.tables.appraisal_agreements[0] };
    const firstFinal = db.tables.appraisal_score_snapshots.find((s) => s.score_type === "FINAL")!;
    const res = await raise(U.hr, { issueType: "ASSESSMENT", reason: "Rating for objective 2 is wrong", returnToSupervisor: true });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.returned).toBe(true);
    expect(statusOf()).toBe("MANAGER_REVIEW");
    const c = openCorrection()!;
    expect(c).toMatchObject({ returned_to_status: "MANAGER_REVIEW", next_responsible_role: "SUPERVISOR", next_responsible_employee_id: MGR });

    // The signed agreement and its PDF are kept; the FINAL record it was signed against is superseded.
    expect(db.tables.appraisal_agreements[0]).toEqual(firstAgreement);
    expect(firstFinal.superseded_at ?? null).not.toBeNull();

    // The supervisor sees the correction, but HR cannot resolve it before the appraisal is signed again.
    const seen = await listCorrections(U.manager);
    expect(seen.status).toBe(200);
    expect((seen.body.corrections as unknown[]).length).toBe(1);
    expect(seen.body.blockers).toEqual([]);
    expect((await listCorrections(U.employee)).status).toBe(403);
    expect((await resolve(U.hr, c.id as string, "Corrected by the supervisor")).status).toBe(409);
    expect(openCorrection()).toBeDefined();

    // The completed agreement is still the latest one, but it cannot move the returned appraisal on.
    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    await run(U.manager, () => reconcile(req({}), ctx()));
    expect(statusOf()).toBe("MANAGER_REVIEW");
    await syncAgreementWithProvider(client(), String(firstAgreement.adobe_agreement_id), { source: "webhook" });
    expect(statusOf()).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_agreements[0]).toEqual(firstAgreement);

    expect((await verify(U.manager, "it-2", 45)).status).toBe(200);
    await sentForSignature();
    expect(db.tables.appraisal_agreements).toHaveLength(2);
    db.tables.appraisal_agreements[1].created_at ??= "2026-11-20T09:00:00.000Z"; // the database default
    expect((await run(U.manager, () => reconcile(req({}), ctx()))).status).toBe(200);
    expect(statusOf()).toBe("HR_REVIEW");

    expect((await run(U.hr, () => complete(req({}), ctx()))).body.code).toBe("CORRECTION_OPEN");
    expect((await resolve(U.hr, c.id as string, "Corrected by the supervisor and signed again")).status).toBe(200);
    const completed = await run(U.hr, () => complete(req({}), ctx()));
    expect(completed.status, JSON.stringify(completed.body)).toBe(200);
    expect(statusOf()).toBe("COMPLETE");
    expect(db.tables.appraisal_agreements[0]).toEqual(firstAgreement);
    const current = db.tables.appraisal_score_snapshots.filter((s) => s.score_type === "FINAL" && s.superseded_at == null);
    expect(current).toHaveLength(1);
    expect(db.tables.appraisal_agreements[1].score_snapshot_id).toBe(current[0].id);
  });

  it("a correction cannot be raised outside HR Review", async () => {
    appraisal().status = "PENDING_SIGNOFF";
    expect((await raise(U.hr, { issueType: "ADMINISTRATIVE", reason: "HR recommendation missing" })).status).toBe(409);
    expect(db.tables.appraisal_corrections).toEqual([]);
  });
});

describe("E2E-17 edits on completed appraisals", () => {
  beforeEach(() => {
    seed("COMPLETE", { management_track: false });
    row("it-1").actual_result = 80;
    row("it-1").mgr_result = 70;
    db.tables.appraisal_agreements.push({ id: "ag-1", appraisal_id: "a-1", adobe_agreement_id: "adobe-1", status: "SIGNED", created_at: "2026-11-01" });
    db.tables.appraisal_score_snapshots.push({ id: "s-1", appraisal_id: "a-1", score_type: "FINAL", total_points: 72 });
  });

  it("nothing changes: every actor and every write path is refused", async () => {
    const before = snapshotOf();
    const attempts: [string, () => Promise<{ status: number }>][] = [
      ["employee results", () => saveResults(U.employee, [{ id: "it-1", actual_result: 100 }])],
      ["supervisor result", () => verify(U.manager, "it-1", 100)],
      ["employee rating", () => rate(U.employee, [{ factor_id: "f-core", self_rating_code: "10" }])],
      ["supervisor rating", () => rate(U.manager, [{ factor_id: "f-core", manager_rating_code: "10" }])],
      ["technical", () => run(U.manager, () => technical.POST(req({ name: "X", required_level: "2" }), ctx()))],
      ["HR recommendations", () => run(U.hr, () => hrRecommendations.POST(req({ recommendations: [] }), ctx()))],
      ["reassign", () => run(U.hr, () => reassign(req({ newManagerEmployeeId: MGR2, expectedManagerEmployeeId: MGR, reason: "After completion" }), ctx()))],
      ["reopen planning", () => run(U.hr, () => reopenPlanning(req({ reason: "Reopen a completed appraisal" }), ctx()))],
      ["complete again", () => run(U.hr, () => complete(req({}), ctx()))],
      ["sign-off", () => run(U.manager, () => submitSignoff(req({}), ctx()))],
      ["dispute", () => run(U.employee, () => dispute(req({ comment: "late" }), ctx()))],
      ["recall", () => run(U.employee, () => recall(req(), ctx()))],
    ];
    for (const [label, attempt] of attempts) {
      const res = await attempt();
      expect([403, 409, 410], label).toContain(res.status);
    }
    expect(snapshotOf()).toBe(before);
  });

  it("everyone with access can still read it", async () => {
    expect((await run(U.employee, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(200);
    expect((await run(U.manager, () => getSummary(req({}, "GET"), ctx()))).status).toBe(200);
    expect((await run(U.hr, () => factorRatings.GET(req({}, "GET"), ctx()))).status).toBe(200);
  });

  it("reading a completed appraisal does not create a missing workplan", async () => {
    db.tables.workplans = [];
    db.tables.workplan_items = [];
    const res = await run(U.employee, () => workplan.GET(req({}, "GET"), ctx()));
    expect(res.status).toBe(200);
    expect(db.tables.workplans).toEqual([]);
    expect(db.tables.workplan_items).toEqual([]);
  });
});

describe("E2E-18 cross-employee and cross-division access", () => {
  beforeEach(() => {
    seed("SELF_ASSESSMENT");
    mocks.hodOf.mockResolvedValue(null);
  });

  it("another employee, a GM of another division and an admin without HR see nothing", async () => {
    for (const u of [U.other, U.gmOtherDivision, U.admin]) {
      expect((await run(u, () => workplan.GET(req({}, "GET"), ctx()))).status, String(u.roles)).toBe(403);
      expect((await run(u, () => getCompletion(req({}, "GET"), ctx()))).status).toBe(403);
      expect((await saveResults(u, [{ id: "it-1", actual_result: 1 }])).status).toBe(403);
    }
    expect(row("it-1").actual_result).toBeNull();
  });

  it("a GM of the same division reads but cannot write", async () => {
    expect((await run(U.gm, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(200);
    expect((await saveResults(U.gm, [{ id: "it-1", actual_result: 1 }])).status).toBe(403);
  });

  it("a missing division never matches", async () => {
    appraisal().division_id = null;
    const gmNoDivision = { ...U.gm, division_id: null };
    expect((await run(gmNoDivision, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(403);
    expect((await run(U.gm, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(403);
  });

  it("an objective id from another appraisal is refused", async () => {
    db.tables.workplans.push({ id: "wp-9", appraisal_id: "a-9" });
    db.tables.workplan_items.push(item("it-9", 100, { workplan_id: "wp-9" }));
    const res = await saveResults(U.employee, [{ id: "it-9", actual_result: 5 }]);
    expect(res.status).toBe(409);
    expect(row("it-9").actual_result).toBeNull();
  });

  it("an unknown appraisal is a 404 and an anonymous caller a 401", async () => {
    expect((await run(U.hr, () => workplan.GET(req({}, "GET"), ctx("nope")))).status).toBe(404);
    expect((await run(null, () => workplan.GET(req({}, "GET"), ctx()))).status).toBe(401);
  });

  it("frontend and API agree for every actor on the key actions", async () => {
    const actors = [U.employee, U.manager, U.hr, U.admin, U.gm, U.other, U.hod];
    const actions: [AppraisalAction, string, (u: AnyUser) => Promise<{ status: number; body: Record<string, unknown> }>][] = [
      ["edit_manager_inputs", "MANAGER_REVIEW", (u) => verify(u, "it-1", 50)],
      ["edit_employee_inputs", "SELF_ASSESSMENT", (u) => rate(u, [{ factor_id: "f-core", self_rating_code: "5" }])],
      ["finalize", "HR_REVIEW", (u) => run(u, () => complete(req({}), ctx()))],
      ["reassign_supervisor", "IN_PROGRESS", (u) => run(u, () => reassign(req({ newManagerEmployeeId: MGR2, expectedManagerEmployeeId: MGR, reason: "Parity check reason" }), ctx()))],
      ["reopen_planning", "IN_PROGRESS", (u) => run(u, () => reopenPlanning(req({ reason: "Parity check reason" }), ctx()))],
    ];
    for (const [action, status, call] of actions) {
      for (const u of actors) {
        seed(status, { management_track: false });
        mocks.hodOf.mockResolvedValue(HOD);
        const relation = await resolveAppraisalRelation(client(), u, appraisal() as never);
        const shown = appraisalPermissions(relation, status)[action];
        const res = await call(u);
        const refused = res.status === 401 || res.status === 403 || (res.status === 409 && res.body.code === "INVALID_STAGE");
        expect(!refused, `${action} ${String(u.roles)} ${u.employee_id}: API ${res.status}, page ${shown}`).toBe(shown);
      }
    }
  });
});

describe("E2E-19 concurrent actions", () => {
  it("simultaneous approvals by both parties move the appraisal on exactly once", async () => {
    await run(U.employee, () => submitPlan(req(), ctx()));
    mocks.getCurrentUser.mockResolvedValueOnce(U.employee).mockResolvedValueOnce(U.manager);
    const [a, b] = await Promise.all([approve(req({ role: "EMPLOYEE" }), ctx()), approve(req({ role: "MANAGER" }), ctx())]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(statusOf()).toBe("IN_PROGRESS");
    expect(db.tables.appraisal_approvals).toHaveLength(2);
    expect(transitions().filter((t) => t === "PENDING_APPROVAL>IN_PROGRESS")).toHaveLength(1);
  });

  it("the same approval sent twice at once is recorded once", async () => {
    await run(U.employee, () => submitPlan(req(), ctx()));
    as(U.employee);
    const [a, b] = await Promise.all([approve(req({ role: "EMPLOYEE" }), ctx()), approve(req({ role: "EMPLOYEE" }), ctx())]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(db.tables.appraisal_approvals).toHaveLength(1);
    expect(statusOf()).toBe("PENDING_APPROVAL");
  });

  it("a double submission of the self-assessment is accepted once", async () => {
    seed("IN_PROGRESS");
    await run(U.employee, () => startSelfAssessment(req(), ctx()));
    await saveResults(U.employee, [{ id: "it-1", actual_result: 80 }, { id: "it-2", actual_result: 50 }]);
    await employeeRatings();
    as(U.employee);
    const [a, b] = await Promise.all([submitSelfAssessment(req(), ctx()), submitSelfAssessment(req(), ctx())]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(transitions().filter((t) => t === "SELF_ASSESSMENT>MANAGER_REVIEW")).toHaveLength(1);
  });

  it("two HR users reassigning from the same page: one wins, the other is told to refresh", async () => {
    seed("IN_PROGRESS");
    as(U.hr);
    const [a, b] = await Promise.all([
      reassign(req({ newManagerEmployeeId: MGR2, expectedManagerEmployeeId: MGR, reason: "First HR user reason" }), ctx()),
      reassign(req({ newManagerEmployeeId: SENIOR, expectedManagerEmployeeId: MGR, reason: "Second HR user reason" }), ctx()),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(db.tables.appraisal_audit.filter((x) => x.action_type === "supervisor_reassigned")).toHaveLength(1);
  });

  it("a transition from a stale page is refused with a clear message and no audit entry", async () => {
    seed("MANAGER_REVIEW");
    const res = await run(U.employee, () => startSelfAssessment(req(), ctx()));
    expect(res.status).toBe(409);
    expect(String(res.body.error)).toMatch(/Supervisor Review|Manager Review/);
    expect(db.tables.appraisal_timeline).toEqual([]);
  });
});

describe("E2E-20 database and integration failure recovery", () => {
  it("without the workflow function (migration 0082 not applied) no status changes and the user is told", async () => {
    seed("IN_PROGRESS");
    delete (db.rpcHandlers as Record<string, unknown>).transition_appraisal_status;
    const res = await run(U.employee, () => startSelfAssessment(req(), ctx()));
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("WORKFLOW_UNAVAILABLE");
    expect(statusOf()).toBe("IN_PROGRESS");
  });

  it("Adobe failing to create the agreement leaves the appraisal with the supervisor and nothing open", async () => {
    seed("IN_PROGRESS");
    await submittedSelfAssessment();
    await supervisorAssessed();
    mocks.createAgreement.mockReset();
    mocks.createAgreement.mockRejectedValue(new Error("Adobe down"));
    const res = await run(U.manager, () => submitSignoff(req({}), ctx()));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(statusOf()).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_agreements.filter((a) => a.status === "OUT_FOR_SIGNATURE")).toEqual([]);
  });

  it("HRMIS failing to name a head of department stops routing before anything is sent", async () => {
    seed("IN_PROGRESS");
    await submittedSelfAssessment();
    await supervisorAssessed();
    mocks.hodOf.mockResolvedValue(null);
    const res = await run(U.manager, () => submitSignoff(req({}), ctx()));
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("HOD_UNAVAILABLE");
    expect(mocks.uploadTransientDocument).not.toHaveBeenCalled();
    expect(statusOf()).toBe("MANAGER_REVIEW");
  });

  it("a failing notification never reverses a transition", async () => {
    seed("IN_PROGRESS");
    mocks.notify.mockRejectedValue(new Error("notifications table unavailable"));
    mocks.email.mockRejectedValue(new Error("SMTP down"));
    const res = await run(U.employee, () => startSelfAssessment(req(), ctx()));
    expect(res.status).toBe(200);
    expect(statusOf()).toBe("SELF_ASSESSMENT");
  });

  it("Adobe being unreachable while cancelling changes nothing locally", async () => {
    seed("IN_PROGRESS");
    await submittedSelfAssessment();
    await supervisorAssessed();
    await sentForSignature();
    mocks.cancelAgreement.mockRejectedValue(new Error("Adobe down"));
    mocks.getAgreementState.mockRejectedValue(new Error("Adobe down"));
    const res = await run(U.manager, () => cancelSignoff(req({ reason: "x" }), ctx()));
    expect(res.status).toBe(502);
    expect(statusOf()).toBe("PENDING_SIGNOFF");
    expect(db.tables.appraisal_agreements[0].status).toBe("OUT_FOR_SIGNATURE");
  });
});
