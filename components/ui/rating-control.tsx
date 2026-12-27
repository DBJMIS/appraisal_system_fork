"use client";

import * as React from "react";
import { cn } from "@/utils/cn";

export interface RatingOption {
  value: number;
  label: string;
}

interface RatingControlProps {
  name: string;
  value: number | null;
  onChange: (value: number) => void;
  scale: readonly RatingOption[];
  legend: string;
  disabled?: boolean;
  className?: string;
  /** Keep the legend available to assistive tech without repeating it in a dense table. */
  legendHidden?: boolean;
  /** 36px buttons. Use only inside a dense table. They wrap instead of stretching. */
  compact?: boolean;
}

export function RatingControl({
  name,
  value,
  onChange,
  scale,
  legend,
  disabled = false,
  className,
  legendHidden = false,
  compact = false,
}: RatingControlProps) {
  const selected = scale.find((option) => option.value === value) ?? null;

  function move(delta: number) {
    if (disabled || scale.length === 0) return;
    const index = scale.findIndex((option) => option.value === value);
    const nextIndex = index < 0 ? (delta > 0 ? 0 : scale.length - 1) : Math.min(scale.length - 1, Math.max(0, index + delta));
    const next = scale[nextIndex];
    if (next && next.value !== value) onChange(next.value);
  }

  return (
    <fieldset
      className={cn("min-w-0 border-0 p-0", className)}
      disabled={disabled}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          event.preventDefault();
          move(1);
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      <legend className={legendHidden ? "sr-only" : "mb-2 text-[13px] font-medium text-ds-text-primary"}>{legend}</legend>
      <div className={cn("flex flex-wrap gap-1.5", compact && "max-md:grid max-md:grid-cols-5")}>
        {scale.map((option) => {
          const checked = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                "relative grid cursor-pointer place-items-center rounded-ds-control border text-sm font-medium tabular-nums transition-colors duration-100",
                compact ? "h-9 min-w-9 flex-none" : "h-11 min-w-11 flex-1 md:h-10",
                checked
                  ? "border-ds-accent bg-ds-accent text-ds-on-primary"
                  : "border-ds-border-control bg-ds-background text-ds-text-primary hover:border-ds-text-secondary",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ds-focus has-[:focus-visible]:ring-offset-2",
                disabled && "cursor-not-allowed opacity-50"
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(option.value)}
                className="absolute inset-0 cursor-pointer opacity-0 focus-visible:outline-none"
              />
              <span className="pointer-events-none px-1">{option.value}</span>
              <span className="sr-only">{option.label}</span>
            </label>
          );
        })}
      </div>
      <p className="mt-2 min-h-5 text-[13px] leading-[1.35] text-ds-text-secondary" aria-live="polite">
        {selected ? selected.label : "No rating selected"}
      </p>
    </fieldset>
  );
}
