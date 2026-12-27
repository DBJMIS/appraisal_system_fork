"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { WORKFLOW_STEPS } from "@/components/appraisal/AppraisalWorkflowSteps";
import { cn } from "@/utils/cn";

interface AppraisalProgressProps {
  currentStepIndex: number;
  className?: string;
  /** Milestone within In progress, such as the Mid-Year Review. It is not a workflow stage. */
  inProgressMilestone?: ReactNode;
}

export function AppraisalProgress({ currentStepIndex, className, inProgressMilestone }: AppraisalProgressProps) {
  const index = Math.min(WORKFLOW_STEPS.length - 1, Math.max(0, currentStepIndex));
  const current = WORKFLOW_STEPS[index];
  const next = WORKFLOW_STEPS[index + 1];
  const frame = useRef<HTMLDivElement>(null);
  const [labelsFit, setLabelsFit] = useState(false);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => {
      const labels = [...node.querySelectorAll<HTMLElement>("[data-progress-label]")];
      setLabelsFit(
        labels.length === WORKFLOW_STEPS.length &&
          labels.every((label) => label.clientWidth > 0 && label.scrollWidth <= label.clientWidth + 1)
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={frame} className={cn("w-full", className)}>
      <p className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span className="font-medium text-ds-text-primary">
          Step {index + 1} of {WORKFLOW_STEPS.length}: {current.label}
        </span>
        {next ? <span className="text-ds-text-secondary">Next: {next.label}</span> : null}
      </p>
      <ol className="flex w-full gap-1" aria-label="Appraisal progress">
        {WORKFLOW_STEPS.map((step, i) => {
          const finished = index === WORKFLOW_STEPS.length - 1;
          const completed = finished || i < index;
          const isCurrent = !finished && i === index;
          return (
            <li key={step.status} className="min-w-0 flex-1 overflow-hidden">
              <span
                data-progress-bar
                className={cn(
                  "block h-1.5 rounded-full",
                  completed ? "bg-ds-success" : isCurrent ? "bg-ds-accent" : "bg-ds-border-strong"
                )}
                aria-current={isCurrent ? "step" : undefined}
              />
              <span
                data-progress-label
                className={cn(
                  "mt-1.5 block whitespace-nowrap text-[12px] leading-4",
                  labelsFit ? "" : "invisible",
                  isCurrent ? "font-semibold text-ds-text-primary" : "text-ds-text-secondary"
                )}
              >
                {step.label}
              </span>
              <span className="sr-only">
                {step.label}
                {completed ? ", completed" : isCurrent ? ", current" : ""}
              </span>
              {step.status === "IN_PROGRESS" && inProgressMilestone && labelsFit ? (
                <span className="mt-1 block text-[12px] text-ds-text-secondary" data-in-progress-milestone>
                  {inProgressMilestone}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {inProgressMilestone && !labelsFit ? (
        <div className="mt-2 text-[12px] text-ds-text-secondary" data-in-progress-milestone>
          {inProgressMilestone}
        </div>
      ) : null}
    </div>
  );
}
