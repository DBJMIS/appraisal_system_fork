import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FakeSupabase } from "../helpers/fake-supabase";

/**
 * The change and its audit row are one database transaction (migration 0081; atomicity itself is exercised
 * against Postgres in tests/db/migration-replay.test.ts). These tests pin the route's side: when the function
 * fails, the route reports it and performs no table writes of its own, so there is nothing to compensate.
 */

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
let fromSpy: { mock: { calls: unknown[][] } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.getCurrentUser.mockResolvedValue(ADMIN);
  db = new FakeSupabase({
    app_users: [{ id: "hr-1", email: "hr@dbj.test", role: "hr", roles: ["hr"], is_active: true }],
    audit_log: [],
  });
  fromSpy = vi.spyOn(db, "from");
  mocks.createClient.mockReturnValue(db);
});

const patch = (id: string, body: unknown) =>
  PATCH(new NextRequest(`http://localhost/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  });
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/admin/users", { method: "POST", body: JSON.stringify(body) }));

describe("user administration is one transaction with its audit record", () => {
  it("reports a failed transaction (for example, the audit insert failing) and writes nothing itself", async () => {
    db.rpcHandlers.admin_update_app_user = () => ({
      data: null,
      error: { code: "23503", message: "insert or update on table \"audit_log\" violates foreign key constraint" },
    });
    const res = await patch("hr-1", { is_active: false });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/not saved and nothing was recorded/);
    expect(fromSpy).not.toHaveBeenCalled();
    expect(db.tables.app_users[0]).toMatchObject({ is_active: true, roles: ["hr"] });
    expect(db.tables.audit_log).toEqual([]);
  });

  it("does not leave a half-created user when creation fails", async () => {
    db.rpcHandlers.admin_create_app_user = () => ({ data: null, error: { code: "XX000", message: "audit unavailable" } });
    const res = await post({ email: "new@dbj.test", roles: ["hr"] });
    expect(res.status).toBe(500);
    expect(fromSpy).not.toHaveBeenCalled();
    expect(db.tables.app_users.some((u) => u.email === "new@dbj.test")).toBe(false);
  });

  it("fails closed with 503 when migration 0081 has not been applied", async () => {
    // FakeSupabase answers unknown functions the way PostgREST does (PGRST202).
    const res = await patch("hr-1", { is_active: false });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/unavailable until the database is updated/);
    expect((await post({ email: "new@dbj.test" })).status).toBe(503);
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it("never exposes database error text to the browser", async () => {
    db.rpcHandlers.admin_update_app_user = () => ({ data: null, error: { code: "XX000", message: "relation secret_table does not exist" } });
    const body = await (await patch("hr-1", { display_name: "x" })).json();
    expect(JSON.stringify(body)).not.toMatch(/secret_table/);
  });
});
