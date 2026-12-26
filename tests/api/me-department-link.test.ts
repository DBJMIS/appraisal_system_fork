import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  getCurrentUser: vi.fn(),
  createClient: vi.fn(),
  userHeadsDepartment: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/department-head", async (orig) => ({
  ...(await orig<object>()),
  userHeadsDepartment: mocks.userHeadsDepartment,
}));

import { GET } from "@/app/api/me/route";
import { showDepartmentOverviewLink } from "@/lib/department-head";
import fs from "node:fs";
import path from "node:path";

const roles = ["employee", "manager", "gm", "hr", "admin", "individual", "super_admin"] as const;

function appUsers(roleList: string[]) {
  return {
    from: () => ({
      select: () => ({
        ilike: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { roles: roleList } }),
          }),
        }),
      }),
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({
    user: { email: "person@uat.invalid", name: "Person", employee_id: "emp-1", division_id: null },
  });
  mocks.createClient.mockReturnValue(appUsers(["manager"]));
  mocks.getCurrentUser.mockResolvedValue({ employee_id: "emp-1", roles: ["manager"] });
  mocks.userHeadsDepartment.mockResolvedValue(false);
});

describe("GET /api/me department head flag", () => {
  it.each(roles)("reports heads_department false for a %s who does not head a department", async (role) => {
    mocks.createClient.mockReturnValue(appUsers([role]));
    mocks.getCurrentUser.mockResolvedValue({ employee_id: "emp-1", roles: [role] });
    mocks.userHeadsDepartment.mockResolvedValue(false);

    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.roles).toEqual([role]);
    expect(body.heads_department).toBe(false);
    expect(showDepartmentOverviewLink(body.heads_department)).toBe(false);
    expect(mocks.userHeadsDepartment).toHaveBeenCalledWith("emp-1");
  });

  it.each(roles)("reports heads_department true for a %s who heads a department", async (role) => {
    mocks.createClient.mockReturnValue(appUsers([role]));
    mocks.getCurrentUser.mockResolvedValue({ employee_id: "emp-1", roles: [role] });
    mocks.userHeadsDepartment.mockResolvedValue(true);

    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.heads_department).toBe(true);
    expect(showDepartmentOverviewLink(body.heads_department)).toBe(true);
  });

  it("does not change department page access", () => {
    const page = fs.readFileSync(path.join(process.cwd(), "app/department/page.tsx"), "utf8");
    expect(page).toContain('if (!user || isPlaceholderUser(user)) redirect("/dashboard");');
    expect(page).not.toContain("heads_department");
  });

  it("shows the sidebar link from the department-head flag, not from manager or gm roles", () => {
    const sidebar = fs.readFileSync(path.join(process.cwd(), "components/layout/sidebar.tsx"), "utf8");
    expect(sidebar).toContain("user?.heads_department === true");
    expect(sidebar).not.toContain('roles.includes("manager") || roles.includes("gm")');
  });
});
