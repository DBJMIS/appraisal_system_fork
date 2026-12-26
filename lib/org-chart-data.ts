import { createClient } from "@supabase/supabase-js";
import type { AuthUser } from "@/lib/auth";
import { getAppraisalsListForUser, type AppraisalListItem } from "@/lib/appraisals-list-data";
import {
  getDirectReports,
  getDirectReportsForManagers,
  getEmployeeBySystemUserId,
  type Xrm1Employee,
} from "@/lib/dynamics-org-service";
import { sameEmployeeId } from "@/lib/appraisal-manager-access";
import { OVERSIGHT_MAX_DEPTH } from "@/lib/appraisal-oversight";
import { getReportingStructureFromDynamics } from "@/lib/reporting-structure";
import {
  attachOrgReports,
  orgChartKey,
  type OrgChartAppraisal,
  type OrgChartPerson,
} from "@/lib/org-chart";
import { withholdUnopenableAppraisals } from "@/lib/org-chart-access";

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and key required");
  return createClient(url, key);
}

function personName(emp: Xrm1Employee): string {
  return emp.xrm1_fullname ?? ([emp.xrm1_first_name, emp.xrm1_last_name].filter(Boolean).join(" ").trim() || "Unknown");
}

function flattenAppraisals(items: AppraisalListItem[], into: Map<string, AppraisalListItem>) {
  for (const item of items) {
    const key = orgChartKey(item.employeeId);
    if (key && !into.has(key)) into.set(key, item);
    if (item.team?.length) flattenAppraisals(item.team, into);
  }
}

/**
 * The appraisals list drops a manager's team when that manager has no appraisal row.
 * The org chart is person-based, so it still loads each person's active appraisal.
 */
async function loadAppraisalsForPeople(
  systemUserIds: string[],
  viewerEmployeeId: string | null,
  into: Map<string, AppraisalListItem>
) {
  const missing = systemUserIds.filter((id) => !into.has(orgChartKey(id)));
  if (missing.length === 0) return;
  const supabase = getSupabase();
  const { data } = await supabase
    .from("appraisals")
    .select("id, employee_id, status, manager_employee_id, cycle_id, review_type, created_at")
    .in("employee_id", missing)
    .eq("is_active", true)
    .order("created_at", { ascending: false });
  const rows = data ?? [];
  const cycleIds = [...new Set(rows.map((row) => row.cycle_id).filter(Boolean))];
  const cycleNames = new Map<string, string>();
  if (cycleIds.length > 0) {
    const { data: cycles } = await supabase.from("appraisal_cycles").select("id, name").in("id", cycleIds);
    for (const cycle of cycles ?? []) cycleNames.set(cycle.id, cycle.name);
  }
  for (const row of rows) {
    const key = orgChartKey(row.employee_id);
    if (!key || into.has(key)) continue;
    into.set(key, {
      appraisalId: row.id,
      employeeId: row.employee_id,
      employeeName: "",
      cycleId: row.cycle_id,
      cycleName: cycleNames.get(row.cycle_id) ?? "",
      status: row.status,
      managerEmployeeId: row.manager_employee_id,
      departmentName: "",
      access: sameEmployeeId(row.manager_employee_id, viewerEmployeeId) ? "direct" : "oversight",
      reviewType: row.review_type ?? "",
    });
  }
}

async function loadEmployeeFlags(systemUserIds: string[]) {
  const flags = new Map<string, { inactive: boolean; jobTitle: string | null }>();
  if (systemUserIds.length === 0) return flags;
  const supabase = getSupabase();
  const { data } = await supabase
    .from("employees")
    .select("employee_id, is_active, job_title")
    .in("employee_id", systemUserIds);
  for (const row of data ?? []) {
    flags.set(orgChartKey(row.employee_id), {
      inactive: row.is_active === false,
      jobTitle: (row as { job_title?: string | null }).job_title ?? null,
    });
  }
  return flags;
}

function toPerson(
  emp: Xrm1Employee,
  flags: Map<string, { inactive: boolean; jobTitle: string | null }>,
  appraisals: Map<string, AppraisalListItem>,
  viewerEmployeeId: string | null,
  oversight: boolean
): OrgChartPerson {
  const systemUserId = emp._xrm1_employee_user_id_value;
  const flag = flags.get(orgChartKey(systemUserId));
  const appraisal = systemUserId ? appraisals.get(orgChartKey(systemUserId)) : undefined;
  let chartAppraisal: OrgChartAppraisal | null = null;
  if (appraisal) {
    const direct = !oversight && sameEmployeeId(appraisal.managerEmployeeId, viewerEmployeeId);
    chartAppraisal = {
      appraisalId: appraisal.appraisalId,
      status: appraisal.status,
      access: appraisal.access ?? (direct ? "direct" : "oversight"),
      cycleName: appraisal.cycleName,
      reviewType: appraisal.reviewType,
    };
  }
  return {
    hrEmployeeId: emp.xrm1_employeeid,
    systemUserId: systemUserId ?? null,
    name: personName(emp),
    jobTitle: emp.xrm1_job_title ?? flag?.jobTitle ?? null,
    inactive: flag?.inactive === true,
    appraisal: chartAppraisal,
    reports: [],
  };
}

async function loadReportsByManager(rootXrmId: string, maxDepth: number) {
  const reportsByManager = new Map<string, Xrm1Employee[]>();
  const seen = new Set<string>([orgChartKey(rootXrmId)]);
  let frontier = [rootXrmId];
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    const rows = depth === 1 ? await getDirectReports(rootXrmId) : await getDirectReportsForManagers(frontier);
    const next: string[] = [];
    if (depth === 1) {
      reportsByManager.set(orgChartKey(rootXrmId), rows);
    } else {
      for (const row of rows) {
        const managerKey = orgChartKey(row._xrm1_manager_employee_id_value);
        const list = reportsByManager.get(managerKey) ?? [];
        list.push(row);
        reportsByManager.set(managerKey, list);
      }
    }
    for (const row of rows) {
      const key = orgChartKey(row.xrm1_employeeid);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (depth < maxDepth) next.push(row.xrm1_employeeid);
    }
    frontier = next;
  }
  return reportsByManager;
}

export interface OrgChartData {
  viewer: OrgChartPerson | null;
  reports: OrgChartPerson[];
}

/** My Appraisals: same HRMIS source, preloaded to the 4-level oversight limit. */
export async function loadOrgChartForUser(user: AuthUser | null): Promise<OrgChartData> {
  if (!user) return { viewer: null, reports: [] };
  try {
    const structure = await getReportingStructureFromDynamics(user.employee_id ?? null, user.email ?? null);
    if (!structure.employee_id) return { viewer: null, reports: [] };
    const viewerEmp = user.employee_id ? await getEmployeeBySystemUserId(user.employee_id) : null;
    const raw = await loadReportsByManager(structure.employee_id, OVERSIGHT_MAX_DEPTH);
    const all = [...raw.values()].flat();
    const flags = await loadEmployeeFlags(
      [...new Set(all.map((e) => e._xrm1_employee_user_id_value).filter((id): id is string => Boolean(id)))]
    );
    const { reportsAppraisals, myAppraisals } = await getAppraisalsListForUser(user);
    const appraisals = new Map<string, AppraisalListItem>();
    flattenAppraisals(reportsAppraisals, appraisals);
    flattenAppraisals(myAppraisals, appraisals);
    await loadAppraisalsForPeople(
      [...new Set(all.map((e) => e._xrm1_employee_user_id_value).filter((id): id is string => Boolean(id)))],
      user.employee_id ?? null,
      appraisals
    );

    const peopleByManager = new Map<string, OrgChartPerson[]>();
    for (const [manager, rows] of raw) {
      peopleByManager.set(
        manager,
        rows.map((emp) =>
          toPerson(emp, flags, appraisals, user.employee_id ?? null, orgChartKey(manager) !== orgChartKey(structure.employee_id))
        )
      );
    }
    const viewer: OrgChartPerson = {
      hrEmployeeId: structure.employee_id,
      systemUserId: structure.currentUserSystemUserId,
      name: user.name ?? (viewerEmp ? personName(viewerEmp) : "You"),
      jobTitle: structure.currentUserProfile?.job_title ?? viewerEmp?.xrm1_job_title ?? null,
      inactive: false,
      appraisal: null,
      reports: [],
    };
    const tree = attachOrgReports(viewer, peopleByManager, 0, new Set());
    const reports = await withholdUnopenableAppraisals(user, tree.reports);
    return { viewer: { ...tree, reports }, reports };
  } catch (err) {
    console.warn("[org-chart] unavailable:", err instanceof Error ? err.message : err);
    return { viewer: null, reports: [] };
  }
}

/** Profile: direct reports only. Deeper teams load on demand. */
export async function loadProfileOrgChart(user: AuthUser | null): Promise<OrgChartPerson[]> {
  const data = await loadOrgChartForUser(user);
  return data.reports.map((person) => ({
    ...person,
    reports: [],
    reportCount: person.reports.length,
    hasUnloadedReports: person.reports.length > 0,
  }));
}

export async function loadOrgChartChildren(
  user: AuthUser,
  managerHrEmployeeId: string,
  oversight: boolean
): Promise<OrgChartPerson[]> {
  const rows = await getDirectReports(managerHrEmployeeId);
  const flags = await loadEmployeeFlags(
    [...new Set(rows.map((e) => e._xrm1_employee_user_id_value).filter((id): id is string => Boolean(id)))]
  );
  const { reportsAppraisals } = await getAppraisalsListForUser(user);
  const appraisals = new Map<string, AppraisalListItem>();
  flattenAppraisals(reportsAppraisals, appraisals);
  await loadAppraisalsForPeople(
    [...new Set(rows.map((e) => e._xrm1_employee_user_id_value).filter((id): id is string => Boolean(id)))],
    user.employee_id ?? null,
    appraisals
  );
  // Profile loads one deeper team on demand, same as the previous direct-reports panel.
  // The existing route allows a lookup of the viewer or one of their direct reports, not a further level.
  // Counts stay off this response: a further lookup is outside that permission, so Show reports must not appear.
  const people = rows.map((emp) => ({
    ...toPerson(emp, flags, appraisals, user.employee_id ?? null, oversight),
    hasUnloadedReports: false,
    reportCount: 0,
  }));
  return withholdUnopenableAppraisals(user, people);
}
