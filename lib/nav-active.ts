function pathMatches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** True when this menu item is the one selected route. Nested siblings do not share a selection. */
export function navItemIsActive(pathname: string, href: string, exactMatch = false): boolean {
  if (href === "/admin") {
    return pathname === "/admin" || pathname.startsWith("/admin/settings") || pathname.startsWith("/admin/360-settings");
  }
  if (href === "/admin/appraisals") {
    return (
      pathname === "/admin/appraisals" ||
      (pathname.startsWith("/admin/appraisals/") && !pathname.startsWith("/admin/appraisals/exceptions"))
    );
  }
  // The sidebar link is /admin/operational-plan, which redirects to /hr/operational-plan.
  // Cycle detail stays on /admin/operational-plan/[cycleId].
  if (href === "/admin/operational-plan" || href === "/hr/operational-plan") {
    return pathMatches(pathname, "/admin/operational-plan") || pathMatches(pathname, "/hr/operational-plan");
  }
  if (exactMatch) return pathname === href;
  return pathMatches(pathname, href);
}
