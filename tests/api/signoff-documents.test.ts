/**
 * F-18: signed documents are served only through short links issued after an authorisation check; no long-lived
 * link is created, stored or returned, and signer progress comes from the agreement's stored chain.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";
import type { ProviderAgreementState } from "@/lib/adobe-sign";
import { NON_MGMT_INPUT } from "../helpers/score-fixtures";
import { seedScoringTables } from "../helpers/scoring-seed";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  getAgreementState: vi.fn(),
  downloadSignedPDF: vi.fn(),
  hasManagerAccess: vi.fn(),
  createSignedUrl: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/adobe-sign", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/adobe-sign")>()),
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
vi.mock("@/lib/notifications/create", () => ({ createNotificationForEmployeeId: async () => "created", createNotification: async () => "created" }));
vi.mock("@/lib/notifications", () => ({ sendNotification: async () => undefined }));

import { GET as download } from "@/app/api/appraisals/[id]/signoff/download/route";
import { GET as status } from "@/app/api/appraisals/[id]/signoff/status/route";
import { POST as reconcile } from "@/app/api/appraisals/[id]/check-adobe-status/route";
import { AGREEMENT_VIEW_COLUMNS, signatureColumnForParticipant } from "@/lib/signoff-agreements";
import type { RoutedSigner } from "@/lib/signoff-routing";

const MANAGER = { id: "11111111-1111-4111-8111-111111111111", roles: ["manager"], employee_id: "mgr-1" };
const EMPLOYEE = { id: "22222222-2222-4222-8222-222222222222", roles: ["employee"], employee_id: "emp-1" };
const OUTSIDER = { id: "33333333-3333-4333-8333-333333333333", roles: ["employee"], employee_id: "other-1" };

const OLD_AGREEMENT = "aaaaaaaa-0000-4000-8000-000000000001";
const NEW_AGREEMENT = "aaaaaaaa-0000-4000-8000-000000000002";
const OTHER_APPRAISAL_AGREEMENT = "aaaaaaaa-0000-4000-8000-000000000003";

const CHAIN: RoutedSigner[] = [
  { role: "EMPLOYEE", employeeId: "emp-1", name: "Employee", email: "emp@example.test", column: "employee_signed_at" },
  { role: "MANAGER", employeeId: "mgr-1", name: "Manager", email: "mgr@example.test", column: "manager_signed_at" },
  { role: "HOD", employeeId: "hod-1", name: "Head", email: "hod@example.test", column: "hr_signed_at" },
];

let db: FakeSupabase;

const agreement = (overrides: Record<string, unknown>) => ({
  appraisal_id: "a-1",
  adobe_agreement_id: "adobe-1",
  status: "SIGNED",
  employee_signed_at: null,
  manager_signed_at: null,
  hr_signed_at: null,
  draft_pdf_path: null,
  signed_pdf_path: null,
  signed_pdf_url: null,
  signer_chain: null,
  ...overrides,
});

function seed(appraisalStatus: string, agreements: Record<string, unknown>[]) {
  db = new FakeSupabase({
    appraisals: [
      { id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", status: appraisalStatus, division_id: null },
      { id: "a-2", employee_id: "other-1", manager_employee_id: "mgr-2", status: "COMPLETE", division_id: null },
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
    appraisal_notification_deliveries: [],
  });
  Object.assign(db, {
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        createSignedUrl: mocks.createSignedUrl,
      }),
    },
  });
  seedScoringTables(db.tables, "a-1", NON_MGMT_INPUT);
  mocks.createClient.mockReturnValue(db);
}

const get = (query = "") =>
  new NextRequest(`http://localhost/api/appraisals/a-1/signoff/download${query}`);
const ctx = { params: Promise.resolve({ id: "a-1" }) };

const providerState = (participants: { email: string; at: string }[]): ProviderAgreementState => ({
  lifecycle: "SIGNED",
  rawStatus: "SIGNED",
  participants: participants.map((p, i) => ({ order: i + 1, email: p.email, completedAt: p.at, completed: true })),
  decline: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.getCurrentUser.mockResolvedValue(MANAGER);
  mocks.hasManagerAccess.mockReturnValue(true);
  mocks.downloadSignedPDF.mockResolvedValue(Buffer.from("%PDF"));
  mocks.createSignedUrl.mockImplementation(async (p: string, ttl: number) => ({ data: { signedUrl: `https://signed/${p}?ttl=${ttl}` } }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /signoff/download", () => {
  const agreements = () => [
    agreement({ id: OLD_AGREEMENT, status: "CANCELLED", signed_pdf_path: null, draft_pdf_path: "a-1/draft-old.pdf", created_at: "2026-01-01T00:00:00Z" }),
    agreement({ id: NEW_AGREEMENT, signed_pdf_path: "a-1/signed-new.pdf", draft_pdf_path: "a-1/draft-new.pdf", created_at: "2026-02-01T00:00:00Z" }),
    agreement({ id: OTHER_APPRAISAL_AGREEMENT, appraisal_id: "a-2", signed_pdf_path: "a-2/signed.pdf", created_at: "2026-03-01T00:00:00Z" }),
  ];

  it("issues a five-minute link for the latest signed agreement", async () => {
    seed("COMPLETE", agreements());
    const res = await download(get(), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe("https://signed/a-1/signed-new.pdf?ttl=300");
    expect(mocks.createSignedUrl).toHaveBeenCalledWith("a-1/signed-new.pdf", 300);
  });

  it("serves an earlier agreement's draft by id", async () => {
    seed("COMPLETE", agreements());
    const res = await download(get(`?type=draft&agreementId=${OLD_AGREEMENT}`), ctx);
    expect((await res.json()).url).toBe("https://signed/a-1/draft-old.pdf?ttl=300");
  });

  it("does not issue a signed link for an agreement that never completed", async () => {
    seed("COMPLETE", agreements());
    const res = await download(get(`?agreementId=${OLD_AGREEMENT}`), ctx);
    expect(res.status).toBe(404);
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("never serves another appraisal's agreement, even by id", async () => {
    seed("COMPLETE", agreements());
    const res = await download(get(`?agreementId=${OTHER_APPRAISAL_AGREEMENT}`), ctx);
    expect(res.status).toBe(404);
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("rejects a malformed agreement id before reading anything", async () => {
    seed("COMPLETE", agreements());
    const res = await download(get("?agreementId=../a-2"), ctx);
    expect(res.status).toBe(400);
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("applies the current authorisation: an unrelated employee gets no link", async () => {
    seed("COMPLETE", agreements());
    mocks.getCurrentUser.mockResolvedValue(OUTSIDER);
    const res = await download(get(), ctx);
    expect([403, 404]).toContain(res.status);
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
  });

  it("serves the appraisee", async () => {
    seed("COMPLETE", agreements());
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await download(get(), ctx);
    expect(res.status).toBe(200);
  });
});

describe("no long-lived links", () => {
  it("completion stores the document path only and creates no link", async () => {
    seed("PENDING_SIGNOFF", [agreement({ id: NEW_AGREEMENT, status: "OUT_FOR_SIGNATURE", signer_chain: CHAIN, created_at: "2026-02-01T00:00:00Z" })]);
    mocks.getAgreementState.mockResolvedValue(
      providerState([
        { email: "emp@example.test", at: "2026-03-01T10:00:00.000Z" },
        { email: "mgr@example.test", at: "2026-03-02T10:00:00.000Z" },
        { email: "hod@example.test", at: "2026-03-03T10:00:00.000Z" },
      ])
    );
    const res = await reconcile(new NextRequest("http://localhost/x", { method: "POST" }), ctx);
    const body = await res.json();
    expect(body.outcome).toBe("completed");
    const row = db.tables.appraisal_agreements[0];
    expect(row).toMatchObject({ status: "SIGNED", signed_pdf_path: `a-1/signed-${NEW_AGREEMENT}.pdf`, signed_pdf_url: null });
    expect(mocks.createSignedUrl).not.toHaveBeenCalled();
    expect(body.agreement).not.toHaveProperty("signed_pdf_url");
    expect(body.agreement).not.toHaveProperty("signed_pdf_path");
  });

  it("the status route never returns a link stored by an earlier release", async () => {
    seed("COMPLETE", [
      agreement({ id: NEW_AGREEMENT, signed_pdf_path: "a-1/s.pdf", signed_pdf_url: "https://legacy/one-year-link", signer_chain: CHAIN, created_at: "2026-02-01T00:00:00Z" }),
    ]);
    const res = await status(new NextRequest("http://localhost/x"), ctx);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain("one-year-link");
    expect(text).not.toContain("signed_pdf_path");
  });

  it("the view column list excludes storage paths and the deprecated link", () => {
    const columns = AGREEMENT_VIEW_COLUMNS.split(",").map((c) => c.trim());
    expect(columns).not.toContain("signed_pdf_url");
    expect(columns).not.toContain("signed_pdf_path");
    expect(columns).not.toContain("draft_pdf_path");
  });

  it("no application code creates a link longer than the download route's", () => {
    const root = process.cwd();
    const lib = readFileSync(path.join(root, "lib/signoff-agreements.ts"), "utf8");
    expect(lib).not.toContain("createSignedUrl");
    expect(lib).not.toMatch(/signed_pdf_url\s*:/);
    const page = readFileSync(path.join(root, "app/appraisals/[id]/page.tsx"), "utf8");
    expect(page).not.toMatch(/from\("appraisal_agreements"\)\s*\.select\("\*"\)/);
  });
});

describe("signature columns follow the stored chain", () => {
  it("maps each participant by email, whatever order Adobe lists them in", () => {
    expect(signatureColumnForParticipant(CHAIN, { email: "HOD@example.test" }, 0, 3)).toBe("hr_signed_at");
    expect(signatureColumnForParticipant(CHAIN, { email: "emp@example.test" }, 2, 3)).toBe("employee_signed_at");
    expect(signatureColumnForParticipant(CHAIN, { email: "mgr@example.test" }, 1, 3)).toBe("manager_signed_at");
  });

  it("records nothing for a participant who is not in the chain", () => {
    expect(signatureColumnForParticipant(CHAIN, { email: "delegate@example.test" }, 1, 3)).toBeNull();
    expect(signatureColumnForParticipant(CHAIN, { email: "" }, 1, 3)).toBeNull();
  });

  it("falls back to signing order for agreements sent before the chain was stored", () => {
    expect(signatureColumnForParticipant(null, { email: "x@example.test" }, 0, 2)).toBe("employee_signed_at");
    expect(signatureColumnForParticipant(null, { email: "x@example.test" }, 1, 2)).toBe("hr_signed_at");
    expect(signatureColumnForParticipant(null, { email: "x@example.test" }, 1, 3)).toBe("manager_signed_at");
  });

  it("an unexpected extra participant cannot fill another signer's date", async () => {
    seed("PENDING_SIGNOFF", [agreement({ id: NEW_AGREEMENT, status: "OUT_FOR_SIGNATURE", signer_chain: CHAIN, created_at: "2026-02-01T00:00:00Z" })]);
    mocks.getAgreementState.mockResolvedValue({
      ...providerState([
        { email: "emp@example.test", at: "2026-03-01T10:00:00.000Z" },
        { email: "delegate@example.test", at: "2026-03-02T10:00:00.000Z" },
      ]),
      lifecycle: "OUT_FOR_SIGNATURE",
      rawStatus: "OUT_FOR_SIGNATURE",
    });
    await reconcile(new NextRequest("http://localhost/x", { method: "POST" }), ctx);
    expect(db.tables.appraisal_agreements[0]).toMatchObject({
      employee_signed_at: "2026-03-01T10:00:00.000Z",
      manager_signed_at: null,
      hr_signed_at: null,
    });
  });
});

describe("sign-off tab shows only recorded facts", () => {
  const tab = readFileSync(path.join(process.cwd(), "components/appraisal/SignoffsTab.tsx"), "utf8");

  it("does not claim an expiry or reminder schedule that is never configured in Adobe Sign", () => {
    expect(tab).not.toMatch(/Weekly reminders/);
    expect(tab).not.toMatch(/expires in/i);
    expect(tab).not.toMatch(/30 \* 24 \* 60 \* 60 \* 1000/);
  });

  it("does not build a placeholder signer chain from fixed roles", () => {
    expect(tab).toMatch(/statusData\?\.signerChain \?\? \[\]/);
  });
});
