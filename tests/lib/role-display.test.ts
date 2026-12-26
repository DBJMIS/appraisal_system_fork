import { describe, expect, it } from "vitest";
import { displayRoleLabel } from "@/lib/role-display";

describe("displayRoleLabel", () => {
  it("shows HR, Supervisor, Department head and Administrator", () => {
    expect(displayRoleLabel({ roles: ["hr"] })).toBe("HR");
    expect(displayRoleLabel({ roles: ["manager"] })).toBe("Supervisor");
    expect(displayRoleLabel({ role: "manager" })).toBe("Supervisor");
    expect(displayRoleLabel({ roles: ["gm"] })).toBe("Supervisor");
    expect(displayRoleLabel({ roles: ["admin"] })).toBe("Administrator");
    expect(displayRoleLabel({ roles: ["manager"], headsDepartment: true })).toBe("Department head");
    expect(displayRoleLabel({ roles: ["admin"], headsDepartment: true })).toBe("Administrator");
    expect(displayRoleLabel({ roles: ["hr"], headsDepartment: true })).toBe("HR");
    expect(displayRoleLabel({ roles: ["hr", "admin"] })).toBe("Administrator");
  });

  it("does not leave the stored role words on screen", () => {
    expect(displayRoleLabel({ roles: ["hr"] })).not.toBe("hr");
    expect(displayRoleLabel({ roles: ["manager"] })).not.toBe("manager");
  });
});
