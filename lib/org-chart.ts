import { OVERSIGHT_MAX_DEPTH } from "@/lib/appraisal-oversight";

export interface OrgChartAppraisal {
  appraisalId: string;
  status: string;
  access: "direct" | "oversight";
  cycleName: string;
  reviewType?: string;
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
  /** True when an appraisal exists but this viewer may not open it. No id or status is sent. */
  appraisalWithheld?: boolean;
  /** True when deeper reports can be loaded on demand. */
  hasUnloadedReports?: boolean;
  /** Direct-report count when the names are not loaded yet. */
  reportCount?: number;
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

export type OrgChartLayout = "row" | "wings" | "column" | "stack";

/**
 * Layout follows the chart width.
 * Below 768: stacked cards. 768–1023: one column. 1024 and wider: a row for 1–4 reports, wings for 5 or more.
 */
export function orgChartLayout(directReportCount: number, containerWidth: number): OrgChartLayout {
  if (containerWidth < 768) return "stack";
  if (containerWidth < 1024) return "column";
  if (directReportCount >= 5) return "wings";
  return "row";
}

/** Left wing first, then the right. */
export function splitOrgWings<T>(items: T[]): { left: T[]; right: T[] } {
  const leftCount = Math.ceil(items.length / 2);
  return { left: items.slice(0, leftCount), right: items.slice(leftCount) };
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
