import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";
import type { ProviderAgreementState } from "@/lib/adobe-sign";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getAgreementState: vi.fn(),
  downloadSignedPDF: vi.fn(),
  cancelAgreement: vi.fn(),
  isAdobeSignConfigured: vi.fn(),
  sendNotification: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/adobe-sign", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/adobe-sign")>()),
  getAgreementState: mocks.getAgreementState,
  downloadSignedPDF: mocks.downloadSignedPDF,
  cancelAgreement: mocks.cancelAgreement,
  isAdobeSignConfigured: mocks.isAdobeSignConfigured,
}));
vi.mock("@/lib/notifications", () => ({ sendNotification: mocks.sendNotification }));

import * as v1 from "@/app/api/webhooks/adobe-sign/route";
import * as v2 from "@/app/api/webhooks/adobe-sign-v2/route";
import { ESIGN_SYSTEM_ACTOR } from "@/lib/signoff-agreements";

const CLIENT_ID = "client-abc";
const EMP = "emp@example.test";
const MGR = "mgr@example.test";
const HOD = "hod@example.test";
const T1 = "2026-03-01T10:00:00.000Z";
const T2 = "2026-03-02T11:00:00.000Z";
const T3 = "2026-03-03T12:00:00.000Z";

let db: FakeSupabase;
let uploads: string[];
let uploadError: { message: string } | null;

function agreementRow(overrides: Record<string, unknown> = {}) {
  return {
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
  };
}

function seed({
  agreements = [agreementRow()],
  appraisalStatus = "PENDING_SIGNOFF",
}: { agreements?: Record<string, unknown>[]; appraisalStatus?: string } = {}) {
  db = new FakeSupabase({
    appraisal_agreements: agreements,
    appraisals: [{ id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", status: appraisalStatus }],
    employees: [
      { employee_id: "emp-1", email: EMP, full_name: "Employee One" },
      { employee_id: "mgr-1", email: MGR, full_name: "Manager One" },
      { employee_id: "hod-1", email: HOD, full_name: "Head One" },
    ],
    appraisal_timeline: [],
    appraisal_audit: [],
  });
  uploads = [];
  uploadError = null;
  Object.assign(db, {
    storage: {
      from: (bucket: string) => ({
        upload: vi.fn(async (path: string) => {
          if (uploadError) return { error: uploadError };
          uploads.push(`${bucket}:${path}`);
          return { error: null };
        }),
        createSignedUrl: vi.fn(async (path: string) => ({ data: { signedUrl: `https://signed/${path}` } })),
      }),
    },
  });
  mocks.createClient.mockReturnValue(db);
}

type P = { email: string; at?: string | null; completed?: boolean };
function state(lifecycle: ProviderAgreementState["lifecycle"], participants: P[], decline: ProviderAgreementState["decline"] = null): ProviderAgreementState {
  return {
    lifecycle,
    rawStatus: lifecycle,
    participants: participants.map((p, i) => ({
      order: i + 1,
      email: p.email,
      completedAt: p.at ?? null,
      completed: p.completed ?? Boolean(p.at),
    })),
    decline,
  };
}
const fullySigned = () => state("SIGNED", [{ email: EMP, at: T1 }, { email: MGR, at: T2 }, { email: HOD, at: T3 }]);

function request(
  method: "GET" | "POST",
  body: unknown,
  { clientId = CLIENT_ID as string | null, query = "", raw }: { clientId?: string | null; query?: string; raw?: string } = {}
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (clientId) headers["X-AdobeSign-ClientId"] = clientId;
  return new NextRequest(`http://localhost/api/webhooks/adobe-sign${query}`, {
    method,
    headers,
    body: method === "POST" ? (raw ?? JSON.stringify(body)) : undefined,
  });
}
const event = (name: string, agreementId = "adobe-1", extra: Record<string, unknown> = {}) => ({
  webhookNotificationId: `n-${name}`,
  event: name,
  agreement: { id: agreementId, status: "SIGNED" },
  ...extra,
});

const appraisalStatus = () => db.tables.appraisals[0].status;
const agreement = (id = "ag-1") => db.tables.appraisal_agreements.find((r) => r.id === id)!;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubEnv("ADOBE_SIGN_WEBHOOK_CLIENT_IDS", `other-app, ${CLIENT_ID}`);
  vi.stubEnv("ADOBE_SIGN_WEBHOOK_URL_TOKEN", "");
  mocks.isAdobeSignConfigured.mockReturnValue(true);
  mocks.downloadSignedPDF.mockResolvedValue(Buffer.from("%PDF"));
  mocks.cancelAgreement.mockResolvedValue(undefined);
  mocks.sendNotification.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  seed();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each([
  ["/api/webhooks/adobe-sign", v1],
  ["/api/webhooks/adobe-sign-v2 (legacy URL)", v2],
] as const)("%s — webhook identity", (_name, route) => {
  it("verification of intent echoes a recognised client id in the header and body", async () => {
    const res = await route.GET(request("GET", null));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-AdobeSign-ClientId")).toBe(CLIENT_ID);
    expect(await res.json()).toEqual({ xAdobeSignClientId: CLIENT_ID });
  });

  it.each([
    ["missing", null, 401],
    ["unrecognised", "attacker-app", 403],
  ])("refuses a %s client id without echoing it or processing anything", async (_label, clientId, status) => {
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    for (const res of [
      await route.GET(request("GET", null, { clientId })),
      await route.POST(request("POST", event("AGREEMENT_WORKFLOW_COMPLETED"), { clientId })),
    ]) {
      expect(res.status).toBe(status);
      expect(res.headers.get("X-AdobeSign-ClientId")).toBeNull();
    }
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
  });

  it("fails closed (503, no echo) when no client id is configured", async () => {
    vi.stubEnv("ADOBE_SIGN_WEBHOOK_CLIENT_IDS", "");
    const res = await route.POST(request("POST", event("AGREEMENT_WORKFLOW_COMPLETED")));
    expect(res.status).toBe(503);
    expect(res.headers.get("X-AdobeSign-ClientId")).toBeNull();
    expect((await route.GET(request("GET", null))).status).toBe(503);
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
  });

  it("returns 503 without processing when the Adobe integration key or database credentials are missing", async () => {
    mocks.isAdobeSignConfigured.mockReturnValue(false);
    const res = await route.POST(request("POST", event("AGREEMENT_WORKFLOW_COMPLETED")));
    expect(res.status).toBe(503);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    mocks.isAdobeSignConfigured.mockReturnValue(true);
    expect((await route.POST(request("POST", event("AGREEMENT_WORKFLOW_COMPLETED")))).status).toBe(503);
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
  });

  it("fails closed in production when the URL token is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ADOBE_SIGN_WEBHOOK_URL_TOKEN", "");
    const res = await route.POST(request("POST", event("AGREEMENT_WORKFLOW_COMPLETED")));
    expect(res.status).toBe(503);
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
  });

  it("requires the URL token when one is configured", async () => {
    vi.stubEnv("ADOBE_SIGN_WEBHOOK_URL_TOKEN", "url-secret");
    mocks.getAgreementState.mockResolvedValue(state("OUT_FOR_SIGNATURE", [{ email: EMP }]));
    expect((await route.GET(request("GET", null))).status).toBe(401);
    expect((await route.GET(request("GET", null, { query: "?token=wrong" }))).status).toBe(401);
    expect((await route.POST(request("POST", event("AGREEMENT_ACTION_COMPLETED"), { query: "?token=wrong" }))).status).toBe(401);
    expect((await route.GET(request("GET", null, { query: "?token=url-secret" }))).status).toBe(200);
    expect((await route.POST(request("POST", event("AGREEMENT_ACTION_COMPLETED"), { query: "?token=url-secret" }))).status).toBe(200);
  });

  it("rejects malformed and oversized requests", async () => {
    expect((await route.POST(request("POST", null, { raw: "{not json" }))).status).toBe(400);
    expect((await route.POST(request("POST", null, { raw: "[1,2]" }))).status).toBe(400);
    const big = JSON.stringify({ event: "AGREEMENT_WORKFLOW_COMPLETED", padding: "x".repeat(300 * 1024) });
    expect((await route.POST(request("POST", null, { raw: big }))).status).toBe(413);
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
  });

  it("acknowledges events it does not handle without calling Adobe", async () => {
    const res = await route.POST(request("POST", event("AGREEMENT_EMAIL_VIEWED")));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ignored: true });
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
  });

  it("acknowledges an unknown agreement id without changing anything", async () => {
    const res = await route.POST(request("POST", event("AGREEMENT_WORKFLOW_COMPLETED", "adobe-unknown")));
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe("unknown_agreement");
    expect(mocks.getAgreementState).not.toHaveBeenCalled();
    expect(db.writes).toEqual([]);
  });
});

describe.each([
  ["/api/webhooks/adobe-sign", v1],
  ["/api/webhooks/adobe-sign-v2 (legacy URL)", v2],
] as const)("%s — agreement lifecycle", (_name, route) => {
  const post = (body: unknown) => route.POST(request("POST", body));

  it("completes sign-off only after Adobe confirms every signature, and audits the system transition", async () => {
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    const res = await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-AdobeSign-ClientId")).toBe(CLIENT_ID);
    expect(appraisalStatus()).toBe("HR_REVIEW");
    expect(agreement()).toMatchObject({
      status: "SIGNED",
      employee_signed_at: T1,
      manager_signed_at: T2,
      hr_signed_at: T3,
      signed_pdf_path: "a-1/signed-ag-1.pdf",
    });
    expect(uploads).toEqual(["appraisal-pdfs:a-1/signed-ag-1.pdf"]);
    expect(db.tables.appraisal_timeline).toEqual([
      expect.objectContaining({ from_status: "PENDING_SIGNOFF", to_status: "HR_REVIEW", changed_by: ESIGN_SYSTEM_ACTOR }),
    ]);
    const statusAudit = db.tables.appraisal_audit.filter((a) => a.action_type === "status_change");
    expect(statusAudit).toEqual([
      expect.objectContaining({ actor_id: null, detail: expect.objectContaining({ actor: ESIGN_SYSTEM_ACTOR, to_status: "HR_REVIEW" }) }),
    ]);
    const recipients = mocks.sendNotification.mock.calls.map((c) => c[0].recipientEmployeeId).sort();
    expect(recipients).toEqual(["emp-1", "hod-1", "mgr-1"]);
    expect(mocks.sendNotification.mock.calls.every((c) => c[0].type === "SIGNOFF_COMPLETE")).toBe(true);
  });

  it("ignores a completion event Adobe does not confirm (forged or premature)", async () => {
    mocks.getAgreementState.mockResolvedValue(state("OUT_FOR_SIGNATURE", [{ email: EMP, at: T1 }, { email: MGR }, { email: HOD }]));
    await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
    expect(agreement().status).toBe("OUT_FOR_SIGNATURE");
    expect(mocks.downloadSignedPDF).not.toHaveBeenCalled();
  });

  it("refuses HR_REVIEW when Adobe reports SIGNED but a required signer has not completed", async () => {
    mocks.getAgreementState.mockResolvedValue(state("SIGNED", [{ email: EMP, at: T1 }, { email: MGR, at: T2 }, { email: HOD }]));
    const res = await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect((await res.json()).outcome).toBe("incomplete_signatures");
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
    expect(agreement().status).toBe("OUT_FOR_SIGNATURE");
    expect(db.tables.appraisal_audit.some((a) => String(a.summary).includes("could not be confirmed"))).toBe(true);
  });

  it("refuses HR_REVIEW when the first signer is not the appraisal's employee", async () => {
    mocks.getAgreementState.mockResolvedValue(state("SIGNED", [{ email: "someone@example.test", at: T1 }, { email: HOD, at: T3 }]));
    await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
  });

  it("records signatures from Adobe's participant data, not the payload email", async () => {
    mocks.getAgreementState.mockResolvedValue(state("OUT_FOR_SIGNATURE", [{ email: EMP, at: T1 }, { email: MGR }, { email: HOD }]));
    await post(event("AGREEMENT_ACTION_COMPLETED", "adobe-1", { participantUserEmail: HOD, actingUserEmail: HOD }));
    expect(agreement()).toMatchObject({ employee_signed_at: T1, manager_signed_at: null, hr_signed_at: null });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    expect(mocks.sendNotification.mock.calls[0][0]).toMatchObject({ recipientEmployeeId: "mgr-1", type: "SIGNOFF_ACTION_REQUIRED" });
  });

  it("a duplicate delivery of the same event is a no-op: one transition, one PDF, one set of notifications", async () => {
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    const notified = mocks.sendNotification.mock.calls.length;
    const res = await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe("no_change");
    expect(db.tables.appraisal_timeline).toHaveLength(1);
    expect(mocks.downloadSignedPDF).toHaveBeenCalledTimes(1);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(notified);
  });

  it("concurrent deliveries of the same completion apply the transition once", async () => {
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    const results = await Promise.all([post(event("AGREEMENT_WORKFLOW_COMPLETED")), post(event("AGREEMENT_WORKFLOW_COMPLETED"))]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(appraisalStatus()).toBe("HR_REVIEW");
    expect(db.tables.appraisal_timeline).toHaveLength(1);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(3);
  });

  it("an out-of-order participant event after completion changes nothing", async () => {
    seed({
      agreements: [agreementRow({ status: "SIGNED", employee_signed_at: T1, manager_signed_at: T2, hr_signed_at: T3, signed_pdf_path: "p" })],
      appraisalStatus: "HR_REVIEW",
    });
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    await post(event("AGREEMENT_ACTION_COMPLETED"));
    expect(appraisalStatus()).toBe("HR_REVIEW");
    expect(db.tables.appraisal_timeline).toHaveLength(0);
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("a late decline cannot move a completed appraisal back to MANAGER_REVIEW", async () => {
    seed({ appraisalStatus: "COMPLETE" });
    mocks.getAgreementState.mockResolvedValue(state("DECLINED", [{ email: EMP }], { email: EMP, reason: "late", at: T1 }));
    await post(event("AGREEMENT_REJECTED"));
    expect(appraisalStatus()).toBe("COMPLETE");
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("a decline confirmed by Adobe returns the appraisal to the manager with Adobe's decline details", async () => {
    mocks.getAgreementState.mockResolvedValue(
      state("DECLINED", [{ email: EMP }, { email: MGR }, { email: HOD }], { email: EMP, reason: "Rating disputed", at: T2 })
    );
    await post(event("AGREEMENT_REJECTED", "adobe-1", { participantUserEmail: "forged@example.test" }));
    expect(appraisalStatus()).toBe("MANAGER_REVIEW");
    expect(agreement()).toMatchObject({ status: "DECLINED", declined_by_email: EMP, decline_reason: "Rating disputed", declined_at: T2 });
    expect(db.tables.appraisal_timeline[0]).toMatchObject({ to_status: "MANAGER_REVIEW", changed_by: ESIGN_SYSTEM_ACTOR });
    expect(mocks.sendNotification.mock.calls.map((c) => [c[0].recipientEmployeeId, c[0].type])).toEqual([["mgr-1", "SIGNOFF_DECLINED"]]);
  });

  it("an expired agreement returns the appraisal to the manager and notifies the final signer", async () => {
    mocks.getAgreementState.mockResolvedValue(state("EXPIRED", [{ email: EMP, at: T1 }, { email: MGR }, { email: HOD }]));
    await post(event("AGREEMENT_EXPIRED"));
    expect(appraisalStatus()).toBe("MANAGER_REVIEW");
    expect(agreement().status).toBe("EXPIRED");
    expect(mocks.sendNotification.mock.calls.map((c) => [c[0].recipientEmployeeId, c[0].type])).toEqual([["hod-1", "SIGNOFF_EXPIRED"]]);
  });

  it("an agreement recalled in Adobe returns the appraisal to the manager instead of leaving it stuck", async () => {
    mocks.getAgreementState.mockResolvedValue(state("CANCELLED", [{ email: EMP }]));
    await post(event("AGREEMENT_RECALLED"));
    expect(appraisalStatus()).toBe("MANAGER_REVIEW");
    expect(agreement().status).toBe("CANCELLED");
  });

  it("a superseded agreement cannot advance the appraisal, even if Adobe reports it signed", async () => {
    seed({
      agreements: [
        agreementRow({ id: "ag-0", adobe_agreement_id: "adobe-0", status: "CANCELLED", created_at: "2026-01-01T00:00:00.000Z" }),
        agreementRow(),
      ],
    });
    mocks.getAgreementState.mockResolvedValue(state("SIGNED", [{ email: EMP, at: T1 }, { email: HOD, at: T3 }]));
    const res = await post(event("AGREEMENT_WORKFLOW_COMPLETED", "adobe-0"));
    expect((await res.json()).outcome).toBe("conflict");
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
    expect(agreement("ag-0").status).toBe("CANCELLED");
    expect(mocks.downloadSignedPDF).not.toHaveBeenCalled();
    expect(db.tables.appraisal_audit.some((a) => String(a.summary).includes("superseded agreement"))).toBe(true);
  });

  it("a delayed decline for a superseded agreement cannot revert the current sign-off", async () => {
    seed({
      agreements: [
        agreementRow({ id: "ag-0", adobe_agreement_id: "adobe-0", status: "OUT_FOR_SIGNATURE", created_at: "2026-01-01T00:00:00.000Z" }),
        agreementRow(),
      ],
    });
    mocks.getAgreementState.mockResolvedValue(state("DECLINED", [{ email: EMP }], { email: EMP, reason: null, at: T1 }));
    const res = await post(event("AGREEMENT_REJECTED", "adobe-0"));
    expect((await res.json()).outcome).toBe("obsolete_agreement");
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
    expect(agreement("ag-1").status).toBe("OUT_FOR_SIGNATURE");
    expect(agreement("ag-0").status).toBe("DECLINED");
  });

  it("an agreement cancelled here (for example after a dispute) cannot complete sign-off if Adobe still finishes it", async () => {
    seed({ agreements: [agreementRow({ status: "CANCELLED" })], appraisalStatus: "MANAGER_REVIEW" });
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    const res = await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect((await res.json()).outcome).toBe("conflict");
    expect(appraisalStatus()).toBe("MANAGER_REVIEW");
    expect(agreement().status).toBe("CANCELLED");
  });

  it("a signed agreement cannot complete an appraisal that is no longer awaiting sign-off", async () => {
    seed({ appraisalStatus: "MANAGER_REVIEW" });
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect(appraisalStatus()).toBe("MANAGER_REVIEW");
    expect(db.tables.appraisal_audit.some((a) => String(a.summary).includes("while the appraisal was MANAGER_REVIEW"))).toBe(true);
  });

  it("returns 500 (so Adobe retries) when Adobe cannot be reached, without changing state", async () => {
    mocks.getAgreementState.mockRejectedValue(new Error("network"));
    const res = await post(event("AGREEMENT_WORKFLOW_COMPLETED"));
    expect(res.status).toBe(500);
    expect(res.headers.get("X-AdobeSign-ClientId")).toBe(CLIENT_ID);
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
    expect(agreement().status).toBe("OUT_FOR_SIGNATURE");
  });

  it("returns 500 and changes nothing when the signed PDF cannot be stored; the retry completes", async () => {
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    uploadError = { message: "storage down" };
    expect((await post(event("AGREEMENT_WORKFLOW_COMPLETED"))).status).toBe(500);
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
    expect(agreement().status).toBe("OUT_FOR_SIGNATURE");
    uploadError = null;
    expect((await post(event("AGREEMENT_WORKFLOW_COMPLETED"))).status).toBe(200);
    expect(appraisalStatus()).toBe("HR_REVIEW");
  });

  it("recovers when the appraisal moved but the agreement update failed: the retry finishes without a second transition", async () => {
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    const realFrom = db.from.bind(db);
    let failNext = true;
    vi.spyOn(db, "from").mockImplementation((table: string) => {
      const q = realFrom(table);
      if (table !== "appraisal_agreements" || !failNext) return q;
      const realUpdate = q.update.bind(q);
      return Object.assign(q, {
        update: (payload: Record<string, unknown>) => {
          if (payload.status === "SIGNED" && failNext) {
            failNext = false;
            return { eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: "db down" } }) }) }) };
          }
          return realUpdate(payload);
        },
      });
    });
    expect((await post(event("AGREEMENT_WORKFLOW_COMPLETED"))).status).toBe(500);
    expect(appraisalStatus()).toBe("HR_REVIEW");
    expect(agreement().status).toBe("OUT_FOR_SIGNATURE");
    const notified = mocks.sendNotification.mock.calls.length;

    expect((await post(event("AGREEMENT_WORKFLOW_COMPLETED"))).status).toBe(200);
    expect(agreement().status).toBe("SIGNED");
    expect(db.tables.appraisal_timeline).toHaveLength(1);
    expect(mocks.sendNotification).toHaveBeenCalledTimes(notified);
  });

  it("returns 500 when the status transition cannot be written; the agreement stays open for the retry", async () => {
    mocks.getAgreementState.mockResolvedValue(fullySigned());
    const realTransition = db.rpcHandlers.transition_appraisal_status;
    let failNext = true;
    db.rpcHandlers.transition_appraisal_status = (args, d) => {
      if (args.p_to_status === "HR_REVIEW" && failNext) {
        failNext = false;
        return { data: null, error: { message: "db down", code: "XX000" } };
      }
      return realTransition(args, d);
    };
    expect((await post(event("AGREEMENT_WORKFLOW_COMPLETED"))).status).toBe(500);
    expect(appraisalStatus()).toBe("PENDING_SIGNOFF");
    expect(agreement().status).toBe("OUT_FOR_SIGNATURE");
    expect((await post(event("AGREEMENT_WORKFLOW_COMPLETED"))).status).toBe(200);
    expect(appraisalStatus()).toBe("HR_REVIEW");
    expect(agreement().status).toBe("SIGNED");
  });
});
