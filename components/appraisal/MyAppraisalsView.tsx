"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AppraisalProgress } from "@/components/ui/appraisal-progress";
import { StatusBadge } from "@/components/ui/status-badge";
import { TeamAppraisalRowGroup, type TeamAppraisalRow } from "@/components/appraisal/TeamAppraisalRows";
import { OrgChart } from "@/components/org/OrgChart";
import { formatCycleLabel } from "@/lib/midyear-config";
import { defaultTeamView, jobTitleLabel, workflowStepIndex, type OrgChartPerson } from "@/lib/org-chart";
import { cn } from "@/utils/cn";

export interface OwnAppraisalCard {
  appraisalId: string;
  cycleName: string;
  reviewType: string;
  status: string;
}

interface MyAppraisalsViewProps {
  own: OwnAppraisalCard[];
  team: TeamAppraisalRow[];
  orgReports: OrgChartPerson[];
  viewerName: string | null;
  isHR: boolean;
}

function subscribeViewport(onStoreChange: () => void) {
  window.addEventListener("resize", onStoreChange);
  return () => window.removeEventListener("resize", onStoreChange);
}

function viewportWidth() {
  return window.innerWidth;
}

function serverViewportWidth() {
  return 1440;
}

function TeamCards({ reports, className }: { reports: OrgChartPerson[]; className?: string }) {
  return (
    <ul className={cn("m-0 flex list-none flex-col gap-3 p-0", className)} data-team-cards>
      {reports.map((person) => (
        <li key={person.hrEmployeeId} className="rounded-ds-panel border border-ds-border bg-ds-background p-4">
          <p className="break-words font-medium text-ds-text-primary">{person.name}</p>
          <p className="mt-1 break-words text-[13px] text-ds-text-secondary">{jobTitleLabel(person.jobTitle)}</p>
          {person.inactive ? <p className="text-[13px] text-ds-text-secondary">Inactive</p> : null}
          {person.appraisal ? (
            <p className="mt-1 text-[13px] text-ds-text-secondary">{formatCycleLabel(person.appraisal.cycleName)}</p>
          ) : (
            <p className="mt-1 text-[13px] text-ds-text-secondary">No appraisal this cycle</p>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {person.appraisal ? <StatusBadge status={person.appraisal.status} /> : <span />}
            {person.appraisal ? (
              <Link
                href={`/appraisals/${person.appraisal.appraisalId}`}
                className="inline-flex min-h-11 items-center rounded-ds-button border border-ds-border-strong px-3 text-[13px] font-medium md:min-h-10"
              >
                {person.appraisal.access === "oversight" ? "View" : "Open"}
              </Link>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MyAppraisalsView({ own, team, orgReports, viewerName, isHR }: MyAppraisalsViewProps) {
  const directCount = orgReports.length || team.length;
  const width = useSyncExternalStore(subscribeViewport, viewportWidth, serverViewportWidth);
  const narrow = width < 768;
  const [manualView, setManualView] = useState<"chart" | "list" | null>(null);
  const view = manualView ?? defaultTeamView(directCount, width);

  const showTeam = team.length > 0 || orgReports.length > 0;
  const listRows = useMemo(() => team, [team]);
  const reportsWithoutAppraisal = useMemo(() => orgReports.filter((person) => !person.appraisal), [orgReports]);

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-10">
      <div>
        <h1 className="text-ds-page-title text-ds-text-primary">My Appraisals</h1>
        <p className="mt-1.5 text-ds-body text-ds-text-secondary">View and manage your appraisals and your team&apos;s appraisals</p>
      </div>

      <section aria-labelledby="own-appraisal">
        <h2 id="own-appraisal" className="mb-3.5 text-ds-section text-ds-text-primary">
          Your appraisal
        </h2>
        {own.length === 0 ? (
          <p className="text-sm text-ds-text-secondary">You do not have an appraisal yet.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {own.map((row, index) => (
              <div
                key={row.appraisalId}
                className="flex flex-col gap-6 rounded-ds-panel border border-ds-border bg-ds-background p-6 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="break-words text-lg font-semibold text-ds-text-primary">{formatCycleLabel(row.cycleName)}</p>
                    <StatusBadge status={row.status} />
                  </div>
                  <p className="mt-1 text-sm text-ds-text-secondary">{row.reviewType === "annual" || row.reviewType === "ANNUAL" ? "Annual" : row.reviewType}</p>
                </div>
                {index === 0 ? <AppraisalProgress currentStepIndex={workflowStepIndex(row.status)} className="w-full max-w-[420px]" /> : null}
                <Link
                  href={`/appraisals/${row.appraisalId}`}
                  className="inline-flex h-11 items-center justify-center rounded-ds-button bg-ds-accent px-5 text-sm font-medium text-ds-on-primary hover:bg-ds-accent-hover md:h-10"
                >
                  Open appraisal
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>

      {showTeam ? (
        <section aria-labelledby="team-appraisals">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 id="team-appraisals" className="text-ds-section text-ds-text-primary">
                Your team
              </h2>
              <span className="text-sm text-ds-text-secondary">
                {directCount} direct {directCount === 1 ? "report" : "reports"}
              </span>
            </div>
            <div className="flex gap-0.5 rounded-[9px] bg-ds-surface p-1" role="tablist" aria-label="Team view">
              {(["chart", "list"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={view === key}
                  onClick={() => setManualView(key)}
                  className={cn(
                    "h-11 rounded-md px-4 text-sm font-medium md:h-9",
                    view === key ? "bg-ds-background text-ds-text-primary" : "text-ds-text-secondary"
                  )}
                >
                  {key === "chart" ? "Chart" : "List"}
                </button>
              ))}
            </div>
          </div>

          {view === "chart" ? (
            <OrgChart reports={orgReports} viewerName={viewerName} viewerReportCount={orgReports.length} forceStack={narrow} />
          ) : (
            <>
              <TeamCards reports={orgReports} className={listRows.length > 0 ? "md:hidden" : undefined} />
              {listRows.length > 0 && reportsWithoutAppraisal.length > 0 ? (
                <div className="mt-3 hidden md:block">
                  <TeamCards reports={reportsWithoutAppraisal} />
                </div>
              ) : null}
              <div className={listRows.length > 0 ? "hidden overflow-hidden rounded-ds-panel border border-ds-border bg-ds-background md:block" : "hidden"}>
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-ds-border">
                      <th className="px-5 py-3 text-left text-[13px] font-medium text-ds-text-secondary">Employee</th>
                      <th className="px-5 py-3 text-left text-[13px] font-medium text-ds-text-secondary">Cycle</th>
                      <th className="px-5 py-3 text-left text-[13px] font-medium text-ds-text-secondary">Type</th>
                      <th className="px-5 py-3 text-left text-[13px] font-medium text-ds-text-secondary">Status</th>
                      <th className="px-5 py-3 text-right text-[13px] font-medium text-ds-text-secondary">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listRows.map((row, idx) => (
                      <TeamAppraisalRowGroup key={row.appraisalId} row={row} first={idx === 0} />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ) : null}

      {own.length === 0 && !showTeam && isHR ? (
        <p className="text-sm text-ds-text-secondary">
          To view all appraisals across the organisation, go to{" "}
          <Link href="/admin/appraisals" className="font-medium text-ds-text-primary underline">
            All Appraisals
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
