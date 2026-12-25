import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";
import type { ProviderAgreementState } from "@/lib/adobe-sign";
import { NON_MGMT_INPUT } from "../helpers/score-fixtures";
import { seedScoringTables } from "../helpers/scoring-seed";
import { calcSummary } from "@/lib/summary-calc";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  generateAppraisalPDFWithScore: vi.fn(),
  uploadTransientDocument: vi.fn(),
  createAgreement: vi.fn(),
  cancelAgreement: vi.fn(),
  getAgreementState: vi.fn(),
  downloadSignedPDF: vi.fn(),
  fetchCompletionReport: vi.fn(),
  hasManagerAccess: vi.fn(),
  sendNotification: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/appraisal-pdf", () => ({ generateAppraisalPDFWithScore: mocks.generateAppraisalPDFWithScore }));
vi.mock("@/lib/adobe-sign", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/adobe-sign")>()),
  uploadTransientDocument: mocks.uploadTransientDocument,
  createAgreement: mocks.createAgreement,
  cancelAgreement: mocks.cancelAgreement,
  getAgreementState: mocks.getAgreementState,
  downloadSignedPDF: mocks.downloadSignedPDF,
}));
vi.mock("@/lib/hrmis-approval-auth", () => ({ resolveDepartmentHeadSystemUserId: async () => "hod-1" }));
vi.mock("@/lib/appraisal-manager-access", async (orig) => ({
  ...(await orig<object>()),
  resolveManagerAccessForAppraisal: async ({ currentEmployeeId }: { currentEmployeeId: string | null }) => ({
    hasManagerAccess: currentEmployeeId === "mgr-1" && mocks.hasManagerAccess(),
  }),
}));
vi.mock("@/lib/appraisal-test-bypass", () => ({ allowAppraisalTestBypass: () => false }));
vi.mock("@/lib/notifications/create", () => ({ createNotificationForEmployeeId: async () => undefined }));
vi.mock("@/lib/notifications", () => ({ sendNotification: mocks.sendNotification }));
vi.mock("@/lib/appraisal-completion-report", () => ({ fetchCompletionReport: mocks.fetchCompletionReport }));

import { POST as submit } from "@/app/api/appraisals/[id]/signoff/submit/route";
import { POST as cancel } from "@/app/api/appraisals/[id]/signoff/cancel/route";
import { POST as dispute } from "@/app/api/appraisals/[id]/dispute/route";
import { POST as reconcile } from "@/app/api/appraisals/[id]/check-adobe-status/route";
import { POST as legacySignoff } from "@/app/api/appraisals/[id]/signoff/route";
import { VALID_TRANSITIONS, transitionStatus } from "@/lib/appraisal-workflow";

const MANAGER = { id: "11111111-1111-4111-8111-111111111111", roles: ["manager"], employee_id: "mgr-1" };
const EMPLOYEE = { id: "22222222-2222-4222-8222-222222222222", roles: ["employee"], employee_id: "emp-1" };
const OUTSIDER = { id: "33333333-3333-4333-8333-333333333333", roles: ["employee"], employee_id: "other-1" };
const NO_IDENTITY = { id: "u-none", roles: ["employee"], employee_id: null };

let db: FakeSupabase;

function seed(appraisalStatus: string, agreements: Record<string, unknown>[] = []) {
  db = new FakeSupabase({
    appraisals: [
      { id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", status: appraisalStatus, manager_comments: null, division_id: null },
    ],
    employees: [
      { employee_id: "emp-1", full_name: "Employee", email: "emp@example.test" },
      { employee_id: "mgr-1", full_name: "Manager", email: "mgr@example.test" },
      { employee_id: "hod-1", full_name: "Head", email: "hod@example.test" },
    ],
    app_users: [],
    appraisal_agreements: agreements,
    appraisal_score_snapshots: [],
    appraisal_timeline: [],
    appraisal_audit: [],
    appraisal_signoffs: [],
  });
  Object.assign(db, {
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        createSignedUrl: vi.fn(async (p: string) => ({ data: { signedUrl: `https://signed/${p}` } })),
      }),
    },
  });
  seedScoringTables(db.tables, "a-1", NON_MGMT_INPUT);
  mocks.createClient.mockReturnValue(db);
}

const openAgreement = (overrides: Record<string, unknown> = {}) => ({
  id: "ag-1",
  appraisal_id: "a-1",
  adobe_agreement_id: "adobe-1",
  status: "OUT_FOR_SIGNATURE",
  employee_signed_at: null,
  manager_signed_at: null,
  hr_signed_at: null,
  signed_pdf_path: null,
  created_at: "2026-02-01T00:00:00.000Z",
  ...overrides,
});

const providerState = (lifecycle: ProviderAgreementState["lifecycle"], participants: { email: string; at?: string | null; completed?: boolean }[] = []): ProviderAgreementState => ({
  lifecycle,
  rawStatus: lifecycle,
  participants: participants.map((p, i) => ({ order: i + 1, email: p.email, completedAt: p.at ?? null, completed: p.completed ?? Boolean(p.at) })),
  decline: null,
});

const req = (body: unknown = {}) =>
  new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as unknown as NextRequest;
const ctx = { params: Promise.resolve({ id: "a-1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.getCurrentUser.mockResolvedValue(MANAGER);
  mocks.hasManagerAccess.mockReturnValue(true);
  mocks.generateAppraisalPDFWithScore.mockResolvedValue({
    pdf: Buffer.from("%PDF"),
    scoreSource: { isManagementTrack: false, input: NON_MGMT_INPUT, result: calcSummary(NON_MGMT_INPUT) },
  });
  mocks.uploadTransientDocument.mockResolvedValue("transient-1");
  mocks.createAgreement.mockResolvedValue("adobe-new");
  mocks.cancelAgreement.mockResolvedValue(undefined);
  mocks.downloadSignedPDF.mockResolvedValue(Buffer.from("%PDF"));
  mocks.fetchCompletionReport.mockResolvedValue({ canSubmit: true, blockers: [] });
  mocks.sendNotification.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("workflow transition table", () => {
  it("allows MANAGER_REVIEW → PENDING_SIGNOFF (the sign-off submission) and still only HR_REVIEW or MANAGER_REVIEW out of PENDING_SIGNOFF", () => {
    expect(VALID_TRANSITIONS.MANAGER_REVIEW).toEqual(["SELF_ASSESSMENT", "PENDING_SIGNOFF", "CANCELLED"]);
    expect(VALID_TRANSITIONS.PENDING_SIGNOFF).toEqual(["HR_REVIEW", "MANAGER_REVIEW"]);
  });

  it("refuses unauthorized jumps to HR_REVIEW", async () => {
    seed("MANAGER_REVIEW");
    const res = await transitionStatus(db as never, "a-1", "HR_REVIEW", MANAGER.id, undefined, { expectedFrom: "MANAGER_REVIEW" });
    expect(res.code).toBe("INVALID_TRANSITION");
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
  });

  it("an expected-status mismatch returns a code instead of throwing, and writes nothing", async () => {
    seed("MANAGER_REVIEW");
    const res = await transitionStatus(db as never, "a-1", "HR_REVIEW", "system:e-signature", undefined, { expectedFrom: "PENDING_SIGNOFF" });
    expect(res.code).toBe("STATUS_MISMATCH");
    expect(db.writes).toEqual([]);
  });
});

describe("POST /signoff/submit — integrity", () => {
  it("records the submission as an audited transition and an e-signature audit entry", async () => {
    seed("MANAGER_REVIEW");
    const res = await submit(req(), ctx);
    expect(res.status).toBe(200);
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
    expect(db.tables.appraisal_timeline).toEqual([
      expect.objectContaining({ from_status: "MANAGER_REVIEW", to_status: "PENDING_SIGNOFF", changed_by: MANAGER.id }),
    ]);
    expect(db.tables.appraisal_audit.some((a) => a.action_type === "esignature")).toBe(true);
    expect(mocks.createAgreement.mock.calls[0][0].signers.map((s: { email: string }) => s.email)).toEqual([
      "emp@example.test",
      "mgr@example.test",
      "hod@example.test",
    ]);
    expect(mocks.createAgreement.mock.calls[0][0].externalId).toBe("a-1");
  });

  it("refuses a second submission while an agreement is open", async () => {
    seed("MANAGER_REVIEW", [openAgreement()]);
    const res = await submit(req(), ctx);
    expect(res.status).toBe(409);
    expect(mocks.createAgreement).not.toHaveBeenCalled();
  });

  it("concurrent submissions create exactly one agreement", async () => {
    seed("MANAGER_REVIEW");
    const results = await Promise.all([submit(req(), ctx), submit(req(), ctx)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(mocks.createAgreement).toHaveBeenCalledTimes(1);
    expect(db.tables.appraisal_agreements).toHaveLength(1);
  });

  it("returns the appraisal to Manager Review when Adobe cannot create the agreement", async () => {
    seed("MANAGER_REVIEW");
    mocks.createAgreement.mockRejectedValue(new Error("Adobe Sign agreement creation failed: HTTP 500"));
    const res = await submit(req(), ctx);
    expect(res.status).toBe(502);
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_agreements).toHaveLength(0);
    expect(db.tables.appraisal_timeline.map((t) => t.to_status)).toEqual(["PENDING_SIGNOFF", "MANAGER_REVIEW"]);
  });

  it("withdraws the Adobe agreement when the local record cannot be saved", async () => {
    seed("MANAGER_REVIEW");
    const realFrom = db.from.bind(db);
    vi.spyOn(db, "from").mockImplementation((table: string) => {
      if (table === "appraisal_agreements") {
        const q = realFrom(table);
        return Object.assign(q, { insert: async () => ({ error: { message: "insert failed" } }) });
      }
      return realFrom(table);
    });
    const res = await submit(req(), ctx);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/withdrawn from Adobe Sign/);
    expect(mocks.cancelAgreement).toHaveBeenCalledWith("adobe-new", expect.any(String));
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
  });

  it("flags an orphaned Adobe agreement for HR when it can be neither saved nor withdrawn", async () => {
    seed("MANAGER_REVIEW");
    mocks.cancelAgreement.mockRejectedValue(new Error("Adobe down"));
    const realFrom = db.from.bind(db);
    vi.spyOn(db, "from").mockImplementation((table: string) => {
      if (table === "appraisal_agreements") {
        const q = realFrom(table);
        return Object.assign(q, { insert: async () => ({ error: { message: "insert failed" } }) });
      }
      return realFrom(table);
    });
    const res = await submit(req(), ctx);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/Contact HR/);
    expect(db.tables.appraisal_audit.some((a) => String(a.summary).includes("HR must cancel it in Adobe Sign"))).toBe(true);
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
  });
});

describe("POST /signoff/cancel", () => {
  it("withdraws the agreement in Adobe and locally, then returns the appraisal to Manager Review with an audit trail", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    const res = await cancel(req({ reason: "Scores need revision" }), ctx);
    expect(res.status).toBe(200);
    expect(mocks.cancelAgreement).toHaveBeenCalledWith("adobe-1", "Scores need revision");
    expect(db.tables.appraisal_agreements[0].status).toBe("CANCELLED");
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_timeline[0]).toMatchObject({ to_status: "MANAGER_REVIEW", note: "Sign-off cancelled: Scores need revision" });
    expect(db.tables.appraisal_audit.some((a) => a.summary === "Sign-off agreement cancelled")).toBe(true);
  });

  it("changes nothing when Adobe cannot cancel and still shows the agreement as open", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.cancelAgreement.mockRejectedValue(new Error("Adobe down"));
    mocks.getAgreementState.mockResolvedValue(providerState("OUT_FOR_SIGNATURE"));
    const res = await cancel(req(), ctx);
    expect(res.status).toBe(502);
    expect(db.tables.appraisal_agreements[0].status).toBe("OUT_FOR_SIGNATURE");
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
  });

  it("proceeds when Adobe already shows the agreement as cancelled", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.cancelAgreement.mockRejectedValue(new Error("already cancelled"));
    mocks.getAgreementState.mockResolvedValue(providerState("CANCELLED"));
    const res = await cancel(req(), ctx);
    expect(res.status).toBe(200);
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
  });

  it("refuses when every signature was completed before the cancellation reached Adobe", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.cancelAgreement.mockRejectedValue(new Error("cannot cancel"));
    mocks.getAgreementState.mockResolvedValue(providerState("SIGNED"));
    const res = await cancel(req(), ctx);
    expect(res.status).toBe(409);
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
  });

  it("is limited to the manager and HR", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    mocks.hasManagerAccess.mockReturnValue(false);
    expect((await cancel(req(), ctx)).status).toBe(403);
    expect(mocks.cancelAgreement).not.toHaveBeenCalled();
  });

  it("recovers an appraisal left in PENDING_SIGNOFF without an open agreement", async () => {
    seed("PENDING_SIGNOFF", [openAgreement({ status: "CANCELLED" })]);
    const res = await cancel(req(), ctx);
    expect(res.status).toBe(200);
    expect(mocks.cancelAgreement).not.toHaveBeenCalled();
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
  });
});

describe("POST /dispute", () => {
  it("voids the Adobe agreement so the disputed document can no longer complete sign-off", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await dispute(req({ comment: "My rating is wrong" }), ctx);
    expect(res.status).toBe(200);
    expect(mocks.cancelAgreement).toHaveBeenCalledWith("adobe-1", "Disputed by the employee");
    expect(db.tables.appraisal_agreements[0].status).toBe("CANCELLED");
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_timeline[0]).toMatchObject({ note: "Dispute: My rating is wrong" });
  });

  it("changes nothing when Adobe cannot withdraw the agreement", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    mocks.cancelAgreement.mockRejectedValue(new Error("Adobe down"));
    mocks.getAgreementState.mockRejectedValue(new Error("Adobe down"));
    const res = await dispute(req({ comment: "x" }), ctx);
    expect(res.status).toBe(502);
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
    expect(db.tables.appraisal_agreements[0].status).toBe("OUT_FOR_SIGNATURE");
  });

  it("keeps the employee-only rule", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    expect((await dispute(req({ comment: "x" }), ctx)).status).toBe(403);
    expect(mocks.cancelAgreement).not.toHaveBeenCalled();
  });
});

describe("POST /check-adobe-status (manual reconcile)", () => {
  it("uses the same lifecycle rules and never invents signature times", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.getAgreementState.mockResolvedValue(
      providerState("SIGNED", [
        { email: "emp@example.test", at: "2026-03-01T10:00:00.000Z" },
        { email: "mgr@example.test", at: "2026-03-02T10:00:00.000Z" },
        { email: "hod@example.test", completed: true },
      ])
    );
    const res = await reconcile(req(), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.outcome).toBe("completed");
    expect(body.agreement).toMatchObject({
      status: "SIGNED",
      employee_signed_at: "2026-03-01T10:00:00.000Z",
      manager_signed_at: "2026-03-02T10:00:00.000Z",
      hr_signed_at: null,
    });
    expect(db.tables.appraisals[0].status).toBe("HR_REVIEW");
    expect(db.tables.appraisal_timeline[0]).toMatchObject({ changed_by: MANAGER.id });
  });

  it("does not complete sign-off from an incomplete signer sequence", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.getAgreementState.mockResolvedValue(providerState("SIGNED", [{ email: "emp@example.test", at: "2026-03-01T10:00:00.000Z" }, { email: "hod@example.test" }]));
    const res = await reconcile(req(), ctx);
    expect((await res.json()).outcome).toBe("incomplete_signatures");
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
  });

  it("is refused for unrelated users, including users with no employee identity", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    for (const user of [OUTSIDER, NO_IDENTITY]) {
      mocks.getCurrentUser.mockResolvedValue(user);
      expect((await reconcile(req(), ctx)).status).toBe(403);
    }
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
  });

  it("reports an unreachable Adobe as 502 without changing anything", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    const { AdobeSignRequestError } = await import("@/lib/adobe-sign");
    mocks.getAgreementState.mockRejectedValue(new AdobeSignRequestError("Adobe Sign agreement status failed: HTTP 503", 503));
    const res = await reconcile(req(), ctx);
    expect(res.status).toBe(502);
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
  });
});

describe("legacy POST /signoff", () => {
  it("refuses PENDING_SIGNOFF sign-offs before writing anything: signatures are collected only through Adobe Sign", async () => {
    seed("PENDING_SIGNOFF", [openAgreement()]);
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await legacySignoff(req({ role: "EMPLOYEE", stage: "PENDING_SIGNOFF" }), ctx);
    expect(res.status).toBe(410);
    expect((await res.json()).code).toBe("ENDPOINT_RETIRED");
    expect(db.tables.appraisal_signoffs).toHaveLength(0);
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
  });
});
