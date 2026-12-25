/**
 * Batch 5 scoring matrix, record and lifecycle cases (M04, M18-M28). The real route handlers run against one
 * in-memory database; the PDF figures come from the real PDF data loader. Adobe Sign, HRMIS, e-mail and
 * notifications are mocked and every person is synthetic.
 *
 * Shared scenario, hand-calculated (non-management weights core 10, productivity 10, technical 10, workplan 70):
 *   Objectives: it-1 weight 60, it-2 weight 40 (PERCENT, target 100).
 *   Employee:   it-1 80%, it-2 70%; core 7, productivity 6, technical 7.
 *   Supervisor: accepts it-1 (80%), overrides it-2 with 75%; core 9, productivity 8, technical 8.
 *   Official:   workplan (60×80 + 40×75)/100 = 78% → 70 × 0.78 = 54.6; competencies 9.0 + 8.0 + 8.0 = 25.0;
 *               total 79.6 → D.
 *   Employee:   workplan (60×80 + 40×70)/100 = 76% → 53.2; 7.0 + 6.0 + 7.0 = 20.0; total 73.2 → D.
 *   Management track (adds leadership 10, workplan 60; supervisor leadership 6, employee 8):
 *   Official:   9.0 + 8.0 + 8.0 + 6.0 + 60 × 0.78 = 46.8 → 77.8 → D. Employee: 28.0 + 60 × 0.76 = 45.6 → 73.6 → D.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { FakeSupabase } from "../helpers/fake-supabase";
import { matrixRecorder } from "./matrix-report";
import type { ProviderAgreementState } from "@/lib/adobe-sign";
import type { AppraisalPDFData } from "@/lib/pdf/fetch-appraisal-pdf-data";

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
  hrmis: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser, isPlaceholderUser: () => false }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/appraisal-pdf", () => ({ generateAppraisalPDFWithScore: mocks.generateAppraisalPDFWithScore }));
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
// HRMIS must never decide the track of a started appraisal: any lookup fails the test.
vi.mock("@/lib/dynamics-org-service", async (orig) => ({
  ...(await orig<object>()),
  getEmployeeBySystemUserId: mocks.hrmis,
  getDirectReports: mocks.hrmis,
}));
vi.mock("@/lib/reporting-structure", () => ({
  getReportingStructureFromDynamics: async () => ({ directReports: [], currentUserProfile: null }),
  getReportingStructure: async () => ({ directReports: [], currentUserProfile: null }),
}));
vi.mock("@/lib/appraisal-oversight", async (orig) => ({ ...(await orig<object>()), hasOversightReadAccess: async () => false }));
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

import { fetchAppraisalPDFData } from "@/lib/pdf/fetch-appraisal-pdf-data";
import * as workplan from "@/app/api/appraisals/[id]/workplan/route";
import * as factorRatings from "@/app/api/appraisals/[id]/factor-ratings/route";
import * as technical from "@/app/api/appraisals/[id]/technical-competencies/route";
import { POST as startSelfAssessment } from "@/app/api/appraisals/[id]/start-self-assessment/route";
import { POST as submitSelfAssessment } from "@/app/api/appraisals/[id]/submit-self-assessment/route";
import { PATCH as managerResult } from "@/app/api/workplan-items/[id]/manager/route";
import { POST as submitSignoff } from "@/app/api/appraisals/[id]/signoff/submit/route";
import { POST as cancelSignoff } from "@/app/api/appraisals/[id]/signoff/cancel/route";
import { GET as signoffStatus } from "@/app/api/appraisals/[id]/signoff/status/route";
import { POST as dispute } from "@/app/api/appraisals/[id]/dispute/route";
import { POST as reconcile } from "@/app/api/appraisals/[id]/check-adobe-status/route";
import { POST as complete } from "@/app/api/appraisals/[id]/complete/route";
import { GET as getSummary } from "@/app/api/appraisals/[id]/summary/route";
import { syncAgreementWithProvider } from "@/lib/signoff-agreements";
import { loadOfficialScores, loadScoreStandings } from "@/lib/official-scores";
import { persistScoreSnapshot } from "@/lib/appraisal-score-snapshot";
import { buildSummaryInput } from "@/lib/appraisal-summary-input";
import { calcSummary } from "@/lib/summary-calc";
import type { UserRole } from "@/types";

const report = matrixRecorder("lifecycle");
afterAll(() => report.flush());

/* Synthetic people */
const id = (n: number) => `e0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EMP = id(1);
const MGR = id(2);
const HOD = id(5);
const user = (n: number, roles: UserRole[]) => ({
  id: `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  email: `user${n}@example.test`,
  name: `User ${n}`,
  roles,
  employee_id: id(n),
  division_id: "div-1",
});
const U = { employee: user(1, ["employee"]), manager: user(2, ["manager"]), hr: user(6, ["hr"]) };

/* World */
let db: FakeSupabase;
let pdfData: AppraisalPDFData | null;
let pdfBuffer: Buffer | null;

const item = (itemId: string, weight: number) => ({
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
});

function seed(status = "IN_PROGRESS", managementTrack = false) {
  const employee = (eid: string, name: string) => ({
    employee_id: eid,
    full_name: name,
    email: `${name.toLowerCase().replace(/ /g, ".")}@example.test`,
    is_active: true,
    division_id: "div-1",
  });
  const rating = (rid: string, factorId: string) => ({
    id: rid,
    appraisal_id: "a-1",
    factor_id: factorId,
    weight: 100,
    self_rating_code: null,
    manager_rating_code: null,
    self_comments: null,
    manager_comments: null,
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
          is_management: managementTrack,
          management_track: managementTrack,
          management_track_frozen_at: "2026-02-01T00:00:00.000Z",
          review_type: "annual",
          is_active: true,
          manager_comments: null,
        },
      ],
      appraisal_cycles: [
        { id: "c-1", name: "FY 2026", fiscal_year: "2026", start_date: "2026-01-01", end_date: "2026-12-31", status: "open", midyear_review_enabled: false, midyear_scoring_enabled: false },
      ],
      employees: [employee(EMP, "Erin Employee"), employee(MGR, "Morgan Manager"), employee(HOD, "Hana Head"), employee(id(6), "Harper HR")],
      workplans: [{ id: "wp-1", appraisal_id: "a-1", status: "approved" }],
      workplan_items: [item("it-1", 60), item("it-2", 40)],
      evaluation_categories: [
        { id: "cat-core", category_type: "core", active: true, name: "Core", display_order: 1 },
        { id: "cat-prod", category_type: "productivity", active: true, name: "Productivity", display_order: 2 },
        { id: "cat-lead", category_type: "leadership", active: true, name: "Leadership", display_order: 3 },
      ],
      evaluation_factors: [
        { id: "f-core", category_id: "cat-core", name: "Integrity", weight: 100, display_order: 1, active: true },
        { id: "f-prod", category_id: "cat-prod", name: "Output", weight: 100, display_order: 1, active: true },
        { id: "f-lead", category_id: "cat-lead", name: "Direction", weight: 100, display_order: 1, active: true },
      ],
      appraisal_factor_ratings: [rating("r-core", "f-core"), rating("r-prod", "f-prod"), ...(managementTrack ? [rating("r-lead", "f-lead")] : [])],
      rating_scale: Array.from({ length: 10 }, (_, i) => ({ id: `rs-${i + 1}`, code: String(i + 1), factor: (i + 1) / 10, label: `L${i + 1}` })),
      appraisal_technical_competencies: [
        { id: "tc-1", appraisal_id: "a-1", name: "Spreadsheets", required_level: "2", weight: 100, display_order: 0, self_rating: null, self_comments: null, manager_rating: null, manager_comments: null },
      ],
      appraisal_approvals: [
        { id: "ap-e", appraisal_id: "a-1", role: "EMPLOYEE", workplan_fingerprint: "fp" },
        { id: "ap-m", appraisal_id: "a-1", role: "MANAGER", workplan_fingerprint: "fp" },
      ],
      appraisal_delegations: [],
      appraisal_agreements: [],
      appraisal_signoffs: [],
      appraisal_timeline: [],
      appraisal_audit: [],
      appraisal_score_snapshots: [],
      appraisal_section_scores: [],
      appraisal_hr_recommendations: [],
      app_users: [],
      check_ins: [],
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

/* Calls */
type AnyUser = Record<string, unknown>;
const req = (body: unknown = {}, method = "POST") =>
  new Request("http://localhost/x", {
    method,
    ...(method === "GET" ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }) as unknown as NextRequest;
const ctx = (appraisalId = "a-1") => ({ params: Promise.resolve({ id: appraisalId }) });
const client = () => db as unknown as SupabaseClient;
const appraisal = () => db.tables.appraisals.find((a) => a.id === "a-1")!;
const row = (itemId: string) => db.tables.workplan_items.find((r) => r.id === itemId)!;
const statusOf = () => appraisal().status;
const finals = () => db.tables.appraisal_score_snapshots.filter((s) => s.appraisal_id === "a-1" && s.score_type === "FINAL");
const currentFinals = () => finals().filter((s) => s.superseded_at == null);
const finalSummary = () => finals().map((s) => [s.revision, s.total_points, s.overall_grade, s.superseded_at == null ? "current" : s.superseded_reason]);

async function run(u: AnyUser, fn: () => Promise<Response>) {
  mocks.getCurrentUser.mockResolvedValue(u);
  const res = await fn();
  const body = await res.clone().json().catch(() => ({}));
  return { status: res.status, body: body as Record<string, unknown> };
}
const ok = async (u: AnyUser, fn: () => Promise<Response>) => {
  const res = await run(u, fn);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const rate = (u: AnyUser, ratings: Record<string, unknown>[]) => ok(u, () => factorRatings.POST(req({ ratings }), ctx()));
const rateTechnical = (u: AnyUser, values: Record<string, unknown>) =>
  ok(u, () => technical.PUT(req({ competencies: [{ id: "tc-1", ...values }] }, "PUT"), ctx()));
const supervisorResult = (itemId: string, body: Record<string, unknown>) =>
  run(U.manager, () => managerResult(req(body, "PATCH"), { params: Promise.resolve({ id: itemId }) }));
const summary = async (u: AnyUser = U.manager) => ok(u, () => getSummary(req({}, "GET"), ctx()));
const status = async (u: AnyUser = U.manager) => ok(u, () => signoffStatus(req({}, "GET"), ctx()));
/** Sends for signature; agreement rows get created_at in insertion order, as the column default does. */
async function send() {
  const body = await ok(U.manager, () => submitSignoff(req({}), ctx()));
  db.tables.appraisal_agreements.forEach((a, i) => {
    a.created_at ??= `2026-10-${String(10 + i)}T00:00:00.000Z`;
  });
  return body;
}

const providerState = (lifecycle: ProviderAgreementState["lifecycle"], emails: string[] = []): ProviderAgreementState => ({
  lifecycle,
  rawStatus: lifecycle,
  participants: emails.map((email, i) => ({ order: i + 1, email, completedAt: `2026-11-0${i + 1}T10:00:00.000Z`, completed: true })),
  decline: null,
});
const ERIN = "erin.employee@example.test";
const MORGAN = "morgan.manager@example.test";
const HANA = "hana.head@example.test";
const ALL_SIGNED = providerState("SIGNED", [ERIN, MORGAN, HANA]);

/** IN_PROGRESS → MANAGER_REVIEW with the employee's results (shared scenario). */
async function selfAssessed() {
  const management = appraisal().management_track === true;
  await ok(U.employee, () => startSelfAssessment(req(), ctx()));
  await ok(U.employee, () => workplan.POST(req({ workplanId: "wp-1", items: [{ id: "it-1", actual_result: 80 }, { id: "it-2", actual_result: 70 }], idsToDelete: [] }), ctx()));
  await rate(U.employee, [
    { factor_id: "f-core", self_rating_code: "7" },
    { factor_id: "f-prod", self_rating_code: "6" },
    ...(management ? [{ factor_id: "f-lead", self_rating_code: "8" }] : []),
  ]);
  await rateTechnical(U.employee, { self_rating: "7" });
  await ok(U.employee, () => submitSelfAssessment(req(), ctx()));
  expect(statusOf()).toBe("MANAGER_REVIEW");
}

/** The supervisor accepts it-1, overrides it-2 with 75% and rates every competency (shared scenario). */
async function supervisorAssessed() {
  const management = appraisal().management_track === true;
  expect((await supervisorResult("it-1", { accept: true })).body).toMatchObject({ mgr_result: 80, mgr_assessment: "ACCEPTED" });
  expect((await supervisorResult("it-2", { mgr_actual_raw: 75 })).body).toMatchObject({ mgr_result: 75, mgr_assessment: "OVERRIDDEN" });
  await rate(U.manager, [
    { factor_id: "f-core", manager_rating_code: "9" },
    { factor_id: "f-prod", manager_rating_code: "8" },
    ...(management ? [{ factor_id: "f-lead", manager_rating_code: "6" }] : []),
  ]);
  await rateTechnical(U.manager, { manager_rating: "8" });
}

async function signedAndCompleted() {
  mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
  await ok(U.manager, () => reconcile(req({}), ctx()));
  expect(statusOf()).toBe("HR_REVIEW");
  await ok(U.hr, () => complete(req({ note: "Filed" }), ctx()));
  expect(statusOf()).toBe("COMPLETE");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  mocks.notify.mockResolvedValue(undefined);
  mocks.email.mockResolvedValue(undefined);
  mocks.hodOf.mockResolvedValue(HOD);
  mocks.hrmis.mockRejectedValue(new Error("HRMIS must not be consulted"));
  pdfData = null;
  pdfBuffer = null;
  mocks.generateAppraisalPDFWithScore.mockImplementation(async (appraisalId: string) => {
    pdfData = await fetchAppraisalPDFData(appraisalId, client());
    pdfBuffer = Buffer.from(`%PDF overall=${pdfData.scores.overall} ref=${pdfData.scores.reference}`);
    return { pdf: pdfBuffer, scoreSource: pdfData.scoreSource };
  });
  mocks.uploadTransientDocument.mockResolvedValue("transient-1");
  mocks.createAgreement.mockResolvedValueOnce("adobe-1").mockResolvedValueOnce("adobe-2").mockResolvedValue("adobe-n");
  mocks.cancelAgreement.mockResolvedValue(undefined);
  mocks.downloadSignedPDF.mockResolvedValue(Buffer.from("%PDF signed"));
  seed();
});

describe("scoring matrix: records and lifecycle", () => {
  it("M04 explicit acceptance keeps the employee's figure; an override keeps it too; zero and clearing behave", async () => {
    await selfAssessed();
    await supervisorAssessed();
    const items = ["it-1", "it-2"].map((i) => {
      const r = row(i);
      return [i, r.employee_actual_result ?? r.actual_result, r.mgr_result, r.mgr_assessment];
    });
    const provisional = await summary();
    const employeeView = provisional.employeeView as Record<string, unknown>;

    const zero = (await supervisorResult("it-2", { mgr_actual_raw: 0 })).body;
    // Workplan (60×80 + 40×0)/100 = 48% → 33.6; 25.0 + 33.6 = 58.6 → E.
    const withZero = (await summary()).totalPoints;
    const cleared = (await supervisorResult("it-2", { mgr_actual_raw: null })).body;
    const withCleared = await summary();
    const negative = await supervisorResult("it-2", { mgr_actual_raw: -1 });

    const expected = {
      items: [
        ["it-1", 80, 80, "ACCEPTED"],
        ["it-2", 70, 75, "OVERRIDDEN"],
      ],
      provisional: { standing: "PROVISIONAL", total: 79.6, grade: "D" },
      employeeView: { total: 73.2, grade: "D" },
      zero: { mgr_result: 0, mgr_assessment: "OVERRIDDEN", total: 58.6 },
      cleared: { mgr_result: null, mgr_assessment: null, total: null, complete: false },
      negative: [422, "Actual results cannot be negative."],
    };
    const actual = {
      items,
      provisional: { standing: provisional.standing, total: provisional.totalPoints, grade: provisional.overallGrade },
      employeeView: { total: employeeView.totalPoints, grade: employeeView.overallGrade },
      zero: { mgr_result: zero.mgr_result, mgr_assessment: zero.mgr_assessment, total: withZero },
      cleared: { mgr_result: cleared.mgr_result, mgr_assessment: cleared.mgr_assessment, total: withCleared.totalPoints, complete: withCleared.complete },
      negative: [negative.status, negative.body.error],
    };
    report.record({ id: "M04", title: "Explicit acceptance", inputs: "shared scenario; then it-2 = 0, then cleared, then -1", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M18 a failed FINAL snapshot blocks sign-off: nothing is sent and the appraisal stays with the supervisor", async () => {
    await selfAssessed();
    await supervisorAssessed();
    const realFrom = db.from.bind(db);
    const failing = vi.spyOn(db, "from").mockImplementation((table: string) => {
      const query = realFrom(table);
      if (table !== "appraisal_score_snapshots") return query;
      return Object.assign(query, {
        insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { message: "simulated write failure" } }) }) }),
      });
    });
    const refused = await run(U.manager, () => submitSignoff(req({}), ctx()));
    const afterFailure = {
      response: [refused.status, refused.body.code],
      status: statusOf(),
      adobeCalls: mocks.uploadTransientDocument.mock.calls.length + mocks.createAgreement.mock.calls.length,
      agreements: db.tables.appraisal_agreements.length,
      finals: finals().length,
      audited: db.tables.appraisal_audit.some((a) => a.action_type === "score_snapshot_not_stored"),
    };
    failing.mockRestore();
    await send();
    const expected = {
      afterFailure: { response: [500, "SNAPSHOT_FAILED"], status: "MANAGER_REVIEW", adobeCalls: 0, agreements: 0, finals: 0, audited: true },
      afterRetry: { status: "PENDING_SIGNOFF", finals: [[1, 79.6, "D", "current"]] },
    };
    const actual = { afterFailure, afterRetry: { status: statusOf(), finals: finalSummary() } };
    report.record({ id: "M18", title: "Final snapshot failure", inputs: "shared scenario; snapshot insert fails once", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M19 cancellation supersedes the sent score; the corrected request is revision 2; revision 1 is kept unchanged", async () => {
    await selfAssessed();
    await supervisorAssessed();
    await send();
    const awaiting = (await loadScoreStandings(client(), ["a-1"])).get("a-1");
    const officialWhileAwaiting = (await loadOfficialScores(client(), ["a-1"])).has("a-1");
    const rev1 = JSON.stringify(finals()[0]);

    await ok(U.manager, () => cancelSignoff(req({ reason: "Wrong rating" }), ctx()));
    const afterCancel = {
      status: statusOf(),
      finals: finalSummary(),
      standing: (await loadScoreStandings(client(), ["a-1"])).get("a-1")?.standing,
      summary: (await summary()).standing,
    };
    // Core corrected to 10: 10.0 + 8.0 + 8.0 + 54.6 = 80.6 → C.
    await rate(U.manager, [{ factor_id: "f-core", manager_rating_code: "10" }]);
    await send();
    const [first, second] = finals();
    const expected = {
      awaiting: { standing: "AWAITING_FINALISATION", total: 79.6, revision: 1 },
      officialWhileAwaiting: false,
      afterCancel: { status: "MANAGER_REVIEW", finals: [[1, 79.6, "D", "SIGNOFF_WITHDRAWN"]], standing: "IN_PROGRESS", summary: "PROVISIONAL" },
      afterResend: { finals: [[1, 79.6, "D", "SIGNOFF_WITHDRAWN"], [2, 80.6, "C", "current"]], agreements: [["adobe-1", "CANCELLED", first.id], ["adobe-2", "OUT_FOR_SIGNATURE", second.id]] },
      rev1Unchanged: true,
    };
    const actual = {
      awaiting: { standing: awaiting?.standing, total: awaiting?.total, revision: awaiting?.revision },
      officialWhileAwaiting,
      afterCancel,
      afterResend: {
        finals: finalSummary(),
        agreements: db.tables.appraisal_agreements.map((a) => [a.adobe_agreement_id, a.status, a.score_snapshot_id]),
      },
      rev1Unchanged: JSON.stringify({ ...first, superseded_at: undefined, superseded_by: undefined, superseded_reason: undefined }) ===
        JSON.stringify({ ...JSON.parse(rev1), superseded_at: undefined, superseded_by: undefined, superseded_reason: undefined }),
    };
    report.record({ id: "M19", title: "Cancellation and supersession", inputs: "shared scenario; cancel; core → 10; resend", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M20 dispute, revision and re-sign: the official score is the re-signed revision", async () => {
    await selfAssessed();
    await supervisorAssessed();
    await send();
    await ok(U.employee, () => dispute(req({ comment: "Objective 2 was fully delivered" }), ctx()));
    const afterDispute = { status: statusOf(), finals: finalSummary() };
    // it-2 revised to 100%: workplan (60×80 + 40×100)/100 = 88% → 61.6; 25.0 + 61.6 = 86.6 → C.
    expect((await supervisorResult("it-2", { mgr_actual_raw: 100 })).status).toBe(200);
    await send();
    await signedAndCompleted();
    const official = (await loadOfficialScores(client(), ["a-1"])).get("a-1");
    const view = await summary(U.employee);
    const expected = {
      afterDispute: { status: "MANAGER_REVIEW", finals: [[1, 79.6, "D", "SIGNOFF_WITHDRAWN"]] },
      finals: [[1, 79.6, "D", "SIGNOFF_WITHDRAWN"], [2, 86.6, "C", "current"]],
      official: { total: 86.6, source: "FINAL_SNAPSHOT" },
      summary: { standing: "OFFICIAL", total: 86.6, grade: "C", revision: 2 },
      completedAgreementSnapshot: "rev2",
    };
    const actual = {
      afterDispute,
      finals: finalSummary(),
      official: { total: official?.total, source: official?.source },
      summary: { standing: view.standing, total: view.totalPoints, grade: view.overallGrade, revision: (view.snapshot as { revision: number }).revision },
      completedAgreementSnapshot: db.tables.appraisal_agreements.find((a) => a.status === "SIGNED")?.score_snapshot_id === finals()[1].id ? "rev2" : "other",
    };
    report.record({ id: "M20", title: "Dispute, revision and re-sign", inputs: "shared scenario; dispute; it-2 → 100; resend; sign; complete", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M21 concurrent sign-off submissions send one agreement with one current FINAL score", async () => {
    await selfAssessed();
    await supervisorAssessed();
    mocks.getCurrentUser.mockResolvedValue(U.manager);
    const responses = await Promise.all([submitSignoff(req({}), ctx()), submitSignoff(req({}), ctx())]);
    const expected = { statuses: [200, 409], agreementsCreated: 1, agreements: 1, current: [[1, 79.6, "D", "current"]], status: "PENDING_SIGNOFF" };
    const actual = {
      statuses: responses.map((r) => r.status).sort(),
      agreementsCreated: mocks.createAgreement.mock.calls.length,
      agreements: db.tables.appraisal_agreements.length,
      current: finalSummary().filter((f) => f[3] === "current"),
      status: statusOf(),
    };
    report.record({ id: "M21", title: "Concurrent sign-off", inputs: "shared scenario; two simultaneous submissions", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M22 events for a withdrawn agreement cannot revive its score or move the appraisal", async () => {
    await selfAssessed();
    await supervisorAssessed();
    await send();
    await ok(U.employee, () => dispute(req({ comment: "Productivity" }), ctx()));
    // Productivity revised to 9: 9.0 + 9.0 + 8.0 + 54.6 = 80.6 → C.
    await rate(U.manager, [{ factor_id: "f-prod", manager_rating_code: "9" }]);
    await send();

    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    const lateSigned = await syncAgreementWithProvider(client(), "adobe-1", { source: "webhook" });
    mocks.getAgreementState.mockResolvedValue(providerState("DECLINED"));
    const lateDeclined = await syncAgreementWithProvider(client(), "adobe-1", { source: "webhook" });
    const afterEvents = { status: statusOf(), finals: finalSummary(), agreements: db.tables.appraisal_agreements.map((a) => [a.adobe_agreement_id, a.status]) };
    await signedAndCompleted();
    const expected = {
      outcomes: ["conflict", "obsolete_agreement"],
      afterEvents: {
        status: "PENDING_SIGNOFF",
        finals: [[1, 79.6, "D", "SIGNOFF_WITHDRAWN"], [2, 80.6, "C", "current"]],
        agreements: [["adobe-1", "CANCELLED"], ["adobe-2", "OUT_FOR_SIGNATURE"]],
      },
      official: 80.6,
    };
    const actual = {
      outcomes: [lateSigned.outcome, lateDeclined.outcome],
      afterEvents,
      official: (await loadOfficialScores(client(), ["a-1"])).get("a-1")?.total,
    };
    report.record({ id: "M22", title: "Obsolete agreement events", inputs: "shared scenario; dispute; productivity → 9; resend; late SIGNED and DECLINED for adobe-1", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M23 completed scores are read from the FINAL snapshot; in-progress, awaiting and cancelled ones are not official", async () => {
    await selfAssessed();
    await supervisorAssessed();
    await send();
    await signedAndCompleted();
    const snap = (appraisalId: string, total: number, superseded: string | null = null) => ({
      id: `snap-${appraisalId}`,
      appraisal_id: appraisalId,
      score_type: "FINAL",
      revision: 1,
      total_points: total,
      overall_grade: "E",
      superseded_at: superseded,
    });
    db.tables.appraisals.push(
      { id: "a-cancelled", employee_id: id(20), status: "CANCELLED" },
      { id: "a-hr", employee_id: id(21), status: "HR_REVIEW" },
      { id: "a-open", employee_id: id(22), status: "IN_PROGRESS" }
    );
    db.tables.appraisal_score_snapshots.push(snap("a-cancelled", 50), snap("a-hr", 60));
    const ids = ["a-1", "a-cancelled", "a-hr", "a-open"];
    const standings = await loadScoreStandings(client(), ids);
    const official = await loadOfficialScores(client(), ids);
    const view = await summary(U.employee);
    const signoff = (await status(U.hr)).scores as Record<string, unknown>;
    const expected = {
      standings: { "a-1": ["OFFICIAL", 79.6, "D"], "a-cancelled": ["IN_PROGRESS", null, null], "a-hr": ["AWAITING_FINALISATION", 60, "E"], "a-open": ["IN_PROGRESS", null, null] },
      official: [["a-1", 79.6, "FINAL_SNAPSHOT"]],
      summary: { standing: "OFFICIAL", source: "FINAL_SNAPSHOT", total: 79.6, grade: "D", employeeTotal: 73.2 },
      signoff: { overall: 79.6, workplan: 54.6, competency: 25, standing: "OFFICIAL" },
    };
    const actual = {
      standings: Object.fromEntries([...standings].map(([k, s]) => [k, [s.standing, s.total, s.grade]])),
      official: [...official].map(([k, s]) => [k, s.total, s.source]),
      summary: {
        standing: view.standing,
        source: view.source,
        total: view.totalPoints,
        grade: view.overallGrade,
        employeeTotal: (view.employeeView as Record<string, unknown>).totalPoints,
      },
      signoff: { overall: signoff.overall, workplan: signoff.workplan, competency: signoff.competency, standing: signoff.standing },
    };
    report.record({ id: "M23", title: "Completed score retrieval", inputs: "shared scenario completed; plus cancelled, HR review and in-progress appraisals", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M24 configuration and data changes after completion do not change the official score", async () => {
    await selfAssessed();
    await supervisorAssessed();
    await send();
    await signedAndCompleted();
    const stored = JSON.stringify(finals());

    db.tables.evaluation_factors.find((f) => f.id === "f-core")!.weight = 30;
    Object.assign(db.tables.appraisal_factor_ratings.find((r) => r.id === "r-core")!, { weight: 30, manager_rating_code: "2" });
    db.tables.evaluation_factors.push({ id: "f-core-2", category_id: "cat-core", name: "Teamwork", weight: 70, display_order: 2, active: true });
    db.tables.appraisal_factor_ratings.push({ id: "r-core-2", appraisal_id: "a-1", factor_id: "f-core-2", weight: 70, self_rating_code: "4", manager_rating_code: "4" });
    db.tables.appraisal_technical_competencies[0].weight = 50;
    row("it-1").mgr_result = 10;
    // Recalculated today: core (30×0.2 + 70×0.4)/100 = 34% → 3.4; productivity 8.0; technical 8.0;
    // workplan (60×10 + 40×75)/100 = 36% → 25.2; total 44.6. The official score must stay 79.6.

    const liveInput = await buildSummaryInput("a-1", client(), { showLeadership: false });
    const live = calcSummary(liveInput);
    const rewrite = await persistScoreSnapshot({ supabase: client(), appraisalId: "a-1", scoreType: "FINAL", isManagementTrack: false, input: liveInput, result: live, actor: "u-hr" });
    const resend = await run(U.manager, () => submitSignoff(req({}), ctx()));
    const view = await summary(U.hr);
    const expected = {
      liveWouldBe: 44.6,
      rewrite: { written: false, reason: "appraisal_complete" },
      resendRefused: true,
      summary: { standing: "OFFICIAL", total: 79.6, grade: "D" },
      signoffOverall: 79.6,
      official: 79.6,
      snapshotsUnchanged: true,
    };
    const actual = {
      liveWouldBe: live.totalPoints,
      rewrite,
      resendRefused: resend.status >= 400,
      summary: { standing: view.standing, total: view.totalPoints, grade: view.overallGrade },
      signoffOverall: ((await status(U.hr)).scores as Record<string, unknown>).overall,
      official: (await loadOfficialScores(client(), ["a-1"])).get("a-1")?.total,
      snapshotsUnchanged: JSON.stringify(finals()) === stored,
    };
    report.record({ id: "M24", title: "Configuration change after completion", inputs: "completed shared scenario; factor and technical weights, a new factor and a result changed afterwards", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M25 the management track is the stored one for every viewer, before and after sign-off", async () => {
    seed("IN_PROGRESS", true);
    await selfAssessed();
    await supervisorAssessed();
    const viewers = { employee: U.employee, manager: U.manager, hr: U.hr };
    const look = async () => {
      const out: Record<string, unknown> = {};
      for (const [name, u] of Object.entries(viewers)) {
        const s = await summary(u);
        const keys = (s.components as { key: string }[]).map((c) => c.key);
        out[name] = [s.isManagementTrack, keys.includes("leadership"), s.totalPoints, ((await status(u)).scores as Record<string, unknown>).overall];
      }
      return out;
    };
    const provisional = await look();
    await send();
    const signoff = await look();
    const snapshotTrack = finals()[0]?.is_management_track ?? null;

    seed("IN_PROGRESS", false);
    appraisal().is_management = true; // a stale HR flag on a frozen non-management appraisal changes nothing
    await selfAssessed();
    await supervisorAssessed();
    const s = await summary(U.manager);
    const nonManagement = [s.isManagementTrack, (s.components as { key: string }[]).some((c) => c.key === "leadership"), s.totalPoints];
    const same = [true, true, 77.8, 77.8];
    const expected = {
      provisional: { employee: same, manager: same, hr: same },
      signoff: { employee: same, manager: same, hr: same },
      snapshotTrack: true,
      nonManagement: [false, false, 79.6],
      hrmisCalls: 0,
    };
    const actual = { provisional, signoff, snapshotTrack, nonManagement, hrmisCalls: mocks.hrmis.mock.calls.length };
    report.record({ id: "M25", title: "Track consistency across viewers", inputs: "shared scenario on the management track (leadership 6 / 8); then non-management with is_management set", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M26 the PDF, the stored snapshot, the summary API and the sign-off status show the same figures", async () => {
    await selfAssessed();
    await supervisorAssessed();
    await send();
    const final = finals()[0];
    const pdf = pdfData!;
    const view = await summary(U.employee);
    const signoff = (await status(U.employee)).scores as Record<string, unknown>;
    const fmt = (n: unknown) => (n == null ? "—" : Number(n).toFixed(1));
    const expected = {
      overall: ["79.6", "79.6", "79.6", "79.6"],
      sections: { workplan: ["54.6", "54.6", "54.6"], competency: ["25.0", "25.0"] },
      components: [["cc", "9.0"], ["prod", "8.0"], ["technical", "8.0"], ["workplan", "54.6"]],
      percentages: { workplan: "78%", selfWorkplan: "76%", core: "90%", selfCore: "70%" },
      objectives: [["80%", "80%"], ["70%", "75%"]],
      reference: true,
      documentHash: true,
      ratingLabel: true,
    };
    const actual = {
      overall: [pdf.scores.overall, fmt(final.total_points), fmt(view.totalPoints), fmt(signoff.overall)],
      sections: { workplan: [pdf.scores.workplan, fmt(final.workplan_points), fmt(signoff.workplan)], competency: [pdf.scores.competency, fmt(signoff.competency)] },
      components: pdf.summaryComponents.map((c) => [c.key, c.points]),
      percentages: { workplan: pdf.scores.workplanTotal, selfWorkplan: pdf.scores.selfWorkplanTotal, core: pdf.scores.coreMgrScore, selfCore: pdf.scores.coreSelfScore },
      objectives: pdf.workplanItems.map((i) => [i.employee_actual_result, i.actual_result]),
      reference: pdf.scores.reference === `${final.engine_version} · ${String(final.inputs_sha256).slice(0, 12)}`,
      documentHash: final.document_sha256 === createHash("sha256").update(pdfBuffer!).digest("hex"),
      ratingLabel: pdf.scores.ratingLabel === final.grade_label && view.gradeBand === final.grade_label,
    };
    expect((final.components as { key: string; points: number }[]).map((c) => [c.key, fmt(c.points)])).toEqual(expected.components);
    report.record({ id: "M26", title: "UI, API, snapshot and PDF match", inputs: "shared scenario sent for signature", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M27 historical scores are preserved as stored and never recalculated", async () => {
    seed("COMPLETE", false);
    const legacy = {
      id: "snap-legacy",
      appraisal_id: "a-1",
      score_type: "FINAL",
      revision: 1,
      is_management_track: false,
      total_points: 72,
      overall_grade: "D",
      grade_label: "Legacy label",
      components: [{ key: "workplan", name: "Workplan", weight: 70, actual: 60, points: 42 }],
      inputs: null,
      engine_version: "summary-calc/v1",
      inputs_sha256: null,
      calculated_at: "2025-03-31T00:00:00.000Z",
      superseded_at: null,
    };
    db.tables.appraisal_score_snapshots.push({ ...legacy });
    // Current data would score differently today
    Object.assign(row("it-1"), { actual_result: 100, mgr_result: 100 });
    Object.assign(row("it-2"), { actual_result: 100, mgr_result: 100 });
    for (const r of db.tables.appraisal_factor_ratings) Object.assign(r, { self_rating_code: "10", manager_rating_code: "10" });
    Object.assign(db.tables.appraisal_technical_competencies[0], { self_rating: "10", manager_rating: "10" });
    // An appraisal completed before snapshots existed
    db.tables.appraisals.push({ id: "a-old", employee_id: EMP, manager_employee_id: MGR, division_id: "div-1", cycle_id: "c-1", status: "COMPLETE", management_track: false, review_type: "annual" });
    db.tables.appraisal_section_scores.push({ appraisal_id: "a-old", total_score: "68.5", final_rating: "E" });

    const view = await summary(U.hr);
    const official = await loadOfficialScores(client(), ["a-1", "a-old"]);
    const oldView = await ok(U.hr, () => getSummary(req({}, "GET"), ctx("a-old")));
    const resend = await run(U.manager, () => submitSignoff(req({}), ctx()));
    const expected = {
      summary: { standing: "OFFICIAL", total: 72, grade: "D", engine: "summary-calc/v1" },
      official: [["a-1", 72, "FINAL_SNAPSHOT"], ["a-old", 68.5, "LEGACY_SECTION_SCORES"]],
      legacyWithoutSnapshot: "UNVERIFIED",
      resendRefused: true,
      storedRowUnchanged: true,
    };
    const actual = {
      summary: { standing: view.standing, total: view.totalPoints, grade: view.overallGrade, engine: (view.snapshot as { engineVersion: string }).engineVersion },
      official: [...official].map(([k, s]) => [k, s.total, s.source]),
      legacyWithoutSnapshot: oldView.standing,
      resendRefused: resend.status >= 400,
      storedRowUnchanged: JSON.stringify(db.tables.appraisal_score_snapshots) === JSON.stringify([legacy]),
    };
    report.record({ id: "M27", title: "Historical score preservation", inputs: "COMPLETE appraisal with a v1 FINAL of 72.0 and data that now scores 100; a pre-snapshot appraisal with a legacy 68.5", expected, actual });
    expect(actual).toEqual(expected);
  });

  it("M28 a wrong or incomplete signer chain never finalises the appraisal", async () => {
    await selfAssessed();
    await supervisorAssessed();
    await send();
    const attempt = async (state: ProviderAgreementState) => {
      mocks.getAgreementState.mockResolvedValue(state);
      const res = await syncAgreementWithProvider(client(), "adobe-1", { source: "webhook" });
      return [res.outcome, statusOf()];
    };
    const reconcileRefusals = {
      wrongSupervisor: await attempt(providerState("SIGNED", [ERIN, "someone.else@example.test", HANA])),
      missingSigner: await attempt(providerState("SIGNED", [ERIN, HANA])),
      wrongOrder: await attempt(providerState("SIGNED", [MORGAN, ERIN, HANA])),
      threeWrongPeople: await attempt(providerState("SIGNED", ["x@example.test", "y@example.test", "z@example.test"])),
    };
    const agreementAfterRefusals = db.tables.appraisal_agreements[0].status;
    // Reset the timestamps recorded from the refused provider reports, then sign properly.
    Object.assign(db.tables.appraisal_agreements[0], { employee_signed_at: null, manager_signed_at: null, hr_signed_at: null });
    mocks.getAgreementState.mockResolvedValue(ALL_SIGNED);
    await ok(U.manager, () => reconcile(req({}), ctx()));
    const agreement = db.tables.appraisal_agreements[0];

    const tamper = async (change: Record<string, unknown>) => {
      const saved = { ...agreement };
      Object.assign(agreement, change);
      const res = await run(U.hr, () => complete(req({}), ctx()));
      Object.assign(agreement, saved);
      return [res.status, res.body.code, statusOf()];
    };
    const chain = agreement.signer_chain as { role: string; employeeId: string }[];
    const completionRefusals = {
      supervisorSignatureMissing: await tamper({ manager_signed_at: null }),
      firstSignerNotAppraisee: await tamper({ signer_chain: chain.map((s, i) => (i === 0 ? { ...s, employeeId: MGR } : s)) }),
      noSupervisorInChain: await tamper({ signer_chain: chain.filter((s) => s.role !== "MANAGER") }),
    };
    const expected = {
      reconcileRefusals: {
        wrongSupervisor: ["incomplete_signatures", "PENDING_SIGNOFF"],
        missingSigner: ["incomplete_signatures", "PENDING_SIGNOFF"],
        wrongOrder: ["incomplete_signatures", "PENDING_SIGNOFF"],
        threeWrongPeople: ["incomplete_signatures", "PENDING_SIGNOFF"],
      },
      agreementAfterRefusals: "OUT_FOR_SIGNATURE",
      signedProperly: "HR_REVIEW",
      completionRefusals: {
        supervisorSignatureMissing: [409, "SIGNER_CHAIN_INVALID", "HR_REVIEW"],
        firstSignerNotAppraisee: [409, "SIGNER_CHAIN_INVALID", "HR_REVIEW"],
        noSupervisorInChain: [409, "SIGNER_CHAIN_INVALID", "HR_REVIEW"],
      },
      finals: [[1, 79.6, "D", "current"]],
    };
    const actual = { reconcileRefusals, agreementAfterRefusals, signedProperly: statusOf(), completionRefusals, finals: finalSummary() };
    report.record({ id: "M28", title: "Wrong or incomplete signer chain", inputs: "shared scenario sent; provider reports with wrong, missing or reordered signers; stored chain tampered", expected, actual });
    expect(actual).toEqual(expected);
  });
});
