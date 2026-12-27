import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient as createServiceClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { canViewAppraisalReports } from "@/lib/reporting/access";
import {
  getAppraisalsAll,
  getAppraisalCycleOptions,
} from "@/lib/appraisals-list-data";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmployeeCell } from "@/components/ui/employee-cell";
import { EmptyState } from "@/components/ui/empty-state";
import { AppraisalsListControls } from "@/components/appraisals-list-controls";
import { formatCycleLabel } from "@/lib/midyear-config";

const SearchIcon = () => (
  <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

const getSupabaseAdmin = createServiceClient;

export default async function AdminAppraisalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user || !canViewAppraisalReports(user)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const options = {
    search: typeof params.search === "string" ? params.search : undefined,
    status: typeof params.status === "string" ? params.status : undefined,
    cycleId: typeof params.cycleId === "string" ? params.cycleId : undefined,
    page: Math.max(1, Number(params.page) || 1),
    pageSize: Math.min(100, Math.max(10, Number(params.pageSize) || 25)),
  };

  const { items, total } = await getAppraisalsAll(options);
  const cycleOptions = await getAppraisalCycleOptions();
  const supabase = getSupabaseAdmin();

  const { data: activeCycle } = await supabase
    .from("appraisal_cycles")
    .select("id, name")
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: lastSync } = await supabase
    .from("employee_sync_log")
    .select("new_employee_ids, triggered_at")
    .eq("status", "completed")
    .order("triggered_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const newWithoutAppraisal = Array.isArray(lastSync?.new_employee_ids)
    ? lastSync.new_employee_ids
    : [];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Page Header */}
      <PageHeader
        title="All appraisals"
        subtitle="View and search all appraisals across the organisation"
      />
      <Link href="/admin/appraisals/exceptions" className="text-[13px] font-medium text-ds-accent underline">
        Workflow exceptions →
      </Link>

      {newWithoutAppraisal.length > 0 && (
        <div
          className="mb-4 flex items-center justify-between rounded-ds-panel border px-4 py-3"
          style={{
            borderColor: "var(--ds-warning-border)",
            background: "var(--ds-warning-subtle)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <svg className="h-4 w-4 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="var(--ds-warning)" strokeWidth="2">
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <div>
              <p className="text-[12.5px] font-semibold" style={{ color: "var(--ds-warning)" }}>
                {newWithoutAppraisal.length} employee{newWithoutAppraisal.length > 1 ? "s" : ""} added since cycle started without an appraisal
              </p>
              <p className="mt-0.5 text-[11px]" style={{ color: "var(--ds-warning)" }}>
                These employees are in Dynamics but have no appraisal record for {activeCycle?.name ? formatCycleLabel(activeCycle.name) : "the active cycle"}
              </p>
            </div>
          </div>
          <Link
            href="/admin/appraisals/create-missing"
            className="flex-shrink-0 rounded-[7px] px-4 py-1.5 text-[12px] font-semibold text-white"
            style={{ background: "var(--ds-warning)" }}
          >
            Create appraisals →
          </Link>
        </div>
      )}

      {/* Filters */}
      <div className="animate-fade-up-delay-1">
        <AppraisalsListControls
          total={total}
          cycleOptions={cycleOptions}
          initialSearch={options.search ?? ""}
          initialStatus={options.status ?? ""}
          initialCycleId={options.cycleId ?? ""}
          initialPage={options.page}
          initialPageSize={options.pageSize}
          basePath="/admin/appraisals"
        />
      </div>

      {/* Table */}
      <div className="animate-fade-up-delay-2">
        {items.length === 0 ? (
          <div
            className="rounded-ds-panel bg-white"
            style={{
              boxShadow: "var(--shadow-card)",
              border: "1px solid var(--border-color)",
            }}
          >
            <EmptyState
              icon={<SearchIcon />}
              title="No appraisals found"
              description="Try adjusting your search filters to find what you're looking for."
            />
          </div>
        ) : (
          <div className="overflow-x-auto rounded-ds-panel border border-ds-border bg-white">
            <table data-stack-table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-ds-border">
                  <th className="px-4 py-2 text-left text-[13px] font-medium text-ds-text-secondary">Employee</th>
                  <th className="px-4 py-2 text-left text-[13px] font-medium text-ds-text-secondary">Cycle</th>
                  <th className="px-4 py-2 text-left text-[13px] font-medium text-ds-text-secondary">Type</th>
                  <th className="px-4 py-2 text-left text-[13px] font-medium text-ds-text-secondary">Status</th>
                  <th className="px-4 py-2 text-right text-[13px] font-medium text-ds-text-secondary">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.appraisalId} className="border-b border-ds-border last:border-b-0">
                    <td className="px-4 py-3" data-label="Employee">
                      <EmployeeCell name={row.employeeName} />
                    </td>
                    <td className="px-4 py-3 text-[13px] text-ds-text-primary" data-label="Cycle">
                      {formatCycleLabel(row.cycleName)}
                    </td>
                    <td className="px-4 py-3 text-[13px] text-ds-text-primary" data-label="Type">
                      {row.reviewType === "annual" ? "Annual" : row.reviewType === "mid_year" ? "Mid-Year" : row.reviewType.replace(/_/g, " ")}
                    </td>
                    <td className="px-4 py-3" data-label="Status">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="px-4 py-3 text-right" data-label="Action">
                      <Link
                        href={`/appraisals/${row.appraisalId}`}
                        className="inline-flex h-9 items-center rounded-ds-button border border-ds-border-strong px-3 text-[13px] font-medium text-ds-text-primary hover:bg-ds-surface"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
