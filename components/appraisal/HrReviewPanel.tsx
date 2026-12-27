"use client";

import { useCallback, useEffect, useState } from "react";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import {
  CORRECTION_ISSUE_INFO,
  CORRECTION_ISSUE_TYPES,
  CORRECTION_NEXT_ROLE_LABELS,
  CORRECTION_REASON_MIN,
  type AppraisalCorrection,
  type CorrectionIssueType,
} from "@/lib/appraisal-corrections";
import { formatCheckInDate } from "@/lib/midyear-config";

type CorrectionView = AppraisalCorrection & { raisedByName: string | null; resolvedByName: string | null };
type Blocker = { code: string; message: string };

const panelClass = "mb-4 rounded-ds-panel border px-4 py-3 text-[13px]";
const primaryBtn =
  "inline-flex h-9 items-center rounded-[8px] bg-ds-accent px-4 text-[13px] font-semibold text-white hover:bg-ds-accent-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus";
const outlineBtn =
  "inline-flex h-9 items-center rounded-[8px] border border-ds-border bg-white px-4 text-[13px] font-semibold text-ds-text-primary hover:border-ds-text-primary disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus";

function dateOf(iso: string | null | undefined): string {
  return (iso && formatCheckInDate(iso.slice(0, 10))) || "—";
}

function nextResponsible(c: CorrectionView, supervisorName?: string): string {
  if (c.next_responsible_role === "SUPERVISOR") return supervisorName ? `Supervisor (${supervisorName})` : "Supervisor";
  return CORRECTION_NEXT_ROLE_LABELS[c.next_responsible_role];
}

async function postJson(url: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return data.error ?? "The action could not be completed. Nothing was changed.";
}

/**
 * HR Review: what still blocks completion, the open correction (if any), and HR's two actions — complete the
 * appraisal, or record a correction. Supervisors see an open correction that was returned to them.
 */
export function HrReviewPanel({
  appraisalId,
  status,
  canFinalize,
  canRaise,
  canView,
  supervisorName,
}: {
  appraisalId: string;
  status: string;
  canFinalize: boolean;
  canRaise: boolean;
  canView: boolean;
  supervisorName?: string;
}) {
  const [corrections, setCorrections] = useState<CorrectionView[]>([]);
  const [blockers, setBlockers] = useState<Blocker[]>([]);
  const [returnEnabled, setReturnEnabled] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [dialog, setDialog] = useState<"complete" | "raise" | "resolve" | null>(null);
  const [issueType, setIssueType] = useState<CorrectionIssueType>("ADMINISTRATIVE");
  const [blockerText, setBlockerText] = useState("");
  const [returnToSupervisor, setReturnToSupervisor] = useState(false);

  const isHrReview = status === "HR_REVIEW";
  const load = useCallback(async () => {
    if (!canView) return;
    try {
      const res = await fetch(`/api/appraisals/${appraisalId}/corrections`);
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { corrections?: CorrectionView[]; blockers?: Blocker[]; returnEnabled?: boolean };
      setCorrections(Array.isArray(data.corrections) ? data.corrections : []);
      setBlockers(Array.isArray(data.blockers) ? data.blockers : []);
      setReturnEnabled(data.returnEnabled === true);
      setLoadError(null);
    } catch {
      setLoadError("Could not check for corrections or remaining issues. Refresh the page to try again.");
    } finally {
      setLoaded(true);
    }
  }, [appraisalId, canView]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = corrections.find((c) => c.status === "OPEN") ?? null;
  const history = corrections.filter((c) => c.status === "RESOLVED");
  const hrActions = isHrReview && (canFinalize || canRaise);

  if (!hrActions) {
    // Supervisor (or HR outside HR Review): only an open correction is worth showing.
    if (!open || !canView) return null;
    return (
      <div data-correction-notice role="status" className={`${panelClass} border-ds-warning-border bg-ds-warning-subtle`}>
        <div className="font-semibold text-ds-warning">
          {open.returned_to_status ? "HR returned this appraisal for correction" : "HR is correcting this appraisal"}
        </div>
        <p className="mt-1 text-ds-text-primary">
          <span className="font-medium">{CORRECTION_ISSUE_INFO[open.issue_type].label}:</span> {open.reason}
        </p>
        <p className="mt-1 text-[12px] text-ds-text-secondary">
          Raised {dateOf(open.raised_at)}
          {open.raisedByName ? ` by ${open.raisedByName}` : ""}. Next: {nextResponsible(open, supervisorName)}.
          {open.returned_to_status
            ? " Make the correction, then send the appraisal for e-signature again. The earlier signed document is kept for the record."
            : ""}
        </p>
      </div>
    );
  }

  const issueInfo = CORRECTION_ISSUE_INFO[issueType];
  const signatureBlocked = blockers.some((b) => b.code !== "CORRECTION_OPEN");
  const canComplete = canFinalize && loaded && !loadError && blockers.length === 0;

  return (
    <div data-hr-review-panel className={`${panelClass} border-ds-border bg-ds-surface`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-ds-text-primary">HR Review</div>
          <p className="mt-0.5 text-[12px] text-ds-text-secondary">
            All signatures are collected. Check the appraisal, then complete it. If something is wrong, record a correction
            instead — the appraisal stays in HR Review until the correction is resolved.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRaise && !open && (
            <button type="button" data-raise-correction className={outlineBtn} onClick={() => setDialog("raise")}>
              Record a correction
            </button>
          )}
          {canFinalize && (
            <button
              type="button"
              data-mark-complete
              className={primaryBtn}
              disabled={!canComplete}
              aria-describedby={!canComplete ? "hr-review-blockers" : undefined}
              onClick={() => setDialog("complete")}
            >
              Mark as Complete
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <p role="alert" className="mt-2 text-[12px] text-ds-error">
          {loadError}
        </p>
      )}

      {blockers.length > 0 && (
        <div id="hr-review-blockers" data-finalisation-blockers className="mt-3 rounded-[8px] border border-ds-warning-border bg-ds-warning-subtle px-3 py-2">
          <div className="text-[12px] font-semibold text-ds-warning">Cannot be completed yet</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-ds-text-primary">
            {blockers.map((b) => (
              <li key={b.code}>{b.message}</li>
            ))}
          </ul>
          {signatureBlocked && canRaise && !open && (
            <p className="mt-1 text-[12px] text-ds-text-secondary">
              If this needs someone else to act, record a correction so the issue and the next responsible person are on record.
            </p>
          )}
        </div>
      )}

      {open && (
        <div data-open-correction className="mt-3 rounded-[8px] border border-ds-border bg-white px-3 py-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-ds-text-primary">
                Open correction · {CORRECTION_ISSUE_INFO[open.issue_type].label}
              </div>
              <p className="mt-0.5 text-[13px] text-ds-text-primary">{open.reason}</p>
              {open.finalisation_blocker && (
                <p className="mt-0.5 text-[12px] text-ds-text-secondary">Blocking completion: {open.finalisation_blocker}</p>
              )}
              <p className="mt-0.5 text-[12px] text-ds-text-secondary">
                Raised {dateOf(open.raised_at)}
                {open.raisedByName ? ` by ${open.raisedByName}` : ""} · Next responsible: {nextResponsible(open, supervisorName)}
                {open.returned_to_status ? " · Returned to Supervisor Review; it comes back here after it is signed again" : ""}
              </p>
            </div>
            {canRaise && (
              <button type="button" data-resolve-correction className={outlineBtn} onClick={() => setDialog("resolve")}>
                Mark correction resolved
              </button>
            )}
          </div>
        </div>
      )}

      {history.length > 0 && (
        <details className="mt-3 text-[12px]">
          <summary className="cursor-pointer text-ds-text-secondary">Earlier corrections ({history.length})</summary>
          <ul className="mt-1 space-y-1">
            {history.map((c) => (
              <li key={c.id} className="text-ds-text-primary">
                {CORRECTION_ISSUE_INFO[c.issue_type].label}: {c.reason} — resolved {dateOf(c.resolved_at)}
                {c.resolvedByName ? ` by ${c.resolvedByName}` : ""}: {c.resolution_note}
              </li>
            ))}
          </ul>
        </details>
      )}

      <ConfirmActionDialog
        open={dialog === "complete"}
        onOpenChange={(o) => setDialog(o ? "complete" : null)}
        dataAttr="mark-complete"
        title="Complete this appraisal?"
        description={
          <>
            The appraisal becomes the official final record. It can no longer be edited, and the signed document and final
            score are kept as they are now.
          </>
        }
        confirmLabel="Mark as Complete"
        busyLabel="Completing…"
        note={{ label: "Completion note", placeholder: "Recorded in the audit trail" }}
        onConfirm={async (note) => {
          const error = await postJson(`/api/appraisals/${appraisalId}/complete`, note ? { note } : {});
          if (error) {
            void load();
            return error;
          }
          window.location.reload();
        }}
      />

      <ConfirmActionDialog
        open={dialog === "raise"}
        onOpenChange={(o) => {
          setDialog(o ? "raise" : null);
          if (!o) {
            setIssueType("ADMINISTRATIVE");
            setBlockerText("");
            setReturnToSupervisor(false);
          }
        }}
        dataAttr="raise-correction"
        title="Record a correction"
        description="The appraisal stays in HR Review and cannot be completed until you mark the correction resolved. Signed documents, score records and earlier revisions are kept."
        confirmLabel={returnToSupervisor ? "Record and return to supervisor" : "Record correction"}
        busyLabel="Recording…"
        note={{ label: "What needs correcting", placeholder: "Recorded in the audit trail", minLength: CORRECTION_REASON_MIN }}
        onConfirm={async (reason) => {
          const error = await postJson(`/api/appraisals/${appraisalId}/corrections`, {
            issueType,
            reason,
            blocker: blockerText.trim() || undefined,
            returnToSupervisor: returnToSupervisor && issueInfo.mayReturn,
          });
          if (error) return error;
          window.location.reload();
        }}
      >
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[12px] font-semibold">Type of issue</legend>
          {CORRECTION_ISSUE_TYPES.map((t) => (
            <label key={t} className="flex cursor-pointer items-start gap-2 rounded-[8px] border border-ds-border px-3 py-2">
              <input
                type="radio"
                name="correction-issue-type"
                value={t}
                checked={issueType === t}
                onChange={() => {
                  setIssueType(t);
                  if (!CORRECTION_ISSUE_INFO[t].mayReturn) setReturnToSupervisor(false);
                }}
                className="mt-0.5"
              />
              <span>
                <span className="block text-[13px] font-medium">{CORRECTION_ISSUE_INFO[t].label}</span>
                <span className="block text-[12px] text-ds-text-secondary">{CORRECTION_ISSUE_INFO[t].description}</span>
                <span className="block text-[11px] text-ds-text-secondary">
                  Next responsible: {CORRECTION_NEXT_ROLE_LABELS[CORRECTION_ISSUE_INFO[t].nextRole]}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="mt-3 space-y-1.5">
          <label htmlFor="correction-blocker" className="block text-[12px] font-semibold">
            What it blocks <span className="font-normal text-ds-text-secondary">(optional)</span>
          </label>
          <input
            id="correction-blocker"
            value={blockerText}
            maxLength={1000}
            onChange={(e) => setBlockerText(e.target.value)}
            placeholder={blockers[0]?.message ?? "For example: HR recommendation missing"}
            className="h-9 w-full rounded-[8px] border border-ds-border px-3 text-[13px] focus:outline-none focus:ring-2 focus:ring-ds-accent/30"
          />
        </div>
        {issueInfo.mayReturn && (
          <div className="mt-3 rounded-[8px] border border-ds-border px-3 py-2">
            {returnEnabled ? (
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  data-return-to-supervisor
                  checked={returnToSupervisor}
                  onChange={(e) => setReturnToSupervisor(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-[12px]">
                  <span className="block font-medium text-[13px]">Return to the supervisor ({supervisorName ?? "current supervisor"})</span>
                  The appraisal goes back to Supervisor Review. The current final score record is superseded and the appraisal
                  must be signed again; the signed document stays on record. Completed Adobe Sign agreements are not cancelled.
                </span>
              </label>
            ) : (
              <p className="text-[12px] text-ds-text-secondary">
                Returning a signed appraisal to the supervisor is not switched on (it needs an HR policy decision). Record the
                correction and agree the next step with the supervisor outside the system.
              </p>
            )}
          </div>
        )}
      </ConfirmActionDialog>

      {open && (
        <ConfirmActionDialog
          open={dialog === "resolve"}
          onOpenChange={(o) => setDialog(o ? "resolve" : null)}
          dataAttr="resolve-correction"
          title="Mark the correction resolved?"
          description={
            open.returned_to_status
              ? "Only possible once the corrected appraisal has been signed again and is back in HR Review."
              : "The appraisal can then be completed, provided nothing else blocks it."
          }
          confirmLabel="Mark resolved"
          busyLabel="Saving…"
          note={{ label: "How it was resolved", placeholder: "Recorded in the audit trail", minLength: CORRECTION_REASON_MIN }}
          onConfirm={async (note) => {
            const error = await postJson(`/api/appraisals/${appraisalId}/corrections/${open.id}/resolve`, { note });
            if (error) return error;
            setDialog(null);
            await load();
          }}
        />
      )}
    </div>
  );
}
