import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: (u: { id?: string } | null) => u?.id === "placeholder-user-id",
}));

import { GET } from "@/app/api/achieveit/plan/route";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ACHIEVEIT_PLAN_ID", "plan-1");
  vi.stubEnv("ACHIEVEIT_API_KEY", "test-key");
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function get() {
  return GET(new NextRequest("http://localhost/api/achieveit/plan?skip=0&take=10"));
}

describe("GET /api/achieveit/plan authorization", () => {
  it("rejects anonymous callers without contacting AchieveIt", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["employee", { id: "e", roles: ["employee"] }],
    ["manager", { id: "m", roles: ["manager"] }],
    ["gm", { id: "g", roles: ["gm"] }],
  ])("rejects %s with 403 without contacting AchieveIt", async (_label, user) => {
    mocks.getCurrentUser.mockResolvedValue(user);
    expect((await get()).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([["hr"], ["admin"]])("lets %s load the plan", async (role) => {
    mocks.getCurrentUser.mockResolvedValue({ id: "x", roles: [role] });
    const res = await get();
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
