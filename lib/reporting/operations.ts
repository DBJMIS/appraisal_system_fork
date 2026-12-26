/**
 * HR Operations figures for one cycle. Pure: takes a loaded population and returns figures, each with a
 * drill-down key that lists exactly the records it counts (recordsFor).
 */
import {
  appraisalReminderState,
  type AppraisalReminderState,
  type ReminderFormalCheckIn,
} from "@/lib/appraisal-reminder-planner";
import { daysBetween, toIsoDate } from "@/lib/appraisal-reminder-policy";
import { roundHalfUp } from "@/lib/summary-calc";
import type { CyclePopulation, ReportAppraisal } from "@/lib/reporting/population";

export const STAGE_BUCKETS = [
  { key: "PLANNING", label: "Planning", statuses: ["DRAFT"] },
  { key: "AWAITING_APPROVAL", label: "Workplan awaiting approval", statuses: ["PENDING_APPROVAL"] },
  { key: "IN_PROGRESS", label: "In progress", statuses: ["IN_PROGRESS"] },
  { key: "SELF_ASSESSMENT", label: "Self-assessment", statuses: ["SELF_ASSESSMENT"] },
  { key: "MANAGER_REVIEW", label: "Supervisor review", statuses: ["MANAGER_REVIEW", "SUBMITTED"] },
  { key: "SIGNOFF", label: "Sign-off", statuses: ["PENDING_SIGNOFF"] },
  { key: "HR_REVIEW", label: "HR review", statuses: ["HR_REVIEW", "HOD_REVIEW"] },
  { key: "COMPLETE", label: "Complete", statuses: ["COMPLETE"] },
] as const;

export type StageKey = (typeof STAGE_BUCKETS)[number]["key"] | "OTHER";
const STAGE_KEYS: readonly string[] = [...STAGE_BUCKETS.map((b) => b.key), "OTHER"];

/** Statuses in which the supervisor is the one who has to act. */
const SUPERVISOR_ACTION = new Set(["PENDING_APPROVAL", "MANAGER_REVIEW", "SUBMITTED"]);

export function stageOf(status: string): StageKey {
  const s = String(status ?? "").toUpperCase();
  return STAGE_BUCKETS.find((b) => (b.statuses as readonly string[]).includes(s))?.key ?? "OTHER";
}

export type DeadlineKey = "MIDYEAR" | "FINAL";

export interface OverdueItem {
  appraisalId: string;
  employeeId: string;
  deadline: DeadlineKey;
  responsible: "employee" | "supervisor";
  responsibleEmployeeId: string | null;
  dueDate: string;
  daysOverdue: number;
}

export interface DeadlineRow {
  key: DeadlineKey;
  label: string;
  dueDate: string;
  daysRemaining: number;
  /** Appraisals with that step still outstanding today. */
  outstanding: number;
}

export interface WorkloadRow {
  managerId: string;
  total: number;
  awaitingAction: number;
  overdue: number;
}

export interface OperationsSummary {
  population: { counted: number; cancelled: number; leavers: number; notCreated: number | null };
  stages: { key: StageKey; label: string; count: number }[];
  completion: { completed: number; denominator: number; rate: number | null };
  overdue: OverdueItem[];
  deadlines: DeadlineRow[];
  workload: WorkloadRow[];
  missingSupervisor: number;
}

export interface OperationsContext {
  today: string;
  formalCheckIns: ReminderFormalCheckIn[];
}

export function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? roundHalfUp((part / whole) * 100, 1) : null;
}

/** Outstanding steps per appraisal, by the same rules the reminders use (open cycles only). */
export function reminderStates(pop: CyclePopulation, ctx: OperationsContext): Map<string, AppraisalReminderState> {
  const checkInsBy = new Map<string, ReminderFormalCheckIn[]>();
  for (const c of ctx.formalCheckIns) checkInsBy.set(c.appraisal_id, [...(checkInsBy.get(c.appraisal_id) ?? []), c]);
  const states = new Map<string, AppraisalReminderState>();
  for (const a of pop.counted) {
    states.set(
      a.id,
      appraisalReminderState(
        { id: a.id, employee_id: a.employee_id, manager_employee_id: a.manager_employee_id, cycle_id: pop.cycle.id, status: a.status },
        pop.cycle,
        checkInsBy.get(a.id) ?? [],
        ctx.today
      )
    );
  }
  return states;
}

function overdueFrom(pop: CyclePopulation, states: Map<string, AppraisalReminderState>, today: string): OverdueItem[] {
  const out: OverdueItem[] = [];
  for (const a of pop.counted) {
    const state = states.get(a.id);
    for (const [deadline, step] of [["MIDYEAR", state?.midyear], ["FINAL", state?.final]] as const) {
      if (!step) continue;
      const late = daysBetween(step.dueDate, today);
      if (late <= 0) continue;
      const supervisor = step.stage === "MANAGER";
      out.push({
        appraisalId: a.id,
        employeeId: a.employee_id,
        deadline,
        responsible: supervisor ? "supervisor" : "employee",
        responsibleEmployeeId: supervisor ? a.manager_employee_id : a.employee_id,
        dueDate: step.dueDate,
        daysOverdue: late,
      });
    }
  }
  return out.sort((x, y) => y.daysOverdue - x.daysOverdue || x.appraisalId.localeCompare(y.appraisalId));
}

/** Overdue steps, most overdue first. */
export function overdueList(pop: CyclePopulation, ctx: OperationsContext): OverdueItem[] {
  return overdueFrom(pop, reminderStates(pop, ctx), ctx.today);
}

function needsSupervisor(a: ReportAppraisal): boolean {
  return !a.manager_employee_id && a.status !== "COMPLETE";
}

export function buildOperationsSummary(pop: CyclePopulation, ctx: OperationsContext): OperationsSummary {
  const states = reminderStates(pop, ctx);
  const stageCounts = new Map<StageKey, number>();
  for (const a of pop.counted) stageCounts.set(stageOf(a.status), (stageCounts.get(stageOf(a.status)) ?? 0) + 1);
  const stages: OperationsSummary["stages"] = STAGE_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: stageCounts.get(b.key) ?? 0 }));
  const other = stageCounts.get("OTHER") ?? 0;
  if (other > 0) stages.push({ key: "OTHER", label: "Other (legacy status)", count: other });

  const completed = stageCounts.get("COMPLETE") ?? 0;
  const overdue = overdueFrom(pop, states, ctx.today);

  const outstanding = { MIDYEAR: 0, FINAL: 0 };
  for (const s of states.values()) {
    if (s.midyear) outstanding.MIDYEAR++;
    if (s.final) outstanding.FINAL++;
  }
  const deadlines: DeadlineRow[] = [];
  const midyearDue = pop.cycle.midyear_review_enabled ? toIsoDate(pop.cycle.midyear_due_date) : null;
  if (midyearDue) {
    deadlines.push({ key: "MIDYEAR", label: "Mid-Year Review due", dueDate: midyearDue, daysRemaining: daysBetween(ctx.today, midyearDue), outstanding: outstanding.MIDYEAR });
  }
  const finalDue = toIsoDate(pop.cycle.end_date);
  if (finalDue) {
    deadlines.push({ key: "FINAL", label: "Final Review due (cycle end)", dueDate: finalDue, daysRemaining: daysBetween(ctx.today, finalDue), outstanding: outstanding.FINAL });
  }

  const workloadBy = new Map<string, WorkloadRow>();
  for (const a of pop.counted) {
    if (!a.manager_employee_id) continue;
    const row = workloadBy.get(a.manager_employee_id) ?? { managerId: a.manager_employee_id, total: 0, awaitingAction: 0, overdue: 0 };
    row.total++;
    if (SUPERVISOR_ACTION.has(a.status) || states.get(a.id)?.midyear?.stage === "MANAGER") row.awaitingAction++;
    workloadBy.set(a.manager_employee_id, row);
  }
  for (const o of overdue) {
    if (o.responsible === "supervisor" && o.responsibleEmployeeId) {
      const row = workloadBy.get(o.responsibleEmployeeId);
      if (row) row.overdue++;
    }
  }
  const workload = [...workloadBy.values()].sort(
    (x, y) => y.awaitingAction - x.awaitingAction || y.total - x.total || x.managerId.localeCompare(y.managerId)
  );

  return {
    population: {
      counted: pop.counted.length,
      cancelled: pop.cancelled.length,
      leavers: pop.leavers.length,
      notCreated: pop.notCreated ? pop.notCreated.length : null,
    },
    stages,
    completion: { completed, denominator: pop.counted.length, rate: percentOf(completed, pop.counted.length) },
    overdue,
    deadlines,
    workload,
    missingSupervisor: pop.counted.filter(needsSupervisor).length,
  };
}

/** Drill-down keys: every figure on the operations page links to exactly the records it counts. */
export type DrillKey =
  | `stage:${StageKey}`
  | "counted"
  | "completed"
  | "cancelled"
  | "leavers"
  | "not_created"
  | "overdue"
  | `deadline:${DeadlineKey}`
  | `supervisor:${string}`
  | "missing_supervisor";

const SIMPLE_KEYS = ["counted", "completed", "cancelled", "leavers", "not_created", "overdue", "missing_supervisor"];

export function parseDrillKey(raw: string | null | undefined): DrillKey | null {
  const v = String(raw ?? "").trim();
  if (SIMPLE_KEYS.includes(v)) return v as DrillKey;
  if (v.startsWith("stage:") && STAGE_KEYS.includes(v.slice(6))) return v as DrillKey;
  if (v === "deadline:MIDYEAR" || v === "deadline:FINAL") return v as DrillKey;
  if (/^supervisor:[A-Za-z0-9-]{1,64}$/.test(v)) return v as DrillKey;
  return null;
}

export const DRILL_TITLES: Record<string, string> = {
  counted: "Appraisals in the cycle (not cancelled)",
  completed: "Completed appraisals",
  cancelled: "Cancelled appraisals (excluded from figures)",
  leavers: "Appraisals of employees no longer active in HRMIS",
  not_created: "Active employees with no appraisal in this cycle",
  overdue: "Overdue steps",
  missing_supervisor: "Appraisals with no supervisor recorded",
  "deadline:MIDYEAR": "Mid-Year Review still outstanding",
  "deadline:FINAL": "Final Review still outstanding",
};

export function drillTitle(key: DrillKey, managerName?: string): string {
  if (key.startsWith("stage:")) {
    const stage = key.slice(6);
    return `Stage: ${STAGE_BUCKETS.find((b) => b.key === stage)?.label ?? "Other (legacy status)"}`;
  }
  if (key.startsWith("supervisor:")) return `Supervisor: ${managerName ?? key.slice(11)}`;
  return DRILL_TITLES[key] ?? key;
}

export interface DrillRecord {
  appraisalId: string | null;
  employeeId: string;
  status: string | null;
  managerId: string | null;
  note: string | null;
}

export function recordsFor(key: DrillKey, pop: CyclePopulation, ctx: OperationsContext): DrillRecord[] {
  const row = (a: ReportAppraisal, note: string | null = null): DrillRecord => ({
    appraisalId: a.id,
    employeeId: a.employee_id,
    status: a.status,
    managerId: a.manager_employee_id,
    note,
  });
  switch (key) {
    case "counted":
      return pop.counted.map((a) => row(a));
    case "completed":
      return pop.counted.filter((a) => a.status === "COMPLETE").map((a) => row(a));
    case "cancelled":
      return pop.cancelled.map((a) => row(a));
    case "leavers":
      return pop.leavers.map((a) => row(a, "Not active in HRMIS"));
    case "not_created":
      return (pop.notCreated ?? []).map((e) => ({ appraisalId: null, employeeId: e.employee_id, status: null, managerId: null, note: "No appraisal in this cycle" }));
    case "missing_supervisor":
      return pop.counted.filter(needsSupervisor).map((a) => row(a));
  }
  const states = reminderStates(pop, ctx);
  if (key === "overdue") {
    const byId = new Map(pop.counted.map((a) => [a.id, a]));
    return overdueFrom(pop, states, ctx.today).map((o) =>
      row(byId.get(o.appraisalId)!, `${o.daysOverdue} day(s) overdue · ${o.deadline === "MIDYEAR" ? "Mid-Year" : "Final"} · waiting on ${o.responsible}`)
    );
  }
  if (key === "deadline:MIDYEAR") return pop.counted.filter((a) => states.get(a.id)?.midyear).map((a) => row(a));
  if (key === "deadline:FINAL") return pop.counted.filter((a) => states.get(a.id)?.final).map((a) => row(a));
  if (key.startsWith("stage:")) {
    const stage = key.slice(6);
    return pop.counted.filter((a) => stageOf(a.status) === stage).map((a) => row(a));
  }
  if (key.startsWith("supervisor:")) {
    const id = key.slice(11);
    return pop.counted.filter((a) => a.manager_employee_id === id).map((a) => row(a));
  }
  return [];
}
