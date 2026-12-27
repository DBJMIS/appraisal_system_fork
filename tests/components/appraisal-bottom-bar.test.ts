// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

type SaveProps = {
  registerSave?: (save: (() => Promise<void>) | null) => void;
  onDirtyChange?: (dirty: boolean) => void;
  canEditWeights?: boolean;
  canEditSetup?: boolean;
  canEditSelfRatings?: boolean;
  canEditManagerRatings?: boolean;
  oversight?: boolean;
  appraisalStatus?: string;
};

const posts: string[] = [];
let failNext = false;
let releaseSave: (() => void) | null = null;

function editableSection(name: string, endpoint: string, canEdit: (props: SaveProps) => boolean) {
  return function Section(props: SaveProps) {
    const [text, setText] = useState(`${name}-original`);
    const [error, setError] = useState<string | null>(null);
    const editable = canEdit(props);
    const { registerSave, onDirtyChange } = props;
    useEffect(() => {
      if (!registerSave) return;
      if (!editable) {
        registerSave(null);
        return () => registerSave?.(null);
      }
      registerSave(async () => {
        posts.push(endpoint);
        if (releaseSave) await new Promise<void>((resolve) => {
          const previous = releaseSave;
          releaseSave = () => {
            previous?.();
            resolve();
          };
        });
        if (failNext) {
          failNext = false;
          setError(`Could not save ${name}`);
          return;
        }
        setError(null);
        onDirtyChange?.(false);
      });
      return () => registerSave?.(null);
    }, [editable, registerSave, onDirtyChange]);
    if (!editable) return createElement("div", { "data-section": name }, `${name} read only`);
    return createElement(
      "div",
      { "data-section": name },
      createElement("input", {
        "aria-label": `${name} field`,
        value: text,
        onChange: (event: { target: { value: string } }) => {
          setText(event.target.value);
          props.onDirtyChange?.(true);
        },
      }),
      error ? createElement("p", { role: "alert" }, error) : null
    );
  };
}

vi.mock("@/components/appraisal/WorkplanSection", () => ({
  WorkplanSection: editableSection("workplan", "/workplan", (props) => !props.oversight && props.appraisalStatus === "DRAFT"),
}));
vi.mock("@/components/appraisal/CoreCompetenciesSection", () => ({
  CoreCompetenciesSection: editableSection("core", "/factor-ratings", (props) => props.canEditWeights === true),
}));
vi.mock("@/components/appraisal/TechnicalCompetenciesSection", () => ({
  TechnicalCompetenciesSection: editableSection("technical", "/technical-competencies", (props) => props.canEditSetup === true),
}));
vi.mock("@/components/appraisal/ProductivitySection", () => ({
  ProductivitySection: editableSection("productivity", "/factor-ratings", (props) => props.canEditWeights === true),
}));
vi.mock("@/components/appraisal/LeadershipSection", () => ({
  LeadershipSection: editableSection("leadership", "/factor-ratings", (props) => props.canEditWeights === true),
}));
vi.mock("@/components/appraisal/EvidenceBuilder", () => ({ EvidenceBuilder: () => null }));
vi.mock("@/components/appraisal/SummaryTab", () => ({ SummaryTab: () => createElement("div", { "data-section": "summary" }) }));
vi.mock("@/components/appraisal/SignoffsTab", () => ({ SignoffsTab: () => createElement("div", { "data-section": "signoffs" }) }));
vi.mock("@/components/appraisal/HRActionsTab", () => ({ HRActionsTab: () => null }));
vi.mock("@/components/appraisal/AuditTrailTab", () => ({ AuditTrailTab: () => createElement("div", { "data-section": "audit" }) }));
vi.mock("@/components/appraisal/checkins/CheckInTab", () => ({ CheckInTab: () => null }));
vi.mock("@/components/appraisal/DelegationTab", () => ({ DelegationTab: () => null }));

import { AppraisalTabs, type AppraisalData } from "@/components/appraisal/AppraisalTabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function flush() {
  for (let i = 0; i < 12; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function appraisal(status: string, management = false): AppraisalData {
  return {
    id: "a-1",
    employee_id: "emp-1",
    manager_employee_id: "mgr-1",
    cycle_id: "c-1",
    status,
    is_management: management,
    employeeName: "Test Employee",
    cycleName: "FY 2026",
  };
}

async function renderTabs(status: string, opts: { employee?: boolean; management?: boolean; readOnly?: boolean } = {}) {
  await act(async () => {
    root.render(
      createElement(AppraisalTabs, {
        appraisal: appraisal(status, opts.management),
        cyclePhase: "",
        currentUserId: "u-1",
        currentUserEmployeeId: opts.employee === false ? "someone-else" : "emp-1",
        isManager: false,
        isHR: false,
        showLeadership: opts.management === true,
        readOnly: opts.readOnly,
      })
    );
  });
  await flush();
}

const tab = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((button) => button.textContent?.includes(label))!;
const saveButton = () => container.querySelector<HTMLButtonElement>("[data-bottom-save]");
const field = (name: string) => container.querySelector<HTMLInputElement>(`[aria-label="${name} field"]`)!;

async function typeField(name: string, value: string) {
  const input = field(name);
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  posts.length = 0;
  failNext = false;
  releaseSave = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST" && String(url).includes("/submit-for-approval")) {
        posts.push("/submit-for-approval");
        return { ok: true, status: 200, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({ canSubmit: true, blockers: [], checkIns: [] }) };
    })
  );
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("location", { ...window.location, reload: vi.fn() });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("appraisal bottom bar", () => {
  it.each([
    ["Workplan", "workplan", "/workplan"],
    ["Core Competencies", "core", "/factor-ratings"],
    ["Technical", "technical", "/technical-competencies"],
    ["Productivity", "productivity", "/factor-ratings"],
    ["Leadership", "leadership", "/factor-ratings"],
  ])("saves only the %s tab once", async (label, name, endpoint) => {
    await renderTabs("DRAFT", { management: true });
    if (label !== "Workplan") {
      await act(async () => tab(label).click());
      await flush();
    }
    await typeField(name, `${name}-changed`);
    await act(async () => saveButton()!.click());
    await flush();
    expect(posts).toEqual([endpoint]);
    expect(field(name).value).toBe(`${name}-changed`);
  });

  it("warns before leaving a tab with unsaved changes", async () => {
    await renderTabs("DRAFT");
    await typeField("workplan", "kept until the user decides");
    await act(async () => tab("Core Competencies").click());
    expect(container.textContent).toContain("Unsaved changes");
    expect(field("workplan").value).toBe("kept until the user decides");
  });

  it("processes only one save when Save is pressed twice", async () => {
    await renderTabs("DRAFT");
    await typeField("workplan", "once");
    releaseSave = () => {};
    await act(async () => {
      saveButton()!.click();
      saveButton()!.click();
    });
    expect(posts).toEqual(["/workplan"]);
    await act(async () => releaseSave?.());
    await flush();
    expect(posts).toEqual(["/workplan"]);
  });

  it("processes only one submit when Submit is pressed twice", async () => {
    await renderTabs("DRAFT");
    const submit = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Submit for Approval"))!;
    await act(async () => {
      submit.click();
      submit.click();
    });
    await flush();
    expect(posts.filter((entry) => entry === "/submit-for-approval")).toHaveLength(1);
  });

  it("keeps typed text and shows the error when a save fails", async () => {
    await renderTabs("DRAFT");
    await typeField("workplan", "still here");
    failNext = true;
    await act(async () => saveButton()!.click());
    await flush();
    expect(container.textContent).toContain("Could not save workplan");
    expect(field("workplan").value).toBe("still here");
  });

  it("hides Save on a read-only tab", async () => {
    await renderTabs("COMPLETE", { readOnly: true });
    expect(saveButton()).toBeNull();
    await act(async () => tab("Core Competencies").click());
    await flush();
    expect(saveButton()).toBeNull();
  });
});
