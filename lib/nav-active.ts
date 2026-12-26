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
  if (exactMatch) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
