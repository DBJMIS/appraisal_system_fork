import * as React from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/utils/cn";

interface FieldProps {
  id: string;
  label: string;
  message?: string;
  error?: string;
  className?: string;
  children: React.ReactElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>;
}

/** Visible label, control, and a message directly beneath the control. */
export function Field({ id, label, message, error, className, children }: FieldProps) {
  const messageId = error || message ? `${id}-message` : undefined;
  const control = React.cloneElement(children, {
    id,
    "aria-describedby": messageId,
    "aria-invalid": error ? true : children.props["aria-invalid"],
  });

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {control}
      {error || message ? (
        <p
          id={messageId}
          className={cn("text-[13px] leading-[1.35]", error ? "font-medium text-ds-error" : "text-ds-text-secondary")}
        >
          {error || message}
        </p>
      ) : null}
    </div>
  );
}
