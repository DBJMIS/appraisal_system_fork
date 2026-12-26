import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: () => false,
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));

import { POST as aiInsights } from "@/app/api/dashboard/ai-insights/route";
import { GET as feedbackResults } from "@/app/api/admin/feedback/cycles/[id]/results/route";
import { canAccessEvidenceForEmployee } from "@/lib/evidence-auth";

const admin = { id: "admin-1", email: "admin@dbj.test", name: "Admin", roles: ["admin"], employee_id: null };
const hr = { id: "hr-1", email: "hr@dbj.test", name: "HR", roles: ["hr"], employee_id: "hr-emp" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({ user: { email: "admin@dbj.test" } });
});

describe("administrator and HR separation", () => {
  it("refuses dashboard score insights to an administrator without the HR role", async () => {
    mocks.getCurrentUser.mockResolvedValue(admin);
    const res = await aiInsights(
      new Request("http://localhost/api/dashboard/ai-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meanScore: 80 }),
      })
    );
    expect(res.status).toBe(403);
  });

  it("refuses 360 results to an administrator without the HR role", async () => {
    mocks.getCurrentUser.mockResolvedValue(admin);
    const res = await feedbackResults(new Request("http://localhost/api/admin/feedback/cycles/c-1/results"), {
      params: Promise.resolve({ id: "c-1" }),
    });
    expect(res.status).toBe(403);
  });

  it("does not let an administrator read another employee's evidence", () => {
    expect(canAccessEvidenceForEmployee(admin as never, "emp-1")).toBe(false);
    expect(canAccessEvidenceForEmployee(hr as never, "emp-1")).toBe(true);
    expect(canAccessEvidenceForEmployee({ ...admin, employee_id: "emp-1" } as never, "emp-1")).toBe(true);
  });
});
