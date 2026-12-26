/**
 * On-screen role label. Uses only roles the app already stores, plus the HRMIS
 * department-head relationship. When two labels could apply, the more specific one wins
 * and the other is not guessed.
 */
export function displayRoleLabel(input: {
  roles?: readonly string[] | null;
  role?: string | null;
  headsDepartment?: boolean | null;
}): string {
  const roles = [...(input.roles ?? []), input.role ?? ""]
    .map((r) => String(r).trim().toLowerCase())
    .filter(Boolean);
  const has = (role: string) => roles.includes(role);

  if (has("admin") || has("super_admin")) return "Administrator";
  if (has("hr")) return "HR";
  if (input.headsDepartment === true) return "Department head";
  if (has("manager") || has("gm")) return "Supervisor";
  if (has("employee") || has("individual") || roles.length === 0) return "Employee";
  return "Employee";
}
