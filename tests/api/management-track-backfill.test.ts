import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  resolveManagementTrack: vi.fn(),
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getCurrentUser: mocks.getCurrentUser,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/management-track", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/management-track")>()),
  resolveManagementTrack: mocks.resolveManagementTrack,
}));

import { classifyTrackBackfill, loadManagementTrackBackfillPreview, type BackfillFacts } from "@/lib/management-track-backfill";
import { ManagementTrackError } from "@/lib/management-track";
import { GET } from "@/app/api/admin/management-track-backfill/route";

const HR = { id: "u-hr", roles: ["hr"], employee_id: "hr-1" };
const ADMIN = { id: "u-admin", roles: ["admin"], employee_id: "ad-1" };
const EMPLOYEE = { id: "u-emp", roles: ["employee"], employee_id: "emp-1" };

type FactsOverrides = Omit<Partial<BackfillFacts>, "appraisal"> & { appraisal?: Partial<BackfillFacts["appraisal"]> };
const facts = ({ appraisal, ...overrides }: FactsOverrides = {}): BackfillFacts => ({
  signed: false,
  currentFinal: null,
  currentMidyear: null,
  leadershipRated: false,
  hrmis: null,
  ...overrides,
  appraisal: { id: "a-1", status: "IN_PROGRESS", is_management: false, management_track: null, ...appraisal },
});

describe("classifyTrackBackfill", () => {
  it("a signed FINAL is kept as the track even when today's HRMIS disagrees, and the disagreement is shown", () => {
    const c = classifyTrackBackfill(facts({ appraisal: { status: "COMPLETE" }, signed: true, currentFinal: false, hrmis: true }));
    expect(c).toMatchObject({ decision: "PROPOSE", proposed: false, basis: "SIGNED_FINAL", conflicts: ["HRMIS_CURRENT"], signedHistory: true });
  });

  it("agreeing unsigned evidence proposes the track from the strongest source", () => {
    expect(classifyTrackBackfill(facts({ currentMidyear: true, leadershipRated: true, hrmis: true }))).toMatchObject({
      decision: "PROPOSE",
      proposed: true,
      basis: "MIDYEAR",
      conflicts: [],
    });
    expect(classifyTrackBackfill(facts({ appraisal: { status: "PENDING_SIGNOFF" }, currentFinal: false }))).toMatchObject({
      decision: "PROPOSE",
      proposed: false,
      basis: "FINAL",
    });
  });

  it("disagreeing evidence on an unsigned appraisal is AMBIGUOUS with no proposal", () => {
    const c = classifyTrackBackfill(facts({ currentMidyear: false, leadershipRated: true }));
    expect(c).toMatchObject({ decision: "AMBIGUOUS", proposed: null, basis: null, conflicts: ["LEADERSHIP_RATINGS"] });
  });

  it("is_management = false and missing leadership ratings are not evidence", () => {
    expect(classifyTrackBackfill(facts())).toMatchObject({ decision: "NO_EVIDENCE", proposed: null, evidence: [] });
    expect(classifyTrackBackfill(facts({ appraisal: { is_management: true } }))).toMatchObject({
      decision: "PROPOSE",
      proposed: true,
      basis: "IS_MANAGEMENT_FLAG",
    });
  });

  it("a stored track is reported, and flagged when a stored score was calculated on the other track", () => {
    expect(classifyTrackBackfill(facts({ appraisal: { management_track: true }, currentMidyear: true, hrmis: false }))).toMatchObject({
      decision: "ALREADY_SET",
      proposed: true,
      conflicts: [],
    });
    expect(classifyTrackBackfill(facts({ appraisal: { management_track: true }, currentMidyear: false }))).toMatchObject({
      decision: "STORED_CONFLICT",
      proposed: true,
      conflicts: ["MIDYEAR"],
    });
  });
});

function seed() {
  return new FakeSupabase({
    appraisals: [
      { id: "a-draft", employee_id: "e1", status: "DRAFT", review_type: "annual", cycle_id: "c-1", is_management: false, management_track: null },
      { id: "a-cancel", employee_id: "e2", status: "CANCELLED", review_type: "annual", cycle_id: "c-1", is_management: false, management_track: null },
      { id: "a-done", employee_id: "e3", status: "COMPLETE", review_type: "annual", cycle_id: "c-1", is_management: false, management_track: null },
      { id: "a-sign", employee_id: "e4", status: "PENDING_SIGNOFF", review_type: "annual", cycle_id: "c-1", is_management: false, management_track: null },
      { id: "a-lead", employee_id: "e5", status: "MANAGER_REVIEW", review_type: "annual", cycle_id: "c-1", is_management: false, management_track: null },
      { id: "a-none", employee_id: "e6", status: "IN_PROGRESS", review_type: "annual", cycle_id: "c-1", is_management: false, management_track: null },
      { id: "a-set", employee_id: "e7", status: "SELF_ASSESSMENT", review_type: "annual", cycle_id: "c-1", is_management: false, management_track: false },
      { id: "a-other", employee_id: "e8", status: "IN_PROGRESS", review_type: "annual", cycle_id: "c-2", is_management: true, management_track: null },
    ],
    appraisal_score_snapshots: [
      { appraisal_id: "a-done", score_type: "FINAL", is_management_track: true, superseded_at: "2026-05-01" },
      { appraisal_id: "a-done", score_type: "FINAL", is_management_track: false, superseded_at: null },
      { appraisal_id: "a-sign", score_type: "FINAL", is_management_track: true, superseded_at: null },
      { appraisal_id: "a-lead", score_type: "MIDYEAR", is_management_track: false, superseded_at: null },
    ],
    appraisal_agreements: [{ appraisal_id: "a-sign", status: "SIGNED" }],
    evaluation_categories: [
      { id: "cat-lead", category_type: "leadership" },
      { id: "cat-core", category_type: "core" },
    ],
    evaluation_factors: [
      { id: "f-lead", category_id: "cat-lead" },
      { id: "f-core", category_id: "cat-core" },
    ],
    appraisal_factor_ratings: [
      { appraisal_id: "a-lead", factor_id: "f-lead", self_rating_code: "7", manager_rating_code: null },
      { appraisal_id: "a-none", factor_id: "f-core", self_rating_code: "7", manager_rating_code: "8" },
    ],
  });
}

describe("loadManagementTrackBackfillPreview", () => {
  it("covers approved appraisals of the cycle, keeps signed history, ignores superseded scores and writes nothing", async () => {
    const db = seed();
    const preview = await loadManagementTrackBackfillPreview(db as never, { cycleId: "c-1", now: new Date("2026-12-01T00:00:00Z") });
    const byId = Object.fromEntries(preview.candidates.map((c) => [c.appraisalId, c]));
    expect(Object.keys(byId).sort()).toEqual(["a-done", "a-lead", "a-none", "a-set", "a-sign"]);
    expect(byId["a-done"]).toMatchObject({ decision: "PROPOSE", proposed: false, basis: "SIGNED_FINAL" });
    expect(byId["a-sign"]).toMatchObject({ decision: "PROPOSE", proposed: true, basis: "SIGNED_FINAL", signedHistory: true });
    expect(byId["a-lead"]).toMatchObject({ decision: "AMBIGUOUS", conflicts: ["LEADERSHIP_RATINGS"] });
    expect(byId["a-none"]).toMatchObject({ decision: "NO_EVIDENCE" });
    expect(byId["a-set"]).toMatchObject({ decision: "ALREADY_SET", proposed: false });
    expect(preview).toMatchObject({
      readOnly: true,
      cycleId: "c-1",
      hrmisConsulted: false,
      summary: { total: 5, PROPOSE: 2, AMBIGUOUS: 1, NO_EVIDENCE: 1, ALREADY_SET: 1, STORED_CONFLICT: 0, withConflicts: 1 },
    });
    expect(db.writes).toEqual([]);
  });

  it("asks HRMIS only about appraisals without a stored track", async () => {
    const db = seed();
    const hrmis = vi.fn(async (_appraisal: { id: string }) => true);
    await loadManagementTrackBackfillPreview(db as never, { cycleId: "c-1", hrmis });
    expect(hrmis.mock.calls.map(([a]) => a.id).sort()).toEqual(["a-done", "a-lead", "a-none", "a-sign"]);
  });
});

describe("GET /api/admin/management-track-backfill", () => {
  const call = (query = "") =>
    GET({ nextUrl: new URL(`http://localhost/api/admin/management-track-backfill${query}`) } as unknown as NextRequest);
  let db: FakeSupabase;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    db = seed();
    mocks.createClient.mockReturnValue(db);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("is for HR only: anonymous 401, admin without HR and employees 403", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    for (const user of [ADMIN, EMPLOYEE]) {
      mocks.getCurrentUser.mockResolvedValue(user);
      expect((await call()).status, user.id).toBe(403);
    }
  });

  it("returns the read-only preview without consulting HRMIS by default", async () => {
    mocks.getCurrentUser.mockResolvedValue(HR);
    const res = await call("?cycleId=c-2");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ readOnly: true, hrmisConsulted: false, summary: { total: 1, PROPOSE: 1 } });
    expect(body.candidates[0]).toMatchObject({ appraisalId: "a-other", proposed: true, basis: "IS_MANAGEMENT_FLAG" });
    expect(mocks.resolveManagementTrack).not.toHaveBeenCalled();
    expect(db.writes).toEqual([]);
  });

  it("includeHrmis adds today's HRMIS answer; an inconclusive lookup is left out rather than guessed", async () => {
    mocks.getCurrentUser.mockResolvedValue(HR);
    mocks.resolveManagementTrack.mockImplementation(async (a: { id: string }) => {
      if (a.id === "a-none") throw new ManagementTrackError("employee not found in HR");
      return false;
    });
    const body = await (await call("?cycleId=c-1&includeHrmis=true")).json();
    const byId = Object.fromEntries((body.candidates as { appraisalId: string }[]).map((c) => [c.appraisalId, c]));
    expect(body.hrmisConsulted).toBe(true);
    expect(byId["a-none"]).toMatchObject({ decision: "NO_EVIDENCE" });
    expect(byId["a-sign"]).toMatchObject({ proposed: true, basis: "SIGNED_FINAL", conflicts: ["HRMIS_CURRENT"] });
  });
});
