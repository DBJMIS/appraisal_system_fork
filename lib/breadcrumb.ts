const pathLabels: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/appraisals": "My Appraisals",
  "/appraisals/team": "Team appraisals",
  "/feedback": "360 Feedback",
  "/development": "Development Profile",
  "/development-profile": "Development Profile",
  "/development/eq/take": "EQ Assessment",
  "/profile": "My Profile",
  "/history": "Performance History",
  "/department": "Department overview",
  "/manager/reviews": "Team Reviews",
  "/workplans": "Workplans",
  "/workplan-approvals": "Workplan approvals",
  "/hr/operations": "HR operations",
  "/hr/review": "HR review",
  "/hr/analytics": "Performance analytics",
  "/hr/midyear": "Mid-Year",
  "/hr/trends": "Trends",
  "/hr/operational-plan": "Operational Plan",
  "/admin": "HR Administration",
  "/admin/appraisals": "All Appraisals",
  "/admin/appraisals/exceptions": "Workflow exceptions",
  "/admin/appraisals/create-missing": "Create missing appraisals",
  "/admin/360": "All 360 Reviews",
  "/admin/360/questions": "360 questions",
  "/admin/users": "User administration",
  "/admin/operational-plan": "Operational Plan",
  "/achieveit": "Operational Plan",
};

export function getBreadcrumb(pathname: string): { parent: string | null; current: string } {
  const label = pathLabels[pathname];
  if (label) {
    return { parent: "Home", current: label };
  }

  if (pathname.startsWith("/development/eq")) {
    return { parent: "Development Profile", current: "EQ Assessment" };
  }

  if (pathname.startsWith("/appraisals/") && pathname.endsWith("/summary")) {
    return { parent: "Appraisal details", current: "Workplan summary" };
  }
  if (pathname.startsWith("/appraisals/") && pathname.endsWith("/checkins")) {
    return { parent: "Appraisal details", current: "Check-ins" };
  }
  if (pathname.startsWith("/appraisals/")) {
    return { parent: "My Appraisals", current: "Appraisal details" };
  }
  if (pathname.startsWith("/workplans/")) {
    return { parent: "Workplans", current: "Workplan" };
  }
  if (pathname.startsWith("/self-assessment/")) {
    return { parent: "My Appraisals", current: "Self Assessment" };
  }
  if (pathname.startsWith("/feedback/cycles/") && pathname.includes("/review/")) {
    return { parent: "360 Feedback", current: "Complete review" };
  }
  if (pathname.startsWith("/feedback/cycles/") && pathname.includes("/report")) {
    return { parent: "360 Feedback", current: "Report" };
  }
  if (pathname.startsWith("/feedback/")) {
    return { parent: "360 Feedback", current: "Feedback cycle" };
  }
  if (pathname.startsWith("/manager/reviews/")) {
    return { parent: "Team Reviews", current: "Review" };
  }
  if (pathname.startsWith("/admin/operational-plan/")) {
    return { parent: "Operational Plan", current: "Cycle plan" };
  }
  if (pathname.startsWith("/admin/")) {
    return { parent: "HR Administration", current: pathLabels[pathname] ?? "Details" };
  }
  if (pathname.startsWith("/hr/")) {
    return { parent: "HR", current: pathLabels[pathname] ?? "Details" };
  }
  if (pathname.startsWith("/manager/")) {
    return { parent: "Team Reviews", current: "Details" };
  }

  return { parent: null, current: "Page" };
}
