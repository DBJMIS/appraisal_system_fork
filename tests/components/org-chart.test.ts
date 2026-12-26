// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { OrgChart } from "@/components/org/OrgChart";
import type { OrgChartPerson } from "@/lib/org-chart";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const person = (id: string, extra: Partial<OrgChartPerson> = {}): OrgChartPerson => ({
  hrEmployeeId: id,
  systemUserId: id,
  name: extra.name ?? id,
  jobTitle: extra.jobTitle === undefined ? "Officer" : extra.jobTitle,
  inactive: extra.inactive ?? false,
  appraisal:
    extra.appraisal === undefined
      ? { appraisalId: `ap-${id}`, status: "DRAFT", access: "direct", cycleName: "FY 2026" }
      : extra.appraisal,
  reports: extra.reports ?? [],
  hasUnloadedReports: extra.hasUnloadedReports,
});

let container: HTMLDivElement;
let root: Root;

async function renderChart(reports: OrgChartPerson[], forceStack = false) {
  await act(async () => {
    root.render(createElement(OrgChart, { reports, viewerName: "Viewer", forceStack }));
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("OrgChart", () => {
  it("shows an empty note when there are no direct reports", async () => {
    await renderChart([]);
    expect(container.textContent).toContain("No direct reports.");
  });

  it.each([1, 4])("uses a row for %s direct reports", async (count) => {
    await renderChart(Array.from({ length: count }, (_, i) => person(`p${i}`)));
    expect(container.querySelector("[data-org-layout]")!.getAttribute("data-org-layout")).toBe("row");
    expect(container.querySelectorAll("[data-org-card]")).toHaveLength(count);
  });

  it.each([5, 10])("uses a stacked list for %s direct reports", async (count) => {
    await renderChart(Array.from({ length: count }, (_, i) => person(`p${i}`)));
    expect(container.querySelector("[data-org-layout]")!.getAttribute("data-org-layout")).toBe("stack");
    expect(container.querySelectorAll("[data-org-card]")).toHaveLength(count);
  });

  it("shows a long name, a missing job title and an inactive person", async () => {
    await renderChart([
      person("long", { name: "SYNTHETIC Very Long Employee Name For Wrapping Checks" }),
      person("untitled", { jobTitle: null }),
      person("inactive", { name: "SYNTHETIC Inactive Employee", inactive: true, appraisal: null }),
    ]);
    expect(container.textContent).toContain("SYNTHETIC Very Long Employee Name For Wrapping Checks");
    expect(container.textContent).toContain("Job title not set");
    expect(container.textContent).toContain("Inactive");
    expect(container.textContent).toContain("No appraisal this cycle");
  });

  it("loads a deeper team on demand and then stops", async () => {
    await act(async () => {
      root.render(
        createElement(OrgChart, {
          reports: [person("mgr", { reports: [], hasUnloadedReports: true })],
          loadChildren: async () => [person("child", { name: "SYNTHETIC Child", reports: [], hasUnloadedReports: false })],
        })
      );
    });
    const toggle = container.querySelector<HTMLButtonElement>("[data-org-toggle]")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => toggle.click());
    expect(container.textContent).toContain("SYNTHETIC Child");
    expect(container.querySelectorAll("[data-org-toggle]")).toHaveLength(1);
  });

  it("nests four levels and announces expand state", async () => {
    const tree = person("l1", {
      reports: [
        person("l2", {
          appraisal: { appraisalId: "ap-l2", status: "DRAFT", access: "oversight", cycleName: "FY 2026" },
          reports: [
            person("l3", {
              appraisal: { appraisalId: "ap-l3", status: "IN_PROGRESS", access: "oversight", cycleName: "FY 2026" },
              reports: [
                person("l4", {
                  appraisal: { appraisalId: "ap-l4", status: "COMPLETE", access: "oversight", cycleName: "FY 2026" },
                }),
              ],
            }),
          ],
        }),
      ],
    });
    await renderChart([tree]);
    const toggle = container.querySelector<HTMLButtonElement>("[data-org-toggle]")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).not.toContain("l2");
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("l2");
    const nested = [...container.querySelectorAll<HTMLButtonElement>("[data-org-toggle]")];
    await act(async () => nested[1].click());
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>("[data-org-toggle]")][2].click());
    expect(container.textContent).toContain("l4");
    expect(container.querySelector("[data-org-depth='4']")).not.toBeNull();
    expect(container.querySelector("[data-view-only]")!.textContent).toMatch(/^View/);
  });
});
