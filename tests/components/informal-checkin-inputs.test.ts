// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ActiveCheckInCard } from "@/components/appraisal/checkins/ActiveCheckInCard";
import type { CheckInWithResponses } from "@/types/checkins";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("alert", vi.fn());
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const response = (id: string, metric_type: string, extra: Record<string, unknown> = {}) => ({
  id: `r-${id}`,
  check_in_id: "ci-1",
  workplan_item_id: id,
  employee_status: null,
  progress_pct: null,
  employee_comment: null,
  mgr_status_override: null,
  mgr_comment: null,
  workplan_item: { id, major_task: `Task ${id}`, key_output: `Output ${id}`, metric_type, metric_target: metric_type === "NUMBER" ? 10 : 100, weight: 30 },
  ...extra,
});

function checkIn(): CheckInWithResponses {
  return {
    id: "ci-1",
    appraisal_id: "a-1",
    title: "Q2 check-in",
    check_in_type: "QUARTERLY",
    review_mode: "INFORMAL",
    initiated_by: null,
    due_date: "2026-09-30",
    status: "OPEN",
    employee_submitted_at: null,
    manager_reviewed_at: null,
    manager_overall_notes: null,
    note_to_employee: null,
    created_at: "2026-09-01",
    updated_at: "2026-09-01",
    responses: [
      response("i-date", "DATE", { employee_completion_date: "2026-05-30" }),
      response("i-num", "NUMBER", { employee_actual_raw: 4, progress_pct: 40 }),
      response("i-pct", "PERCENT"),
    ],
  } as unknown as CheckInWithResponses;
}

async function renderEmployeeCard() {
  await act(async () =>
    root.render(
      createElement(ActiveCheckInCard, {
        appraisalId: "a-1",
        checkIn: checkIn(),
        appraisal: { employeeName: "Employee", employee_id: "emp-1", manager_employee_id: "mgr-1", status: "IN_PROGRESS" },
        currentUser: { employee_id: "emp-1", roles: [] },
        role: "EMPLOYEE",
        onUpdate: vi.fn(),
      })
    )
  );
}

const saveDraft = () => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save draft")!;

describe("informal check-in inputs (Batch 6)", () => {
  it("no longer offers an 'Apply to annual appraisal' option that did nothing, and says where the annual result goes", async () => {
    await renderEmployeeCard();
    expect(container.textContent).not.toContain("Apply to annual appraisal");
    expect(container.querySelector("[data-checkin-date-note]")!.textContent).toContain("Your annual result is entered in your self-assessment.");
  });

  it("shows the saved completion date and figure again and sends them with the draft", async () => {
    await renderEmployeeCard();
    expect(container.querySelector<HTMLInputElement>("[data-checkin-completion-date]")!.value).toBe("2026-05-30");
    expect(container.querySelector<HTMLInputElement>('input[type="number"]')!.value).toBe("4");

    await act(async () => saveDraft().click());
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    const byId = Object.fromEntries(body.responses.map((r: { workplan_item_id: string }) => [r.workplan_item_id, r]));
    expect(byId["i-date"]).toMatchObject({ completion_date: "2026-05-30", progress_pct: 100 });
    expect(byId["i-num"]).toMatchObject({ progress_actual: 4, progress_pct: 40 });
    expect(byId["i-pct"]).not.toHaveProperty("completion_date");
    expect(byId["i-pct"]).not.toHaveProperty("progress_actual");
  });

  it("a percentage objective has a progress input", async () => {
    await renderEmployeeCard();
    expect(container.querySelectorAll('input[type="range"]')).toHaveLength(1);
  });
});
