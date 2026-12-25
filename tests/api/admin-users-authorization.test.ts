import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Row = Record<string, unknown>;
type RpcResult = { data: unknown; error: { code: string; message: string } | null };

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  rpc: vi.fn(),
  tableWrites: vi.fn(),
  users: [] as Row[],
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: (u: { id?: string } | null) => u?.id === "placeholder-user-id",
}));

function appUsersTable() {
  return {
    select: () => {
      const chain = {
        order: async () => ({ data: mocks.users, error: null }),
      };
      return chain;
    },
    update: (row: Row) => mocks.tableWrites("update", row),
    insert: (row: Row) => mocks.tableWrites("insert", row),
    delete: () => mocks.tableWrites("delete"),
  };
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: (name: string, args: Row) => mocks.rpc(name, args),
    from: (table: string) => {
      if (table === "audit_log") return { insert: (row: Row) => mocks.tableWrites("audit", row) };
      if (table === "employees") return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
      return appUsersTable();
    },
  }),
}));

import { PATCH } from "@/app/api/admin/users/[id]/route";
import { GET, POST } from "@/app/api/admin/users/route";

function patch(id: string, body: unknown) {
  return PATCH(
    new NextRequest(`http://localhost/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) }
  );
}

function post(body: unknown) {
  return POST(new NextRequest("http://localhost/api/admin/users", { method: "POST", body: JSON.stringify(body) }));
}

const ADMIN = { id: "admin-1", roles: ["admin"] };
const ok = (data: unknown): RpcResult => ({ data, error: null });
const fail = (code: string, message: string): RpcResult => ({ data: null, error: { code, message } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://fake.local");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fake-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.users = [
    { id: "admin-1", email: "a1@dbj.test", roles: ["admin"], role: "admin", is_active: true },
    { id: "admin-2", email: "a2@dbj.test", roles: ["admin"], role: "admin", is_active: true },
    { id: "hr-1", email: "hr@dbj.test", roles: ["hr"], role: "hr", is_active: true },
  ];
  mocks.rpc.mockImplementation(async (_name: string, args: Row) => ok({ id: args.p_target_id ?? "new-1" }));
});

describe("admin user management is admin-only", () => {
  it("rejects anonymous callers with 401", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await patch("hr-1", { roles: ["admin"] })).status).toBe(401);
    expect((await GET()).status).toBe(401);
    expect((await post({ email: "x@dbj.test" })).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.tableWrites).not.toHaveBeenCalled();
  });

  it.each([
    ["employee", { id: "e", roles: [] }],
    ["manager", { id: "m", roles: ["manager"] }],
    ["gm", { id: "g", roles: ["gm"] }],
    ["hr", { id: "hr-1", roles: ["hr"] }],
  ])("rejects %s with 403 and writes nothing", async (_label, user) => {
    mocks.getCurrentUser.mockResolvedValue(user);
    expect((await patch("hr-1", { roles: ["admin", "hr"] })).status).toBe(403);
    expect((await GET()).status).toBe(403);
    expect((await post({ email: "x@dbj.test", roles: ["admin"] })).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.tableWrites).not.toHaveBeenCalled();
  });

  it("lets an admin update another user's roles through the atomic update-and-audit function", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await patch("hr-1", { roles: ["hr", "admin"] });
    expect(res.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("admin_update_app_user", {
      p_actor_id: "admin-1",
      p_target_id: "hr-1",
      p_changes: { roles: ["hr", "admin"] },
    });
    expect(mocks.tableWrites).not.toHaveBeenCalled();
  });

  it("still rejects roles other than hr/admin", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await patch("hr-1", { roles: ["hr", "gm"] });
    expect(res.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("blocks an admin from changing their own roles or deactivating themselves", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    expect((await patch("admin-1", { roles: ["hr"] })).status).toBe(400);
    expect((await patch("admin-1", { is_active: false })).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("still lets an admin change their own display name", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await patch("admin-1", { display_name: "Admin One" });
    expect(res.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("admin_update_app_user", expect.objectContaining({ p_changes: { display_name: "Admin One" } }));
  });

  it("reports the database's last-active-admin refusal as 400", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "admin-2", roles: ["admin"] });
    mocks.rpc.mockResolvedValue(fail("P0001", "LAST_ACTIVE_ADMIN"));
    const res = await patch("admin-1", { is_active: false });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("At least one active admin must remain");
    expect(mocks.tableWrites).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown user", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    mocks.rpc.mockResolvedValue(fail("P0002", "APP_USER_NOT_FOUND"));
    expect((await patch("missing", { display_name: "x" })).status).toBe(404);
  });

  it("creates users through the atomic create-and-audit function", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await post({ email: "New@DBJ.test", roles: ["hr"] });
    expect(res.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("admin_create_app_user", {
      p_actor_id: "admin-1",
      p_user: { email: "new@dbj.test", display_name: null, roles: ["hr"], employee_id: null, division_id: null, is_active: true },
    });
    expect(mocks.tableWrites).not.toHaveBeenCalled();
  });

  it("reports a duplicate email as 409", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    mocks.rpc.mockResolvedValue(fail("23505", "duplicate key value violates unique constraint"));
    expect((await post({ email: "hr@dbj.test", roles: ["hr"] })).status).toBe(409);
  });
});
