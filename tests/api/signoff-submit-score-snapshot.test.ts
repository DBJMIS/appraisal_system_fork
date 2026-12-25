import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { FakeSupabase } from "../helpers/fake-supabase";
import { MGMT_INPUT, NON_MGMT_INPUT } from "../helpers/score-fixtures";
import { seedScoringTables } from "../helpers/scoring-seed";
import { calcSummary, type SummaryCalcProps } from "@/lib/summary-calc";
import { scoreInputsFingerprint } from "@/lib/appraisal-score-snapshot";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  generateAppraisalPDFWithScore: vi.fn(),
  uploadTransientDocument: vi.fn(),
  createAgreement: vi.fn(),
  cancelAgreement: vi.fn(),
  fetchCompletionReport: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/appraisal-pdf", () => ({ generateAppraisalPDFWithScore: mocks.generateAppraisalPDFWithScore }));
vi.mock("@/lib/adobe-sign", () => ({
  uploadTransientDocument: mocks.uploadTransientDocument,
  createAgreement: mocks.createAgreement,
  cancelAgreement: mocks.cancelAgreement,
}));
vi.mock("@/lib/hrmis-approval-auth", () => ({ resolveDepartmentHeadSystemUserId: vi.fn().mockResolvedValue("mgr-1") }));
vi.mock("@/lib/appraisal-manager-access", async (orig) => ({
  ...(await orig<object>()),
  resolveManagerAccessForAppraisal: vi.fn().mockResolvedValue({ hasManagerAccess: true }),
}));
vi.mock("@/lib/appraisal-test-bypass", () => ({ allowAppraisalTestBypass: () => false }));
vi.mock("@/lib/notifications/create", () => ({ createNotificationForEmployeeId: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/appraisal-completion-report", () => ({ fetchCompletionReport: mocks.fetchCompletionReport }));

import { POST } from "@/app/api/appraisals/[id]/signoff/submit/route";

const APPRAISAL_ID = "a-1";
const MANAGER = { id: "u-mgr", roles: ["manager"], employee_id: "mgr-1" };
const PDF = Buffer.from("%PDF-signoff");
const PDF_SHA = createHash("sha256").update(PDF).digest("hex");

let db: FakeSupabase;
let consoleSpies: { mockRestore: () => void }[] = [];

function seed(status = "MANAGER_REVIEW", input: SummaryCalcProps = NON_MGMT_INPUT) {
  const tables: Record<string, Record<string, unknown>[]> = {
    appraisals: [{ id: APPRAISAL_ID, employee_id: "emp-1", manager_employee_id: "mgr-1", status, manager_comments: null }],
    employees: [
      { employee_id: "emp-1", full_name: "Employee", email: "emp@example.test" },
      { employee_id: "mgr-1", full_name: "Manager", email: "mgr@example.test" },
    ],
    app_users: [],
    appraisal_agreements: [],
    appraisal_score_snapshots: [],
    appraisal_audit: [],
  };
  seedScoringTables(tables, APPRAISAL_ID, input);
  db = new FakeSupabase(tables, { appraisal_score_snapshots: [["appraisal_id", "score_type", "revision"]] });
  Object.assign(db, {
    storage: { from: () => ({ upload: vi.fn().mockResolvedValue({ error: null }) }) },
  });
  mocks.createClient.mockReturnValue(db);
}

function pdfWithScore(input: SummaryCalcProps | null) {
  mocks.generateAppraisalPDFWithScore.mockResolvedValue({
    pdf: PDF,
    scoreSource: input ? { isManagementTrack: input.isManagementTrack, input, result: calcSummary(input) } : null,
  });
}

const submit = () =>
  POST(
    new Request(`http://localhost/api/appraisals/${APPRAISAL_ID}/signoff/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }) as unknown as NextRequest,
    { params: Promise.resolve({ id: APPRAISAL_ID }) }
  );

const finals = () => db.tables.appraisal_score_snapshots.filter((r) => r.score_type === "FINAL");

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  mocks.getCurrentUser.mockResolvedValue(MANAGER);
  mocks.uploadTransientDocument.mockResolvedValue("transient-1");
  mocks.createAgreement.mockResolvedValue("agreement-1");
  mocks.cancelAgreement.mockResolvedValue(undefined);
  mocks.fetchCompletionReport.mockResolvedValue({ canSubmit: true, blockers: [] });
  consoleSpies = [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
  ];
  seed();
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const spy of consoleSpies) spy.mockRestore();
});

describe("POST /api/appraisals/[id]/signoff/submit — FINAL score snapshot", () => {
  it("writes FINAL from the same calcSummary result the PDF was built from, and links it to the agreement", async () => {
    pdfWithScore(NON_MGMT_INPUT);
    const res = await submit();
    expect(res.status).toBe(200);

    const rows = finals();
    expect(rows).toHaveLength(1);
    // Hand-calculated in tests/helpers/score-fixtures.ts: 9 + 7.2 + 7 + 57.4 = 80.6, grade C
    expect(rows[0]).toMatchObject({
      appraisal_id: APPRAISAL_ID,
      score_type: "FINAL",
      revision: 1,
      check_in_id: null,
      is_management_track: false,
      total_points: 80.6,
      overall_grade: "C",
      grade_label: "Meets Expectations",
      calculated_by: MANAGER.id,
      engine_version: "summary-calc/v2",
      inputs_sha256: scoreInputsFingerprint(NON_MGMT_INPUT),
      document_sha256: PDF_SHA,
    });
    expect(rows[0].inputs).toEqual(NON_MGMT_INPUT);
    expect(rows[0].document_path).toBe(db.tables.appraisal_agreements[0].draft_pdf_path);
    expect(db.tables.appraisal_agreements[0].score_snapshot_id).toBe(rows[0].id);
    expect(mocks.generateAppraisalPDFWithScore).toHaveBeenCalledTimes(1);
  });

  it("keeps the existing sign-off outcome: agreement created and status PENDING_SIGNOFF", async () => {
    pdfWithScore(NON_MGMT_INPUT);
    const res = await submit();
    expect(await res.json()).toEqual({ success: true, agreementId: "agreement-1" });
    expect(db.tables.appraisals[0].status).toBe("PENDING_SIGNOFF");
    expect(db.tables.appraisal_agreements).toHaveLength(1);
  });

  it("the FINAL snapshot is written before Adobe is called", async () => {
    pdfWithScore(NON_MGMT_INPUT);
    mocks.createAgreement.mockImplementation(async () => {
      expect(finals()).toHaveLength(1);
      return "agreement-1";
    });
    expect((await submit()).status).toBe(200);
  });

  it("resubmission after a withdrawal adds revision 2 and keeps revision 1, superseded", async () => {
    pdfWithScore(NON_MGMT_INPUT);
    await submit();
    const first = { ...finals()[0] };

    db.tables.appraisal_agreements[0].status = "CANCELLED";
    await db.rpc("transition_appraisal_status", {
      p_appraisal_id: APPRAISAL_ID,
      p_to_status: "MANAGER_REVIEW",
      p_actor: "system:e-signature",
      p_expected_from: "PENDING_SIGNOFF",
    });
    expect(finals()[0]).toMatchObject({ superseded_reason: "SIGNOFF_WITHDRAWN" });

    seedScoringTables(db.tables, APPRAISAL_ID, MGMT_INPUT);
    pdfWithScore(MGMT_INPUT);
    mocks.createAgreement.mockResolvedValue("agreement-2");
    expect((await submit()).status).toBe(200);

    const rows = finals();
    expect(rows.map((r) => [r.revision, r.total_points, r.superseded_at == null])).toEqual([
      [1, 80.6, false],
      [2, 77.4, true],
    ]);
    const { superseded_at: _a, superseded_by: _b, superseded_reason: _c, ...kept } = rows[0];
    const { superseded_at: _d, superseded_by: _e, superseded_reason: _f, ...original } = first;
    expect(kept).toEqual(original);
    expect(db.tables.appraisal_agreements.map((a) => a.score_snapshot_id)).toEqual([rows[0].id, rows[1].id]);
  });

  it("does not touch FINAL when the appraisal is COMPLETE (sign-off is refused as before)", async () => {
    seed("COMPLETE");
    db.tables.appraisal_score_snapshots.push({ id: "s-1", appraisal_id: APPRAISAL_ID, score_type: "FINAL", total_points: 80.6 });
    pdfWithScore(MGMT_INPUT);
    const res = await submit();
    expect(res.status).toBe(409);
    expect(mocks.generateAppraisalPDFWithScore).not.toHaveBeenCalled();
    expect(db.tables.appraisal_score_snapshots).toEqual([
      { id: "s-1", appraisal_id: APPRAISAL_ID, score_type: "FINAL", total_points: 80.6 },
    ]);
  });

  it("refuses sign-off while required manager fields are incomplete, before any PDF or Adobe call", async () => {
    mocks.fetchCompletionReport.mockResolvedValue({ canSubmit: false, blockers: ["Manager ratings incomplete"] });
    pdfWithScore(NON_MGMT_INPUT);
    const res = await submit();
    expect(res.status).toBe(422);
    expect((await res.json()).blockers).toEqual(["Manager ratings incomplete"]);
    expect(mocks.generateAppraisalPDFWithScore).not.toHaveBeenCalled();
    expect(mocks.createAgreement).not.toHaveBeenCalled();
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_agreements).toHaveLength(0);
  });

  it("an incomplete score (a supervisor rating missing) is never sent for signature", async () => {
    const incomplete = { ...NON_MGMT_INPUT, technical: [{ weight: 100, manager_rating: null, self_rating: "7" }] };
    seed("MANAGER_REVIEW", incomplete);
    pdfWithScore(incomplete);
    const res = await submit();
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      code: "SCORE_INCOMPLETE",
      blockers: ["Technical Competency: 1 of 1 supervisor rating(s) missing"],
    });
    expect(mocks.createAgreement).not.toHaveBeenCalled();
    expect(finals()).toHaveLength(0);
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
  });

  it("a PDF without a score is refused rather than sent unscored", async () => {
    pdfWithScore(null);
    const res = await submit();
    expect(res.status).toBe(422);
    expect(mocks.createAgreement).not.toHaveBeenCalled();
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
  });

  it("a failed FINAL snapshot write blocks the sign-off: nothing is sent to Adobe and the appraisal returns to Manager Review", async () => {
    mocks.generateAppraisalPDFWithScore.mockResolvedValue({
      pdf: PDF,
      // Track mismatch: the snapshot write refuses it
      scoreSource: { isManagementTrack: true, input: NON_MGMT_INPUT, result: calcSummary(NON_MGMT_INPUT) },
    });
    const res = await submit();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ code: "SNAPSHOT_FAILED" });
    expect(mocks.uploadTransientDocument).not.toHaveBeenCalled();
    expect(mocks.createAgreement).not.toHaveBeenCalled();
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_agreements).toHaveLength(0);
    expect(finals()).toHaveLength(0);
    expect(db.tables.appraisal_audit.map((a) => a.action_type)).toContain("score_snapshot_not_stored");
  });

  it("an assessment saved while the sign-off was prepared stops it (409) and supersedes the snapshot", async () => {
    pdfWithScore(NON_MGMT_INPUT);
    // The stored workplan no longer matches what the PDF scored
    db.tables.workplan_items[0].mgr_result = 50;
    const res = await submit();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "INPUTS_CHANGED" });
    expect(mocks.createAgreement).not.toHaveBeenCalled();
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
    expect(finals()).toHaveLength(1);
    expect(finals()[0]).toMatchObject({ superseded_reason: "INPUTS_CHANGED", superseded_by: MANAGER.id });
  });

  it("an Adobe failure supersedes the FINAL just written, so no stale score stays current", async () => {
    pdfWithScore(NON_MGMT_INPUT);
    mocks.createAgreement.mockRejectedValue(new Error("Adobe down"));
    const res = await submit();
    expect(res.status).toBe(502);
    expect(db.tables.appraisals[0].status).toBe("MANAGER_REVIEW");
    expect(finals()).toHaveLength(1);
    expect(finals()[0]).toMatchObject({ superseded_reason: "SIGNOFF_NOT_SENT" });
  });
});
