// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { HrWorkflowActions } from "@/components/appraisal/HrWorkflowActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

const REASON = "Supervisor left the division in October.";

function render(props: { canReassign: boolean; canReopenPlanning: boolean }) {
  act(() => {
    root.render(createElement(HrWorkflowActions, { appraisalId: "a-1", currentManagerEmployeeId: "mgr-1", ...props }));
  });
}
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
const field = (label: string) => container.querySelector(`[aria-label="${label}"]`) as HTMLInputElement | HTMLTextAreaElement | null;
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const flush = () => act(async () => {});
const respond = (status: number, body: unknown) => fetchMock.mockResolvedValue({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  refresh.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("HrWorkflowActions", () => {
  it("renders nothing unless the server allowed at least one action", () => {
    render({ canReassign: false, canReopenPlanning: false });
    expect(container.innerHTML).toBe("");
  });

  it("shows only the actions the server allowed", () => {
    render({ canReassign: true, canReopenPlanning: false });
    expect(button("Change supervisor")).toBeDefined();
    expect(button("Reopen planning")).toBeUndefined();
    render({ canReassign: false, canReopenPlanning: true });
    expect(button("Change supervisor")).toBeUndefined();
    expect(button("Reopen planning")).toBeDefined();
  });

  it("change supervisor needs a new supervisor and a reason of at least 10 characters, then posts the expected supervisor", async () => {
    respond(200, { success: true });
    render({ canReassign: true, canReopenPlanning: true });
    act(() => button("Change supervisor")!.click());
    expect(button("Confirm")!.disabled).toBe(true);
    type(field("New supervisor employee ID")!, " mgr-2 ");
    type(field("Reason")!, "too short");
    expect(button("Confirm")!.disabled).toBe(true);
    type(field("Reason")!, REASON);
    expect(button("Confirm")!.disabled).toBe(false);
    act(() => button("Confirm")!.click());
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/appraisals/a-1/reassign-supervisor");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      newManagerEmployeeId: "mgr-2",
      expectedManagerEmployeeId: "mgr-1",
      reason: REASON,
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(field("Reason")).toBeNull();
  });

  it("reopen planning posts the reason only", async () => {
    respond(200, { success: true, status: "DRAFT" });
    render({ canReassign: false, canReopenPlanning: true });
    act(() => button("Reopen planning")!.click());
    expect(field("New supervisor employee ID")).toBeNull();
    type(field("Reason")!, "Add technical competencies for Mid-Year");
    act(() => button("Confirm")!.click());
    await flush();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/appraisals/a-1/reopen-planning");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ reason: "Add technical competencies for Mid-Year" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the server's refusal and keeps the form open", async () => {
    respond(409, { error: "A Mid-Year Review is in progress. Cancel or complete it before reopening planning.", code: "MIDYEAR_ACTIVE" });
    render({ canReassign: false, canReopenPlanning: true });
    act(() => button("Reopen planning")!.click());
    type(field("Reason")!, "Add technical competencies for Mid-Year");
    act(() => button("Confirm")!.click());
    await flush();
    expect(container.textContent).toContain("A Mid-Year Review is in progress.");
    expect(field("Reason")!.value).toBe("Add technical competencies for Mid-Year");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("a network failure is reported as not saved", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    render({ canReassign: true, canReopenPlanning: false });
    act(() => button("Change supervisor")!.click());
    type(field("New supervisor employee ID")!, "mgr-2");
    type(field("Reason")!, REASON);
    act(() => button("Confirm")!.click());
    await flush();
    expect(container.textContent).toContain("The change was not made.");
    expect(refresh).not.toHaveBeenCalled();
  });
});
