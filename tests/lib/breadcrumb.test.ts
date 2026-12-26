import { describe, expect, it } from "vitest";
import { getBreadcrumb } from "@/lib/breadcrumb";

describe("getBreadcrumb", () => {
  it("uses the page title instead of Page, exceptions or create-missing", () => {
    expect(getBreadcrumb("/admin/appraisals/exceptions").current).toBe("Workflow exceptions");
    expect(getBreadcrumb("/admin/appraisals/create-missing").current).toBe("Create missing appraisals");
    expect(getBreadcrumb("/hr/operations").current).toBe("HR operations");
    expect(getBreadcrumb("/department").current).toBe("Department overview");
    expect(getBreadcrumb("/history").current).toBe("Performance History");
    expect(getBreadcrumb("/workplan-approvals").current).toBe("Workplan approvals");
  });
});
