import { redirect } from "next/navigation";
import { getCurrentUser, isPlaceholderUser, type AuthUser } from "@/lib/auth";

/**
 * Appraisal reports are HR's. A system administrator role alone does not grant appraisal content (the same rule
 * middleware applies to /admin/appraisals), even though the /hr layout also admits administrators.
 */
export function canViewAppraisalReports(user: Pick<AuthUser, "roles"> | null | undefined): boolean {
  return Boolean(user?.roles?.includes("hr"));
}

export async function requireAppraisalReportViewer(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user || isPlaceholderUser(user) || !canViewAppraisalReports(user)) redirect("/dashboard");
  return user;
}
