// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PerformanceHistoryView } from "@/components/performance-history-view";
import type { PerformanceHistoryItem } from "@/lib/history-data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item: PerformanceHistoryItem = {
  appraisal_id: "a-1",
  cycle_id: "c-1",
  cycle_name: "FY 2026",
  cycle_type: "annual",
  fiscal_year: "2026",
  end_date: "2027-03-31",
  status: "COMPLETE",
  total_score: 88,
  final_rating: "B",
  manager_recommendation: null,
  manager_justification: null,
  hr_final_decision: null,
  competency_score: null,
  productivity_score: null,
  leadership_score: null,
  workplan_score: null,
  score_source: "FINAL_SNAPSHOT",
  revision: 1,
  superseded_revisions: 0,
  signed_agreement_id: "ag-1",
  issues: [],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn(async () => ({
    json: async () => ({ url: "https://files.example.test/signed.pdf" }),
  })));
  vi.stubGlobal("open", vi.fn());
  vi.stubGlobal("alert", vi.fn());
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("history signed document", () => {
  it("asks the authorised download route for a short-lived URL and opens that URL", async () => {
    await act(async () => {
      root.render(createElement(PerformanceHistoryView, { items: [item] }));
    });
    const row = [...container.querySelectorAll("tr")].find((r) => r.textContent?.includes("FY 2026"));
    expect(row).toBeTruthy();
    await act(async () => {
      row!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const button = [...container.querySelectorAll("button")].find((b) => b.textContent === "Signed document");
    expect(button).toBeTruthy();
    expect(container.querySelector('a[href*="/signoff/download"]')).toBeNull();

    await act(async () => {
      button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(fetch).toHaveBeenCalledWith("/api/appraisals/a-1/signoff/download?agreementId=ag-1");
    expect(window.open).toHaveBeenCalledWith("https://files.example.test/signed.pdf", "_blank", "noopener,noreferrer");
  });
});
