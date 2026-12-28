import { describe, expect, it } from "vitest";
import { navItemIsActive } from "@/lib/nav-active";

const hrefs = [
  "/dashboard",
  "/appraisals",
  "/development",
  "/admin/appraisals",
  "/admin/appraisals/exceptions",
  "/admin/360",
  "/admin",
  "/admin/operational-plan",
  "/admin/users",
  "/hr/review",
  "/hr/analytics",
  "/manager/reviews",
];

function selected(pathname: string) {
  return hrefs.filter((href) => navItemIsActive(pathname, href, href === "/history"));
}

describe("navItemIsActive", () => {
  it("selects only Workflow exceptions on that nested route", () => {
    expect(selected("/admin/appraisals/exceptions")).toEqual(["/admin/appraisals/exceptions"]);
  });

  it("selects only All Appraisals on create missing", () => {
    expect(selected("/admin/appraisals/create-missing")).toEqual(["/admin/appraisals"]);
  });

  it("selects only one item on the other nested routes", () => {
    expect(selected("/appraisals/abc")).toEqual(["/appraisals"]);
    expect(selected("/admin/360/questions")).toEqual(["/admin/360"]);
    expect(selected("/manager/reviews/abc")).toEqual(["/manager/reviews"]);
    expect(selected("/hr/review")).toEqual(["/hr/review"]);
    expect(selected("/admin")).toEqual(["/admin"]);
  });

  it("keeps Operational Plan selected after the list redirect and on nested cycle pages", () => {
    expect(selected("/admin/operational-plan")).toEqual(["/admin/operational-plan"]);
    expect(selected("/hr/operational-plan")).toEqual(["/admin/operational-plan"]);
    expect(selected("/admin/operational-plan/cycle-1")).toEqual(["/admin/operational-plan"]);
    expect(selected("/hr/operational-plan/cycle-1")).toEqual(["/admin/operational-plan"]);
  });

  it("keeps Development Profile selected on the nested EQ page", () => {
    expect(selected("/development")).toEqual(["/development"]);
    expect(selected("/development/eq/take")).toEqual(["/development"]);
  });

  it("does not select Operational Plan or HR Administration on unrelated admin routes", () => {
    expect(selected("/admin/users")).toEqual(["/admin/users"]);
    expect(selected("/hr/analytics")).toEqual(["/hr/analytics"]);
  });
});
