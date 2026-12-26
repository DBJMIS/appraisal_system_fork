import { WORKFLOW_STEPS } from "@/components/appraisal/AppraisalWorkflowSteps";
import { cn } from "@/utils/cn";

interface AppraisalProgressProps {
  currentStepIndex: number;
  className?: string;
}

export function AppraisalProgress({ currentStepIndex, className }: AppraisalProgressProps) {
  const index = Math.min(WORKFLOW_STEPS.length - 1, Math.max(0, currentStepIndex));
  const current = WORKFLOW_STEPS[index];
  const next = WORKFLOW_STEPS[index + 1];

  return (
    <div className={cn("w-full", className)}>
      <ol className="flex w-full gap-1" aria-label="Appraisal progress">
        {WORKFLOW_STEPS.map((step, i) => {
          const completed = i < index;
          const isCurrent = i === index;
          return (
            <li key={step.status} className="min-w-0 flex-1">
              <span
                className={cn(
                  "block h-1.5 rounded-full",
                  completed ? "bg-ds-success" : isCurrent ? "bg-ds-accent" : "bg-ds-border-strong"
                )}
                aria-current={isCurrent ? "step" : undefined}
              />
              <span
                className={cn(
                  "mt-1.5 hidden truncate text-[12px] leading-4 md:block",
                  isCurrent ? "font-semibold text-ds-text-primary" : "text-ds-text-secondary"
                )}
              >
                {step.label}
              </span>
              <span className="sr-only">
                {step.label}
                {completed ? ", completed" : isCurrent ? ", current" : ""}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-sm text-ds-text-primary md:hidden">
        Step {index + 1} of {WORKFLOW_STEPS.length}: {current.label}
        {next ? <span className="mt-0.5 block text-ds-text-secondary">Next: {next.label}</span> : null}
      </p>
    </div>
  );
}
