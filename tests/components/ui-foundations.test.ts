// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

import { StatusBadge } from "@/components/ui/status-badge";
import { RatingControl } from "@/components/ui/rating-control";
import { AppraisalProgress } from "@/components/ui/appraisal-progress";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { statusConfig } from "@/lib/appraisal-status-display";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(element: ReturnType<typeof createElement>) {
  await act(async () => {
    root.render(element);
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

const STORED_STATUSES: Record<string, { label: string; toneClass: string }> = {
  DRAFT: { label: "Draft", toneClass: "text-ds-text-secondary" },
  PENDING_APPROVAL: { label: "Pending Approval", toneClass: "text-ds-warning" },
  IN_PROGRESS: { label: "In progress", toneClass: "text-ds-lavender-text" },
  SELF_ASSESSMENT: { label: "Self Assessment", toneClass: "text-ds-lavender-text" },
  SUBMITTED: { label: "Submitted", toneClass: "text-ds-warning" },
  MANAGER_REVIEW: { label: "Supervisor Review", toneClass: "text-ds-warning" },
  PENDING_SIGNOFF: { label: "Pending Sign-off", toneClass: "text-ds-warning" },
  HOD_REVIEW: { label: "HOD Review (legacy)", toneClass: "text-ds-warning" },
  HR_REVIEW: { label: "HR Review", toneClass: "text-ds-warning" },
  COMPLETE: { label: "Complete", toneClass: "text-ds-success" },
  CANCELLED: { label: "Cancelled", toneClass: "text-ds-text-secondary" },
  draft: { label: "Draft", toneClass: "text-ds-text-secondary" },
  open: { label: "Open", toneClass: "text-ds-success" },
  closed: { label: "Closed", toneClass: "text-ds-text-secondary" },
  archived: { label: "Archived", toneClass: "text-ds-text-secondary" },
  ACTIVE: { label: "Active", toneClass: "text-ds-success" },
  NOT_STARTED: { label: "Not started", toneClass: "text-ds-text-secondary" },
};

describe("StatusBadge stored statuses", () => {
  it("covers every stored status in the shared map", async () => {
    for (const status of Object.keys(STORED_STATUSES)) {
      expect(statusConfig[status], status).toBeDefined();
    }
    for (const [status, expected] of Object.entries(STORED_STATUSES)) {
      await render(createElement(StatusBadge, { status }));
      expect(container.textContent).toBe(expected.label);
      expect(container.innerHTML).toContain(expected.toneClass);
    }
  });
});

const SCALE_10 = Array.from({ length: 10 }, (_, i) => ({
  value: i + 1,
  label: `Rating ${i + 1}`,
}));

function RatingHarness({ onChange }: { onChange: (value: number) => void }) {
  const [value, setValue] = useState<number | null>(3);
  return createElement(RatingControl, {
    name: "competency",
    value,
    legend: "Your rating, 1 to 10",
    scale: SCALE_10,
    onChange: (next) => {
      setValue(next);
      onChange(next);
    },
  });
}

describe("RatingControl", () => {
  it("reports the stored numeric value unchanged", async () => {
    const onChange = vi.fn();
    await render(createElement(RatingHarness, { onChange }));
    const eight = container.querySelector('input[value="8"]') as HTMLInputElement;
    await act(async () => eight.click());
    expect(onChange).toHaveBeenCalledWith(8);
    expect(typeof onChange.mock.calls[0][0]).toBe("number");
    expect(container.textContent).toContain("Rating 8");
  });

  it("moves the selection with the arrow keys", async () => {
    const onChange = vi.fn();
    await render(createElement(RatingHarness, { onChange }));
    const current = container.querySelector('input[value="3"]') as HTMLInputElement;
    current.focus();
    await act(async () => {
      current.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(4);
    expect((container.querySelector('input[value="4"]') as HTMLInputElement).checked).toBe(true);
  });

  it("accepts a 1-5 scale without changing stored values", async () => {
    const onChange = vi.fn();
    await render(
      createElement(RatingControl, {
        name: "eq",
        value: 2,
        legend: "EQ rating",
        scale: [
          { value: 1, label: "Does not apply" },
          { value: 2, label: "Applies occasionally" },
          { value: 3, label: "About half the time" },
          { value: 4, label: "Applies often" },
          { value: 5, label: "Always applies" },
        ],
        onChange,
      }),
    );
    const five = container.querySelector('input[value="5"]') as HTMLInputElement;
    await act(async () => five.click());
    expect(onChange).toHaveBeenCalledWith(5);
    expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(5);
  });
});

describe("Dialog layout", () => {
  it("keeps a 16px side margin and 8px stacked button gap below 768px", async () => {
    function Harness() {
      return createElement(
        Dialog,
        { open: true },
        createElement(
          DialogContent,
          null,
          createElement(DialogTitle, null, "Confirm"),
          createElement(
            DialogFooter,
            null,
            createElement("button", { type: "button" }, "Cancel"),
            createElement("button", { type: "button" }, "Save"),
          ),
        ),
      );
    }
    await render(createElement(Harness));
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.className).toContain("w-[calc(100%-2rem)]");
    expect(dialog?.className).toContain("md:w-full");
    const footer = dialog?.querySelector("div.flex.flex-col-reverse");
    expect(footer?.className).toContain("gap-2");
    expect(footer?.className).toContain("md:flex-row");
  });
});

describe("Dialog focus and Escape", () => {
  it("moves focus into the dialog and closes on Escape", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return createElement(
        Dialog,
        { open, onOpenChange: setOpen },
        createElement(DialogTrigger, { asChild: true }, createElement(Button, { type: "button" }, "Open dialog")),
        createElement(
          DialogContent,
          null,
          createElement(DialogTitle, null, "Confirm"),
          createElement("button", { type: "button" }, "Inside"),
        ),
      );
    }

    await render(createElement(Harness));
    const trigger = container.querySelector("button") as HTMLButtonElement;
    trigger.focus();
    await act(async () => trigger.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.contains(document.activeElement)).toBe(true);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("returns focus to the opener when the dialog has no trigger", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return createElement(
        "div",
        null,
        createElement(Button, { type: "button", onClick: () => setOpen(true) }, "Request Changes"),
        createElement(
          Dialog,
          { open, onOpenChange: setOpen },
          createElement(
            DialogContent,
            null,
            createElement(DialogTitle, null, "Request Changes"),
            createElement("button", { type: "button" }, "Cancel"),
          ),
        ),
      );
    }

    await render(createElement(Harness));
    const opener = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Request Changes") as HTMLButtonElement;
    opener.focus();
    await act(async () => opener.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.contains(document.activeElement)).toBe(true);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe("AppraisalProgress", () => {
  it("marks completed, current and remaining steps", async () => {
    await render(createElement(AppraisalProgress, { currentStepIndex: 0 }));
    expect(container.textContent).toContain("Step 1 of 8: Draft");
    expect(container.textContent).toContain("Next: Approval");
    const bars = container.querySelectorAll("[data-progress-bar]");
    expect(bars[0].className).toContain("bg-ds-accent");
    expect(bars[1].className).toContain("bg-ds-border-strong");
  });

  it("marks all eight steps complete on a completed appraisal", async () => {
    await render(createElement(AppraisalProgress, { currentStepIndex: 7 }));
    expect(container.textContent).toContain("Step 8 of 8: Complete");
    const bars = [...container.querySelectorAll("[data-progress-bar]")];
    expect(bars).toHaveLength(8);
    for (const bar of bars) expect(bar.className).toContain("bg-ds-success");
    expect(container.textContent).toContain("Complete, completed");
  });
});
