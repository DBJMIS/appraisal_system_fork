"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Mode = "reassign" | "reopen" | null;

/**
 * HR exception actions on one appraisal. The server decides who may act (reassign_supervisor, reopen_planning);
 * these buttons only appear when it has already said yes.
 */
export function HrWorkflowActions({
  appraisalId,
  currentManagerEmployeeId,
  canReassign,
  canReopenPlanning,
}: {
  appraisalId: string;
  currentManagerEmployeeId: string | null;
  canReassign: boolean;
  canReopenPlanning: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [newManager, setNewManager] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canReassign && !canReopenPlanning) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === "reassign"
          ? await fetch(`/api/appraisals/${appraisalId}/reassign-supervisor`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                newManagerEmployeeId: newManager.trim(),
                expectedManagerEmployeeId: currentManagerEmployeeId,
                reason: reason.trim(),
              }),
            })
          : await fetch(`/api/appraisals/${appraisalId}/reopen-planning`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ reason: reason.trim() }),
            });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "The change was not made.");
        return;
      }
      setMode(null);
      setReason("");
      setNewManager("");
      router.refresh();
    } catch {
      setError("The change was not made. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-hr-workflow-actions className="mb-4 rounded-ds-panel border border-ds-border bg-ds-surface px-4 py-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-ds-text-primary">HR actions</span>
        {canReassign && (
          <button type="button" className="rounded-md border border-ds-border px-3 py-1" onClick={() => setMode("reassign")}>
            Change supervisor
          </button>
        )}
        {canReopenPlanning && (
          <button type="button" className="rounded-md border border-ds-border px-3 py-1" onClick={() => setMode("reopen")}>
            Reopen planning
          </button>
        )}
      </div>
      {mode && (
        <div className="mt-3 space-y-2">
          <p className="m-0 text-ds-text-secondary">
            {mode === "reassign"
              ? "The new supervisor takes over from the current stage. Delegations from the previous supervisor end. Not possible while an e-signature request is open."
              : "The appraisal returns to Draft so the workplan and technical competencies can be changed and approved again. Existing approvals are cleared; nothing entered is deleted."}
          </p>
          {mode === "reassign" && (
            <input
              aria-label="New supervisor employee ID"
              placeholder="New supervisor employee ID"
              value={newManager}
              onChange={(e) => setNewManager(e.target.value)}
              className="h-8 w-full rounded-md border border-input px-2"
            />
          )}
          <textarea
            aria-label="Reason"
            placeholder="Reason (recorded in the audit trail)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-md border border-input px-2 py-1"
            rows={2}
            aria-describedby="hr-action-reason-hint"
          />
          <p id="hr-action-reason-hint" className="m-0 text-[11px] text-ds-text-secondary">
            {reason.trim().length < 10
              ? `Give a reason of at least 10 characters (${reason.trim().length}/10).`
              : "The reason is recorded in the audit trail."}
          </p>
          {error && <p className="m-0 text-ds-error" role="alert">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || reason.trim().length < 10 || (mode === "reassign" && !newManager.trim())}
              onClick={submit}
              className="rounded-md bg-ds-accent px-3 py-1 font-medium text-white disabled:opacity-60"
            >
              {busy ? "Saving…" : "Confirm"}
            </button>
            <button type="button" className="rounded-md border border-ds-border px-3 py-1" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
