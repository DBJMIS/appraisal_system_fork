"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { ScoreDistributionChart } from "@/components/dashboard/ScoreDistributionChart";
import type { HrDashboardStats } from "@/lib/dashboard-hr-stats";
import type { ManagerDashboardStats } from "@/lib/dashboard-manager-stats";
import type { EmployeeDashboardStrip } from "@/lib/dashboard-employee-strip";
import { DASHBOARD_WORKFLOW_ORDER } from "@/lib/dashboard-employee-strip";
import { statusConfig, statusToneStyle, type StatusTone } from "@/lib/appraisal-status-display";
import { avatarAccent } from "@/lib/avatar-accent";
import { GRADE_BANDS } from "@/lib/summary-calc";
import { formatCycleLabel } from "@/lib/midyear-config";

const NAVY = "var(--ds-text-primary)";
const TEAL = "var(--ds-accent)";
const SURFACE = "var(--ds-surface)";
const BORDER = "var(--ds-border)";
const MUTED = "var(--ds-text-secondary)";

type ParsedAiInsight = { title: string; body: string };

function stripAiBulletPrefix(line: string): string {
  return line.replace(/^[•\-\*]\s*/, "").trim();
}

/**
 * Strip markdown asterisks, split insights vs recommended actions, parse bullets into title/body.
 */
function parseHRAiInsights(raw: string | null): { insights: ParsedAiInsight[]; actions: string[] } | null {
  if (!raw?.trim()) return null;
  const text = raw.replace(/\*\*/g, "").trim();
  const lines = text.split(/\r?\n/).map((l) => l.trim());

  const headerRe =
    /^(#{1,3}\s*)?(Recommended actions|Actions HR should consider|Suggested actions|Next steps)\s*:\s*(.*)$/i;
  let splitIdx = -1;
  let firstActionInline: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    const m = l.match(headerRe);
    if (m) {
      splitIdx = i;
      if (m[3]?.trim()) firstActionInline = m[3].trim();
      break;
    }
    const headerOnly =
      /^(#{1,3}\s*)?(Recommended actions|Actions HR should consider|Suggested actions|Next steps)\s*:?\s*$/i;
    if (headerOnly.test(l)) {
      splitIdx = i;
      break;
    }
  }

  let insightLines: string[];
  let actionLines: string[];
  if (splitIdx >= 0) {
    insightLines = lines.slice(0, splitIdx).filter((l) => l.length > 0);
    const rest = lines.slice(splitIdx + 1);
    actionLines = [...(firstActionInline ? [firstActionInline] : []), ...rest].filter((l) => l.length > 0);
  } else {
    insightLines = lines.filter((l) => l.length > 0);
    actionLines = [];
  }

  function splitTitleBody(chunk: string): ParsedAiInsight {
    const c = chunk.trim();
    if (!c) return { title: "", body: "" };
    const colon = c.indexOf(": ");
    if (colon > 0 && colon <= 90) {
      const title = c.slice(0, colon).trim();
      const body = c.slice(colon + 2).trim();
      const titleLooksShort = title.length <= 80 && !title.includes(". ");
      if (body && titleLooksShort) {
        return { title, body };
      }
    }
    return { title: "", body: c };
  }

  const insights: ParsedAiInsight[] = [];
  let current: string[] = [];

  const flushInsight = () => {
    if (current.length === 0) return;
    const chunk = current.map((s) => s.trim()).join(" ").replace(/\s+/g, " ").trim();
    current = [];
    if (!chunk) return;
    insights.push(splitTitleBody(chunk));
  };

  for (const line of insightLines) {
    const stripped = stripAiBulletPrefix(line);
    const bulletLine = /^[•\*]\s*\S/.test(line) || /^-\s+\S/.test(line);
    if (bulletLine) {
      flushInsight();
      current.push(stripped);
    } else {
      if (current.length > 0) current.push(line.trim());
      else {
        // No leading bullet: treat as standalone paragraph insight
        current.push(stripped);
      }
    }
  }
  flushInsight();

  // If nothing parsed as bullets, use whole insight block as one body
  if (insights.length === 0 && insightLines.length > 0) {
    const fallback = insightLines.map(stripAiBulletPrefix).join(" ").replace(/\s+/g, " ").trim();
    if (fallback) insights.push(splitTitleBody(fallback));
  }

  const actions: string[] = [];
  for (const line of actionLines) {
    const s = stripAiBulletPrefix(line).replace(/^\d+[.)]\s*/, "").trim();
    if (s) actions.push(s);
  }

  return { insights, actions };
}

type TopBarTone = "teal" | "navy" | "amber" | "green" | "red" | "blue" | "purple";

type StatAccent = "coral" | "mint" | "lavender" | "amber";

const STAT_ACCENT_DOT: Record<StatAccent, string> = {
  coral: "bg-ds-coral",
  mint: "bg-ds-mint",
  lavender: "bg-ds-lavender",
  amber: "bg-ds-amber",
};

function StatCardDbj(props: {
  label: string;
  value: React.ReactNode;
  sub: string;
  tone: TopBarTone;
  accent?: StatAccent;
  valueSize?: "lg" | "md";
}) {
  return (
    <div data-tone={props.tone} className="bg-ds-background px-5 py-4">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ds-text-secondary">
        {props.accent && <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${STAT_ACCENT_DOT[props.accent]}`} />}
        {props.label}
      </div>
      <div
        className={`font-semibold leading-[1.2] tabular-nums text-ds-text-primary ${props.valueSize === "md" ? "text-[18px]" : "text-[26px] tracking-[-0.01em]"}`}
      >
        {props.value}
      </div>
      <div className="mt-1 text-xs text-ds-text-secondary">{props.sub}</div>
    </div>
  );
}

const STATUS_PILL_STYLES: Record<string, (typeof statusToneStyle)[StatusTone]> = {
  DRAFT: statusToneStyle.neutral,
  PENDING_APPROVAL: statusToneStyle.warning,
  SELF_ASSESSMENT: statusToneStyle.progress,
  SUBMITTED: statusToneStyle.warning,
  MANAGER_REVIEW: statusToneStyle.warning,
  PENDING_SIGNOFF: statusToneStyle.warning,
  HOD_REVIEW: statusToneStyle.warning,
  HR_REVIEW: statusToneStyle.warning,
  COMPLETE: statusToneStyle.success,
};

function PillDot({ color }: { color: string }) {
  return <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 9999, background: color, marginRight: 6, flexShrink: 0 }} />;
}

function StatusPill({ status }: { status: string }) {
  const cfg = STATUS_PILL_STYLES[status] ?? statusToneStyle.neutral;
  const label = statusConfig[status]?.label ?? status.replace(/_/g, " ");
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "4px 10px",
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        background: cfg.bg,
        border: `1px solid ${cfg.border}`,
        color: cfg.color,
        fontFamily: "var(--ds-font-sans)",
      }}
    >
      <PillDot color={cfg.dot} />
      {label}
    </span>
  );
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const sec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (sec < 45) return "just now";
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}

/** 8-step bar: DRAFT … COMPLETE (matches spec). */
function teamWorkflowStageNumber(status: string): number {
  const s = status || "DRAFT";
  if (s === "HOD_REVIEW" || s === "HR_REVIEW") return 7;
  const order: Record<string, number> = {
    DRAFT: 1,
    PENDING_APPROVAL: 2,
    SUBMITTED: 3,
    SELF_ASSESSMENT: 4,
    MANAGER_REVIEW: 5,
    PENDING_SIGNOFF: 6,
    COMPLETE: 8,
  };
  return order[s] ?? 3;
}

const TEAM_STAGE_PILL: Record<
  string,
  (typeof statusToneStyle)[StatusTone] & { label: string }
> = {
  IN_PROGRESS: { ...statusToneStyle.progress, label: "In progress" },
  PENDING_APPROVAL: { ...statusToneStyle.warning, label: "Pending approval" },
  MANAGER_REVIEW: { ...statusToneStyle.warning, label: "Supervisor Review" },
  SELF_ASSESSMENT: { ...statusToneStyle.progress, label: "Self assessment" },
  PENDING_SIGNOFF: { ...statusToneStyle.warning, label: "Pending sign-off" },
  HR_REVIEW: { ...statusToneStyle.warning, label: "HR review" },
  COMPLETE: { ...statusToneStyle.success, label: "Complete" },
  DRAFT: { ...statusToneStyle.neutral, label: "Draft" },
};

function teamOverviewStagePill(status: string) {
  if (status === "PENDING_APPROVAL") {
    const m = TEAM_STAGE_PILL.PENDING_APPROVAL;
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          padding: "4px 12px",
          borderRadius: 4,
          fontSize: 11,
          fontWeight: 600,
          background: m.bg,
          border: `1px solid ${m.border}`,
          color: m.color,
          fontFamily: "var(--ds-font-sans)",
          flexShrink: 0,
        }}
      >
        <PillDot color={m.dot} />
        Pending approval
      </span>
    );
  }
  if (status === "HOD_REVIEW" || status === "HR_REVIEW") {
    const m = TEAM_STAGE_PILL.HR_REVIEW;
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          padding: "4px 12px",
          borderRadius: 4,
          fontSize: 11,
          fontWeight: 600,
          background: m.bg,
          border: `1px solid ${m.border}`,
          color: m.color,
          fontFamily: "var(--ds-font-sans)",
          flexShrink: 0,
        }}
      >
        <PillDot color={m.dot} />
        {m.label}
      </span>
    );
  }
  if (TEAM_STAGE_PILL[status]) {
    const m = TEAM_STAGE_PILL[status];
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          padding: "4px 12px",
          borderRadius: 4,
          fontSize: 11,
          fontWeight: 600,
          background: m.bg,
          border: `1px solid ${m.border}`,
          color: m.color,
          fontFamily: "var(--ds-font-sans)",
          flexShrink: 0,
        }}
      >
        <PillDot color={m.dot} />
        {m.label}
      </span>
    );
  }
  const m = TEAM_STAGE_PILL.IN_PROGRESS;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "4px 12px",
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        background: m.bg,
        border: `1px solid ${m.border}`,
        color: m.color,
        fontFamily: "var(--ds-font-sans)",
        flexShrink: 0,
      }}
    >
      <PillDot color={m.dot} />
      {m.label}
    </span>
  );
}

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  if (name.length >= 2) return name.slice(0, 2).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "?";
}

/** `drill` is the HR Operations drill-down listing exactly the appraisals counted in the box. */
export const PIPELINE_STAGES: { key: string; label: string; drill: string }[] = [
  { key: "DRAFT", label: "Planning", drill: "stage:PLANNING" },
  { key: "PENDING_APPROVAL", label: "Approval", drill: "stage:AWAITING_APPROVAL" },
  { key: "IN_PROGRESS", label: "In progress", drill: "stage:IN_PROGRESS" },
  { key: "SELF_ASSESSMENT", label: "Self assess", drill: "stage:SELF_ASSESSMENT" },
  { key: "MANAGER_REVIEW", label: "Supervisor review", drill: "stage:MANAGER_REVIEW" },
  { key: "PENDING_SIGNOFF", label: "Sign-off", drill: "stage:SIGNOFF" },
  { key: "HR_PIPELINE", label: "HR review", drill: "stage:HR_REVIEW" },
  { key: "COMPLETE", label: "Complete", drill: "stage:COMPLETE" },
];

export function pipelineHref(cycleId: string | null, drill: string): string {
  const q = new URLSearchParams();
  if (cycleId) q.set("cycle", cycleId);
  q.set("drill", drill);
  return `/hr/operations?${q.toString()}`;
}

function divisionScorePill(score: number | null) {
  if (score == null)
    return (
      <span style={{ fontSize: 12, color: MUTED }}>—</span>
    );
  let bg = "var(--ds-error-subtle)";
  let border = "var(--ds-error-border)";
  let color = "var(--ds-error)";
  if (score >= 70) {
    bg = "var(--ds-success-subtle)";
    border = "var(--ds-success-border)";
    color = "var(--ds-success)";
  } else if (score >= 50) {
    bg = "var(--ds-warning-subtle)";
    border = "var(--ds-warning-border)";
    color = "var(--ds-warning)";
  }
  return (
    <span
      style={{
        display: "inline-flex",
        padding: "2px 8px",
        borderRadius: 20,
        fontSize: 11,
        fontWeight: 600,
        background: bg,
        border: `1px solid ${border}`,
        color,
      }}
    >
      {score}%
    </span>
  );
}

function scoreBandColor(score: number): string {
  if (score >= 80) return "var(--ds-success)";
  if (score >= 70) return "var(--ds-accent)";
  if (score >= 50) return "var(--ds-warning)";
  return "var(--ds-error)";
}

function RecentScoresCard({
  rows,
}: {
  rows: EmployeeDashboardStrip["recent_scores"];
}) {
  return (
    <div
      style={{
        background: "var(--ds-background)",
        border: `1px solid ${BORDER}`,
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <div style={{ padding: "16px 20px", borderBottom: `1px solid ${BORDER}`, background: SURFACE }}>
        <h3 className="font-display" style={{ fontSize: 15, fontWeight: 600, color: NAVY }}>
          Recent appraisal scores
        </h3>
        <p style={{ fontSize: 11, color: MUTED, marginTop: 2 }}>Past completed cycles</p>
      </div>
      <div style={{ padding: 16 }}>
        {rows.length === 0 ? (
          <div style={{ textAlign: "center", padding: "12px 8px" }}>
            <p style={{ fontSize: 13, color: MUTED, margin: 0 }}>No completed cycles yet</p>
            <p style={{ fontSize: 11, color: MUTED, marginTop: 6, marginBottom: 0 }}>
              Scores will appear here after your first appraisal
            </p>
          </div>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {rows.map((r) => {
              const pct = r.total_score != null ? Math.min(100, Math.max(0, r.total_score)) : 0;
              const fill = r.total_score != null ? scoreBandColor(r.total_score) : "var(--ds-border)";
              return (
                <li
                  key={r.appraisal_id}
                  style={{
                    background: SURFACE,
                    border: `1px solid ${BORDER}`,
                    borderRadius: 8,
                    padding: "14px 16px",
                    marginBottom: 8,
                    display: "flex",
                    alignItems: "center",
                    gap: 16,
                  }}
                >
                  <div style={{ width: 140, flexShrink: 0 }}>
                    <div className="font-display" style={{ fontSize: 13, fontWeight: 600, color: NAVY }}>
                      {r.cycle_name}
                    </div>
                    <div style={{ fontSize: 11, color: MUTED, marginTop: 4 }}>
                      {r.final_rating ?? "—"}
                    </div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        height: 6,
                        background: "var(--ds-surface)",
                        borderRadius: 3,
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${pct}%`,
                          height: "100%",
                          background: fill,
                          borderRadius: 3,
                        }}
                      />
                    </div>
                  </div>
                  <div
                    className="font-display"
                    style={{
                      fontSize: 22,
                      fontWeight: 600,
                      color: r.total_score != null ? fill : MUTED,
                      flexShrink: 0,
                      minWidth: 56,
                      textAlign: "right",
                    }}
                  >
                    {r.total_score != null ? `${r.total_score}%` : "—"}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function TeamOverviewDirectReports({
  reports,
}: {
  reports: ManagerDashboardStats["direct_reports"];
}) {
  return (
    <div className="overflow-x-auto">
      <table data-stack-table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-ds-border">
            {["Employee", "Status", "Progress", "Score", "Updated", "Action"].map((label) => (
              <th key={label} className="px-4 py-2 text-[13px] font-medium text-ds-text-secondary">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {reports.map((r) => {
            const stageNum = teamWorkflowStageNumber(r.status);
            const barPct = (stageNum / 8) * 100;
            const isMgrRev = r.status === "MANAGER_REVIEW";
            return (
              <tr key={r.employee_id} className="border-b border-ds-border last:border-b-0">
                <td data-label="Employee" className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold"
                      style={avatarAccent(r.full_name).style}
                    >
                      {initialsFromName(r.full_name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold text-ds-text-primary">{r.full_name}</span>
                      <span className="block text-[12px] text-ds-text-secondary">{r.division_name ?? "—"}</span>
                    </span>
                  </div>
                </td>
                <td data-label="Status" className="px-4 py-3">{teamOverviewStagePill(r.status)}</td>
                <td data-label="Progress" className="px-4 py-3">
                  <span className="mb-1 block text-[12px] text-ds-text-secondary">Step {stageNum} of 8</span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-ds-surface">
                    <span className="block h-full rounded-full bg-ds-accent" style={{ width: `${barPct}%` }} />
                  </span>
                </td>
                <td data-label="Score" className="px-4 py-3 text-right text-[14px] font-semibold tabular-nums text-ds-text-primary">
                  {r.total_score != null ? `${r.total_score}%` : "Not scored"}
                </td>
                <td data-label="Updated" className="px-4 py-3 text-[13px] text-ds-text-secondary">
                  {formatRelativeTime(r.updated_at)}
                </td>
                <td data-label="Action" className="px-4 py-3">
                  {r.appraisal_id ? (
                    <Link
                      href={`/appraisals/${r.appraisal_id}`}
                      className="inline-flex h-9 items-center rounded-ds-button border border-ds-border-strong px-3 text-[13px] font-medium text-ds-text-primary hover:bg-ds-surface"
                    >
                      {isMgrRev ? "Review" : "View"}
                    </Link>
                  ) : (
                    <span className="text-[13px] text-ds-text-secondary">No appraisal this cycle</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export interface DashboardDbjClientProps {
  strip: EmployeeDashboardStrip;
  isHR: boolean;
  isManager: boolean;
  isBoth: boolean;
  hrStats: HrDashboardStats | null;
  managerStats: ManagerDashboardStats | null;
}

export function DashboardDbjClient({
  strip,
  isHR,
  isManager,
  isBoth,
  hrStats,
  managerStats,
}: DashboardDbjClientProps) {
  const mgr =
    managerStats ?? {
      direct_reports: [] as ManagerDashboardStats["direct_reports"],
      pending_reviews: 0,
      team_in_progress: 0,
    };
  const router = useRouter();
  const [view, setView] = useState<"org" | "team">("org");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiText, setAiText] = useState<string | null>(null);

  const showOrg = isHR && (!isBoth || view === "org");
  const showTeam = isManager && (!isBoth || view === "team");
  const showEmployee = !isHR && !isManager;

  const generateAi = useCallback(async () => {
    if (!hrStats) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch("/api/dashboard/ai-insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scoreDistribution: hrStats.score_distribution,
          meanScore: hrStats.mean_score,
          stdDeviation: hrStats.std_deviation,
          stagePipeline: hrStats.appraisals_by_stage,
          divisionBreakdown: hrStats.division_breakdown,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAiError(data.error ?? "Unable to generate insights. Try again.");
        return;
      }
      setAiText(typeof data.insights === "string" ? data.insights : "");
    } catch {
      setAiError("Unable to generate insights. Try again.");
    } finally {
      setAiLoading(false);
    }
  }, [hrStats]);

  const parsedAiInsights = useMemo(() => parseHRAiInsights(aiText), [aiText]);

  const myAppraisalBar = (
    <div
      style={{
        background: "var(--ds-background)",
        border: `1px solid ${BORDER}`,
        borderRadius: 8,
        padding: "12px 20px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 20,
        flexWrap: "wrap",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <span className="text-[15px] font-semibold text-ds-text-primary">Your appraisal</span>
        <span className="text-[14px] font-semibold text-ds-text-primary">{strip.full_name ?? "—"}</span>
        {strip.appraisal_id ? (
          <>
            <StatusPill status={strip.status} />
            <span className="text-[13px] text-ds-text-secondary">
              Step {strip.stageIndex + 1} of {DASHBOARD_WORKFLOW_ORDER.length}: {strip.stageLabel}
            </span>
            <span className="text-[14px] font-semibold tabular-nums text-ds-text-primary">
              {strip.latestScore != null ? `${strip.latestScore}%` : "Not scored"}
            </span>
          </>
        ) : (
          <span className="text-[13px] text-ds-text-secondary">No appraisal has been created for you yet</span>
        )}
      </div>
      {strip.appraisal_id && (
        <Link
          href={`/appraisals/${strip.appraisal_id}`}
          style={{ fontSize: 12, color: TEAL, fontWeight: 500, fontFamily: "var(--ds-font-sans)" }}
        >
          Open appraisal
        </Link>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl" style={{ fontFamily: "var(--ds-font-sans)" }}>
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 16,
          marginBottom: 8,
          flexWrap: "wrap",
        }}
      >
        {isBoth && (
          <div
            style={{
              display: "flex",
              background: SURFACE,
              border: `1px solid ${BORDER}`,
              borderRadius: 8,
              padding: 3,
              gap: 3,
            }}
          >
            <button
              type="button"
              onClick={() => setView("org")}
              style={{
                padding: "6px 16px",
                borderRadius: 8,
                border: "none",
                cursor: "pointer",
                fontFamily: "var(--ds-font-sans)",
                fontSize: 13,
                fontWeight: 500,
                background: view === "org" ? NAVY : "transparent",
                color: view === "org" ? "var(--ds-background)" : MUTED,
              }}
            >
              Organisation
            </button>
            <button
              type="button"
              onClick={() => setView("team")}
              style={{
                padding: "6px 16px",
                borderRadius: 8,
                border: "none",
                cursor: "pointer",
                fontFamily: "var(--ds-font-sans)",
                fontSize: 13,
                fontWeight: 500,
                background: view === "team" ? NAVY : "transparent",
                color: view === "team" ? "var(--ds-background)" : MUTED,
              }}
            >
              My team
            </button>
          </div>
        )}
      </div>

      {myAppraisalBar}

      {/* Employee */}
      {showEmployee && (
        <>
          <p className="mb-5 text-[13px] text-ds-text-secondary">
            360 reviews pending: <span className="font-semibold tabular-nums text-ds-text-primary">{strip.feedback_pending_count}</span>
            {" · "}
            Development profile: <span className="font-semibold tabular-nums text-ds-text-primary">{strip.development_profile_percent}%</span>
          </p>
          {strip.recent_scores.length > 0 && (
            <div className="mb-6">
              <RecentScoresCard rows={strip.recent_scores} />
            </div>
          )}
        </>
      )}

      {/* Manager (team view only when isBoth + team; or pure manager) */}
      {showTeam && (
        <>
          <p className="mb-4 text-[13px] text-ds-text-secondary">
            Pending reviews: <span className="font-semibold tabular-nums text-ds-text-primary">{mgr.pending_reviews}</span>
            {" · "}
            Team in progress: <span className="font-semibold tabular-nums text-ds-text-primary">{mgr.team_in_progress}</span>
            {" · "}
            360 reviews pending: <span className="font-semibold tabular-nums text-ds-text-primary">{strip.feedback_pending_count}</span>
            {" · "}
            Development profile: <span className="font-semibold tabular-nums text-ds-text-primary">{strip.development_profile_percent}%</span>
          </p>

          <div className="mb-5 overflow-hidden rounded-ds-panel border border-ds-border bg-white">
            <div className="border-b border-ds-border px-4 py-3">
              <h2 className="m-0 text-[15px] font-semibold text-ds-text-primary">Your team</h2>
              <p className="m-0 mt-0.5 text-[13px] text-ds-text-secondary">
                {mgr.team_in_progress} appraisal{mgr.team_in_progress === 1 ? "" : "s"} in progress
              </p>
            </div>
            <TeamOverviewDirectReports reports={mgr.direct_reports} />
          </div>

          {strip.recent_scores.length > 0 && (
            <div className="mb-6">
              <RecentScoresCard rows={strip.recent_scores} />
            </div>
          )}
        </>
      )}

      {/* HR org */}
      {showOrg && isHR && !hrStats && (
        <div
          className="mb-6 rounded-ds-panel px-5 py-4"
          style={{ background: "var(--ds-error-subtle)", border: "1px solid var(--ds-error-border)", color: "var(--ds-error)", fontSize: 13 }}
        >
          Unable to load organisation metrics. Refresh the page or try again later.
        </div>
      )}

      {showOrg && hrStats && (
        <>
          <div
            style={{
              background: "var(--ds-background)",
              border: `1px solid ${BORDER}`,
              borderRadius: 8,
              padding: "16px 20px",
              marginBottom: 20,
            }}
          >
            <h3 className="font-display" style={{ fontSize: 15, fontWeight: 600, color: NAVY, marginBottom: 4 }}>
              Appraisal stage pipeline
            </h3>
            <p style={{ fontSize: 11, color: MUTED, marginBottom: 12 }}>
              {hrStats.cycle_name ? `${hrStats.cycle_name} · ` : ""}Select a stage to list its appraisals
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {PIPELINE_STAGES.map((stage) => {
                const count = hrStats.appraisals_by_stage[stage.key] ?? 0;
                return (
                  <button
                    key={stage.key}
                    type="button"
                    onClick={() => router.push(pipelineHref(hrStats.cycle_id, stage.drill))}
                    aria-label={`${stage.label}: ${count} appraisal${count === 1 ? "" : "s"}`}
                    style={{
                      background: SURFACE,
                      border: `1px solid ${BORDER}`,
                      borderRadius: 8,
                      padding: "10px 8px",
                      textAlign: "center",
                      cursor: "pointer",
                      fontFamily: "var(--ds-font-sans)",
                    }}
                    className="pipeline-box"
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = NAVY;
                      const c = e.currentTarget.querySelector(".pc");
                      const l = e.currentTarget.querySelector(".pl");
                      if (c) (c as HTMLElement).style.color = "var(--ds-background)";
                      if (l) (l as HTMLElement).style.color = "rgba(255,255,255,0.6)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = SURFACE;
                      const c = e.currentTarget.querySelector(".pc");
                      const l = e.currentTarget.querySelector(".pl");
                      if (c) (c as HTMLElement).style.color = NAVY;
                      if (l) (l as HTMLElement).style.color = MUTED;
                    }}
                  >
                    <div
                      className="pc font-display"
                      style={{ fontSize: 16, fontWeight: 600, color: NAVY, lineHeight: 1.2 }}
                    >
                      {count}
                    </div>
                    <div
                      className="pl"
                      style={{
                        fontSize: 12,
                        fontWeight: 500,
                        color: MUTED,
                        marginTop: 4,
                      }}
                    >
                      {stage.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mb-5 grid grid-cols-1 gap-px overflow-hidden rounded-ds-panel border border-ds-border bg-ds-border sm:grid-cols-2 lg:grid-cols-4">
            <StatCardDbj
              label="Total employees"
              value={hrStats.total_employees}
              sub={hrStats.total_employees_subtitle}
              tone="navy"
            />
            <StatCardDbj
              label="In progress"
              value={hrStats.in_progress_appraisals}
              sub="Not draft and not complete"
              tone="navy"
            />
            <StatCardDbj
              label="Average official score"
              value={hrStats.mean_score != null ? `${hrStats.mean_score}%` : "—"}
              sub={hrStats.cycle_name ? `Completed appraisals, ${hrStats.cycle_name}` : "Completed appraisals"}
              tone="blue"
            />
            <StatCardDbj
              label="360 reviews active"
              value={hrStats.active_360_cycles}
              sub="Active feedback cycles"
              tone="navy"
            />
          </div>

          <div className="mb-5 grid grid-cols-1 gap-5 md:grid-cols-2">
            <div
              style={{
                background: "var(--ds-background)",
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                padding: "18px 20px",
              }}
            >
              <h3 className="font-display" style={{ fontSize: 15, fontWeight: 600, color: NAVY, marginBottom: 12 }}>
                Official grade distribution
              </h3>
              <p style={{ fontSize: 11, color: MUTED, marginBottom: 8 }} data-grade-distribution-note>
                Completed appraisals{hrStats.cycle_name ? ` in ${hrStats.cycle_name}` : ""}.
                {hrStats.provisional_count > 0 ? ` ${hrStats.provisional_count} awaiting finalisation not included.` : ""}
                {hrStats.missing_score_count > 0 ? ` ${hrStats.missing_score_count} completed with no stored score.` : ""}
              </p>
              <ScoreDistributionChart
                buckets={hrStats.score_distribution}
                meanScore={hrStats.mean_score}
              />
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 14 }}>
                {hrStats.score_distribution.map((b) => (
                  <div key={b.grade} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--ds-text-primary)" }}>
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: b.barColor }} />
                    {b.label} ({GRADE_BANDS[b.grade].range})
                  </div>
                ))}
              </div>
              <Link href={hrStats.cycle_id ? `/hr/analytics?cycle=${hrStats.cycle_id}` : "/hr/analytics"} style={{ fontSize: 12, color: NAVY, textDecoration: "underline", display: "inline-block", marginTop: 10 }}>
                Performance analytics
              </Link>
            </div>

            <div
              style={{
                background: "var(--ds-background)",
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                padding: "18px 20px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 16,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      background: "var(--ds-warning-subtle)",
                      border: "1px solid var(--ds-warning-border)",
                      borderRadius: 8,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <span style={{ fontSize: 14, color: "var(--ds-warning)", lineHeight: 1 }} aria-hidden>
                      ★
                    </span>
                  </div>
                  <span className="font-display" style={{ fontFamily: "var(--ds-font-sans)", fontSize: 13, fontWeight: 600, color: NAVY }}>
                    AI insights
                  </span>
                </div>
                <span style={{ fontSize: 10, color: MUTED }}>Powered by Claude</span>
              </div>
              {!aiText && (
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={generateAi}
                  style={{
                    background: NAVY,
                    color: "var(--ds-background)",
                    border: "none",
                    borderRadius: 8,
                    padding: "8px 16px",
                    fontSize: 12,
                    fontWeight: 500,
                    cursor: aiLoading ? "wait" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontFamily: "var(--ds-font-sans)",
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z" />
                  </svg>
                  {aiLoading ? "Analysing…" : "Generate insights"}
                </button>
              )}
              {aiError && <p style={{ color: "var(--ds-error)", fontSize: 12, marginTop: 8 }}>{aiError}</p>}
              {aiLoading && (
                <div style={{ marginTop: 12 }}>
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="hr-ai-insights-skeleton"
                      style={{
                        height: 60,
                        background: "var(--ds-surface)",
                        borderRadius: 8,
                        marginBottom: 8,
                      }}
                    />
                  ))}
                </div>
              )}
              {!aiLoading && parsedAiInsights && parsedAiInsights.insights.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  {parsedAiInsights.insights.map((ins, i) => {
                    return (
                      <div
                        key={i}
                        style={{
                          background: SURFACE,
                          border: `1px solid ${BORDER}`,
                          borderRadius: 8,
                          padding: "12px 16px",
                          marginBottom: 8,
                        }}
                      >
                        {ins.title ? (
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: NAVY,
                              marginBottom: 3,
                            }}
                          >
                            {ins.title}
                          </div>
                        ) : null}
                        <div style={{ fontSize: 12, color: "var(--ds-text-secondary)", lineHeight: 1.6 }}>{ins.body}</div>
                      </div>
                    );
                  })}
                </div>
              )}
              {!aiLoading && parsedAiInsights && parsedAiInsights.actions.length > 0 && (
                <div>
                  <div
                    style={{
                      fontSize: 10,
                      fontWeight: 600,
                      textTransform: "uppercase",
                      color: MUTED,
                      marginTop: 16,
                      marginBottom: 8,
                      letterSpacing: "0.04em",
                    }}
                  >
                    Recommended actions
                  </div>
                  {parsedAiInsights.actions.map((action, i) => (
                    <div
                      key={i}
                      style={{
                        background: "var(--ds-background)",
                        border: `1px solid ${BORDER}`,
                        borderRadius: 8,
                        padding: "10px 14px",
                        display: "flex",
                        gap: 12,
                        alignItems: "flex-start",
                        marginBottom: 8,
                      }}
                    >
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          minWidth: 20,
                          background: NAVY,
                          color: "var(--ds-background)",
                          borderRadius: "50%",
                          fontSize: 10,
                          fontWeight: 600,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        {i + 1}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ds-text-primary)", lineHeight: 1.5 }}>{action}</div>
                    </div>
                  ))}
                </div>
              )}
              {!aiLoading &&
                parsedAiInsights &&
                parsedAiInsights.insights.length === 0 &&
                parsedAiInsights.actions.length === 0 &&
                aiText && (
                  <div
                    style={{
                      marginTop: 12,
                      background: SURFACE,
                      border: `1px solid ${BORDER}`,
                      borderRadius: 8,
                      padding: "12px 16px",
                      fontSize: 12,
                      color: "var(--ds-text-secondary)",
                      lineHeight: 1.6,
                    }}
                  >
                    {aiText.replace(/\*\*/g, "").trim()}
                  </div>
                )}
            </div>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-5 md:grid-cols-2">
            <div
              style={{
                background: "var(--ds-background)",
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                overflow: "hidden",
              }}
            >
              <div style={{ padding: "16px 20px", borderBottom: `1px solid ${BORDER}`, background: SURFACE }}>
                <h3 className="font-display" style={{ fontSize: 15, fontWeight: 600, color: NAVY }}>
                  Division breakdown
                </h3>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table data-stack-table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      {["Division", "Employees", "Avg score", "Completed", "In progress"].map((h) => (
                        <th
                          key={h}
                          style={{
                            textAlign: "left",
                            padding: "10px 16px",
                            fontSize: 10,
                            fontWeight: 600,
                            letterSpacing: "0",
                            color: MUTED,
                            background: SURFACE,
                            borderBottom: `1px solid ${BORDER}`,
                          }}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {hrStats.division_breakdown.map((row) => (
                      <tr key={row.rowKey}>
                        <td data-label="Division" style={{ padding: "10px 16px", fontSize: 12, color: NAVY, borderTop: "1px solid var(--ds-surface)" }}>
                          {row.division}
                        </td>
                        <td data-label="Employees" style={{ padding: "10px 16px", fontSize: 12, borderTop: "1px solid var(--ds-surface)" }}>{row.employees}</td>
                        <td data-label="Avg score" style={{ padding: "10px 16px", borderTop: "1px solid var(--ds-surface)" }}>
                          {divisionScorePill(row.avgScore)}
                        </td>
                        <td data-label="Completed" style={{ padding: "10px 16px", fontSize: 12, borderTop: "1px solid var(--ds-surface)" }}>{row.completed}</td>
                        <td data-label="In progress" style={{ padding: "10px 16px", fontSize: 12, borderTop: "1px solid var(--ds-surface)" }}>
                          {row.inProgress}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div
              style={{
                background: "var(--ds-background)",
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                overflow: "hidden",
              }}
            >
              <div style={{ padding: "16px 20px", borderBottom: `1px solid ${BORDER}`, background: SURFACE }}>
                <h3 className="font-display" style={{ fontSize: 15, fontWeight: 600, color: NAVY }}>
                  Recent activity
                </h3>
              </div>
              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {hrStats.recent_activity.map((item, idx) => (
                  <li
                    key={`${item.at}-${idx}`}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "12px 16px",
                      borderBottom: idx === hrStats.recent_activity.length - 1 ? "none" : "1px solid var(--ds-surface)",
                    }}
                  >
                    <div
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: "50%",
                        ...avatarAccent(item.employeeName).style,
                        fontSize: 11,
                        fontWeight: 600,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {item.initials}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, color: NAVY }}>
                        <strong>{item.employeeName}</strong>
                        <span style={{ color: MUTED }}> → </span>
                        <strong>{statusConfig[item.toStatus]?.label ?? item.toStatus.replace(/_/g, " ")}</strong>
                        <span style={{ color: MUTED }}> · {formatCycleLabel(item.cycleName)}</span>
                      </div>
                    </div>
                    <div style={{ fontSize: 11, color: MUTED, flexShrink: 0 }}>{formatRelativeTime(item.at)}</div>
                  </li>
                ))}
                {hrStats.recent_activity.length === 0 && (
                  <li style={{ padding: 16, fontSize: 13, color: MUTED }}>No recent status changes.</li>
                )}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
