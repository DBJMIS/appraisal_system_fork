import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/hrmis-approval-auth", () => ({ resolveManagerSystemUserId: async () => "sys-m1" }));
const getCurrentUser = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ getCurrentUser }));

import { isManagerDelegationEnabled } from "@/lib/manager-delegation";
import { resolveManagerAccessForAppraisal } from "@/lib/appraisal-manager-access";
import { DELETE, GET, POST } from "@/app/api/appraisals/[id]/delegation/route";

const supabaseWithDelegation = {
  from: () => ({
    select: () => ({
      eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "d-1" }, error: null }) }) }),
    }),
  }),
} as unknown as SupabaseClient;

const args = (currentEmployeeId: string) => ({
  supabase: supabaseWithDelegation,
  appraisalId: "a-1",
  appraisalEmployeeId: "sys-e1",
  appraisalManagerEmployeeId: "sys-m1",
  currentEmployeeId,
});

describe("manager delegation is switched off by default", () => {
  it("is off unless NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED is \"true\"", () => {
    expect(isManagerDelegationEnabled()).toBe(false);
  });

  it("an existing delegation row no longer grants manager access", async () => {
    const access = await resolveManagerAccessForAppraisal(args("sys-delegate"));
    expect(access).toEqual({ isPrimaryManager: false, isDelegated: false, hasManagerAccess: false });
  });

  it("the primary manager keeps access", async () => {
    const access = await resolveManagerAccessForAppraisal(args("sys-m1"));
    expect(access.hasManagerAccess).toBe(true);
    expect(access.isPrimaryManager).toBe(true);
  });

  it.each([
    ["GET", () => GET(new NextRequest("http://x"), { params: Promise.resolve({ id: "a-1" }) })],
    [
      "POST",
      () =>
        POST(new NextRequest("http://x", { method: "POST", body: JSON.stringify({ delegated_to: "x", delegated_to_name: "y" }) }), {
          params: Promise.resolve({ id: "a-1" }),
        }),
    ],
    ["DELETE", () => DELETE(new NextRequest("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: "a-1" }) })],
  ])("the delegation API answers %s with 410 without reading the session", async (_m, call) => {
    getCurrentUser.mockResolvedValue({ id: "m-1", roles: ["manager"], employee_id: "sys-m1" });
    const res = await call();
    expect(res.status).toBe(410);
    expect(getCurrentUser).not.toHaveBeenCalled();
  });
});
