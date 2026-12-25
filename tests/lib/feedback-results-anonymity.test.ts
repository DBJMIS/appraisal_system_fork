import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildCycleResultsForEmployees,
  getFeedbackCycleResultsForViewer,
  getParticipantOverallAverageSubmitted,
  getViewerAllowedResultEmployeeIds,
} from "@/lib/feedback-cycle-results";
import { loadGapAnalysisForParticipant } from "@/lib/feedback-gap-analysis";

type Row = Record<string, unknown>;

function query(rows: Row[]) {
  let filtered = [...rows];
  const b = {
    select: () => b,
    order: () => b,
    eq: (c: string, v: unknown) => ((filtered = filtered.filter((r) => r[c] === v)), b),
    in: (c: string, vs: unknown[]) => ((filtered = filtered.filter((r) => vs.includes(r[c]))), b),
    not: (c: string) => ((filtered = filtered.filter((r) => r[c] != null)), b),
    maybeSingle: async () => ({ data: filtered[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({ data: filtered, error: null }).then(res, rej),
  };
  return b;
}

const CYCLE = "c1";
const reviewers: Row[] = [
  // Viewer A: one peer (below threshold), two direct reports (cycle does not release DR to reviewee)
  { id: "a-self", cycle_id: CYCLE, participant_employee_id: "A", reviewer_employee_id: "A", reviewer_type: "SELF", status: "Submitted" },
  { id: "a-mgr", cycle_id: CYCLE, participant_employee_id: "A", reviewer_employee_id: "M", reviewer_type: "MANAGER", status: "Submitted" },
  { id: "a-p1", cycle_id: CYCLE, participant_employee_id: "A", reviewer_employee_id: "P1", reviewer_type: "PEER", status: "Submitted" },
  { id: "a-d1", cycle_id: CYCLE, participant_employee_id: "A", reviewer_employee_id: "D1", reviewer_type: "DIRECT_REPORT", status: "Submitted" },
  { id: "a-d2", cycle_id: CYCLE, participant_employee_id: "A", reviewer_employee_id: "D2", reviewer_type: "DIRECT_REPORT", status: "Submitted" },
  // Team member B (A is B's MANAGER reviewer): two peers
  { id: "b-mgr", cycle_id: CYCLE, participant_employee_id: "B", reviewer_employee_id: "A", reviewer_type: "MANAGER", status: "Submitted" },
  { id: "b-p1", cycle_id: CYCLE, participant_employee_id: "B", reviewer_employee_id: "P1", reviewer_type: "PEER", status: "Submitted" },
  { id: "b-p2", cycle_id: CYCLE, participant_employee_id: "B", reviewer_employee_id: "P2", reviewer_type: "PEER", status: "Submitted" },
  // C: A only reviews C as a DIRECT_REPORT — A must not see C's results
  { id: "c-dr", cycle_id: CYCLE, participant_employee_id: "C", reviewer_employee_id: "A", reviewer_type: "DIRECT_REPORT", status: "Submitted" },
];

const responses: Row[] = reviewers.flatMap((r, i) => [
  { reviewer_id: r.id, question_id: "q1", score: 1 + (i % 5), comment: `comment ${r.id}`, submitted_at: "2026-01-01" },
  { reviewer_id: r.id, question_id: "q2", score: 1 + ((i + 2) % 5), comment: null, submitted_at: "2026-01-01" },
]);

function fake() {
  const tables: Record<string, Row[]> = {
    feedback_cycle: [
      {
        id: CYCLE,
        cycle_name: "2026",
        status: "Closed",
        end_date: null,
        peer_feedback_visible_to_reviewee: true,
        direct_report_feedback_visible_to_reviewee: false,
      },
    ],
    feedback_participant: [
      { cycle_id: CYCLE, employee_id: "A" },
      { cycle_id: CYCLE, employee_id: "B" },
      { cycle_id: CYCLE, employee_id: "C" },
    ],
    feedback_reviewer: reviewers,
    feedback_response: responses,
    feedback_question: [
      { id: "q1", question_text: "Leads", competency_group: "Leadership" },
      { id: "q2", question_text: "Communicates", competency_group: "Communication" },
    ],
    employees: [
      { employee_id: "A", full_name: "Alex" },
      { employee_id: "B", full_name: "Blair" },
      { employee_id: "C", full_name: "Casey" },
    ],
  };
  return { from: (t: string) => query(tables[t] ?? []) } as unknown as SupabaseClient;
}

describe("360 results access and anonymity", () => {
  it("scopes a viewer to themselves and participants they review as MANAGER, not as DIRECT_REPORT", async () => {
    const ids = await getViewerAllowedResultEmployeeIds(fake(), CYCLE, "A");
    expect(ids.sort()).toEqual(["A", "B"]);
  });

  it("withholds below-threshold and unreleased groups, and the overall that would reveal them", async () => {
    const payload = await getFeedbackCycleResultsForViewer(fake(), CYCLE, "A");
    const a = payload!.results.find((r) => r.employee_id === "A")!;
    const b = payload!.results.find((r) => r.employee_id === "B")!;

    expect(a.peer).toBeNull();
    expect(a.direct_report).toBeNull();
    expect(a.manager).not.toBeNull();
    expect(a.self).not.toBeNull();
    expect(payload!.weighted_overall.A).toBeNull();

    expect(b.peer).not.toBeNull();
    expect(payload!.weighted_overall.B).not.toBeNull();
    expect(payload!.results.some((r) => r.employee_id === "C")).toBe(false);
  });

  it("leaves the HR/admin view (no viewer) unfiltered", async () => {
    const payload = await buildCycleResultsForEmployees(fake(), CYCLE, ["A"]);
    const a = payload.results[0];
    expect(a.peer).not.toBeNull();
    expect(a.direct_report).not.toBeNull();
    expect(payload.weighted_overall.A).not.toBeNull();
  });

  it("drops anonymous groups from the reviewee gap analysis when below threshold or unreleased", async () => {
    const gaps = await loadGapAnalysisForParticipant(fake(), CYCLE, "A");
    expect(gaps.length).toBeGreaterThan(0);
    for (const g of gaps) {
      expect(g.peer).toBeNull();
      expect(g.direct_report).toBeNull();
      expect(g.manager).not.toBeNull();
    }
  });

  it("does not show the all-reviewer mean while a single anonymous reviewer could be backed out", async () => {
    expect(await getParticipantOverallAverageSubmitted(fake(), CYCLE, "A")).toBeNull();
    expect(await getParticipantOverallAverageSubmitted(fake(), CYCLE, "B")).not.toBeNull();
  });
});
