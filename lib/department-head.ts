import { getDepartmentStaffHeadedBy } from "@/lib/dynamics-org-service";

/**
 * Same HRMIS rule the department overview uses: the user heads at least one department.
 * Role is not part of the check. A failed HRMIS read is treated as not a department head,
 * so the link stays hidden.
 */
export async function userHeadsDepartment(employeeId: string | null | undefined): Promise<boolean> {
  if (!employeeId) return false;
  try {
    const { departmentIds } = await getDepartmentStaffHeadedBy(employeeId);
    return departmentIds.length > 0;
  } catch (err) {
    console.error("[department-head] HRMIS lookup failed", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Sidebar visibility only. Page access is unchanged. */
export function showDepartmentOverviewLink(headsDepartment: boolean | null | undefined): boolean {
  return headsDepartment === true;
}
