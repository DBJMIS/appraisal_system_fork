"use client";

import { PageHeader } from "@/components/ui/page-header";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <PageHeader title="Something went wrong" subtitle="The page could not be shown. Try again, or go back to the dashboard." />
      <button
        type="button"
        onClick={reset}
        className="mt-6 inline-flex h-11 items-center rounded-ds-button bg-ds-accent px-4 text-sm font-medium text-ds-on-primary hover:bg-ds-accent-hover md:h-10"
      >
        Try again
      </button>
    </div>
  );
}
