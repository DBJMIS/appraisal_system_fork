/**
 * The canonical appraisal scoring engine (docs/scoring-specification.md). Every displayed, stored, printed or
 * reported appraisal score comes from calcSummary(); nothing else computes section or overall scores.
 *
 * - Supervisor perspective (the official score): supervisor-verified KPI results and supervisor ratings only.
 * - Employee perspective (self-assessment): the employee's own results and ratings only.
 * Neither perspective ever falls back to the other. A section with any unassessed item has no score, and
 * an appraisal with any incomplete section has no total: a missing assessment never earns points.
 */

export type GradeLetter = "A" | "B" | "C" | "D" | "E";
export type ScorePerspective = "supervisor" | "employee";

/** Identifies the calculation rules behind a stored score. Bump when any rule below changes. */
export const SUMMARY_ENGINE_VERSION = "summary-calc/v2";

export interface ComponentScore {
  key: string;
  name: string;
  sub: string;
  weight: number;
  /** Section achievement 0-100 (whole number); null while the section is incomplete. */
  actual: number | null;
  /** Points out of `weight`, one decimal; null while the section is incomplete. */
  points: number | null;
  grade: GradeLetter | null;
  gradeThresholds: { A: number; B: number; C: number; D: number; E: number };
  complete: boolean;
  /** Items that must be assessed (weight above zero) and how many are. */
  required: number;
  assessed: number;
}

export interface SummaryResult {
  components: ComponentScore[];
  totalWeight: number;
  /** Sum of section points, one decimal; null until every section is complete. */
  totalPoints: number | null;
  overallPct: number | null;
  overallGrade: GradeLetter | null;
  gradeBand: string | null;
  isManagementTrack: boolean;
  perspective: ScorePerspective;
  complete: boolean;
  /** What stops the result from being complete. */
  missing: string[];
  /** Data-quality findings that do not stop the calculation (for example weights not totalling 100). */
  warnings: string[];
}

export interface WorkplanItemSummary {
  weight: number;
  /** Supervisor-verified result (0-100): the official figure. */
  actual_result?: number | null;
  /** The employee's own result (0-100). */
  employee_result?: number | null;
}

export interface RatingItem {
  manager_rating?: string | null;
  self_rating?: string | null;
}

/** Optional weight per item for weighted section scoring (weight × factor). */
export interface WeightedRatingItem extends RatingItem {
  weight?: number | null;
}

export interface SummaryCalcProps {
  workplanItems: WorkplanItemSummary[];
  competencies: WeightedRatingItem[];
  technical: WeightedRatingItem[];
  productivity: WeightedRatingItem[];
  leadership?: WeightedRatingItem[];
  isManagementTrack: boolean;
}

// ── Rules (stored with every snapshot; see CALCULATION_RULES) ──

/** Section weights by track. Configured here only; HR-owned (specification section 2). */
export const SECTION_WEIGHTS = {
  management: { cc: 10, prod: 10, technical: 10, leadership: 10, workplan: 60 },
  nonManagement: { cc: 10, prod: 10, technical: 10, workplan: 70 },
} as const;

/** Rating code → factor. 1-10 is the live scale (migration 0054); A-E survives only on legacy rows. */
export const RATING_FACTORS: Readonly<Record<string, number>> = {
  "1": 0.1, "2": 0.2, "3": 0.3, "4": 0.4, "5": 0.5,
  "6": 0.6, "7": 0.7, "8": 0.8, "9": 0.9, "10": 1,
  A: 1, B: 0.8, C: 0.6, D: 0.4, E: 0.2,
};

/** Share of a section's weight awarded for any assessed achievement below this percentage (the "20% floor"). */
export const POINTS_FLOOR_PCT = 20;

/** Lowest percentage for each grade; a total is graded after rounding to one decimal. */
export const GRADE_THRESHOLDS: readonly { grade: GradeLetter; min: number }[] = [
  { grade: "A", min: 95 },
  { grade: "B", min: 90 },
  { grade: "C", min: 80 },
  { grade: "D", min: 70 },
  { grade: "E", min: 0 },
];

export const CALCULATION_RULES = {
  engine: SUMMARY_ENGINE_VERSION,
  sectionWeights: SECTION_WEIGHTS,
  ratingFactors: RATING_FACTORS,
  pointsFloorPct: POINTS_FLOOR_PCT,
  pointsCapPct: 100,
  gradeThresholds: GRADE_THRESHOLDS,
  rounding: {
    sectionActual: "whole percent, half up",
    sectionPoints: "one decimal, half up",
    total: "sum of rounded section points, one decimal, half up",
    grade: "from the rounded total",
  },
  missing: "an unassessed item leaves its section and the total without a score",
} as const;

// ── Precision ──

/** Decimal half-up rounding that is not disturbed by binary floating point (2.45 → 2.5, 84.5 → 85). */
export function roundHalfUp(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const clean = Number(value.toFixed(10));
  if (Math.abs(clean) < 1e-9) return 0;
  const sign = clean < 0 ? -1 : 1;
  const [mantissa, exp = "0"] = String(Math.abs(clean)).split("e");
  const shifted = Math.round(Number(`${mantissa}e${Number(exp) + decimals}`));
  const [m2, e2 = "0"] = String(shifted).split("e");
  return sign * Number(`${m2}e${Number(e2) - decimals}`);
}

/** One-decimal display for every score (UI, PDF, exports); "—" when there is no score. */
export function formatScore(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : roundHalfUp(value, 1).toFixed(1);
}

// ── Points: linear between the 20% floor and the 100% cap ──

/**
 * Points for a section: weight × achievement / 100, with achievement limited to 20-100.
 * (Equivalent to the original Excel banded interpolation, whose bands all lie on that line.)
 * Only ever called with an assessed achievement; unassessed sections receive no points at all.
 */
export function calcPoints(weight: number, actual: number): number {
  if (actual >= 100) return weight;
  if (actual <= POINTS_FLOOR_PCT) return (weight * POINTS_FLOOR_PCT) / 100;
  return (weight * actual) / 100;
}

/** An objective's weighted contribution (weight × result / 100), as shown per row and in workplan totals. */
export function weightedContribution(weight: number, result: number | null | undefined): number | null {
  if (result == null || !Number.isFinite(result)) return null;
  return roundHalfUp(((Number(weight) || 0) * result) / 100, 1);
}

export function deriveGrade(pct: number): GradeLetter {
  for (const t of GRADE_THRESHOLDS) if (pct >= t.min) return t.grade;
  return "E";
}

/** Ranges state GRADE_THRESHOLDS at the one-decimal precision a total is graded at. */
export const GRADE_BANDS: Record<GradeLetter, { label: string; range: string; short: string }> = {
  A: { label: "Highly Exceeds Expectations", short: "Highly Exceeds", range: "95.0–100" },
  B: { label: "Exceeds Expectations", short: "Exceeds", range: "90.0–94.9" },
  C: { label: "Meets Expectations", short: "Meets", range: "80.0–89.9" },
  D: { label: "Below Expectations", short: "Below", range: "70.0–79.9" },
  E: { label: "Far Below Expectations", short: "Far Below", range: "below 70.0" },
};

export const GRADE_STYLES: Record<
  GradeLetter,
  { bg: string; border: string; text: string; barColor: string; ringStroke: string }
> = {
  A: { bg: "bg-ds-success-subtle", border: "border-ds-success-border", text: "text-ds-success", barColor: "#059669", ringStroke: "#34d399" },
  B: { bg: "bg-ds-info-subtle", border: "border-ds-info-border", text: "text-ds-info", barColor: "#2563eb", ringStroke: "#60a5fa" },
  C: { bg: "bg-ds-info-subtle", border: "border-ds-info-border", text: "text-ds-info", barColor: "#0284c7", ringStroke: "#38bdf8" },
  D: { bg: "bg-ds-warning-subtle", border: "border-ds-warning-border", text: "text-ds-warning", barColor: "#d97706", ringStroke: "#fbbf24" },
  E: { bg: "bg-ds-error-subtle", border: "border-ds-error-border", text: "text-ds-error", barColor: "#dc2626", ringStroke: "#f87171" },
};

// ── Sections ──

interface SectionOutcome {
  actual: number | null;
  required: number;
  assessed: number;
  missing: string[];
  warnings: string[];
}

const WEIGHT_TOLERANCE = 0.01;

function weightWarning(label: string, total: number): string[] {
  return Math.abs(total - 100) > WEIGHT_TOLERANCE ? [`${label}: weights total ${roundHalfUp(total, 2)}, not 100`] : [];
}

/**
 * Rating section: Σ(weight × factor) / Σweight × 100 over items with a weight above zero. When no item has
 * a weight (legacy rows), every item counts equally. Every counted item must carry a valid rating.
 */
function ratingSection(label: string, items: WeightedRatingItem[], perspective: ScorePerspective): SectionOutcome {
  if (items.length === 0) {
    return { actual: null, required: 0, assessed: 0, missing: [`${label}: no items to assess`], warnings: [] };
  }
  const weighted = items.some((i) => Number(i.weight) > 0);
  const counted = weighted ? items.filter((i) => Number(i.weight) > 0) : items;
  let sum = 0;
  let totalWeight = 0;
  let assessed = 0;
  for (const item of counted) {
    const w = weighted ? Number(item.weight) : 1;
    const code = perspective === "supervisor" ? item.manager_rating : item.self_rating;
    const factor = code != null ? RATING_FACTORS[String(code)] : undefined;
    totalWeight += w;
    if (factor === undefined) continue;
    sum += w * factor;
    assessed++;
  }
  const warnings = weighted ? weightWarning(label, totalWeight) : [];
  if (assessed < counted.length) {
    const who = perspective === "supervisor" ? "supervisor" : "employee";
    return {
      actual: null,
      required: counted.length,
      assessed,
      missing: [`${label}: ${counted.length - assessed} of ${counted.length} ${who} rating(s) missing`],
      warnings,
    };
  }
  return { actual: roundHalfUp((sum / totalWeight) * 100, 0), required: counted.length, assessed, missing: [], warnings };
}

/** Workplan section: Σ(weight × result) / Σweight over objectives with a weight above zero. */
function workplanSection(items: WorkplanItemSummary[], perspective: ScorePerspective): SectionOutcome {
  const counted = items.filter((i) => Number(i.weight) > 0);
  if (counted.length === 0) {
    return { actual: null, required: 0, assessed: 0, missing: ["Workplan: no weighted objectives"], warnings: [] };
  }
  let sum = 0;
  let totalWeight = 0;
  let assessed = 0;
  let invalid = 0;
  for (const item of counted) {
    const w = Number(item.weight);
    const raw = perspective === "supervisor" ? item.actual_result : item.employee_result;
    totalWeight += w;
    if (raw == null) continue;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0 || v > 100) {
      invalid++;
      continue;
    }
    sum += w * v;
    assessed++;
  }
  const warnings = weightWarning("Workplan", totalWeight);
  const missing: string[] = [];
  const who = perspective === "supervisor" ? "a supervisor-verified" : "an employee";
  if (invalid > 0) missing.push(`Workplan: ${invalid} objective(s) with a result outside 0-100`);
  if (assessed + invalid < counted.length) {
    missing.push(`Workplan: ${counted.length - assessed - invalid} of ${counted.length} objective(s) without ${who} result`);
  }
  if (missing.length > 0) return { actual: null, required: counted.length, assessed, missing, warnings };
  return { actual: roundHalfUp(sum / totalWeight, 0), required: counted.length, assessed, missing: [], warnings };
}

const SECTION_META = {
  cc: { name: "Core Competencies", sub: "Value-based & soft skill ratings" },
  prod: { name: "Productivity Rating", sub: "Output and efficiency assessment" },
  technical: { name: "Technical Competency", sub: "Role-specific technical skills" },
  leadership: { name: "Leadership & Management", sub: "Team management effectiveness" },
  workplan: { name: "Workplan Achievement", sub: "KPI results vs. agreed targets" },
} as const;

// ── Main calculation ──
export function calcSummary(props: SummaryCalcProps, options: { perspective?: ScorePerspective } = {}): SummaryResult {
  const perspective = options.perspective ?? "supervisor";
  const { isManagementTrack } = props;
  const weights: Record<string, number> = isManagementTrack ? SECTION_WEIGHTS.management : SECTION_WEIGHTS.nonManagement;

  const outcomes: Record<string, SectionOutcome> = {
    cc: ratingSection("Core Competencies", props.competencies ?? [], perspective),
    prod: ratingSection("Productivity", props.productivity ?? [], perspective),
    technical: ratingSection("Technical Competency", props.technical ?? [], perspective),
    ...(isManagementTrack ? { leadership: ratingSection("Leadership", props.leadership ?? [], perspective) } : {}),
    workplan: workplanSection(props.workplanItems ?? [], perspective),
  };

  const order = isManagementTrack
    ? (["cc", "prod", "technical", "leadership", "workplan"] as const)
    : (["cc", "prod", "technical", "workplan"] as const);

  const components: ComponentScore[] = order.map((key) => {
    const weight = weights[key];
    const o = outcomes[key];
    const complete = o.actual != null;
    return {
      key,
      ...SECTION_META[key],
      weight,
      actual: o.actual,
      points: complete ? roundHalfUp(calcPoints(weight, o.actual as number), 1) : null,
      grade: complete ? deriveGrade(o.actual as number) : null,
      gradeThresholds: { A: weight, B: weight * 0.8, C: weight * 0.6, D: weight * 0.4, E: weight * 0.2 },
      complete,
      required: o.required,
      assessed: o.assessed,
    };
  });

  const missing = order.flatMap((k) => outcomes[k].missing);
  const warnings = order.flatMap((k) => outcomes[k].warnings);
  const complete = missing.length === 0;
  const totalPoints = complete ? roundHalfUp(components.reduce((s, c) => s + (c.points as number), 0), 1) : null;
  const overallGrade = totalPoints != null ? deriveGrade(totalPoints) : null;

  return {
    components,
    totalWeight: 100,
    totalPoints,
    overallPct: totalPoints,
    overallGrade,
    gradeBand: overallGrade ? GRADE_BANDS[overallGrade].label : null,
    isManagementTrack,
    perspective,
    complete,
    missing,
    warnings,
  };
}
