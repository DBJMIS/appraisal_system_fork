import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import { getCurrentUser } from "@/lib/auth";

function fakeAppUsersClient(row: Record<string, unknown> | null, employee: Record<string, unknown> | null = { employee_id: "hr-emp", is_active: true }) {
  return {
    from: (table: string) => ({
      select: () => ({
        ilike: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: table === "app_users" ? row : null, error: null }),
          }),
        }),
        eq: () => ({
          maybeSingle: async () => ({ data: table === "employees" ? employee : null, error: null }),
        }),
      }),
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SEED_USER_EMAIL", "");
  mocks.getServerSession.mockResolvedValue({
    user: { email: "hr@dbj.test", name: "HR", employee_id: "hr-emp" },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getCurrentUser Supabase credentials", () => {
  it("returns null rather than downgrading to the anon key when the service-role key is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
    const user = await getCurrentUser();
    expect(user).toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("uses the service-role key and resolves app_users roles when configured", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    mocks.createClient.mockReturnValue(
      fakeAppUsersClient({
        id: "hr-1",
        email: "hr@dbj.test",
        display_name: "HR",
        role: null,
        roles: ["hr"],
        employee_id: "hr-emp",
        division_id: null,
      })
    );
    const user = await getCurrentUser();
    expect(mocks.createClient).toHaveBeenCalledWith("https://example.supabase.co", "service-role-key");
    expect(user?.id).toBe("hr-1");
    expect(user?.roles).toEqual(["hr"]);
  });
});

describe("getCurrentUser for a deactivated HR/admin user with a live session", () => {
  it("resolves only employee access, whatever roles the session token still carries", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    mocks.getServerSession.mockResolvedValue({
      user: { email: "hr@dbj.test", name: "HR", employee_id: "hr-emp", roles: ["hr", "admin"] },
    });
    const { FakeSupabase } = await import("../helpers/fake-supabase");
    mocks.createClient.mockReturnValue(
      new FakeSupabase({
        app_users: [
          { id: "hr-1", email: "hr@dbj.test", display_name: "HR", role: "admin", roles: ["hr", "admin"], employee_id: "hr-emp", division_id: null, is_active: false },
        ],
        employees: [{ employee_id: "hr-emp", is_active: true }],
      })
    );
    const user = await getCurrentUser();
    expect(user).toMatchObject({ id: "hr-emp", roles: ["employee"], source: "employees" });
  });

  it("denies an existing employee session when the local employee is inactive", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    mocks.getServerSession.mockResolvedValue({
      user: { email: "emp@dbj.test", name: "Employee", employee_id: "emp-1", roles: ["employee"] },
    });
    const { FakeSupabase } = await import("../helpers/fake-supabase");
    mocks.createClient.mockReturnValue(
      new FakeSupabase({
        app_users: [],
        employees: [{ employee_id: "emp-1", is_active: false }],
      })
    );
    expect(await getCurrentUser()).toBeNull();
  });

  it("keeps a technical administrator who has no employee record", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    mocks.getServerSession.mockResolvedValue({
      user: { email: "admin@dbj.test", name: "Admin", employee_id: null },
    });
    mocks.createClient.mockReturnValue(
      fakeAppUsersClient({
        id: "admin-1",
        email: "admin@dbj.test",
        display_name: "Admin",
        role: null,
        roles: ["admin"],
        employee_id: null,
        division_id: null,
      })
    );
    const user = await getCurrentUser();
    expect(user).toMatchObject({ id: "admin-1", roles: ["admin"], employee_id: null, source: "app_users" });
  });

  it("removes employee and HR access from an inactive linked administrator and keeps the admin role", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    mocks.getServerSession.mockResolvedValue({
      user: { email: "admin@dbj.test", name: "Admin", employee_id: "admin-emp" },
    });
    const { FakeSupabase } = await import("../helpers/fake-supabase");
    mocks.createClient.mockReturnValue(
      new FakeSupabase({
        app_users: [
          { id: "admin-1", email: "admin@dbj.test", display_name: "Admin", role: null, roles: ["admin", "hr"], employee_id: "admin-emp", division_id: null, is_active: true },
        ],
        employees: [{ employee_id: "admin-emp", is_active: false }],
      })
    );
    const user = await getCurrentUser();
    expect(user).toMatchObject({ id: "admin-1", roles: ["admin"], employee_id: null });
  });
});

describe("getCurrentUser without a session", () => {
  const seedRow = {
    id: "seed-admin",
    email: "seed@dbj.test",
    display_name: "Seed",
    role: null,
    roles: ["admin"],
    employee_id: null,
    division_id: null,
  };

  beforeEach(() => {
    mocks.getServerSession.mockResolvedValue(null);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    mocks.createClient.mockReturnValue(fakeAppUsersClient(seedRow));
  });

  it("returns null (never a placeholder user) when nobody is signed in", async () => {
    expect(await getCurrentUser()).toBeNull();
  });

  it.each(["production", "test"])("ignores SEED_USER_EMAIL when NODE_ENV is %s", async (env) => {
    vi.stubEnv("NODE_ENV", env);
    vi.stubEnv("SEED_USER_EMAIL", "seed@dbj.test");
    expect(await getCurrentUser()).toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("honours SEED_USER_EMAIL in local development only", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SEED_USER_EMAIL", "seed@dbj.test");
    const user = await getCurrentUser();
    expect(user?.id).toBe("seed-admin");
  });

  it("returns null when the seed email has no active app_users row", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SEED_USER_EMAIL", "nobody@dbj.test");
    mocks.createClient.mockReturnValue(fakeAppUsersClient(null));
    expect(await getCurrentUser()).toBeNull();
  });
});
