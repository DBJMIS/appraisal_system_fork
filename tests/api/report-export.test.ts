/** HR report exports: same access and figures as the page, formula-safe, audited before anything is sent. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn(), createClient: vi.fn(), targets: vi.fn() }));

vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<object>()), getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/appraisal-generator", () => ({ resolveAppraisalTargets: mocks.targets }));
vi.mock("@/lib/appraisal-reminder-policy", async (orig) => ({ ...(await orig<object>()), reminderToday: () => "2027-01-15" }));

import { GET } from "@/app/api/hr/reports/export/route";

const CYCLE = "c0c0c0c0-0000-4000-8000-000000000001";
const HR = { id: "11111111-1111-4111-8111-111111111111", name: "HR Officer", email: "hr@example.test", roles: ["hr"], employee_id: "hr-1" };

let db: FakeSupabase;

function seed() {
  db = new FakeSupabase({
    appraisal_cycles: [
      { id: CYCLE, name: "FY 2027", status: "open", cycle_type: "annual", fiscal_year: "2027", start_date: "2026-04-01", end_date: "2027-03-31", midyear_review_enabled: true, midyear_window_start: "2026-10-01", midyear_due_date: "2026-12-15", midyear_scoring_enabled: false },
    ],
    appraisals: [
      { id: "a-1", employee_id: "e-1", manager_employee_id: "m-1", division_id: "d", status: "IN_PROGRESS", updated_at: null, cycle_id: CYCLE, review_type: "annual", management_track: false },
      { id: "a-2", employee_id: "e-2", manager_employee_id: null, division_id: "d", status: "DRAFT", updated_at: null, cycle_id: CYCLE, review_type: "annual", management_track: null },
      { id: "a-3", employee_id: "e-3", manager_employee_id: "m-1", division_id: "d", status: "COMPLETE", updated_at: null, cycle_id: CYCLE, review_type: "annual", management_track: false },
    ],
    employees: [
      { employee_id: "e-1", full_name: "=cmd|' /C calc'!A0", is_active: true, division_id: "d", department_id: "p" },
      { employee_id: "e-2", full_name: "Ben Brown", email: "ben@example.test", is_active: true, division_id: "d", department_id: "p" },
      { employee_id: "e-3", full_name: "Cy Cole", is_active: true, division_id: "d", department_id: "p" },
      { employee_id: "m-1", full_name: "Manager", is_active: true, division_id: "d", department_id: "p" },
    ],
    appraisal_approvals: [{ appraisal_id: "a-1", role: "MANAGER" }, { appraisal_id: "a-3", role: "MANAGER" }],
    appraisal_technical_competencies: [{ appraisal_id: "a-1" }, { appraisal_id: "a-2" }, { appraisal_id: "a-3" }],
    appraisal_signoffs: [{ appraisal_id: "a-3" }],
    check_ins: [{ id: "ci-1", appraisal_id: "a-1", status: "OPEN", review_mode: "FORMAL" }],
    employee_sync_log: [],
    audit_log: [],
  });
  mocks.createClient.mockReturnValue(db);
  mocks.targets.mockResolvedValue({ targets: [] });
}

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/hr/reports/export?${qs}`));
const lines = (csv: string) => csv.replace(/^\uFEFF/, "").trim().split("\r\n");

beforeEach(() => {
  vi.clearAllMocks();
  seed();
  mocks.getCurrentUser.mockResolvedValue(HR);
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/hr/reports/export", () => {
  it("refuses anyone who is not HR, administrators included", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await get(`report=exceptions&cycle=${CYCLE}`)).status).toBe(401);
    for (const roles of [["employee"], ["manager"], ["admin"], ["gm"]]) {
      mocks.getCurrentUser.mockResolvedValue({ ...HR, roles });
      expect((await get(`report=exceptions&cycle=${CYCLE}`)).status).toBe(403);
      expect((await get(`report=operations&cycle=${CYCLE}&drill=counted`)).status).toBe(403);
    }
    expect(db.writes).toEqual([]);
  });

  it("requires a known report and a known cycle", async () => {
    expect((await get(`report=scores&cycle=${CYCLE}`)).status).toBe(400);
    expect((await get(`report=exceptions&cycle=nope`)).status).toBe(400);
    expect((await get(`report=exceptions&cycle=c0c0c0c0-0000-4000-8000-000000000009`)).status).toBe(404);
    expect((await get(`report=operations&cycle=${CYCLE}&drill=stage:NOPE`)).status).toBe(400);
  });

  it("exports the exceptions page's rows with the cycle and filters above, no emails, formulas neutralised, and an audit row", async () => {
    const res = await get(`report=exceptions&cycle=${CYCLE}&category=OVERDUE`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const csv = await res.text();
    expect(csv).not.toContain("@example.test");
    const rows = lines(csv);
    expect(rows.slice(0, 4)).toEqual(['"Report","Workflow exceptions"', '"Cycle","FY 2027"', '"Filters","Category: Overdue steps"', '"Rows","1"']);
    expect(rows[8]).toContain("\"'=cmd|' /C calc'!A0\"");
    expect(rows[8]).toContain('"Step overdue"');
    expect(db.writes).toEqual([
      expect.objectContaining({ table: "audit_log", op: "insert", payload: expect.objectContaining({ action: "EXPORT_CSV", entity_type: "report_export", entity_id: CYCLE, new_data: expect.objectContaining({ report: "exceptions", rows: 1 }) }) }),
    ]);
  });

  it("the export matches the page: without filters every exception the loader finds is exported", async () => {
    const res = await get(`report=exceptions&cycle=${CYCLE}`);
    const rows = lines(await res.text());
    const header = rows.indexOf(rows.find((r) => r.startsWith('"Employee","Appraisal status"'))!);
    const data = rows.slice(header + 1);
    // e-1: Mid-Year overdue (due 15 Dec); e-2: no supervisor; m-1: active with no appraisal. e-3 completed with sign-off: nothing.
    expect(data.map((r) => r.split('","')[3])).toEqual(["Active employee with no appraisal", "No supervisor", "Step overdue"]);
  });

  it("operations drill-down exports exactly the records of that figure", async () => {
    const res = await get(`report=operations&cycle=${CYCLE}&drill=stage:IN_PROGRESS`);
    const rows = lines(await res.text());
    expect(rows[2]).toBe('"Filters","Stage: In progress"');
    expect(rows[3]).toBe('"Rows","1"');
    expect(rows[8]).toBe('"\'=cmd|\' /C calc\'!A0","In progress","Manager","","a-1"');
  });

  it("exports nothing when the export cannot be audited", async () => {
    const realFrom = db.from.bind(db);
    vi.spyOn(db, "from").mockImplementation((table: string) => {
      const q = realFrom(table);
      if (table === "audit_log") {
        (q as unknown as { then: unknown }).then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "permission denied" } }).then(resolve);
      }
      return q;
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get(`report=exceptions&cycle=${CYCLE}`);
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("Ben Brown");
    err.mockRestore();
  });

  it("a failed read exports nothing rather than a partial report", async () => {
    const realFrom = db.from.bind(db);
    vi.spyOn(db, "from").mockImplementation((table: string) => {
      const q = realFrom(table);
      if (table === "appraisal_signoffs") {
        (q as unknown as { then: unknown }).then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "timeout" } }).then(resolve);
      }
      return q;
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get(`report=exceptions&cycle=${CYCLE}`);
    expect(res.status).toBe(500);
    expect(db.writes).toEqual([]);
    err.mockRestore();
  });
});
