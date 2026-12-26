import { OVERSIGHT_MAX_DEPTH } from "@/lib/appraisal-oversight";

export interface OrgChartAppraisal {
  appraisalId: string;
  status: string;
  access: "direct" | "oversight";
  cycleName: string;
}

export interface OrgChartPerson {
  /** HRMIS xrm1_employeeid. */
  hrEmployeeId: string;
  /** System user id, matching appraisals.employee_id when present. */
  systemUserId: string | null;
  name: string;
  jobTitle: string | null;
  inactive: boolean;
  appraisal: OrgChartAppraisal | null;
  reports: OrgChartPerson[];
  /** True when deeper reports can be loaded on demand. */
  hasUnloadedReports?: boolean;
}

export function orgChartKey(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/^\{|\}$/g, "")
    .trim()
    .toLowerCase();
}

export function jobTitleLabel(jobTitle: string | null | undefined): string {
  const value = jobTitle?.trim();
  return value ? value : "Job title not set";
}

/** Chart for 1–4 direct reports; stacked list with a side line for 5 or more. */
export function orgChartLayout(directReportCount: number): "row" | "stack" {
  return directReportCount >= 5 ? "stack" : "row";
}

/** List is the default for 5 or more direct reports or below 768px. */
export function defaultTeamView(directReportCount: number, viewportWidth: number): "chart" | "list" {
  if (directReportCount >= 5 || viewportWidth < 768) return "list";
  return "chart";
}

export function workflowStepIndex(status: string): number {
  const effective = status === "SUBMITTED" ? "MANAGER_REVIEW" : status;
  const steps = ["DRAFT", "PENDING_APPROVAL", "IN_PROGRESS", "SELF_ASSESSMENT", "MANAGER_REVIEW", "PENDING_SIGNOFF", "HR_REVIEW", "COMPLETE"];
  const index = steps.indexOf(effective);
  return index >= 0 ? index : 0;
}

/**
 * Builds a reporting tree and stops when a person would repeat, so circular lines cannot loop.
 * Depth is counted from the viewer's direct reports as level 1.
 */
export function attachOrgReports(
  person: OrgChartPerson,
  reportsByManager: Map<string, OrgChartPerson[]>,
  depth: number,
  seen: Set<string>,
  maxDepth = OVERSIGHT_MAX_DEPTH
): OrgChartPerson {
  const key = orgChartKey(person.hrEmployeeId);
  if (key) seen.add(key);
  if (depth >= maxDepth) {
    return { ...person, reports: [], hasUnloadedReports: (reportsByManager.get(key) ?? []).length > 0 };
  }
  const children = (reportsByManager.get(key) ?? []).filter((child) => {
    const childKey = orgChartKey(child.hrEmployeeId);
    return childKey && !seen.has(childKey);
  });
  return {
    ...person,
    hasUnloadedReports: false,
    reports: children.map((child) => attachOrgReports(child, reportsByManager, depth + 1, seen, maxDepth)),
  };
}
