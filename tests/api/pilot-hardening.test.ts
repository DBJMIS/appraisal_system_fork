import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  sendNotification: vi.fn(),
  resolveManagerAccessForAppraisal: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: (u: { id?: string } | null) => u?.id === "placeholder",
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/notifications", () => ({ sendNotification: mocks.sendNotification }));
vi.mock("@/lib/hrmis-approval-auth", () => ({ resolveDepartmentHeadSystemUserId: vi.fn().mockResolvedValue("hod-1") }));
vi.mock("@/lib/appraisal-test-bypass", () => ({ allowAppraisalTestBypass: () => false }));
vi.mock("@/lib/appraisal-manager-access", async (orig) => ({
  ...(await orig<object>()),
  resolveManagerAccessForAppraisal: mocks.resolveManagerAccessForAppraisal,
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: () => { throw new Error("NOT_FOUND"); } }));

import { transitionStatus } from "@/lib/appraisal-workflow";
import { POST as saveWorkplan } from "@/app/api/appraisals/[id]/workplan/route";
import { POST as requestChanges } from "@/app/api/appraisals/[id]/request-changes/route";
import { GET as listEvidence } from "@/app/api/appraisals/[id]/workplan/[itemId]/evidence/route";
import { GET as achieveitPlans } from "@/app/api/achieveit/plans/route";
import { POST as send360Notifications } from "@/app/api/feedback/cycles/[id]/send-notifications/route";
import HrLayout from "@/app/hr/layout";

const EMPLOYEE = { id: "u-emp", roles: ["employee"], employee_id: "emp-1" };
const MANAGER = { id: "u-mgr", roles: ["manager"], employee_id: "mgr-1" };
const HR = { id: "u-hr", roles: ["hr"], employee_id: null };

let db: FakeSupabase;
let signedUrls: string[];
let consoleSpies: { mockRestore: () => void }[] = [];

function seedDb(tables: Record<string, Record<string, unknown>[]>) {
  db = new FakeSupabase(tables);
  signedUrls = [];
  Object.assign(db, {
    storage: {
      from: (bucket: string) => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        createSignedUrl: vi.fn(async (path: string) => {
          signedUrls.push(`${bucket}:${path}`);
          return { data: { signedUrl: `https://signed/${bucket}/${path}` } };
        }),
        remove: vi.fn().mockResolvedValue({ error: null }),
      }),
    },
  });
  mocks.createClient.mockReturnValue(db);
}

const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/test", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  mocks.resolveManagerAccessForAppraisal.mockResolvedValue({ hasManagerAccess: false });
  mocks.sendNotification.mockResolvedValue(undefined);
  consoleSpies = [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "log").mockImplementation(() => {}),
  ];
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const spy of consoleSpies) spy.mockRestore();
});

describe("transitionStatus — atomic transitions", () => {
  beforeEach(() => {
    seedDb({
      appraisals: [{ id: "a-1", status: "HR_REVIEW" }],
      appraisal_timeline: [],
      appraisal_audit: [],
    });
  });

  it("applies a valid transition once, with timeline and audit, through the single database function", async () => {
    const res = await transitionStatus(db as never, "a-1", "COMPLETE", "u-hr", "Closed by HR", { expectedFrom: "HR_REVIEW" });
    expect(res.error).toBeNull();
    expect(db.tables.appraisals[0].status).toBe("COMPLETE");
    expect(db.tables.appraisal_timeline).toHaveLength(1);
    expect(db.tables.appraisal_audit).toHaveLength(1);
    // the status, timeline and audit rows are written in one transaction by transition_appraisal_status (0082)
    expect(db.rpcCalls.map((c) => c.name)).toEqual(["transition_appraisal_status"]);
    expect(db.rpcCalls[0].args).toMatchObject({ p_appraisal_id: "a-1", p_expected_from: "HR_REVIEW", p_to_status: "COMPLETE" });
  });

  it("reports a missing database function as unavailable instead of writing anything", async () => {
    delete (db.rpcHandlers as Record<string, unknown>).transition_appraisal_status;
    const res = await transitionStatus(db as never, "a-1", "COMPLETE", "u-hr", undefined, { expectedFrom: "HR_REVIEW" });
    expect(res.code).toBe("WORKFLOW_UNAVAILABLE");
    expect(db.tables.appraisals[0].status).toBe("HR_REVIEW");
    expect(db.writes).toEqual([]);
  });

  it("a request that lost the race changes nothing and writes no history", async () => {
    // Another request already completed the same transition.
    db.tables.appraisals[0].status = "COMPLETE";
    const res = await transitionStatus(db as never, "a-1", "COMPLETE", "u-hr", undefined, { expectedFrom: "HR_REVIEW" });
    expect(res.code).toBe("STATUS_MISMATCH");
    expect(res.error).toMatch(/updated by someone else/);
    expect(db.tables.appraisal_timeline).toHaveLength(0);
    expect(db.tables.appraisal_audit).toHaveLength(0);
  });

  it("still rejects transitions outside the workflow map", async () => {
    const res = await transitionStatus(db as never, "a-1", "DRAFT", "u-hr", undefined, { expectedFrom: "HR_REVIEW" });
    expect(res.code).toBe("INVALID_TRANSITION");
    expect(db.tables.appraisals[0].status).toBe("HR_REVIEW");
    expect(db.writes).toEqual([]);
  });
});

function seedWorkplan(status: string) {
  seedDb({
    appraisals: [
      { id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", status },
      { id: "a-2", employee_id: "emp-2", manager_employee_id: "mgr-2", status: "DRAFT" },
    ],
    workplans: [
      { id: "wp-1", appraisal_id: "a-1" },
      { id: "wp-2", appraisal_id: "a-2" },
    ],
    workplan_items: [
      { id: "it-1", workplan_id: "wp-1", weight: 100, major_task: "Mine" },
      { id: "it-2", workplan_id: "wp-2", weight: 100, major_task: "Someone else's" },
    ],
  });
}

const saveBody = (workplanId: string, items: unknown[], idsToDelete: string[] = []) =>
  json({ workplanId, items, idsToDelete });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("POST /api/appraisals/[id]/workplan — scope and lock", () => {
  it.each(["PENDING_SIGNOFF", "HR_REVIEW", "COMPLETE"])("refuses changes once the appraisal is %s", async (status) => {
    seedWorkplan(status);
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await saveWorkplan(saveBody("wp-1", [{ id: "it-1", weight: 100, actual_result: 99 }]), ctx("a-1"));
    expect(res.status).toBe(409);
    expect(db.tables.workplan_items.find((r) => r.id === "it-1")?.actual_result).toBeUndefined();
  });

  it("refuses a workplanId that belongs to another appraisal", async () => {
    seedWorkplan("DRAFT");
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await saveWorkplan(saveBody("wp-2", [{ id: "new-1", weight: 100 }]), ctx("a-1"));
    expect(res.status).toBe(404);
    expect(db.tables.workplan_items).toHaveLength(2);
  });

  it("cannot delete or overwrite items from another appraisal's workplan", async () => {
    seedWorkplan("DRAFT");
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await saveWorkplan(
      saveBody("wp-1", [{ id: "it-2", weight: 100, major_task: "Hijacked" }], ["it-2"]),
      ctx("a-1")
    );
    // an id from another workplan is refused outright rather than silently skipped
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("STALE_WORKPLAN");
    const foreign = db.tables.workplan_items.find((r) => r.id === "it-2");
    expect(foreign).toMatchObject({ workplan_id: "wp-2", major_task: "Someone else's" });
  });

  it("still saves the employee's own workplan in an editable status", async () => {
    seedWorkplan("SELF_ASSESSMENT");
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await saveWorkplan(saveBody("wp-1", [{ id: "it-1", weight: 100, actual_result: 80 }]), ctx("a-1"));
    expect(res.status).toBe(200);
    expect(db.tables.workplan_items.find((r) => r.id === "it-1")).toMatchObject({ actual_result: 80, points: 80 });
  });

  it("refuses plan changes during self-assessment and writes nothing", async () => {
    seedWorkplan("SELF_ASSESSMENT");
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await saveWorkplan(saveBody("wp-1", [{ id: "it-1", weight: 50, actual_result: 80 }]), ctx("a-1"));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "FIELD_LOCKED", fields: ["weight"] });
    expect(db.tables.workplan_items.find((r) => r.id === "it-1")).toMatchObject({ weight: 100 });
    expect(db.tables.workplan_items.find((r) => r.id === "it-1")?.actual_result).toBeUndefined();
  });

  it("refuses results from anyone but the employee during self-assessment", async () => {
    seedWorkplan("SELF_ASSESSMENT");
    mocks.getCurrentUser.mockResolvedValue(MANAGER);
    mocks.resolveManagerAccessForAppraisal.mockResolvedValue({ hasManagerAccess: true, isPrimaryManager: true });
    const res = await saveWorkplan(saveBody("wp-1", [{ id: "it-1", actual_result: 10 }]), ctx("a-1"));
    expect(res.status).toBe(403);
    expect(db.tables.workplan_items.find((r) => r.id === "it-1")?.actual_result).toBeUndefined();
  });
});

describe("POST /api/appraisals/[id]/request-changes", () => {
  it("clears earlier approvals so the revised workplan needs both approvals again", async () => {
    seedDb({
      appraisals: [{ id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", status: "PENDING_APPROVAL" }],
      appraisal_approvals: [
        { id: "ap-1", appraisal_id: "a-1", role: "EMPLOYEE" },
        { id: "ap-x", appraisal_id: "a-other", role: "EMPLOYEE" },
      ],
      appraisal_timeline: [],
      appraisal_audit: [],
    });
    mocks.getCurrentUser.mockResolvedValue(MANAGER);
    mocks.resolveManagerAccessForAppraisal.mockResolvedValue({ hasManagerAccess: true });
    const res = await requestChanges(json({ reason: "Adjust weights" }), ctx("a-1"));
    expect(res.status).toBe(200);
    expect(db.tables.appraisals[0].status).toBe("DRAFT");
    expect(db.tables.appraisal_approvals.map((r) => r.id)).toEqual(["ap-x"]);
  });
});

describe("GET evidence — storage path guard", () => {
  it("only signs files in the evidence bucket under the appraisal's own prefix", async () => {
    seedDb({
      appraisals: [{ id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", division_id: null, status: "SELF_ASSESSMENT" }],
      workplans: [{ id: "wp-1", appraisal_id: "a-1" }],
      workplan_items: [{ id: "it-1", workplan_id: "wp-1", weight: 100 }],
      workplan_item_evidence: [
        { id: "ev-1", appraisal_id: "a-1", workplan_item_id: "it-1", evidence_type: "FILE", storage_bucket: "workplan-evidence", storage_path: "a-1/it-1/1-file.pdf", created_at: "1" },
        { id: "ev-2", appraisal_id: "a-1", workplan_item_id: "it-1", evidence_type: "FILE", storage_bucket: "appraisal-pdfs", storage_path: "a-9/signed.pdf", created_at: "2" },
        { id: "ev-3", appraisal_id: "a-1", workplan_item_id: "it-1", evidence_type: "FILE", storage_bucket: "workplan-evidence", storage_path: "a-9/it-9/x.pdf", created_at: "3" },
      ],
    });
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await listEvidence(new Request("http://localhost/e") as unknown as NextRequest, {
      params: Promise.resolve({ id: "a-1", itemId: "it-1" }),
    });
    expect(res.status).toBe(200);
    expect(signedUrls).toEqual(["workplan-evidence:a-1/it-1/1-file.pdf"]);
  });

  it("refuses an objective that belongs to another appraisal", async () => {
    seedDb({
      appraisals: [{ id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", division_id: null, status: "SELF_ASSESSMENT" }],
      workplans: [{ id: "wp-1", appraisal_id: "a-1" }, { id: "wp-9", appraisal_id: "a-9" }],
      workplan_items: [{ id: "it-9", workplan_id: "wp-9", weight: 100 }],
      workplan_item_evidence: [
        { id: "ev-9", appraisal_id: "a-9", workplan_item_id: "it-9", evidence_type: "FILE", storage_bucket: "workplan-evidence", storage_path: "a-9/it-9/x.pdf", created_at: "1" },
      ],
    });
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await listEvidence(new Request("http://localhost/e") as unknown as NextRequest, {
      params: Promise.resolve({ id: "a-1", itemId: "it-9" }),
    });
    expect(res.status).toBe(404);
    expect(signedUrls).toEqual([]);
  });
});

describe("role guards", () => {
  it("AchieveIt plan proxy requires HR/Admin", async () => {
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    expect((await achieveitPlans()).status).toBe(403);
  });

  it("360 send-notifications requires HR/Admin", async () => {
    mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
    const res = await send360Notifications(json({}), ctx("cycle-1"));
    expect(res.status).toBe(403);
  });

  it("HR pages redirect non-HR users and render for HR", async () => {
    mocks.getCurrentUser.mockResolvedValue(MANAGER);
    await expect(HrLayout({ children: null })).rejects.toThrow("REDIRECT:/dashboard");
    mocks.getCurrentUser.mockResolvedValue(HR);
    await expect(HrLayout({ children: null })).resolves.toBeTruthy();
  });
});
