"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatCycleLabel } from "@/lib/midyear-config";
import {
  jobTitleLabel,
  orgChartLayout,
  splitOrgWings,
  type OrgChartLayout,
  type OrgChartPerson,
} from "@/lib/org-chart";
import { cn } from "@/utils/cn";

interface OrgChartProps {
  reports: OrgChartPerson[];
  viewerName?: string | null;
  viewerReportCount?: number;
  pageCycleName?: string | null;
  /** Viewport width. The chart uses the narrower of this and its own container. */
  layoutWidth?: number;
  loadChildren?: (person: OrgChartPerson) => Promise<OrgChartPerson[]>;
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

function PersonCard({
  person,
  expanded,
  onToggle,
  controlsId,
  canExpand,
  reportCount,
  pageCycleName,
  compact,
  fixedWidth,
}: {
  person: OrgChartPerson;
  expanded: boolean;
  onToggle: () => void;
  controlsId: string;
  canExpand: boolean;
  reportCount: number;
  pageCycleName?: string | null;
  compact: boolean;
  fixedWidth: boolean;
}) {
  const cycleDiffers =
    Boolean(person.appraisal?.cycleName) &&
    formatCycleLabel(person.appraisal?.cycleName ?? "") !== formatCycleLabel(pageCycleName ?? "");
  const action = person.appraisal ? (
    <Link
      href={`/appraisals/${person.appraisal.appraisalId}`}
      data-view-only={person.appraisal.access === "oversight" ? true : undefined}
      title={person.appraisal.access === "oversight" ? "View only" : undefined}
      className="inline-flex min-h-10 shrink-0 items-center rounded-ds-button px-2 text-[13px] font-medium text-ds-text-primary hover:bg-ds-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus"
    >
      {person.appraisal.access === "oversight" ? "View" : "Open"}
      <span className="sr-only">
        {" "}
        {person.name}&apos;s appraisal{person.appraisal.access === "oversight" ? " (view only)" : ""}
      </span>
    </Link>
  ) : person.appraisalWithheld ? null : person.appraisal === null ? (
    <span className="shrink-0 text-[13px] text-ds-text-secondary">No appraisal this cycle</span>
  ) : null;

  return (
    <div
      className={cn("rounded-[10px] border border-ds-border bg-ds-background", fixedWidth ? "shrink-0" : "w-full")}
      style={fixedWidth ? { width: 260 } : undefined}
      data-org-card={person.hrEmployeeId}
    >
      <div className={cn("flex items-center gap-3", compact ? "min-h-[68px] px-3.5 py-2.5" : "px-3.5 pb-2 pt-3.5")}>
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ds-surface text-xs font-semibold text-ds-text-secondary"
        >
          {initials(person.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold text-ds-text-primary">{person.name}</p>
          <p className="break-words text-[13px] text-ds-text-secondary">{jobTitleLabel(person.jobTitle)}</p>
          {person.inactive ? <p className="text-[13px] text-ds-text-secondary">Inactive</p> : null}
          {cycleDiffers ? (
            <p className="text-[13px] text-ds-text-secondary">
              {formatCycleLabel(person.appraisal!.cycleName)}
              {person.appraisal?.reviewType ? ` · ${reviewTypeLabel(person.appraisal.reviewType)}` : ""}
            </p>
          ) : null}
        </div>
        {compact ? (
          <>
            {person.appraisal ? <StatusBadge status={person.appraisal.status} /> : null}
            {action}
          </>
        ) : null}
      </div>
      {!compact ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 pb-3">
          {person.appraisal ? <StatusBadge status={person.appraisal.status} /> : <span />}
          {action}
        </div>
      ) : null}
      {canExpand ? (
        <button
          type="button"
          data-org-toggle
          aria-expanded={expanded}
          aria-controls={controlsId}
          onClick={onToggle}
          className="flex min-h-11 w-full items-center border-t border-ds-border px-3.5 text-left text-[13px] font-medium text-ds-text-primary hover:bg-ds-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus md:min-h-10"
        >
          {expanded ? "Hide" : "Show"} {reportCount} {reportCount === 1 ? "report" : "reports"}
        </button>
      ) : null}
    </div>
  );
}

function OrgBranch({
  person,
  depth,
  loadChildren,
  pageCycleName,
  compact,
  fixedWidth,
}: {
  person: OrgChartPerson;
  depth: number;
  loadChildren?: (person: OrgChartPerson) => Promise<OrgChartPerson[]>;
  pageCycleName?: string | null;
  compact: boolean;
  fixedWidth: boolean;
}) {
  const reactId = useId();
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState<OrgChartPerson[] | null>(person.reports.length ? person.reports : null);
  const [unloaded, setUnloaded] = useState(person.hasUnloadedReports === true);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const children = loaded ?? person.reports;
  const reportCount = person.reportCount ?? children.length;
  const canExpand = reportCount > 0 || children.length > 0;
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
        const next = await loadChildren(person);
        setLoaded(next);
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
    <li className={expanded && children.length > 0 ? "relative org-expanded" : "relative"} data-org-depth={depth}>
      <PersonCard
        person={{ ...person, reports: children }}
        expanded={expanded}
        onToggle={() => void toggle()}
        controlsId={controlsId}
        canExpand={canExpand && (children.length > 0 || (unloaded && Boolean(loadChildren)))}
        reportCount={reportCount || children.length}
        pageCycleName={pageCycleName}
        compact={compact}
        fixedWidth={fixedWidth}
      />
      {loading ? <p className="mt-2 text-[13px] text-ds-text-secondary">Loading…</p> : null}
      {loadError ? <p className="mt-2 text-[13px] text-ds-text-secondary">Could not load this team.</p> : null}
      {expanded && children.length === 0 && !unloaded ? (
        <p className="mt-2 text-[13px] text-ds-text-secondary">No direct reports.</p>
      ) : null}
      {expanded && children.length > 0 ? (
        <ul id={controlsId} className="org-kids m-0 mt-3 list-none p-0 pl-7">
          {children.map((child) => (
            <OrgBranch
              key={child.hrEmployeeId}
              person={child}
              depth={depth + 1}
              loadChildren={loadChildren}
              pageCycleName={pageCycleName}
              compact={compact}
              fixedWidth={fixedWidth}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function BranchList({
  reports,
  loadChildren,
  pageCycleName,
  compact,
  fixedWidth,
  className,
  style,
}: {
  reports: OrgChartPerson[];
  loadChildren?: (person: OrgChartPerson) => Promise<OrgChartPerson[]>;
  pageCycleName?: string | null;
  compact: boolean;
  fixedWidth: boolean;
  className?: string;
  style?: { gridTemplateColumns?: string };
}) {
  return (
    <ul className={cn("m-0 list-none p-0", className)} style={style}>
      {reports.map((person) => (
        <OrgBranch
          key={person.hrEmployeeId}
          person={person}
          depth={1}
          loadChildren={loadChildren}
          pageCycleName={pageCycleName}
          compact={compact}
          fixedWidth={fixedWidth}
        />
      ))}
    </ul>
  );
}

export function OrgChart({ reports, viewerName, viewerReportCount, pageCycleName, layoutWidth, loadChildren }: OrgChartProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(layoutWidth ?? 1024);
  const basis = layoutWidth ?? width;
  let layout: OrgChartLayout = orgChartLayout(reports.length, basis);
  if (layout === "wings" && width < 1024) layout = "column";
  if (layout === "row" && width < 768) layout = "column";
  const count = viewerReportCount ?? reports.length;
  const compact = layout === "wings" || layout === "column";
  const fixedWidth = layout === "row";
  const wings = splitOrgWings(reports);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const update = () => setWidth(node.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  if (reports.length === 0) {
    return <p className="text-sm text-ds-text-secondary">No direct reports.</p>;
  }

  return (
      <div ref={frame} role="region" aria-label="Team org chart" className="overflow-x-auto rounded-ds-panel border border-ds-border bg-ds-background p-4 md:p-6">
      <style>{`
        .org-kids > li { padding-top: 12px; padding-left: 28px; }
        .org-kids > li + li { margin-top: 0; }
        .org-kids > li::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 2px; background: var(--ds-border-strong); }
        .org-kids > li:last-child::before { bottom: auto; height: 28px; }
        .org-kids > li::after { content: ""; position: absolute; left: 0; top: 28px; width: 28px; height: 2px; background: var(--ds-border-strong); }
        .org-row { align-items: start; }
        .org-row > li { position: relative; padding-top: 24px; width: max-content; min-width: 260px; }
        .org-row > li::before { content: ""; position: absolute; top: 0; left: -6px; right: -6px; height: 2px; background: var(--ds-border-strong); }
        .org-row > li:first-child::before { left: 50%; }
        .org-row > li:last-child::before { right: 50%; }
        .org-row > li::after { content: ""; position: absolute; top: 0; left: calc(50% - 1px); width: 2px; height: 24px; background: var(--ds-border-strong); }
        .org-row > li.org-expanded { justify-self: center; }
        .org-row > li.org-expanded > [data-org-card] { width: 260px; margin-left: auto; margin-right: auto; }
        .org-row > li.org-expanded > .org-kids { width: max-content; margin-left: auto; margin-right: auto; }
        .org-side > li { position: relative; padding-top: 12px; }
        .org-side-left > li::before, .org-side-right > li::before { content: ""; position: absolute; top: 0; bottom: 0; width: 2px; background: var(--ds-border-strong); }
        .org-side-left > li::before { right: -33px; }
        .org-side-right > li::before { left: -33px; }
        .org-side-left > li:last-child::before, .org-side-right > li:last-child::before { bottom: auto; height: 36px; }
        .org-side-left > li::after, .org-side-right > li::after { content: ""; position: absolute; top: 34px; width: 32px; height: 2px; background: var(--ds-border-strong); }
        .org-side-left > li::after { right: -32px; }
        .org-side-right > li::after { left: -32px; }
      `}</style>
      {viewerName ? (
        <div className="flex flex-col items-center">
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
          <div aria-hidden="true" className="h-6 w-0.5 bg-ds-border-strong" />
        </div>
      ) : null}

      {layout === "row" ? (
        <BranchList
          reports={reports}
          loadChildren={loadChildren}
          pageCycleName={pageCycleName}
          compact={false}
          fixedWidth
          className="org-row grid w-full justify-center justify-items-center gap-x-3 gap-y-3"
          style={{ gridTemplateColumns: `repeat(${reports.length}, minmax(260px, max-content))` }}
        />
      ) : null}

      {layout === "wings" ? (
        <div className="relative grid grid-cols-2 gap-x-16">
          <div aria-hidden="true" className="absolute bottom-4 left-1/2 top-0 w-0.5 -translate-x-1/2 bg-ds-border-strong" />
          <BranchList reports={wings.left} loadChildren={loadChildren} pageCycleName={pageCycleName} compact fixedWidth={false} className="org-side org-side-left" />
          <BranchList reports={wings.right} loadChildren={loadChildren} pageCycleName={pageCycleName} compact fixedWidth={false} className="org-side org-side-right" />
        </div>
      ) : null}

      {layout === "column" || layout === "stack" ? (
        <BranchList
          reports={reports}
          loadChildren={loadChildren}
          pageCycleName={pageCycleName}
          compact={layout === "column"}
          fixedWidth={false}
          className="org-kids pl-7"
        />
      ) : null}
    </div>
  );
}
