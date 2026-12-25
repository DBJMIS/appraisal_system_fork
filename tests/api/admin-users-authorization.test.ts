import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Row = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  update: vi.fn(),
  insertUser: vi.fn(),
  audit: vi.fn(),
  users: [] as Row[],
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: (u: { id?: string } | null) => u?.id === "placeholder-user-id",
}));

function appUsersTable() {
  return {
    select: () => {
      const filters: Array<[string, unknown]> = [];
      const apply = () => mocks.users.filter((u) => filters.every(([k, v]) => u[k] === v));
      const chain = {
        eq: (k: string, v: unknown) => {
          filters.push([k, v]);
          return chain;
        },
        order: async () => ({ data: apply(), error: null }),
        maybeSingle: async () => ({ data: apply()[0] ?? null, error: null }),
        then: (resolve: (v: { data: Row[]; error: null }) => unknown) => resolve({ data: apply(), error: null }),
      };
      return chain;
    },
    update: (updates: Row) => {
      mocks.update(updates);
      return {
        eq: (_k: string, id: unknown) => ({
          select: () => ({
            single: async () => {
              const existing = mocks.users.find((u) => u.id === id) ?? {};
              return { data: { ...existing, ...updates }, error: null };
            },
          }),
        }),
      };
    },
    insert: (row: Row) => {
      mocks.insertUser(row);
      return { select: () => ({ single: async () => ({ data: { id: "new-1", ...row }, error: null }) }) };
    },
  };
}

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "audit_log") {
        return {
          insert: async (row: Row) => {
            mocks.audit(row);
            return { error: null };
          },
        };
      }
      if (table === "employees") {
        return { select: () => ({ in: async () => ({ data: [], error: null }) }) };
      }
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://fake.local");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fake-key");
  mocks.users = [
    { id: "admin-1", email: "a1@dbj.test", roles: ["admin"], role: "admin", is_active: true },
    { id: "admin-2", email: "a2@dbj.test", roles: ["admin"], role: "admin", is_active: true },
    { id: "hr-1", email: "hr@dbj.test", roles: ["hr"], role: "hr", is_active: true },
  ];
});

describe("admin user management is admin-only", () => {
  it("rejects anonymous callers with 401", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await patch("hr-1", { roles: ["admin"] })).status).toBe(401);
    expect((await GET()).status).toBe(401);
    expect((await post({ email: "x@dbj.test" })).status).toBe(401);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertUser).not.toHaveBeenCalled();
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
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertUser).not.toHaveBeenCalled();
  });

  it("lets an admin update another user's roles and audits before and after", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await patch("hr-1", { roles: ["hr", "admin"] });
    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ roles: ["hr", "admin"], role: "admin" }));
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "admin-1",
        entity_type: "app_user",
        entity_id: "hr-1",
        action: "update",
        previous_data: expect.objectContaining({ roles: ["hr"] }),
        new_data: expect.objectContaining({ roles: ["hr", "admin"] }),
      })
    );
  });

  it("still rejects roles other than hr/admin", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await patch("hr-1", { roles: ["hr", "gm"] });
    expect(res.status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("blocks an admin from changing their own roles or deactivating themselves", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    expect((await patch("admin-1", { roles: ["hr"] })).status).toBe(400);
    expect((await patch("admin-1", { is_active: false })).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("still lets an admin change their own display name", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await patch("admin-1", { display_name: "Admin One" });
    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ display_name: "Admin One" }));
  });

  it("refuses to remove the last active admin", async () => {
    mocks.users = mocks.users.map((u) => (u.id === "admin-2" ? { ...u, is_active: false } : u));
    mocks.getCurrentUser.mockResolvedValue({ id: "admin-2", roles: ["admin"] });
    expect((await patch("admin-1", { is_active: false })).status).toBe(400);
    expect((await patch("admin-1", { roles: ["hr"] })).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("allows demoting an admin while another active admin remains", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await patch("admin-2", { roles: ["hr"] });
    expect(res.status).toBe(200);
  });

  it("returns 404 for an unknown user", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    expect((await patch("missing", { display_name: "x" })).status).toBe(404);
  });

  it("audits user creation", async () => {
    mocks.getCurrentUser.mockResolvedValue(ADMIN);
    const res = await post({ email: "New@DBJ.test", roles: ["hr"] });
    expect(res.status).toBe(200);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "admin-1", entity_id: "new-1", action: "create", previous_data: null })
    );
  });
});
