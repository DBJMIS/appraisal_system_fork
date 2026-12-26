"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AppraisalProgress } from "@/components/ui/appraisal-progress";
import { StatusBadge } from "@/components/ui/status-badge";
import type { TeamAppraisalRow } from "@/components/appraisal/TeamAppraisalRows";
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

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function reviewTypeLabel(value: string | undefined): string {
  if (!value) return "";
  if (value === "annual" || value === "ANNUAL") return "Annual";
  return value;
}

function flattenReports(reports: OrgChartPerson[], depth = 0): Array<OrgChartPerson & { depth: number }> {
  return reports.flatMap((person) => [{ ...person, depth }, ...flattenReports(person.reports, depth + 1)]);
}

function firstCycleName(reports: OrgChartPerson[]): string | null {
  for (const person of reports) {
    if (person.appraisal?.cycleName) return person.appraisal.cycleName;
    const nested = firstCycleName(person.reports);
    if (nested) return nested;
  }
  return null;
}

function TeamCards({ reports }: { reports: OrgChartPerson[] }) {
  const people = flattenReports(reports);
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0" data-team-cards>
      {people.map((person) => {
        const cycle = person.appraisal ? formatCycleLabel(person.appraisal.cycleName) : "";
        return (
          <li
            key={person.hrEmployeeId}
            className="rounded-ds-panel border border-ds-border bg-ds-background p-4"
            style={{ marginLeft: person.depth * 16 }}
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ds-surface text-xs font-semibold text-ds-text-secondary"
              >
                {initials(person.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium text-ds-text-primary">{person.name}</p>
                <p className="mt-1 break-words text-[13px] text-ds-text-secondary">{jobTitleLabel(person.jobTitle)}</p>
                {person.inactive ? <p className="text-[13px] text-ds-text-secondary">Inactive</p> : null}
                {person.appraisal ? (
                  <p className="mt-1 text-[13px] text-ds-text-secondary">
                    {[cycle, reviewTypeLabel(person.appraisal.reviewType) || "Annual"].filter(Boolean).join(" · ")}
                  </p>
                ) : person.appraisalWithheld ? null : (
                  <p className="mt-1 text-[13px] text-ds-text-secondary">No appraisal this cycle</p>
                )}
              </div>
            </div>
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
        );
      })}
    </ul>
  );
}

export function MyAppraisalsView({ own, team, orgReports, viewerName, isHR }: MyAppraisalsViewProps) {
  const directCount = orgReports.length || team.length;
  const width = useSyncExternalStore(subscribeViewport, viewportWidth, serverViewportWidth);
  const [manualView, setManualView] = useState<"chart" | "list" | null>(null);
  const view = manualView ?? defaultTeamView(directCount, width);
  const pageCycleName = own[0]?.cycleName ?? firstCycleName(orgReports);

  const showTeam = team.length > 0 || orgReports.length > 0;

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
                className="flex flex-col gap-5 rounded-ds-panel border border-ds-border bg-ds-background p-6"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="break-words text-lg font-semibold text-ds-text-primary">{formatCycleLabel(row.cycleName)}</p>
                      <StatusBadge status={row.status} />
                    </div>
                    <p className="mt-1 text-sm text-ds-text-secondary">{row.reviewType === "annual" || row.reviewType === "ANNUAL" ? "Annual" : row.reviewType}</p>
                  </div>
                  <Link
                    href={`/appraisals/${row.appraisalId}`}
                    className="inline-flex h-11 items-center justify-center rounded-ds-button bg-ds-accent px-5 text-sm font-medium text-ds-on-primary hover:bg-ds-accent-hover md:h-10"
                  >
                    Open appraisal
                  </Link>
                </div>
                {index === 0 ? <AppraisalProgress currentStepIndex={workflowStepIndex(row.status)} /> : null}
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
            <OrgChart
              reports={orgReports}
              viewerName={viewerName}
              viewerReportCount={orgReports.length}
              pageCycleName={pageCycleName}
              layoutWidth={width}
            />
          ) : (
            <TeamCards reports={orgReports} />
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
