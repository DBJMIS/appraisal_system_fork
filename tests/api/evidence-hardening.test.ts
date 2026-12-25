import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Row = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  tables: {} as Record<string, Row[]>,
  inserts: [] as Row[],
  uploads: [] as { path: string; contentType?: string }[],
  signed: [] as { path: string; options?: unknown }[],
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/appraisal-oversight", () => ({ hasOversightReadAccess: async () => false }));
vi.mock("@/lib/hrmis-approval-auth", () => ({ resolveDepartmentHeadSystemUserId: async () => null }));
vi.mock("@/lib/appraisal-test-bypass", () => ({ allowAppraisalTestBypass: () => false }));

function query(table: string) {
  let filtered = [...(mocks.tables[table] ?? [])];
  const b = {
    select: () => b,
    order: () => b,
    eq: (c: string, v: unknown) => ((filtered = filtered.filter((r) => r[c] === v)), b),
    single: async () => (filtered[0] ? { data: filtered[0], error: null } : { data: null, error: { message: "none" } }),
    maybeSingle: async () => ({ data: filtered[0] ?? null, error: null }),
    limit: () => b,
    in: (c: string, v: unknown[]) => ((filtered = filtered.filter((r) => v.includes(r[c]))), b),
    insert: (row: Row) => {
      mocks.inserts.push(row);
      return { select: () => ({ single: async () => ({ data: { id: "ev-new" }, error: null }) }) };
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({ data: filtered, error: null }).then(res, rej),
  };
  return b;
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: query,
    storage: {
      from: () => ({
        upload: async (path: string, _buf: unknown, opts?: { contentType?: string }) => {
          mocks.uploads.push({ path, contentType: opts?.contentType });
          return { error: null };
        },
        createSignedUrl: async (path: string, _exp: number, options?: unknown) => {
          mocks.signed.push({ path, options });
          return { data: { signedUrl: `https://storage.test/${path}` } };
        },
      }),
    },
  }),
}));

import { GET, POST } from "@/app/api/appraisals/[id]/workplan/[itemId]/evidence/route";

const EMPLOYEE = { id: "e-1", roles: ["employee"], employee_id: "sys-e1" };
const ctx = { params: Promise.resolve({ id: "a-1", itemId: "w-1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
  mocks.inserts = [];
  mocks.uploads = [];
  mocks.signed = [];
  mocks.getCurrentUser.mockResolvedValue(EMPLOYEE);
  mocks.tables = {
    appraisals: [{ id: "a-1", status: "SELF_ASSESSMENT", employee_id: "sys-e1", manager_employee_id: "sys-m1", division_id: null }],
    workplans: [{ id: "wp-1", appraisal_id: "a-1" }],
    workplan_items: [{ id: "w-1", workplan_id: "wp-1" }],
    appraisal_delegations: [],
    workplan_item_evidence: [
      { id: "f1", appraisal_id: "a-1", workplan_item_id: "w-1", evidence_type: "FILE", file_name: "report.pdf", storage_bucket: "workplan-evidence", storage_path: "a-1/w-1/1-report.pdf", uploaded_by: "sys-e1", created_at: "1" },
      { id: "l1", appraisal_id: "a-1", workplan_item_id: "w-1", evidence_type: "LINK", link_url: "javascript:alert(1)", link_title: "bad", uploaded_by: "sys-e1", created_at: "2" },
      { id: "l2", appraisal_id: "a-1", workplan_item_id: "w-1", evidence_type: "LINK", link_url: "https://dbj.sharepoint.com/x", link_title: "ok", uploaded_by: "sys-e1", created_at: "3" },
    ],
  };
});

function post(fields: Record<string, string | File>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return POST(new NextRequest("http://x", { method: "POST", body: form }), ctx);
}

describe("evidence GET", () => {
  it("signs file URLs as attachment downloads and drops unsafe stored links", async () => {
    const body = await (await GET(new NextRequest("http://x"), ctx)).json();
    expect(mocks.signed).toEqual([{ path: "a-1/w-1/1-report.pdf", options: { download: "report.pdf" } }]);
    const byId = Object.fromEntries(body.evidence.map((e: Row) => [e.id, e]));
    expect(byId.l1.link_url).toBeNull();
    expect(byId.l2.link_url).toBe("https://dbj.sharepoint.com/x");
  });
});

describe("evidence POST", () => {
  it("rejects a non-http(s) link without inserting", async () => {
    const res = await post({ evidence_type: "LINK", link_url: "javascript:alert(document.cookie)" });
    expect(res.status).toBe(400);
    expect(mocks.inserts).toEqual([]);
  });

  it("stores an https link", async () => {
    const res = await post({ evidence_type: "LINK", link_url: "https://dbj.sharepoint.com/doc" });
    expect(res.status).toBe(200);
    expect(mocks.inserts[0]).toMatchObject({ link_url: "https://dbj.sharepoint.com/doc", evidence_type: "LINK" });
  });

  it("rejects an HTML file declared as text/plain without uploading", async () => {
    const file = new File(["<html><script>alert(1)</script></html>"], "notes.txt", { type: "text/plain" });
    const res = await post({ evidence_type: "FILE", file });
    expect(res.status).toBe(400);
    expect(mocks.uploads).toEqual([]);
  });

  it("rejects an SVG even though the browser calls it an image", async () => {
    const file = new File(["<svg onload=alert(1)>"], "chart.svg", { type: "image/svg+xml" });
    expect((await post({ evidence_type: "FILE", file })).status).toBe(400);
    expect(mocks.uploads).toEqual([]);
  });

  it("uploads a real PDF with the server-chosen content type, ignoring the declared one", async () => {
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])], "report.pdf", { type: "text/html" });
    const res = await post({ evidence_type: "FILE", file });
    expect(res.status).toBe(200);
    expect(mocks.uploads[0].contentType).toBe("application/pdf");
    expect(mocks.inserts[0]).toMatchObject({ file_type: "application/pdf" });
  });
});
