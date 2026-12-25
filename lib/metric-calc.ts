/**
 * Workplan KPI results (docs/scoring-specification.md section 3).
 * An objective's result (0-100) is always derived from its type-specific inputs; employee and supervisor
 * results use the same rule on their own inputs, and neither is ever substituted for the other.
 * Null means "not assessed"; 0 is a valid result.
 */

export type MetricType = "NUMBER" | "DATE" | "PERCENT";

export interface WorkplanMetricItem {
  metric_type?: MetricType | null;
  metric_target?: number | null;
  metric_deadline?: string | null;
  metric_actual_raw?: number | null;
  metric_completion_date?: string | null;
  actual_result?: number | null;
  /** Manager assessment columns (used only in MANAGER_REVIEW) */
  mgr_actual_raw?: number | null;
  mgr_completion_date?: string | null;
  mgr_result?: number | null;
}

export interface KpiInput {
  type?: MetricType | null;
  target?: number | null;
  deadline?: string | null;
  /** NUMBER and PERCENT: the achieved figure. */
  raw?: number | null;
  /** DATE: the completion date. */
  completionDate?: string | null;
}

const DAY_MS = 86_400_000;

/** UTC midnight of a YYYY-MM-DD date (time and zone parts ignored); null when not a real date. */
function dayValue(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const check = new Date(t);
  return check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? t : null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Days between deadline and completion (positive = late); null when either date is missing or invalid. */
export function daysLate(deadline: string | null | undefined, completed: string | null | undefined): number | null {
  const d = dayValue(deadline);
  const c = dayValue(completed);
  if (d == null || c == null) return null;
  return Math.round((c - d) / DAY_MS);
}

/**
 * The single KPI rule. NUMBER: actual / target, capped at 100, target must be above zero.
 * PERCENT: the figure itself, capped at 100. DATE: 100 on or before the deadline, then minus
 * round(days late / 90 × 100), never below 20. Negative figures are invalid and score nothing.
 */
export function calcKpiResult(input: KpiInput): number | null {
  const type = input.type ?? "PERCENT";
  switch (type) {
    case "NUMBER": {
      if (!finite(input.raw) || input.raw < 0 || !finite(input.target) || input.target <= 0) return null;
      return Math.min(100, Math.round((input.raw / input.target) * 100));
    }
    case "DATE": {
      const late = daysLate(input.deadline, input.completionDate);
      if (late == null) return null;
      if (late <= 0) return 100;
      return Math.max(20, 100 - Math.min(80, Math.round((late / 90) * 100)));
    }
    case "PERCENT":
    default: {
      if (!finite(input.raw) || input.raw < 0) return null;
      return Math.min(100, input.raw);
    }
  }
}

/** Why a KPI input cannot be stored, or null when it is acceptable (missing is acceptable: not yet assessed). */
export function kpiInputError(input: KpiInput): string | null {
  const type = input.type ?? "PERCENT";
  if (type === "DATE") {
    if (input.completionDate != null && input.completionDate !== "" && dayValue(input.completionDate) == null) {
      return "Enter a valid completion date.";
    }
    return null;
  }
  if (input.raw == null) return null;
  if (!finite(input.raw)) return "Actual results must be numbers.";
  if (input.raw < 0) return "Actual results cannot be negative.";
  return null;
}

/** Compute 0-100 percentage from the employee's type-specific fields. Returns null if insufficient data. */
export function calcMetricPercentage(item: WorkplanMetricItem): number | null {
  return calcKpiResult({
    type: item.metric_type,
    target: item.metric_target,
    deadline: item.metric_deadline,
    raw: item.metric_actual_raw,
    completionDate: item.metric_completion_date,
  });
}

/** Compute 0-100 supervisor result from mgr_actual_raw / mgr_completion_date, by the same rule. */
export function calcMgrResult(item: WorkplanMetricItem): number | null {
  return calcKpiResult({
    type: item.metric_type,
    target: item.metric_target,
    deadline: item.metric_deadline,
    raw: item.mgr_actual_raw,
    completionDate: item.mgr_completion_date,
  });
}

export interface DateVariance {
  daysLate: number;
  label: string;
  isLate: boolean;
}

/** For DATE type, get days late/early and display label. */
export function getDateVariance(item: WorkplanMetricItem): DateVariance | null {
  if (item.metric_type !== "DATE") return null;
  const days = daysLate(item.metric_deadline, item.metric_completion_date);
  if (days == null) return null;
  return {
    daysLate: days,
    isLate: days > 0,
    label:
      days === 0
        ? "Completed on deadline"
        : days < 0
          ? `${Math.abs(days)} day${Math.abs(days) !== 1 ? "s" : ""} early`
          : `${days} day${days !== 1 ? "s" : ""} late`,
  };
}
