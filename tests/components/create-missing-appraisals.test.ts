// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

import { CreateMissingClient } from "@/app/admin/appraisals/create-missing/create-missing-client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const PEOPLE = [
  { id: "e-18", name: "Nia Newjoiner", detail: "Analyst · Operations Division" },
  { id: "e-19", name: "Noel Next", detail: "" },
];

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(people = PEOPLE, cycleName: string | null = "FY 2026/27 Annual Appraisal") {
  await act(async () => root.render(createElement(CreateMissingClient, { people, cycleName })));
}

const button = () => container.querySelector("button") as HTMLButtonElement;

describe("Create missing appraisals", () => {
  it("names everyone who will get an appraisal, and the cycle, before HR creates anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await render();
    const list = container.querySelector("[data-create-missing-list]")!;
    expect(list.textContent).toContain("These 2 employees will get a draft annual appraisal for FY 2026/27 Annual Appraisal");
    expect(container.querySelector("[data-create-missing-person='e-18']")!.textContent).toBe(
      "Nia Newjoiner · Analyst · Operations Division"
    );
    expect(container.querySelector("[data-create-missing-person='e-19']")!.textContent).toBe("Noel Next");
    expect(button().textContent).toBe("Create missing appraisals (2)");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends exactly the listed employees and reports the outcome by name", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({
        created: 1,
        createdWithoutSupervisor: ["e-18"],
        alreadyExisted: [],
        notEligible: ["e-19"],
        failed: [],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    await render();
    await act(async () => button().click());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body))).toEqual({ employee_ids: ["e-18", "e-19"] });
    const result = container.querySelector("[data-create-missing-result]")!.textContent!;
    expect(result).toContain("Assign a supervisor from each appraisal before planning can be approved: Nia Newjoiner");
    expect(result).toContain("Not eligible in HRMIS, not created: Noel Next");
    expect(result).not.toContain("e-18");
  });

  it("with nobody flagged, says so and cannot run", async () => {
    await render([]);
    expect(container.querySelector("[data-create-missing-empty]")!.textContent).toContain("did not flag anyone");
    expect(container.querySelector("[data-create-missing-list]")).toBeNull();
    expect(button().disabled).toBe(true);
  });
});
