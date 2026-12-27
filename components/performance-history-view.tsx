"use client";

import { useState, Fragment } from "react";
import { ChevronDown, ChevronRight, List, LayoutList } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { HISTORY_ISSUE_LABELS, type PerformanceHistoryItem } from "@/lib/history-data";
import { formatScore } from "@/lib/summary-calc";
import { fiscalYearLabel } from "@/lib/midyear-config";
import { NoticeDialog } from "@/components/ui/notice-dialog";

function pctText(v: number | null): string {
  return v == null ? "—" : `${formatScore(v)}%`;
}

function RecordFlags({ item }: { item: PerformanceHistoryItem }) {
  return (
    <span className="flex flex-wrap gap-1" data-record-flags>
      {item.score_source === "LEGACY_SECTION_SCORES" && (
        <span className="rounded border border-ds-border px-1.5 py-0.5 text-[11px] text-muted-foreground">Legacy record</span>
      )}
      {item.superseded_revisions > 0 && (
        <span className="rounded border border-ds-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
          {item.superseded_revisions} earlier revision{item.superseded_revisions === 1 ? "" : "s"} superseded
        </span>
      )}
      {item.issues.length > 0 && (
        <span className="rounded border border-ds-warning-border bg-ds-warning-subtle px-1.5 py-0.5 text-[11px] text-ds-warning" data-not-reconciled>
          Not reconciled
        </span>
      )}
    </span>
  );
}

function RecordDetail({ item, onNotice }: { item: PerformanceHistoryItem; onNotice: (message: string) => void }) {
  return (
    <div className="space-y-1 text-muted-foreground" data-record-detail>
      <p>
        {item.score_source === "FINAL_SNAPSHOT"
          ? `Signed score, revision ${item.revision ?? "—"}.`
          : item.score_source === "LEGACY_SECTION_SCORES"
            ? "Completed before signed score revisions were kept; the historical score is shown."
            : "No score is stored for this appraisal."}
        {item.superseded_revisions > 0
          ? ` ${item.superseded_revisions} earlier revision${item.superseded_revisions === 1 ? " was" : "s were"} superseded and kept; only the signed revision counts.`
          : ""}
      </p>
      {item.issues.length > 0 && (
        <p className="text-ds-warning">
          Not reconciled: {item.issues.map((i) => HISTORY_ISSUE_LABELS[i]).join("; ")}. The record is shown as stored; HR can check it.
        </p>
      )}
      <p className="flex flex-wrap gap-3">
        <Link href={`/appraisals/${item.appraisal_id}`} className="text-ds-accent underline">
          Open appraisal
        </Link>
        {item.signed_agreement_id && (
          <button
            type="button"
            className="text-ds-accent underline"
            onClick={() => void openSignedDocument(item.appraisal_id, item.signed_agreement_id!, onNotice)}
          >
            Signed document
          </button>
        )}
      </p>
    </div>
  );
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  try {
    return new Date(dateStr).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return dateStr;
  }
}

/** The download route returns a short-lived URL as JSON; a plain link would show that JSON instead of the PDF. */
async function openSignedDocument(appraisalId: string, agreementId: string, onError: (message: string) => void) {
  const res = await fetch(
    `/api/appraisals/${appraisalId}/signoff/download?agreementId=${encodeURIComponent(agreementId)}`
  );
  const data = (await res.json().catch(() => ({}))) as { url?: string | null; error?: string };
  if (data.url) window.open(data.url, "_blank", "noopener,noreferrer");
  else onError(data.error ?? "Signed PDF not available");
}

function truncate(s: string | null, max: number): string {
  if (!s) return "—";
  return s.length <= max ? s : s.slice(0, max) + "…";
}

export function PerformanceHistoryView({
  items,
}: {
  items: PerformanceHistoryItem[];
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"table" | "timeline">("table");
  const [notice, setNotice] = useState<string | null>(null);

  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="pt-6">
          <p className="text-muted-foreground text-center py-8">
            No past appraisal cycles yet. Completed appraisals will appear here.
          </p>
        </CardContent>
      </Card>
    );
  }

  const managerComments = (item: PerformanceHistoryItem) => {
    const a = item.manager_recommendation ?? "";
    const b = item.manager_justification ?? "";
    if (a && b) return `${a} ${b}`.trim();
    return a || b || null;
  };

  return (
    <div className="space-y-4">
      <NoticeDialog message={notice} onClose={() => setNotice(null)} />
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm text-muted-foreground">
          {items.length} cycle{items.length !== 1 ? "s" : ""} with completed
          appraisals
        </p>
        <div className="flex rounded-md border border-input overflow-hidden">
          <Button
            variant={viewMode === "table" ? "secondary" : "ghost"}
            size="sm"
            className="rounded-none border-0"
            onClick={() => setViewMode("table")}
          >
            <List className="h-4 w-4 mr-1" />
            Table
          </Button>
          <Button
            variant={viewMode === "timeline" ? "secondary" : "ghost"}
            size="sm"
            className="rounded-none border-0 border-l border-input"
            onClick={() => setViewMode("timeline")}
          >
            <LayoutList className="h-4 w-4 mr-1" />
            Timeline
          </Button>
        </div>
      </div>

      {viewMode === "table" && (
        <Card>
          <div className="overflow-x-auto">
            <Table data-stack-table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-9" aria-label="Expand" />
                  <TableHead>Cycle</TableHead>
                  <TableHead className="text-right">Total Score</TableHead>
                  <TableHead>Rating</TableHead>
                  <TableHead>Supervisor comments</TableHead>
                  <TableHead>HR Decision</TableHead>
                  <TableHead>Record</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const isExpanded = expandedId === item.appraisal_id;
                  const comments = managerComments(item);
                  return (
                    <Fragment key={item.appraisal_id}>
                      <TableRow
                        key={item.appraisal_id}
                        className="cursor-pointer hover:bg-muted/50"
                        onClick={() =>
                          setExpandedId(isExpanded ? null : item.appraisal_id)
                        }
                      >
                        <TableCell data-label="Details" className="w-9">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                          )}
                        </TableCell>
                        <TableCell data-label="Cycle" className="font-medium">
                          {item.cycle_name}
                          <span className="block text-xs text-muted-foreground font-normal">
                            {fiscalYearLabel(item.fiscal_year) ?? item.fiscal_year}
                            {item.cycle_type !== "annual"
                              ? ` • ${item.cycle_type}`
                              : ""}
                          </span>
                        </TableCell>
                        <TableCell data-label="Total score" className="text-right tabular-nums">
                          {pctText(item.total_score)}
                        </TableCell>
                        <TableCell data-label="Rating">
                          {item.final_rating ?? "—"}
                        </TableCell>
                        <TableCell data-label="Supervisor comments" className="max-w-[180px] text-muted-foreground">
                          {truncate(comments, 50)}
                        </TableCell>
                        <TableCell data-label="HR decision" className="max-w-[140px] text-muted-foreground">
                          {truncate(item.hr_final_decision, 40)}
                        </TableCell>
                        <TableCell data-label="Record">
                          <RecordFlags item={item} />
                        </TableCell>
                      </TableRow>
                      {isExpanded && (
                        <TableRow key={`${item.appraisal_id}-detail`}>
                          <TableCell
                            colSpan={7}
                            className="bg-muted/30 p-4"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="grid gap-4 sm:grid-cols-2 text-sm">
                              <div>
                                <p className="font-medium text-foreground mb-1">
                                  Supervisor comments
                                </p>
                                <p className="text-muted-foreground whitespace-pre-wrap">
                                  {comments ?? "—"}
                                </p>
                              </div>
                              <div>
                                <p className="font-medium text-foreground mb-1">
                                  HR decision
                                </p>
                                <p className="text-muted-foreground whitespace-pre-wrap">
                                  {item.hr_final_decision ?? "—"}
                                </p>
                              </div>
                              <div className="sm:col-span-2">
                                <p className="font-medium text-foreground mb-1">Record</p>
                                <RecordDetail item={item} onNotice={setNotice} />
                              </div>
                              <div className="sm:col-span-2">
                                <p className="font-medium text-foreground mb-1">
                                  Score breakdown
                                </p>
                                <div className="flex flex-wrap gap-4 text-muted-foreground">
                                  <span>
                                    Competency:{" "}
                                    {pctText(item.competency_score)}
                                  </span>
                                  <span>
                                    Productivity:{" "}
                                    {pctText(item.productivity_score)}
                                  </span>
                                  <span>
                                    Leadership:{" "}
                                    {pctText(item.leadership_score)}
                                  </span>
                                  <span>
                                    Workplan:{" "}
                                    {pctText(item.workplan_score)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      {viewMode === "timeline" && (
        <div className="relative space-y-0">
          <div
            className="absolute left-4 top-0 bottom-0 w-px bg-border"
            aria-hidden
          />
          {items.map((item, idx) => {
            const isExpanded = expandedId === item.appraisal_id;
            const comments = managerComments(item);
            return (
              <div
                key={item.appraisal_id}
                className="relative flex gap-4 pb-8 last:pb-0"
              >
                <div
                  className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-background text-xs font-medium text-primary"
                  aria-hidden
                >
                  {items.length - idx}
                </div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <Card
                    className="cursor-pointer transition-colors hover:bg-muted/30"
                    onClick={() =>
                      setExpandedId(isExpanded ? null : item.appraisal_id)
                    }
                  >
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-base">
                            {item.cycle_name}
                          </CardTitle>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {fiscalYearLabel(item.fiscal_year) ?? item.fiscal_year}
                            {item.cycle_type !== "annual"
                              ? ` • ${item.cycle_type}`
                              : ""}{" "}
                            • Ended {formatDate(item.end_date)}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="tabular-nums font-semibold">
                            {pctText(item.total_score)}
                          </span>
                          {item.final_rating && (
                            <span className="block text-xs text-muted-foreground">
                              {item.final_rating}
                            </span>
                          )}
                          <RecordFlags item={item} />
                        </div>
                      </div>
                    </CardHeader>
                    {isExpanded && (
                      <CardContent className="pt-0 space-y-3 text-sm">
                        {comments && (
                          <div>
                            <p className="font-medium text-foreground mb-0.5">
                              Supervisor comments
                            </p>
                            <p className="text-muted-foreground whitespace-pre-wrap">
                              {comments}
                            </p>
                          </div>
                        )}
                        {item.hr_final_decision && (
                          <div>
                            <p className="font-medium text-foreground mb-0.5">
                              HR decision
                            </p>
                            <p className="text-muted-foreground whitespace-pre-wrap">
                              {item.hr_final_decision}
                            </p>
                          </div>
                        )}
                        <RecordDetail item={item} onNotice={setNotice} />
                        <div>
                          <p className="font-medium text-foreground mb-0.5">
                            Score breakdown
                          </p>
                          <p className="text-muted-foreground">
                            Competency:{" "}
                            {pctText(item.competency_score)}
                            {" · "}
                            Productivity:{" "}
                            {pctText(item.productivity_score)}
                            {" · "}
                            Leadership:{" "}
                            {pctText(item.leadership_score)}
                            {" · "}
                            Workplan:{" "}
                            {pctText(item.workplan_score)}
                          </p>
                        </div>
                      </CardContent>
                    )}
                    {!isExpanded && (comments || item.hr_final_decision) && (
                      <CardContent className="pt-0">
                        <p className="text-muted-foreground text-sm">
                          {truncate(comments || item.hr_final_decision, 80)}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          Click to expand details
                        </p>
                      </CardContent>
                    )}
                  </Card>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
