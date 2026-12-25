import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: () => false,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import { PATCH } from "@/app/api/admin/users/[id]/route";
import { POST } from "@/app/api/admin/users/route";

const ADMIN = { id: "admin-1", roles: ["admin"] };
let db: FakeSupabase;
let auditFails: boolean;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.getCurrentUser.mockResolvedValue(ADMIN);
  auditFails = true;
  db = new FakeSupabase({
    app_users: [
      { id: "admin-1", email: "admin@dbj.test", display_name: "Admin", role: "admin", roles: ["admin"], employee_id: null, division_id: null, is_active: true },
      { id: "admin-2", email: "admin2@dbj.test", display_name: "Admin 2", role: "admin", roles: ["admin"], employee_id: null, division_id: null, is_active: true },
      { id: "hr-1", email: "hr@dbj.test", display_name: "HR", role: "hr", roles: ["hr"], employee_id: "emp-hr", division_id: null, is_active: true },
    ],
    audit_log: [],
  });
  const realFrom = db.from.bind(db);
  vi.spyOn(db, "from").mockImplementation((table: string) => {
    if (table === "audit_log" && auditFails) {
      return { insert: async () => ({ error: { message: "audit unavailable", code: "XX000" } }) } as never;
    }
    return realFrom(table);
  });
  mocks.createClient.mockReturnValue(db);
});

const patch = (id: string, body: unknown) =>
  PATCH(new NextRequest(`http://localhost/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  });
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/admin/users", { method: "POST", body: JSON.stringify(body) }));

describe("user administration when the audit log cannot be written", () => {
  it("reverts a deactivation and reports the failure", async () => {
    const res = await patch("hr-1", { is_active: false });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/could not be recorded in the audit log/);
    expect(db.tables.app_users.find((u) => u.id === "hr-1")).toMatchObject({ is_active: true, roles: ["hr"] });
  });

  it("reverts a role change", async () => {
    const res = await patch("hr-1", { roles: ["hr", "admin"] });
    expect(res.status).toBe(500);
    expect(db.tables.app_users.find((u) => u.id === "hr-1")).toMatchObject({ roles: ["hr"], role: "hr" });
  });

  it("removes a newly created user rather than leaving an unaudited account", async () => {
    const res = await post({ email: "new@dbj.test", roles: ["hr"] });
    expect(res.status).toBe(500);
    expect(db.tables.app_users.some((u) => u.email === "new@dbj.test")).toBe(false);
  });

  it("keeps the change when the audit row is written", async () => {
    auditFails = false;
    const res = await patch("hr-1", { is_active: false });
    expect(res.status).toBe(200);
    expect(db.tables.app_users.find((u) => u.id === "hr-1")?.is_active).toBe(false);
    expect(db.tables.audit_log).toHaveLength(1);
    expect(db.tables.audit_log[0]).toMatchObject({ entity_type: "app_user", entity_id: "hr-1", action: "update", user_id: "admin-1" });
  });
});
