/**
 * Read-only Department Head overview for one cycle.
 *
 * Who is listed follows the Batch 4 HOD rule in lib/appraisal-access.ts (employee → HRMIS department →
 * department manager), inverted in bulk: the appraisals listed are exactly the ones this user may open as HOD.
 * The head's own appraisal is excluded, as Batch 4 does. Nothing here changes an appraisal, and no 360 data is read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppraisalScoreStanding } from "@/lib/official-scores";
import { sameEmployeeId } from "@/lib/appraisal-manager-access";
import { gradeOfStanding } from "@/lib/reporting/analytics";
import { stageOf, type StageKey, STAGE_BUCKETS, percentOf } from "@/lib/reporting/operations";
import type { ReportingCycle } from "@/lib/reporting/cycles";
import type { GradeLetter } from "@/lib/summary-calc";

export interface DepartmentStaffMember {
  systemUserId: string | null;
  fullName: string | null;
  isActive: boolean;
}

export interface DepartmentAppraisal {
  id: string;
  employee_id: string;
  manager_employee_id: string | null;
  status: string;
}

export interface DepartmentRow {
  appraisalId: string | null;
  employeeId: string;
  employeeName: string;
  supervisorName: string;
  status: string | null;
  stage: StageKey | null;
  /** Official grade: shown only once the appraisal is complete. */
  grade: GradeLetter | null;
  leaver: boolean;
}

export interface DepartmentOverview {
  departmentCount: number;
  rows: DepartmentRow[];
  stages: { key: StageKey; label: string; count: number }[];
  counted: number;
  completed: number;
  completionRate: number | null;
  /** Staff with no appraisal in the cycle (and no login, so none can be created for them). */
  withoutAppraisal: number;
  unlinkedStaff: number;
}

export function buildDepartmentOverview(input: {
  headSystemUserId: string;
  departmentCount: number;
  staff: DepartmentStaffMember[];
  appraisals: DepartmentAppraisal[];
  standings: Map<string, AppraisalScoreStanding>;
  names: Map<string, string>;
}): DepartmentOverview {
  const linked = input.staff.filter((s) => s.systemUserId && !sameEmployeeId(s.systemUserId, input.headSystemUserId));
  const unlinkedStaff = input.staff.filter((s) => !s.systemUserId).length;
  const byEmployee = new Map<string, DepartmentAppraisal[]>();
  for (const a of input.appraisals) {
    const k = a.employee_id.toLowerCase();
    byEmployee.set(k, [...(byEmployee.get(k) ?? []), a]);
  }
  const name = (id: string | null, fallback: string) => (id ? input.names.get(id.toLowerCase()) ?? fallback : "—");

  const rows: DepartmentRow[] = [];
  let withoutAppraisal = 0;
  for (const s of linked) {
    const id = s.systemUserId!;
    const own = (byEmployee.get(id.toLowerCase()) ?? []).filter((a) => a.status.toUpperCase() !== "CANCELLED");
    if (own.length === 0) {
      withoutAppraisal++;
      if (s.isActive) {
        rows.push({ appraisalId: null, employeeId: id, employeeName: s.fullName ?? id, supervisorName: "—", status: null, stage: null, grade: null, leaver: false });
      }
      continue;
    }
    for (const a of own) {
      const status = a.status.toUpperCase();
      const standing = input.standings.get(a.id);
      const graded = standing?.standing === "OFFICIAL" ? gradeOfStanding(standing) : null;
      rows.push({
        appraisalId: a.id,
        employeeId: id,
        employeeName: s.fullName ?? name(id, id),
        supervisorName: name(a.manager_employee_id, "Unknown"),
        status,
        stage: stageOf(status),
        grade: graded?.grade ?? null,
        leaver: !s.isActive,
      });
    }
  }
  rows.sort((x, y) => x.employeeName.localeCompare(y.employeeName));

  const withAppraisal = rows.filter((r) => r.appraisalId);
  const counts = new Map<StageKey, number>();
  for (const r of withAppraisal) counts.set(r.stage!, (counts.get(r.stage!) ?? 0) + 1);
  const stages: DepartmentOverview["stages"] = STAGE_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: counts.get(b.key) ?? 0 }));
  if (counts.get("OTHER")) stages.push({ key: "OTHER", label: "Other (legacy status)", count: counts.get("OTHER")! });
  const completed = counts.get("COMPLETE") ?? 0;

  return {
    departmentCount: input.departmentCount,
    rows,
    stages,
    counted: withAppraisal.length,
    completed,
    completionRate: percentOf(completed, withAppraisal.length),
    withoutAppraisal,
    unlinkedStaff,
  };
}

export interface DepartmentDeps {
  loadStaff: (headSystemUserId: string) => Promise<{ departmentIds: string[]; staff: { systemUserId: string | null; fullName: string | null }[] }>;
  loadStandings: (supabase: SupabaseClient, ids: string[]) => Promise<Map<string, AppraisalScoreStanding>>;
}

const ID_CHUNK = 200;

export async function loadDepartmentOverview(
  supabase: SupabaseClient,
  headSystemUserId: string,
  cycle: ReportingCycle,
  deps: DepartmentDeps
): Promise<DepartmentOverview> {
  const loaded = await deps.loadStaff(headSystemUserId);
  const departmentIds = loaded.departmentIds;
  const ids = [
    ...new Set(loaded.staff.map((s) => s.systemUserId).filter((x): x is string => !!x && !sameEmployeeId(x, headSystemUserId))),
  ];
  const active = new Map<string, boolean>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await supabase.from("employees").select("employee_id, is_active").in("employee_id", ids.slice(i, i + ID_CHUNK));
    if (error) throw new Error("Could not load the department's employee records");
    for (const e of (data ?? []) as { employee_id: string; is_active: boolean | null }[]) active.set(e.employee_id.toLowerCase(), e.is_active === true);
  }
  const staff: DepartmentStaffMember[] = loaded.staff.map((s) => ({
    systemUserId: s.systemUserId,
    fullName: s.fullName,
    isActive: s.systemUserId ? active.get(s.systemUserId.toLowerCase()) === true : false,
  }));
  const appraisals: DepartmentAppraisal[] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await supabase
      .from("appraisals")
      .select("id, employee_id, manager_employee_id, status")
      .eq("cycle_id", cycle.id)
      .eq("review_type", "annual")
      .in("employee_id", ids.slice(i, i + ID_CHUNK));
    if (error) throw new Error("Could not load the department's appraisals");
    appraisals.push(...((data ?? []) as DepartmentAppraisal[]));
  }
  const managerIds = [...new Set(appraisals.map((a) => a.manager_employee_id).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  for (let i = 0; i < managerIds.length; i += ID_CHUNK) {
    const { data } = await supabase.from("employees").select("employee_id, full_name").in("employee_id", managerIds.slice(i, i + ID_CHUNK));
    for (const e of (data ?? []) as { employee_id: string; full_name: string | null }[]) {
      if (e.full_name) names.set(e.employee_id.toLowerCase(), e.full_name);
    }
  }
  const standings = await deps.loadStandings(
    supabase,
    appraisals.filter((a) => a.status.toUpperCase() === "COMPLETE").map((a) => a.id)
  );
  return buildDepartmentOverview({ headSystemUserId, departmentCount: departmentIds.length, staff, appraisals, standings, names });
}
