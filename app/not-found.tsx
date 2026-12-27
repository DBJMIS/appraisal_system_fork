import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <PageHeader title="Page not found" subtitle="That page is not available. Check the address, or go back to the dashboard." />
      <Link
        href="/dashboard"
        className="mt-6 inline-flex h-11 items-center rounded-ds-button bg-ds-accent px-4 text-sm font-medium text-ds-on-primary hover:bg-ds-accent-hover md:h-10"
      >
        Go to dashboard
      </Link>
    </div>
  );
}
