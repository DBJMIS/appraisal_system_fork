import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JWT } from "next-auth/jwt";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getServerSession: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/dynamics-sync", () => ({
  createDataverseApiClient: async () => ({
    get: async () => ({ data: { value: [{ systemuserid: "emp-hr", _xrm1_division_value: null }] } }),
  }),
}));
vi.mock("@/lib/auth-uat-provider", () => ({ createUatCredentialsProvider: () => ({ id: "uat-credentials" }) }));

import { authOptions } from "@/lib/auth-options";

let db: FakeSupabase;

function seed(isActive: boolean) {
  db = new FakeSupabase({
    app_users: [
      { id: "u-hr", email: "hr@dbj.test", roles: ["hr", "admin"], role: "admin", employee_id: "emp-hr", division_id: "div-1", is_active: isActive },
    ],
  });
  mocks.createClient.mockReturnValue(db);
}

const refresh = (token: Partial<JWT>) =>
  authOptions.callbacks!.jwt!({ token, account: null, profile: undefined, user: undefined as never } as never) as Promise<JWT>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("JWT role refresh after deactivation", () => {
  it("an Azure AD session keeps its roles while the app_users row is active", async () => {
    seed(true);
    const token = await refresh({ email: "hr@dbj.test", roles: ["hr", "admin"] });
    expect(token.roles).toEqual(["hr", "admin"]);
  });

  it("an Azure AD session loses elevated roles on the next refresh once the user is deactivated", async () => {
    seed(false);
    const token = await refresh({ email: "hr@dbj.test", roles: ["hr", "admin"] });
    expect(token.roles).toEqual([]);
    // Employee identity still comes from HRMIS, so the person keeps ordinary employee access.
    expect(token.employee_id).toBe("emp-hr");
  });

  it("a UAT session refreshes roles from app_users instead of keeping the sign-in roles", async () => {
    seed(true);
    db.tables.app_users[0].roles = ["hr"];
    const token = await refresh({ email: "hr@dbj.test", roles: ["hr", "admin"], authSource: "uat" });
    expect(token.roles).toEqual(["hr"]);
  });

  it("a deactivated UAT account loses its roles and its linked identity", async () => {
    seed(false);
    const token = await refresh({
      email: "hr@dbj.test",
      roles: ["hr", "admin"],
      employee_id: "emp-hr",
      division_id: "div-1",
      authSource: "uat",
    });
    expect(token.roles).toEqual([]);
    expect(token.employee_id).toBeNull();
    expect(token.division_id).toBeNull();
  });
});
