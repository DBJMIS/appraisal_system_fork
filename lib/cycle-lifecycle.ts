/**
 * Appraisal cycle lifecycle (migration 0085 enforces the same pairs in the database).
 * Dates are not changed here: extending a cycle is an HR decision that has not been confirmed, so the
 * application offers no date change after a cycle is created, and approvals are never invalidated by one.
 */
export const CYCLE_STATUSES = ["draft", "open", "closed", "archived"] as const;
export type CycleStatus = (typeof CYCLE_STATUSES)[number];

const ALLOWED: Record<string, readonly CycleStatus[]> = {
  draft: ["open", "closed"],
  open: ["closed"],
  closed: ["open", "archived"],
  archived: [],
};

export function isCycleStatus(value: unknown): value is CycleStatus {
  return typeof value === "string" && (CYCLE_STATUSES as readonly string[]).includes(value);
}

/** Null when the change is allowed (including no change); otherwise the reason it is refused. */
export function cycleStatusChangeError(from: string | null | undefined, to: string): string | null {
  const current = String(from ?? "").toLowerCase();
  if (!isCycleStatus(to)) return `Unknown cycle status: ${to}`;
  if (current === to) return null;
  if (!(ALLOWED[current] ?? []).includes(to)) {
    return `A ${current || "cycle"} cycle cannot be changed to ${to}.`;
  }
  return null;
}

export interface CompetencyFactorRow {
  id: string;
  category_id: string | null;
  name: string | null;
  active: boolean | null;
  weight: number | null;
}

export interface CompetencyCategoryRow {
  id: string;
  name: string | null;
  active: boolean | null;
}

export interface TemplateCheck {
  ok: boolean;
  problems: string[];
}

/**
 * The competency set a cycle will use. Weights on factors are not required: section weights come from the
 * scoring specification, and HR has not set per-factor weights. A factor with a weight that is not a positive
 * number is reported, never replaced with a default.
 */
export function validateCompetencyTemplate(categories: CompetencyCategoryRow[], factors: CompetencyFactorRow[]): TemplateCheck {
  const problems: string[] = [];
  const activeCats = categories.filter((c) => c.active !== false);
  if (activeCats.length === 0) problems.push("No active competency category is configured.");
  const catIds = new Set(activeCats.map((c) => c.id));
  const activeFactors = factors.filter((f) => f.active !== false);
  if (activeFactors.length === 0) problems.push("No active competency is configured.");
  const names = new Map<string, number>();
  for (const f of activeFactors) {
    const name = String(f.name ?? "").trim();
    if (!name) problems.push("A competency has no name.");
    else names.set(name.toLowerCase(), (names.get(name.toLowerCase()) ?? 0) + 1);
    if (!f.category_id || !catIds.has(f.category_id)) problems.push(`${name || "A competency"} is not in an active category.`);
    if (f.weight != null && !(Number.isFinite(Number(f.weight)) && Number(f.weight) > 0)) {
      problems.push(`${name || "A competency"} has a weight that is not a positive number.`);
    }
  }
  for (const [name, n] of names) if (n > 1) problems.push(`Competency name "${name}" is used ${n} times.`);
  return { ok: problems.length === 0, problems };
}

export interface CycleReadinessInput {
  status: string | null;
  start_date: string | null;
  end_date: string | null;
  midyear_review_enabled: boolean | null;
  midyear_window_start: string | null;
  midyear_due_date: string | null;
  otherOpenCycleNames: string[];
  activeEmployees: number;
  employeesWithoutSupervisor: number;
  employeesWithoutSupervisorNames?: string[];
  template: TemplateCheck;
}

export interface CycleReadiness {
  ready: boolean;
  blockers: string[];
  warnings: string[];
}

/** What HR should know before opening a cycle. Blockers stop the open; warnings do not. */
export function cycleReadiness(input: CycleReadinessInput): CycleReadiness {
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (String(input.status ?? "") !== "draft") blockers.push("Only a draft cycle can be opened.");
  if (!input.start_date || !input.end_date) blockers.push("The cycle needs a start date and an end date.");
  else if (input.end_date < input.start_date) blockers.push("The end date is before the start date.");
  if (input.midyear_review_enabled) {
    if (!input.midyear_due_date) blockers.push("The Mid-Year Review is on but has no due date.");
    else if (input.start_date && input.end_date && (input.midyear_due_date < input.start_date || input.midyear_due_date > input.end_date)) {
      blockers.push("The Mid-Year due date is outside the cycle.");
    }
    if (input.midyear_window_start && input.midyear_due_date && input.midyear_window_start > input.midyear_due_date) {
      blockers.push("The Mid-Year window starts after its due date.");
    }
  }
  if (!input.template.ok) blockers.push(...input.template.problems);
  if (input.otherOpenCycleNames.length > 0) {
    warnings.push(`Another cycle is already open: ${input.otherOpenCycleNames.join(", ")}.`);
  }
  if (input.activeEmployees === 0) warnings.push("No active employees are in the synchronised list. Open the cycle after a successful employee sync.");
  if (input.employeesWithoutSupervisor > 0) {
    const names = (input.employeesWithoutSupervisorNames ?? []).filter(Boolean);
    const shown = names.slice(0, 20);
    const extra = names.length > shown.length ? ` and ${names.length - shown.length} more` : "";
    const who = shown.length > 0 ? `: ${shown.join(", ")}${extra}` : "";
    warnings.push(
      `${input.employeesWithoutSupervisor} active employee(s) have no supervisor recorded${who}. Assign a supervisor in HRMIS and run employee sync, or assign the supervisor on the appraisal after the cycle opens. An appraisal without a supervisor cannot be submitted until HR assigns one.`
    );
  }
  return { ready: blockers.length === 0, blockers, warnings };
}
