import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDepartmentStaffHeadedBy: vi.fn(),
}));

vi.mock("@/lib/dynamics-org-service", () => ({
  getDepartmentStaffHeadedBy: mocks.getDepartmentStaffHeadedBy,
}));

import { showDepartmentOverviewLink, userHeadsDepartment } from "@/lib/department-head";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("userHeadsDepartment", () => {
  it("is true when HRMIS records the user as head of at least one department", async () => {
    mocks.getDepartmentStaffHeadedBy.mockResolvedValue({ departmentIds: ["dept-1"], staff: [] });
    await expect(userHeadsDepartment("hod-1")).resolves.toBe(true);
    expect(mocks.getDepartmentStaffHeadedBy).toHaveBeenCalledWith("hod-1");
  });

  it("is false when HRMIS records no headed department", async () => {
    mocks.getDepartmentStaffHeadedBy.mockResolvedValue({ departmentIds: [], staff: [] });
    await expect(userHeadsDepartment("sup-1")).resolves.toBe(false);
  });

  it("is false when the account has no employee id", async () => {
    await expect(userHeadsDepartment(null)).resolves.toBe(false);
    expect(mocks.getDepartmentStaffHeadedBy).not.toHaveBeenCalled();
  });

  it("is false when HRMIS cannot be read", async () => {
    mocks.getDepartmentStaffHeadedBy.mockRejectedValue(new Error("HRMIS unavailable"));
    await expect(userHeadsDepartment("hod-1")).resolves.toBe(false);
  });
});

describe("showDepartmentOverviewLink", () => {
  it.each([
    ["employee", false],
    ["manager", false],
    ["gm", false],
    ["hr", false],
    ["admin", false],
    ["individual", false],
    ["super_admin", false],
  ] as const)("hides the link from a %s who is not a department head", (_role, heads) => {
    expect(showDepartmentOverviewLink(heads)).toBe(false);
  });

  it.each(["employee", "manager", "gm", "hr", "admin", "individual", "super_admin"] as const)(
    "shows the link to a %s who heads a department",
    () => {
      expect(showDepartmentOverviewLink(true)).toBe(true);
    }
  );
});
