// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const mocks = vi.hoisted(() => ({ browserCreateClient: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ createClient: mocks.browserCreateClient }));

import { WorkplanSection } from "@/components/appraisal/WorkplanSection";
import { TooltipProvider } from "@/components/ui/tooltip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const jsonResponse = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

async function flush() {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const query = { select: () => query, eq: () => query, in: async () => ({ data: [] }) };
  mocks.browserCreateClient.mockReturnValue({ from: () => query });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).endsWith("/workplan")) {
        return jsonResponse({
          workplan: { id: "wp-1", status: "draft", locked_at: null, submitted_at: null, rejection_reason: null },
          items: [
            {
              id: "i-1",
              workplan_id: "wp-1",
              corporate_objective: "Corporate",
              division_objective: "Division",
              major_task: "Prepare the quarterly finance pack for the leadership review",
              key_output: "Pack issued",
              performance_standard: "Issued on time",
              weight: 100,
              metric_type: "PERCENT",
              metric_target: 100,
            },
          ],
        });
      }
      if (String(url).endsWith("/objectives")) return jsonResponse([]);
      return jsonResponse({}, 404);
    })
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("draft workplan actions", () => {
  it("keeps Add objective outlined and leaves saving to the bottom bar", async () => {
    await act(async () => {
      root.render(
        createElement(
          TooltipProvider,
          null,
          createElement(WorkplanSection, {
            appraisalId: "a-1",
            appraisalStatus: "DRAFT",
            cyclePhase: "PLANNING",
            isEmployee: true,
            isManager: false,
            isHR: false,
          })
        )
      );
    });
    await flush();
    const labels = [...container.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
    expect(labels.some((label) => label.includes("Save Workplan"))).toBe(false);
    const add = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Add objective"));
    expect(add).toBeTruthy();
    expect(add!.className).toContain("border");
    expect(add!.className).toContain("bg-white");
    expect(add!.getAttribute("style") ?? "").not.toContain("#0d0d0d");
    expect([...container.querySelectorAll("button")].filter((button) => button.textContent?.includes("Add objective"))).toHaveLength(1);
    const headers = [...container.querySelectorAll("thead th")].map((th) => th.textContent?.replace("*", "").trim());
    expect(headers).toEqual(["Major task", "Key output", "Performance standard", "Target", "Weight", "Actions"]);
    const table = container.querySelector("table");
    expect(table).toBeTruthy();
    expect(table!.parentElement?.className).not.toContain("overflow-x-auto");
  });
});
