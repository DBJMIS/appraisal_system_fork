"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CardWrapper,
  RefreshIcon
} from "../admin-shared";
import { SyncDetailDrawer } from "../SyncDetailDrawer";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { parseSyncDetails, type SyncDetailSection } from "@/lib/employee-sync-details";

type SyncLogEntry = {
  id: string;
  triggered_by: "cron" | "manual" | string;
  triggered_at: string;
  status: "running" | "completed" | "completed_with_warnings" | "failed" | "interrupted" | string;
  employees_synced: number | null;
  employees_added: number | null;
  employees_deactivated: number | null;
  new_employee_ids: string[] | null;
  duration_ms: number | null;
  details?: unknown;
  error_message?: string | null;
  warnings?: unknown;
};

const STATUS_LABELS: Record<string, string> = {
  running: "Running",
  completed: "Completed",
  completed_with_warnings: "Completed with warnings",
  failed: "Failed",
  interrupted: "Interrupted",
};

const WARNING_LABELS: Record<string, string> = {
  MISSING_SUPERVISOR: "no supervisor in Dynamics",
  SUPERVISOR_NOT_ACTIVE: "supervisor not active in Dynamics",
  MISSING_DIVISION: "no division in Dynamics",
  MISSING_DEPARTMENT: "no department in Dynamics",
};

/** One line per warning type, e.g. "3 no supervisor in Dynamics". Held deactivations are reported separately. */
export function syncWarningSummary(warnings: unknown): { lines: string[]; heldDeactivations: number } {
  const counts = new Map<string, number>();
  let held = 0;
  for (const w of Array.isArray(warnings) ? warnings : []) {
    const code = String((w as { code?: unknown })?.code ?? "");
    if (code === "DEACTIVATION_HELD") held += Number((w as { count?: unknown }).count ?? 0) || 0;
    else if (WARNING_LABELS[code]) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return { lines: [...counts].map(([code, n]) => `${n} ${WARNING_LABELS[code]}`), heldDeactivations: held };
}

const linkButtonStyle = {
  background: "none",
  border: "none",
  padding: 0,
  font: "inherit",
  color: "inherit",
  cursor: "pointer",
  textDecoration: "underline",
  textDecorationStyle: "dotted",
  textUnderlineOffset: "3px",
} as const;

function CountCell({
  value,
  clickable,
  label,
  onOpen,
}: {
  value: number | null;
  clickable: boolean;
  label: string;
  onOpen: () => void;
}) {
  if (value == null) return <>—</>;
  if (!clickable || value <= 0) return <>{value}</>;
  return (
    <button type="button" data-count-link={label} aria-label={`View ${value} ${label}`} onClick={onOpen} style={linkButtonStyle}>
      {value}
    </button>
  );
}

type SyncResult = {
  ok?: boolean;
  employees_synced?: number;
  employees_added?: number;
  employees_deactivated?: number;
  new_without_appraisal?: number;
  duration_ms?: number;
  status?: string;
  warnings?: number;
  error?: string;
};

export function EmployeeSyncTab() {
  const [syncing, setSyncing] = useState(false);
  const [loadingLog, setLoadingLog] = useState(true);
  const [syncLog, setSyncLog] = useState<SyncLogEntry[]>([]);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [drawer, setDrawer] = useState<{ id: string; section: SyncDetailSection | null } | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const drawerEntry = drawer ? syncLog.find((e) => e.id === drawer.id) ?? null : null;
  const latestHeld = syncLog[0] ? syncWarningSummary(syncLog[0].warnings).heldDeactivations : 0;

  const loadLog = useCallback(async () => {
    setLoadingLog(true);
    try {
      const res = await fetch("/api/sync/employees", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { log?: SyncLogEntry[] };
      setSyncLog(Array.isArray(data.log) ? data.log : []);
    } finally {
      setLoadingLog(false);
    }
  }, []);

  useEffect(() => {
    void loadLog();
  }, [loadLog]);

  const runManualSync = async (confirmDeactivations = false) => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await fetch("/api/sync/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(confirmDeactivations ? { confirmDeactivations: true } : {}),
      });
      const data = (await res.json().catch(() => ({}))) as SyncResult;
      setSyncResult(data);
      await loadLog();
    } catch {
      setSyncResult({ error: "Sync failed" });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <CardWrapper
      title="Employee Sync"
      subtitle="Synchronises active @dbankjm.com employees from Dynamics 365"
      delay="0.28s"
    >
      <div style={{ padding: "16px 24px 20px" }}>
        <button
          onClick={() => void runManualSync()}
          disabled={syncing}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "10px 20px",
            borderRadius: "8px",
            background: !syncing ? "var(--ds-accent)" : "var(--ds-border)",
            border: "none",
            fontSize: "14px",
            fontWeight: 600,
            color: !syncing ? "white" : "var(--ds-text-secondary)",
            cursor: !syncing ? "pointer" : "not-allowed",
            boxShadow: !syncing ? "none" : "none",
            transition: "all 0.16s",
          }}
        >
          <RefreshIcon spinning={syncing} />
          {syncing ? "Syncing…" : "Sync now"}
        </button>

        {syncResult && !syncResult.error && (
          <div
            style={{
              marginTop: "14px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "var(--ds-success-subtle)",
              border: "1px solid var(--ds-border-strong)",
              fontSize: "12px",
              color: "var(--ds-text-primary)",
              display: "flex",
              gap: "14px",
              flexWrap: "wrap",
            }}
          >
            <span style={{ color: "var(--ds-accent)", fontWeight: 600 }}>
              {syncResult.status === "completed_with_warnings" ? "Sync complete with warnings" : "Sync complete"}
            </span>
            <span>{syncResult.employees_synced ?? 0} synced</span>
            <span style={{ color: "var(--ds-success)", fontWeight: 600 }}>+{syncResult.employees_added ?? 0} new</span>
            <span style={{ color: "var(--ds-error)", fontWeight: 600 }}>-{syncResult.employees_deactivated ?? 0} deactivated</span>
            <span style={{ color: "var(--ds-warning)", fontWeight: 600 }}>
              {syncResult.new_without_appraisal ?? 0} without appraisal
            </span>
          </div>
        )}

        {latestHeld > 0 && (
          <div
            data-held-deactivations
            style={{ marginTop: "14px", padding: "10px 12px", borderRadius: "8px", background: "var(--ds-warning-subtle)", border: "1px solid var(--ds-warning-border)", fontSize: "12px", color: "var(--ds-warning)" }}
          >
            The latest run held back {latestHeld} deactivation(s): more employees were missing from Dynamics than the safety
            limit allows. Check the list in Dynamics before confirming.{" "}
            <button
              type="button"
              data-confirm-deactivations
              disabled={syncing}
              onClick={() => setConfirmDeactivate(true)}
              style={{ ...linkButtonStyle, fontWeight: 600 }}
            >
              Run again and deactivate
            </button>
          </div>
        )}

        {syncResult?.error && (
          <div
            style={{
              marginTop: "14px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "var(--ds-error-subtle)",
              border: "1px solid var(--ds-error-border)",
              fontSize: "12px",
              color: "var(--ds-error)",
            }}
          >
            {syncResult.error}
          </div>
        )}

        <div style={{ marginTop: "18px" }}>
          <p style={{ fontSize: "10px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.07em", color: "var(--ds-text-secondary)", marginBottom: "8px" }}>
            Sync history
          </p>
          {loadingLog ? (
            <p style={{ fontSize: "12px", color: "var(--ds-text-secondary)" }}>Loading sync history…</p>
          ) : syncLog.length === 0 ? (
            <p style={{ fontSize: "12px", color: "var(--ds-text-secondary)" }}>No sync runs recorded yet.</p>
          ) : (
            <table data-stack-table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--ds-info-subtle)", color: "var(--ds-text-secondary)", fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.07em" }}>
                  <th style={{ padding: "8px 6px" }}>Time</th>
                  <th style={{ padding: "8px 6px" }}>By</th>
                  <th style={{ padding: "8px 6px" }}>Status</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Synced</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Added</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Deactivated</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>No appraisal</th>
                  <th style={{ padding: "8px 6px", textAlign: "right" }}>Duration</th>
                  <th style={{ padding: "8px 6px", textAlign: "right", width: "84px" }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {syncLog.map((entry) => {
                  const hasDetails = parseSyncDetails(entry.details) !== null;
                  const open = (section: SyncDetailSection | null) => setDrawer({ id: entry.id, section });
                  return (
                  <tr key={entry.id} style={{ borderBottom: "1px solid var(--ds-surface)" }}>
                    <td data-label="Time" style={{ padding: "9px 6px", color: "var(--ds-text-primary)" }}>
                      {new Date(entry.triggered_at).toLocaleString("en-JM", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td data-label="By" style={{ padding: "9px 6px", color: "var(--ds-text-secondary)" }}>{entry.triggered_by === "cron" ? "Auto" : "Manual"}</td>
                    <td data-label="Status" style={{ padding: "9px 6px", color: entry.status === "failed" || entry.status === "interrupted" ? "var(--ds-error)" : entry.status === "completed" ? "var(--ds-accent)" : entry.status === "completed_with_warnings" ? "var(--ds-warning)" : "var(--ds-text-secondary)", fontWeight: 600 }}>
                      {STATUS_LABELS[entry.status] ?? entry.status}
                      {(entry.status === "failed" || entry.status === "interrupted") && entry.error_message && (
                        <span data-sync-error style={{ display: "block", fontWeight: 400, fontSize: "11px" }}>{entry.error_message}</span>
                      )}
                      {syncWarningSummary(entry.warnings).lines.map((line) => (
                        <span key={line} data-sync-warning style={{ display: "block", fontWeight: 400, fontSize: "11px" }}>{line}</span>
                      ))}
                    </td>
                    <td data-label="Synced" style={{ padding: "9px 6px", textAlign: "right", color: "var(--ds-text-primary)" }}>{entry.employees_synced ?? "—"}</td>
                    <td data-label="Added" style={{ padding: "9px 6px", textAlign: "right", color: "var(--ds-success)", fontWeight: 600 }}>
                      <CountCell value={entry.employees_added} clickable={hasDetails} label="added" onOpen={() => open("added")} />
                    </td>
                    <td data-label="Deactivated" style={{ padding: "9px 6px", textAlign: "right", color: "var(--ds-error)", fontWeight: 600 }}>
                      <CountCell value={entry.employees_deactivated} clickable={hasDetails} label="deactivated" onOpen={() => open("deactivated")} />
                    </td>
                    <td data-label="No appraisal" style={{ padding: "9px 6px", textAlign: "right", color: "var(--ds-warning)", fontWeight: 600 }}>
                      <CountCell
                        value={Array.isArray(entry.new_employee_ids) ? entry.new_employee_ids.length : null}
                        clickable={hasDetails}
                        label="without appraisal"
                        onOpen={() => open("no_appraisal")}
                      />
                    </td>
                    <td data-label="Duration" style={{ padding: "9px 6px", textAlign: "right", color: "var(--ds-text-secondary)" }}>
                      {entry.duration_ms ? `${(entry.duration_ms / 1000).toFixed(1)}s` : "—"}
                    </td>
                    <td data-label="Details" style={{ padding: "9px 6px", textAlign: "right", color: "var(--ds-text-secondary)" }}>
                      {entry.status === "running" ? (
                        "—"
                      ) : (
                        <button
                          type="button"
                          data-view-details={entry.id}
                          onClick={() => open(null)}
                          style={{ ...linkButtonStyle, color: hasDetails ? "var(--ds-accent)" : "var(--ds-text-secondary)", fontWeight: 500, whiteSpace: "nowrap" }}
                        >
                          View details
                        </button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {drawer && drawerEntry && (
        <SyncDetailDrawer
          syncId={drawer.id}
          section={drawer.section}
          summary={{
            triggered_at: drawerEntry.triggered_at,
            triggered_by: drawerEntry.triggered_by === "cron" ? "Auto" : "Manual",
            status: drawerEntry.status,
            employees_synced: drawerEntry.employees_synced,
            employees_added: drawerEntry.employees_added,
            employees_deactivated: drawerEntry.employees_deactivated,
            no_appraisal: Array.isArray(drawerEntry.new_employee_ids) ? drawerEntry.new_employee_ids.length : null,
            duration_ms: drawerEntry.duration_ms,
          }}
          onClose={closeDrawer}
        />
      )}
      <AlertDialog open={confirmDeactivate} onOpenChange={setConfirmDeactivate}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run again and deactivate</AlertDialogTitle>
            <AlertDialogDescription>
              {`Run the sync again and deactivate the ${latestHeld} employee(s) no longer active in Dynamics?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDeactivate(false);
                void runManualSync(true);
              }}
            >
              Run again and deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </CardWrapper>
  );
}
