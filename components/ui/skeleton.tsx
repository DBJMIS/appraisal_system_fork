import * as React from "react";
import { cn } from "@/utils/cn";

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-ds-control bg-ds-surface-hover motion-safe:animate-pulse", className)}
      {...props}
    />
  );
}
