import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("closeout access guards", () => {
  it("loads dashboard HR figures only for the HR report role", () => {
    const src = read("app/dashboard/page.tsx");
    expect(src).toContain("canViewAppraisalReports");
    expect(src).not.toMatch(/r === "hr" \|\| r === "admin"/);
  });

  it("keeps organisation appraisal lists and score insights on the HR role", () => {
    expect(read("app/admin/appraisals/page.tsx")).toContain("canViewAppraisalReports");
    expect(read("app/admin/appraisals/page.tsx")).not.toMatch(/r === "hr" \|\| r === "admin"/);
    expect(read("app/api/dashboard/ai-insights/route.ts")).toContain("canViewAppraisalReports");
    expect(read("app/api/admin/feedback/cycles/[id]/results/route.ts")).toContain('roles.includes("hr")');
    expect(read("lib/evidence-auth.ts")).toContain('roles.includes("hr")');
    expect(read("middleware.ts")).toContain('"/hr/review"');
  });

  it("lists current HR Review records and keeps completed rows read-only", () => {
    const data = read("lib/hr-review-data.ts");
    expect(data).toContain('["HR_REVIEW", "COMPLETE"]');
    expect(data).not.toContain('"manager_completed"');
    expect(read("app/hr/review/page.tsx")).toContain("requireAppraisalReportViewer");
    expect(read("components/hr-review-panel.tsx")).toContain('row.status === "HR_REVIEW"');
  });

  it("does not schedule the Mid-Year window job or employee sync", () => {
    const vercel = read("vercel.json");
    expect(vercel).toContain("/api/cron/appraisal-reminders");
    expect(vercel).not.toContain("window-notices");
    expect(vercel).not.toContain("employee-sync");
  });
});
