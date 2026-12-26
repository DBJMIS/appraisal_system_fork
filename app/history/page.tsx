import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getPerformanceHistory } from "@/lib/history-data";
import { canViewAppraisalReports } from "@/lib/reporting/access";
import { createClient } from "@/lib/supabase/server";
import { PerformanceHistoryView } from "@/components/performance-history-view";

interface PageProps {
  searchParams: Promise<{ employee?: string }>;
}

const EMPLOYEE_ID_RE = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Completed appraisals, as stored. Everyone sees their own; HR may open another employee's with ?employee=.
 * Signed documents are downloaded through the authorised download route, never a stored link.
 */
export default async function PerformanceHistoryPage({ searchParams }: PageProps) {
  const user = await getCurrentUser();
  const params = await searchParams;
  const ownId = user?.employee_id ?? null;
  const requested = params.employee?.trim() || null;
  const isHr = canViewAppraisalReports(user);
  const viewingOther = Boolean(requested && requested !== ownId && isHr && EMPLOYEE_ID_RE.test(requested));
  const employeeId = viewingOther ? requested : ownId;
  const refused = Boolean(requested && requested !== ownId && !viewingOther);

  let employeeName: string | null = null;
  if (viewingOther) {
    const { data } = await createClient().from("employees").select("full_name").eq("employee_id", employeeId!).maybeSingle();
    employeeName = (data as { full_name?: string | null } | null)?.full_name ?? employeeId;
  }
  const items = refused ? [] : await getPerformanceHistory(employeeId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-ds-page-title text-ds-text-primary">
          {viewingOther ? `Performance history · ${employeeName}` : "Performance History"}
        </h1>
        <p className="text-muted-foreground">
          {viewingOther
            ? "Completed appraisals for this employee, as recorded. Records are read-only."
            : "View your past appraisal cycles, scores, and outcomes."}
        </p>
        {viewingOther && (
          <Link href="/history" className="text-[13px] text-ds-accent underline">
            Back to my history
          </Link>
        )}
      </div>
      {refused ? (
        <p className="text-[13px] text-ds-text-secondary" data-history-refused>
          You can only view your own performance history.
        </p>
      ) : (
        <PerformanceHistoryView items={items} />
      )}
      {!employeeId && (
        <div className="rounded-lg border border-ds-warning-border bg-ds-warning-subtle dark:border-amber-900 dark:bg-amber-950/30 p-4">
          <p className="text-sm text-ds-warning dark:text-amber-200">
            Your profile is not linked to an employee record. Connect your
            account to see your performance history here.
          </p>
        </div>
      )}
    </div>
  );
}
