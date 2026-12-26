/**
 * Performance analytics for one cycle, from the Batch 5 score standings (lib/official-scores.ts) only.
 *
 * - Official: COMPLETE appraisals. Awaiting finalisation (the FINAL snapshot sent for signature) is reported
 *   separately as provisional and never mixed into official figures. In-progress appraisals have no score.
 * - Scores are never recalculated. The grade is the snapshot's stored grade; a legacy score with no letter grade
 *   is graded from its stored total, rounded to one decimal, with the official thresholds.
 * - A completed appraisal with no stored score is "missing", never zero.
 * - No rankings, no forced distribution, no averages by person, nothing about pay or promotion.
 */
import type { AppraisalScoreStanding } from "@/lib/official-scores";
import { deriveGrade, roundHalfUp, type GradeLetter } from "@/lib/summary-calc";
import { percentOf } from "@/lib/reporting/operations";
import type { CyclePopulation, ReportAppraisal } from "@/lib/reporting/population";

export const GRADE_LETTERS: readonly GradeLetter[] = ["A", "B", "C", "D", "E"];

export type GradeCounts = Record<GradeLetter, number>;

const emptyCounts = (): GradeCounts => ({ A: 0, B: 0, C: 0, D: 0, E: 0 });

export interface GradedScore {
  grade: GradeLetter;
  /** True when the letter came from the stored total rather than a stored grade. */
  derived: boolean;
  /** Stored grade disagrees with the official thresholds applied to the stored total. */
  mismatch: boolean;
}

function storedLetter(grade: string | null): GradeLetter | null {
  const g = String(grade ?? "").trim().toUpperCase();
  return (GRADE_LETTERS as readonly string[]).includes(g) ? (g as GradeLetter) : null;
}

/** The grade a stored score maps to; null when there is no stored total. */
export function gradeOfStanding(s: Pick<AppraisalScoreStanding, "total" | "grade">): GradedScore | null {
  if (s.total == null || !Number.isFinite(s.total)) return null;
  const fromTotal = deriveGrade(roundHalfUp(s.total, 1));
  const stored = storedLetter(s.grade);
  if (stored) return { grade: stored, derived: false, mismatch: stored !== fromTotal };
  return { grade: fromTotal, derived: true, mismatch: false };
}

export interface DistributionBlock {
  counts: GradeCounts;
  /** Appraisals graded in this block: the denominator for its percentages. */
  graded: number;
  percentages: Record<GradeLetter, number | null>;
}

function block(counts: GradeCounts): DistributionBlock {
  const graded = GRADE_LETTERS.reduce((n, g) => n + counts[g], 0);
  const percentages = Object.fromEntries(GRADE_LETTERS.map((g) => [g, percentOf(counts[g], graded)])) as Record<GradeLetter, number | null>;
  return { counts, graded, percentages };
}

export interface DivisionRow {
  divisionId: string | null;
  counted: number;
  completed: number;
  official: GradeCounts;
  missingScore: number;
}

export interface AnalyticsSummary {
  population: { counted: number; cancelled: number; leavers: number };
  completed: number;
  awaitingFinalisation: number;
  inProgress: number;
  /** Completed with no stored score (shown, never counted as zero). */
  missingScore: number;
  official: DistributionBlock;
  provisional: DistributionBlock;
  /** Grades taken from stored totals because no letter was stored (legacy records). */
  derivedGrades: number;
  /** Stored grade disagrees with its stored total: listed for HR to check, the stored grade is reported. */
  gradeMismatches: string[];
  missingScoreIds: string[];
  divisions: DivisionRow[];
}

export function buildAnalyticsSummary(pop: CyclePopulation, standings: Map<string, AppraisalScoreStanding>): AnalyticsSummary {
  const official = emptyCounts();
  const provisional = emptyCounts();
  let completed = 0;
  let awaiting = 0;
  let inProgress = 0;
  let derived = 0;
  const mismatches: string[] = [];
  const missing: string[] = [];
  const divisions = new Map<string, DivisionRow>();
  const divisionKey = (a: ReportAppraisal) => a.division_id ?? "";

  for (const a of pop.counted) {
    const s = standings.get(a.id);
    const key = divisionKey(a);
    const row = divisions.get(key) ?? { divisionId: a.division_id, counted: 0, completed: 0, official: emptyCounts(), missingScore: 0 };
    row.counted++;
    divisions.set(key, row);

    const standing = s?.standing ?? "IN_PROGRESS";
    if (standing === "IN_PROGRESS") {
      inProgress++;
      continue;
    }
    const graded = s ? gradeOfStanding(s) : null;
    if (standing === "OFFICIAL") {
      completed++;
      row.completed++;
      if (!graded) {
        missing.push(a.id);
        row.missingScore++;
        continue;
      }
      official[graded.grade]++;
      row.official[graded.grade]++;
    } else {
      awaiting++;
      if (!graded) continue;
      provisional[graded.grade]++;
    }
    if (graded.derived) derived++;
    if (graded.mismatch) mismatches.push(a.id);
  }

  return {
    population: { counted: pop.counted.length, cancelled: pop.cancelled.length, leavers: pop.leavers.length },
    completed,
    awaitingFinalisation: awaiting,
    inProgress,
    missingScore: missing.length,
    official: block(official),
    provisional: block(provisional),
    derivedGrades: derived,
    gradeMismatches: mismatches.sort(),
    missingScoreIds: missing.sort(),
    divisions: [...divisions.values()],
  };
}

export interface TrendPoint {
  cycleId: string;
  cycleName: string;
  endDate: string | null;
  counted: number;
  completed: number;
  official: DistributionBlock;
  missingScore: number;
}

/** One point per cycle, oldest first. Each point uses only its own cycle's population. */
export function trendPoint(summary: AnalyticsSummary, cycle: { id: string; name: string; end_date: string | null }): TrendPoint {
  return {
    cycleId: cycle.id,
    cycleName: cycle.name,
    endDate: cycle.end_date,
    counted: summary.population.counted,
    completed: summary.completed,
    official: summary.official,
    missingScore: summary.missingScore,
  };
}
