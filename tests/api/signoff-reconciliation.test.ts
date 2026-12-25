import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getCurrentUser: mocks.getCurrentUser,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import { findSignoffInterventions } from "@/lib/signoff-reconciliation";
import { GET } from "@/app/api/admin/signoff-reconciliation/route";

const NOW = new Date("2026-03-01T12:00:00.000Z");
const HOURS_AGO = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const HR = { id: "hr-user", roles: ["hr"], employee_id: "hr-1" };

function build(tables: Partial<Record<"appraisals" | "appraisal_agreements" | "appraisal_timeline" | "appraisal_audit", Record<string, unknown>[]>>) {
  return new FakeSupabase({
    appraisals: [],
    appraisal_agreements: [],
    appraisal_timeline: [],
    appraisal_audit: [],
    ...tables,
  });
}

const claim = (appraisalId: string, at: string) => ({ appraisal_id: appraisalId, to_status: "PENDING_SIGNOFF", changed_at: at });
const agreement = (appraisalId: string, adobeId: string, status: string, createdAt: string) => ({
  appraisal_id: appraisalId,
  adobe_agreement_id: adobeId,
  status,
  created_at: createdAt,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("findSignoffInterventions", () => {
  it("flags a stale sign-off claim with no agreement (process stopped between claim and Adobe)", async () => {
    const db = build({
      appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }],
      appraisal_timeline: [claim("a-1", HOURS_AGO(3))],
    });
    const found = await findSignoffInterventions(db as never, { now: NOW });
    expect(found).toEqual([
      expect.objectContaining({ issue: "claim_without_agreement", appraisalId: "a-1", providerAgreementId: null, since: HOURS_AGO(3) }),
    ]);
    expect(found[0].action).toMatch(/Cancel sign-off/);
    expect(found[0].action).toMatch(/external id/);
  });

  it("leaves a claim alone while a submission may still be in progress", async () => {
    const db = build({
      appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }],
      appraisal_timeline: [claim("a-1", new Date(NOW.getTime() - 60_000).toISOString())],
    });
    expect(await findSignoffInterventions(db as never, { now: NOW })).toEqual([]);
  });

  it("treats a resubmission claim made after the last agreement closed as a claim without agreement", async () => {
    const db = build({
      appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }],
      appraisal_agreements: [agreement("a-1", "adobe-old", "CANCELLED", HOURS_AGO(48))],
      appraisal_timeline: [claim("a-1", HOURS_AGO(50)), claim("a-1", HOURS_AGO(2))],
    });
    const [only] = await findSignoffInterventions(db as never, { now: NOW });
    expect(only).toMatchObject({ issue: "claim_without_agreement", since: HOURS_AGO(2) });
  });

  it("flags a closed agreement whose appraisal stayed in PENDING_SIGNOFF", async () => {
    const db = build({
      appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }],
      appraisal_agreements: [agreement("a-1", "adobe-1", "DECLINED", HOURS_AGO(5))],
      appraisal_timeline: [claim("a-1", HOURS_AGO(6))],
    });
    const [only] = await findSignoffInterventions(db as never, { now: NOW });
    expect(only).toMatchObject({ issue: "closed_agreement_still_pending", providerAgreementId: "adobe-1" });
  });

  it("flags a fully signed agreement whose appraisal did not advance, pointing to Sync rather than cancellation", async () => {
    const db = build({
      appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }],
      appraisal_agreements: [agreement("a-1", "adobe-1", "SIGNED", HOURS_AGO(5))],
      appraisal_timeline: [claim("a-1", HOURS_AGO(6))],
    });
    const [only] = await findSignoffInterventions(db as never, { now: NOW });
    expect(only).toMatchObject({ issue: "completed_not_advanced", providerAgreementId: "adobe-1" });
    expect(only.action).toMatch(/Sync with Adobe Sign/);
    expect(only.action).not.toMatch(/Cancel/);
  });

  it("does not flag a healthy open sign-off", async () => {
    const db = build({
      appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }],
      appraisal_agreements: [agreement("a-1", "adobe-1", "OUT_FOR_SIGNATURE", HOURS_AGO(5))],
      appraisal_timeline: [claim("a-1", HOURS_AGO(6))],
    });
    expect(await findSignoffInterventions(db as never, { now: NOW })).toEqual([]);
  });

  it("flags agreements still out for signature after the appraisal left sign-off, and duplicates", async () => {
    const db = build({
      appraisals: [
        { id: "a-1", status: "MANAGER_REVIEW" },
        { id: "a-2", status: "PENDING_SIGNOFF" },
      ],
      appraisal_agreements: [
        agreement("a-1", "adobe-stale", "OUT_FOR_SIGNATURE", HOURS_AGO(10)),
        agreement("a-2", "adobe-x", "OUT_FOR_SIGNATURE", HOURS_AGO(4)),
        agreement("a-2", "adobe-y", "OUT_FOR_SIGNATURE", HOURS_AGO(3)),
      ],
      appraisal_timeline: [claim("a-2", HOURS_AGO(5))],
    });
    const found = await findSignoffInterventions(db as never, { now: NOW });
    expect(found).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ issue: "open_agreement_outside_signoff", appraisalId: "a-1", appraisalStatus: "MANAGER_REVIEW", providerAgreementId: "adobe-stale" }),
        expect.objectContaining({ issue: "multiple_open_agreements", appraisalId: "a-2" }),
      ])
    );
    expect(found).toHaveLength(2);
  });

  it("lists Adobe agreements the system could neither record nor withdraw", async () => {
    const db = build({
      appraisal_audit: [
        { appraisal_id: "a-1", action_type: "esignature", acted_at: HOURS_AGO(1), detail: { provider_agreement_id: "adobe-orphan", withdrawn: false } },
        { appraisal_id: "a-1", action_type: "esignature", acted_at: HOURS_AGO(1), detail: { provider_agreement_id: "adobe-withdrawn", withdrawn: true } },
        { appraisal_id: "a-1", action_type: "transition", acted_at: HOURS_AGO(1), detail: { withdrawn: false } },
      ],
    });
    const found = await findSignoffInterventions(db as never, { now: NOW });
    expect(found).toEqual([expect.objectContaining({ issue: "unrecorded_provider_agreement", providerAgreementId: "adobe-orphan" })]);
  });

  it("reads only: no inserts, updates or deletes", async () => {
    const db = build({
      appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }],
      appraisal_timeline: [claim("a-1", HOURS_AGO(3))],
    });
    const before = JSON.stringify(db.tables);
    await findSignoffInterventions(db as never, { now: NOW });
    expect(JSON.stringify(db.tables)).toBe(before);
  });
});

describe("GET /api/admin/signoff-reconciliation", () => {
  it("is limited to HR and admin", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "u-1", roles: ["manager"], employee_id: "m-1" });
    expect((await GET()).status).toBe(403);
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("returns the interventions to HR", async () => {
    mocks.getCurrentUser.mockResolvedValue(HR);
    mocks.createClient.mockReturnValue(
      build({ appraisals: [{ id: "a-1", status: "PENDING_SIGNOFF" }], appraisal_timeline: [claim("a-1", "2020-01-01T00:00:00.000Z")] })
    );
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.interventions).toEqual([expect.objectContaining({ issue: "claim_without_agreement", appraisalId: "a-1" })]);
  });

  it("fails closed with a generic message when the server is not configured", async () => {
    mocks.getCurrentUser.mockResolvedValue(HR);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const res = await GET();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|service-key/);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
