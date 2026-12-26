"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCycleLabel } from "@/lib/midyear-config";
import { jobTitleLabel, orgChartLayout, type OrgChartPerson } from "@/lib/org-chart";
import { cn } from "@/utils/cn";

interface OrgChartProps {
  reports: OrgChartPerson[];
  viewerName?: string | null;
  viewerReportCount?: number;
  loadChildren?: (person: OrgChartPerson) => Promise<OrgChartPerson[]>;
  forceStack?: boolean;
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

function PersonCard({
  person,
  expanded,
  onToggle,
  controlsId,
  canExpand,
}: {
  person: OrgChartPerson;
  expanded: boolean;
  onToggle: () => void;
  controlsId: string;
  canExpand: boolean;
}) {
  const reportCount = person.reports.length;
  const action = person.appraisal ? (
    <Link
      href={`/appraisals/${person.appraisal.appraisalId}`}
      data-view-only={person.appraisal.access === "oversight" ? true : undefined}
      title={person.appraisal.access === "oversight" ? "View only" : undefined}
      className="inline-flex min-h-10 items-center rounded-ds-button px-2 text-[13px] font-medium text-ds-text-primary hover:bg-ds-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
    >
      {person.appraisal.access === "oversight" ? "View" : "Open"}
      <span className="sr-only">
        {" "}
        {person.name}&apos;s appraisal{person.appraisal.access === "oversight" ? " (view only)" : ""}
      </span>
    </Link>
  ) : (
    <span className="text-[13px] text-ds-text-secondary">No appraisal this cycle</span>
  );

  return (
    <div className="rounded-[10px] border border-ds-border bg-ds-background" data-org-card={person.hrEmployeeId}>
      <div className="px-3.5 pb-2 pt-3.5">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ds-surface text-xs font-semibold text-ds-text-secondary"
          >
            {initials(person.name)}
          </span>
          <div className="min-w-0">
            <p className="break-words font-semibold text-ds-text-primary">{person.name}</p>
            <p className="break-words text-[13px] text-ds-text-secondary">{jobTitleLabel(person.jobTitle)}</p>
            {person.inactive ? <p className="text-[13px] text-ds-text-secondary">Inactive</p> : null}
            {person.appraisal ? (
              <p className="text-[13px] text-ds-text-secondary">{formatCycleLabel(person.appraisal.cycleName)}</p>
            ) : null}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {person.appraisal ? <StatusBadge status={person.appraisal.status} /> : <span />}
          {action}
        </div>
      </div>
      {canExpand ? (
        <button
          type="button"
          data-org-toggle
          aria-expanded={expanded}
          aria-controls={controlsId}
          onClick={onToggle}
          className="flex min-h-11 w-full items-center border-t border-ds-border px-3.5 text-left text-[13px] font-medium text-ds-text-primary hover:bg-ds-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus md:min-h-10"
        >
          {expanded ? "Hide" : "Show"} {reportCount || ""} {reportCount === 1 ? "report" : "reports"}
        </button>
      ) : null}
    </div>
  );
}

function OrgBranch({
  person,
  depth,
  loadChildren,
}: {
  person: OrgChartPerson;
  depth: number;
  loadChildren?: (person: OrgChartPerson) => Promise<OrgChartPerson[]>;
}) {
  const reactId = useId();
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState<OrgChartPerson[] | null>(person.reports.length ? person.reports : null);
  const [unloaded, setUnloaded] = useState(person.hasUnloadedReports === true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const children = loaded ?? person.reports;
  // On-demand expand only when this chart can load children. My Appraisals already preloaded the tree.
  const canExpand = children.length > 0 || (unloaded && Boolean(loadChildren));
  const controlsId = `org-${reactId}`;

  const toggle = async () => {
    if (expanded) {
      setExpanded(false);
      return;
    }
    if (!loaded && unloaded && loadChildren) {
      setLoading(true);
      setLoadError(false);
      try {
        setLoaded(await loadChildren(person));
        setUnloaded(false);
      } catch {
        setLoadError(true);
        setLoading(false);
        return;
      } finally {
        setLoading(false);
      }
    }
    setExpanded(true);
  };

  return (
    <li className="relative" data-org-depth={depth}>
      <PersonCard
        person={{ ...person, reports: children }}
        expanded={expanded}
        onToggle={() => void toggle()}
        controlsId={controlsId}
        canExpand={canExpand}
      />
      {loading ? <p className="mt-2 text-[13px] text-ds-text-secondary">Loading…</p> : null}
      {loadError ? <p className="mt-2 text-[13px] text-ds-text-secondary">Could not load this team.</p> : null}
      {expanded && children.length === 0 && !unloaded ? (
        <p className="mt-2 text-[13px] text-ds-text-secondary">No direct reports.</p>
      ) : null}
      {expanded && children.length > 0 ? (
        <ul id={controlsId} className="relative mt-0 list-none border-l-2 border-ds-border-strong py-2 pl-4">
          {children.map((child) => (
            <OrgBranch key={child.hrEmployeeId} person={child} depth={depth + 1} loadChildren={loadChildren} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function OrgChart({ reports, viewerName, viewerReportCount, loadChildren, forceStack = false }: OrgChartProps) {
  const layout = forceStack ? "stack" : orgChartLayout(reports.length);
  const count = viewerReportCount ?? reports.length;

  if (reports.length === 0) {
    return <p className="text-sm text-ds-text-secondary">No direct reports.</p>;
  }

  return (
    <div role="region" aria-label="Team org chart" className="rounded-ds-panel border border-ds-border bg-ds-background p-4 md:p-6">
      {viewerName ? (
        <div className="mb-4 flex justify-center">
          <div className="flex w-full max-w-[270px] items-center gap-3 rounded-[10px] border border-ds-accent px-3.5 py-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ds-accent text-xs font-semibold text-ds-on-primary"
            >
              {initials(viewerName)}
            </span>
            <div className="min-w-0">
              <p className="break-words font-semibold text-ds-text-primary">{viewerName}</p>
              <p className="text-[13px] text-ds-text-secondary">
                You, {count} direct {count === 1 ? "report" : "reports"}
              </p>
            </div>
          </div>
        </div>
      ) : null}
      <ul
        className={cn(
          "m-0 list-none p-0",
          layout === "row" ? "grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4" : "flex flex-col gap-3 border-l-2 border-ds-border-strong pl-4"
        )}
        data-org-layout={layout}
      >
        {reports.map((person) => (
          <OrgBranch key={person.hrEmployeeId} person={person} depth={1} loadChildren={loadChildren} />
        ))}
      </ul>
    </div>
  );
}
