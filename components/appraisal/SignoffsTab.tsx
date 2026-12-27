"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useRef, type TextareaHTMLAttributes } from "react";
import { Check, Clock, Info, FileText, Download, XCircle, AlertCircle, Shield, RefreshCw, ChevronRight } from "lucide-react";
import { cn } from "@/utils/cn";
import { formatScore } from "@/lib/summary-calc";
import { appraisalPdfFileName } from "@/lib/appraisal-cycle-label";
import { formatCycleLabel } from "@/lib/midyear-config";
import type { AppraisalData, AppraisalAgreement } from "./AppraisalTabs";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { NoticeDialog } from "@/components/ui/notice-dialog";
import { parseBlocker } from "./CompletionBar";

export interface SignoffsTabProps {
  appraisalId: string;
  appraisal: AppraisalData;
  signoffs: { role: string; stage: string; signed_at?: string; comment?: string }[];
  isEmployee: boolean;
  isAppraisalManager: boolean;
  isHOD?: boolean;
  isHR?: boolean;
  /** Same as Summary tab: used so signoff score matches Summary (management track = leadership component). */
  showLeadership?: boolean;
}

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
  } catch {
    return String(iso);
  }
}

function signerRoleLabel(role: "EMPLOYEE" | "MANAGER" | "HOD"): string {
  return role === "HOD" ? "HOD" : role === "MANAGER" ? "Supervisor" : "Employee";
}

function SignerFlow({ chain }: { chain: { role: "EMPLOYEE" | "MANAGER" | "HOD"; name: string; email: string | null }[] }) {
  return (
    <ol data-signer-flow aria-label="Signing order" className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-y-1.5">
      {chain.map((s, idx) => (
        <li key={`${s.role}-${idx}`} data-signer-step={idx + 1} className="flex items-center gap-1.5">
          <span
            className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border border-ds-border bg-ds-surface py-1 pl-1 pr-3 text-[12px]"
            title={s.email ?? undefined}
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-ds-text-primary">
              {idx + 1}
            </span>
            <span data-signer-role className="font-semibold text-ds-text-primary">{signerRoleLabel(s.role)}</span>
            {s.name && s.name !== "—" && <span className="truncate text-ds-text-secondary">{s.name}</span>}
          </span>
          {idx < chain.length - 1 && (
            <ChevronRight aria-hidden="true" className="hidden h-3.5 w-3.5 shrink-0 text-ds-text-secondary sm:block" />
          )}
        </li>
      ))}
    </ol>
  );
}

type SignoffScoreFigures = {
  workplan: number | null;
  competency: number | null;
  overall: number | null;
  ratingLabel: string;
  standing?: "OFFICIAL" | "SIGNOFF" | "PROVISIONAL" | "UNVERIFIED" | null;
};

const STANDING_LABEL: Record<string, string> = {
  OFFICIAL: "Official score (signed record)",
  SIGNOFF: "Score sent for signature",
  PROVISIONAL: "Provisional score",
  UNVERIFIED: "Recalculated: no stored sign-off score",
};

function ResultSummary({ scores }: { scores: SignoffScoreFigures }) {
  const metrics = [
    { id: "overall", label: "Overall Score", value: formatScore(scores.overall) },
    { id: "workplan", label: "Workplan Points", value: formatScore(scores.workplan) },
    { id: "competency", label: "Competencies", value: formatScore(scores.competency) },
    { id: "rating", label: scores.standing ? STANDING_LABEL[scores.standing] ?? "Rating" : "Rating", value: scores.ratingLabel },
  ];
  return (
    <dl
      data-result-summary
      className="grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-ds-border bg-ds-border sm:grid-cols-4"
    >
      {metrics.map((m) => (
        <div key={m.id} data-result-metric={m.id} className="flex min-w-0 flex-col-reverse justify-end bg-white px-4 py-3">
          <dt className="mt-0.5 text-[11px] text-ds-text-secondary">{m.label}</dt>
          <dd
            className={cn(
              "font-semibold text-ds-text-primary",
              m.id === "rating" ? "text-[14px] leading-snug" : "text-[20px] leading-tight tabular-nums"
            )}
          >
            {m.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function AutoGrowTextarea({
  value,
  onChange,
  minRows = 3,
  maxHeight = 240,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value" | "rows"> & {
  value: string;
  onChange: (v: string) => void;
  minRows?: number;
  maxHeight?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [value, maxHeight]);
  return (
    <textarea
      {...rest}
      ref={ref}
      rows={minRows}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{ maxHeight }}
    />
  );
}

interface SignerRowProps {
  order: number;
  role: string;
  name: string;
  email: string | null;
  signedAt?: string | null;
  isCurrent: boolean;
  totalSigners: number;
}

function SignerRow({ order, role, name, email, signedAt, isCurrent, totalSigners }: SignerRowProps) {
  const signed = !!signedAt;
  const waiting = !signed && !isCurrent;
  const borderColor = signed ? "border-l-ds-success" : isCurrent ? "border-l-ds-warning" : "border-l-transparent";
  const bgStyle = isCurrent && !signed ? "bg-ds-warning-subtle" : "";

  return (
    <div
      className={cn(
        "flex items-center gap-4 px-5 py-4 border-l-[3px]",
        borderColor,
        bgStyle,
        waiting && "opacity-60"
      )}
    >
      <div
        className={cn(
          "w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0",
          signed && "bg-ds-success-subtle border border-ds-success-border",
          isCurrent && "bg-ds-warning-subtle border border-ds-warning-border",
          waiting && "bg-ds-surface border border-ds-border"
        )}
      >
        {signed ? (
          <Check className="w-4 h-4 text-ds-success" />
        ) : isCurrent ? (
          <Clock className="w-4 h-4 text-ds-warning animate-pulse" />
        ) : (
          <span className="text-[12px] font-semibold text-ds-text-secondary">{order}</span>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-semibold text-ds-text-primary truncate">{name}</p>
        <p className="text-[10px] text-ds-text-secondary">{role} · {email ?? "—"}</p>
      </div>
      {signed && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-ds-badge bg-ds-success-subtle border border-ds-success-border text-[10px] font-semibold text-ds-success">
          <span className="w-1.5 h-1.5 rounded-full bg-ds-mint" />
          Signed
        </span>
      )}
      {isCurrent && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-ds-badge bg-ds-warning-subtle border border-ds-warning-border text-[10px] font-semibold text-ds-warning">
          <span className="w-1.5 h-1.5 rounded-full bg-ds-amber animate-pulse" />
          Awaiting signature
        </span>
      )}
      {waiting && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-ds-badge bg-ds-surface border border-ds-border text-[10px] font-semibold text-ds-text-secondary">
          Waiting
        </span>
      )}
      <p className="text-[10px] text-ds-text-secondary flex-shrink-0 text-right min-w-[110px]">
        {signed ? formatDate(signedAt) : isCurrent ? `Signer ${order} of ${totalSigners}` : ""}
      </p>
    </div>
  );
}

/** Mirrors the sections rendered by lib/pdf/appraisal-template.html; Leadership is only rendered for management track. */
export function signedDocumentItems(showLeadership: boolean): string[] {
  return [
    "Employee details & cover page",
    "Workplan objectives & actuals",
    "Core competency ratings",
    "Technical competencies",
    "Productivity assessment",
    ...(showLeadership ? ["Leadership assessment"] : []),
    "Summary score & HR recommendation",
    "Signature block",
  ];
}

export function SignoffsTab({
  appraisalId,
  appraisal,
  signoffs,
  isEmployee,
  isAppraisalManager,
  isHOD = false,
  isHR = false,
  showLeadership = false,
}: SignoffsTabProps) {
  const status = (appraisal.status ?? "DRAFT") as string;
  const [statusData, setStatusData] = useState<{
    agreement: AppraisalAgreement | null;
    signers: { employee: { full_name: string; email: string | null }; manager: { full_name: string; email: string | null }; hrOfficer: { full_name: string; email: string | null } };
    signerChain?: { role: "EMPLOYEE" | "MANAGER" | "HOD"; name: string; email: string | null; signedAt: string | null }[];
    scores: SignoffScoreFigures;
  } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [managerComments, setManagerComments] = useState(appraisal.managerComments ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [isSyncingAdobe, setIsSyncingAdobe] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const refetchStatus = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const r = await fetch(
        `/api/appraisals/${appraisalId}/signoff/status`,
        { cache: "no-store" }
      );
      const data = r.ok ? await r.json().catch(() => null) : null;
      if (data) setStatusData(data);
      setStatusFailed(!data);
    } catch {
      setStatusFailed(true);
    } finally {
      setIsRefreshing(false);
    }
  }, [appraisalId]);

  useEffect(() => {
    void refetchStatus();
  }, [refetchStatus]);

  const pollAdobeStatus = useCallback(async () => {
    setSyncError(null);
    setIsSyncingAdobe(true);
    try {
      const res = await fetch(`/api/appraisals/${appraisalId}/check-adobe-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(typeof data.error === "string" ? data.error : "Sync failed");
        return;
      }
      await refetchStatus();
    } catch (err) {
      console.error("[SignoffsTab] Poll error:", err);
      setSyncError("Sync failed");
    } finally {
      setIsSyncingAdobe(false);
    }
  }, [appraisalId, refetchStatus]);

  useEffect(() => {
    const agreementStatus = statusData?.agreement?.status;
    if (agreementStatus !== "OUT_FOR_SIGNATURE") return;
    void pollAdobeStatus();
    const id = setInterval(() => {
      void pollAdobeStatus();
    }, 15000);
    return () => clearInterval(id);
  }, [statusData?.agreement?.status, pollAdobeStatus]);

  const agreement = (statusData?.agreement ?? appraisal.agreement) as AppraisalAgreement | undefined | null;
  const employee = statusData?.signers?.employee ?? { full_name: appraisal.employeeName, email: appraisal.employeeEmail ?? null };
  const scores: SignoffScoreFigures = statusData?.scores ?? { workplan: null, competency: null, overall: null, ratingLabel: "—", standing: null };
  // Signer progress comes only from the status route (the agreement's stored chain and recorded signature times).
  const signerChain = statusData?.signerChain ?? [];
  const signersLoaded = !!statusData?.signerChain;

  const uiState = (() => {
    if (status === "MANAGER_REVIEW") return "READY_TO_SUBMIT";
    if (status === "PENDING_SIGNOFF") {
      if (agreement?.status === "SIGNED") return "COMPLETE";
      if (agreement?.status === "DECLINED") return "DECLINED";
      if (agreement?.status === "CANCELLED" || agreement?.status === "EXPIRED") return "CANCELLED";
      if (!agreement) return "NO_AGREEMENT";
      return "IN_PROGRESS";
    }
    if (status === "COMPLETE") return agreement?.status === "SIGNED" ? "COMPLETE" : "COMPLETE_READ_ONLY";
    if (agreement?.status === "SIGNED") return "COMPLETE";
    return "READY_TO_SUBMIT";
  })();

  const canSubmit = (isAppraisalManager || isHR) && status === "MANAGER_REVIEW";
  const signaturesCollected = signerChain.filter((s) => !!s.signedAt).length;
  const totalSigners = signerChain.length;
  const currentSignerIndex = signerChain.findIndex((s) => !s.signedAt);
  const currentSigner = currentSignerIndex >= 0 ? signerChain[currentSignerIndex] : null;
  const currentRoleByUser = isEmployee ? "EMPLOYEE" : isAppraisalManager ? "MANAGER" : isHOD ? "HOD" : isHR ? "HR" : null;
  const isCurrentSignersTurn =
    uiState === "IN_PROGRESS" &&
    agreement &&
    !!currentSigner &&
    ((currentRoleByUser === "HOD" && currentSigner.role === "HOD") || currentRoleByUser === currentSigner.role);
  const canCancel = uiState === "IN_PROGRESS" && (isAppraisalManager || isHR);

  // Same completion check the submit route runs; shown before sending so nothing fails after the PDF is generated.
  const showReadiness = uiState === "READY_TO_SUBMIT" && canSubmit;
  const [readiness, setReadiness] = useState<{ canSubmit: boolean; blockers: string[] } | null>(null);
  const [readinessError, setReadinessError] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  useEffect(() => {
    if (!showReadiness) return;
    let cancelled = false;
    fetch(`/api/appraisals/${appraisalId}/completion`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data: { canSubmit?: boolean; blockers?: string[] }) => {
        if (cancelled) return;
        setReadiness({ canSubmit: data.canSubmit === true, blockers: Array.isArray(data.blockers) ? data.blockers : [] });
        setReadinessError(false);
      })
      .catch(() => {
        if (!cancelled) setReadinessError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [showReadiness, appraisalId]);

  const handleSubmitForSignoff = async (): Promise<string | null> => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/appraisals/${appraisalId}/signoff/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ managerComments: managerComments || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        window.location.reload();
        return null;
      }
      return data.error ?? "The appraisal could not be sent for signature. Nothing was sent.";
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (type: "draft" | "signed") => {
    const res = await fetch(`/api/appraisals/${appraisalId}/signoff/download?type=${type}`);
    const data = await res.json();
    if (data?.url) window.open(data.url, "_blank");
    else setNotice(type === "draft" ? "Draft PDF not available" : "Signed PDF not available");
  };

  const handleResendEmail = async () => {
    setResending(true);
    try {
      const res = await fetch(`/api/appraisals/${appraisalId}/signoff/resend`, { method: "POST" });
      const data = await res.json();
      if (res.ok) setNotice("Reminder sent. Check your email.");
      else setNotice(data.error ?? "Failed to send reminder");
    } finally {
      setResending(false);
    }
  };

  const handleCancelSignoff = async () => {
    setCancelling(true);
    try {
      const res = await fetch(`/api/appraisals/${appraisalId}/signoff/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason || "Cancelled by reviewer" }),
      });
      const data = await res.json();
      if (res.ok) {
        setShowCancelModal(false);
        window.location.reload();
      } else setNotice(data.error ?? "Failed to cancel");
    } finally {
      setCancelling(false);
    }
  };

  const canSyncWithAdobe = isHR || isEmployee || isAppraisalManager;

  const previewButton = uiState === "READY_TO_SUBMIT" && (isAppraisalManager || isHR) ? (
    <a
      href={`/api/appraisals/${appraisalId}/signoff/preview`}
      target="_blank"
      rel="noreferrer"
      data-signoff-preview
      className="inline-flex h-9 shrink-0 items-center justify-center rounded-[8px] border border-ds-border px-4 text-[12px] font-semibold text-ds-text-primary hover:bg-ds-surface max-sm:w-full"
    >
      Preview PDF
    </a>
  ) : null;

  const generatePdfButton = uiState === "READY_TO_SUBMIT" && (isAppraisalManager || isHR) ? (
    <button
      type="button"
      data-signoff-cta
      onClick={() => setConfirmSend(true)}
      disabled={submitting || !canSubmit || readiness?.canSubmit !== true}
      aria-describedby="signoff-readiness"
      className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-ds-text-primary px-4 text-[12px] font-semibold text-white transition-colors duration-150 hover:bg-ds-accent-hover disabled:opacity-50 max-sm:w-full"
    >
      {submitting ? (
        <>
          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          Generating PDF & sending…
        </>
      ) : (
        <>
          <Shield className="w-4 h-4" aria-hidden="true" />
          Generate PDF & send via Adobe Sign
        </>
      )}
    </button>
  ) : null;

  const documentItems = signedDocumentItems(showLeadership);

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-5">
      <NoticeDialog message={notice} onClose={() => setNotice(null)} />
      {/* State A — Ready to submit */}
      {uiState === "READY_TO_SUBMIT" && (
        <>
          <section data-signoff-result aria-labelledby="signoff-result-heading" className="space-y-2">
            <h3 id="signoff-result-heading" className="text-[13px] font-semibold text-ds-text-primary">
              Final result
            </h3>
            <ResultSummary scores={scores} />
          </section>

          {showReadiness && (
            <div
              id="signoff-readiness"
              data-signoff-readiness={readiness ? (readiness.canSubmit ? "ready" : "blocked") : readinessError ? "error" : "loading"}
              role="status"
              className={cn(
                "rounded-[8px] border px-4 py-3 text-[12px]",
                readiness?.canSubmit ? "border-ds-success-border bg-ds-success-subtle" : "border-ds-warning-border bg-ds-warning-subtle"
              )}
            >
              {readinessError ? (
                <p className="text-ds-warning">Could not check whether the appraisal is complete. Refresh the page to try again.</p>
              ) : !readiness ? (
                <p className="text-ds-text-secondary">Checking that every required result, rating and comment is complete…</p>
              ) : readiness.canSubmit ? (
                <p className="font-medium text-ds-success">
                  Ready to send: every required result, rating and comment is complete.
                </p>
              ) : (
                <>
                  <p className="font-semibold text-ds-warning">
                    {readiness.blockers.length} {readiness.blockers.length === 1 ? "item" : "items"} to finish before sending
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {readiness.blockers.map(parseBlocker).map((b) => (
                      <li key={b.key} className="flex flex-wrap items-center gap-x-2 text-ds-text-primary">
                        <span>{b.message}</span>
                        <button
                          type="button"
                          className="font-semibold text-ds-accent underline-offset-2 hover:underline"
                          onClick={() => window.dispatchEvent(new CustomEvent("appraisal-navigate-to-tab", { detail: { tabKey: b.tabKey } }))}
                        >
                          Go to {b.tabLabel}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          <ConfirmActionDialog
            open={confirmSend}
            onOpenChange={setConfirmSend}
            dataAttr="send-for-signature"
            title="Send for e-signature?"
            description={
              <>
                The appraisal PDF is generated from the results shown here and sent through Adobe Sign. Signatures are
                collected in order; after the last signature the appraisal goes to HR for review and completion.
              </>
            }
            confirmLabel="Generate PDF and send"
            busyLabel="Generating PDF and sending…"
            onConfirm={handleSubmitForSignoff}
          >
            <dl data-send-preview className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-ds-text-secondary">Employee</dt>
              <dd className="font-medium">{employee.full_name}</dd>
              <dt className="text-ds-text-secondary">Cycle</dt>
              <dd>{(appraisal.cycleName && formatCycleLabel(appraisal.cycleName)) || appraisal.cycleName || "—"}</dd>
              <dt className="text-ds-text-secondary">Final result</dt>
              <dd>
                {formatScore(scores.overall)} · {scores.ratingLabel}
              </dd>
              <dt className="text-ds-text-secondary">Signers, in order</dt>
              <dd>{!signersLoaded ? "Confirmed when the request is sent" : signerChain.map((s) => `${signerRoleLabel(s.role)}${s.name && s.name !== "—" ? ` (${s.name})` : ""}`).join(" → ")}</dd>
              <dt className="text-ds-text-secondary">Supervisor comments</dt>
              <dd>{managerComments.trim() ? "Included" : "None"}</dd>
            </dl>
            <p className="mt-3 text-[12px] text-ds-text-secondary">
              While signatures are collected nobody can edit the appraisal. To change anything you would cancel the request
              and send a new one; the score sent now is kept on record either way.
            </p>
          </ConfirmActionDialog>

          <section
            data-signoff-section
            aria-labelledby="signoff-section-heading"
            className="overflow-hidden rounded-[8px] border border-ds-border bg-white"
          >
            <div
              data-signoff-header
              className="flex flex-col gap-3 border-b border-ds-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <h3 id="signoff-section-heading" className="text-[13px] font-semibold text-ds-text-primary">
                  Sign-off via Adobe Sign
                </h3>
                <p className="mt-0.5 text-[12px] text-ds-text-secondary">Signatures are collected in sequence.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {previewButton}
                {generatePdfButton}
              </div>
            </div>
            <div className="space-y-3 px-4 py-3">
              {signersLoaded ? (
                <SignerFlow chain={signerChain} />
              ) : (
                <p data-signers-unavailable className="text-[12px] text-ds-text-secondary">
                  {statusFailed ? "The signer list could not be loaded. Reload the page to try again." : "Loading signers…"}
                </p>
              )}
              <div data-document-contents className="rounded-[8px] bg-ds-surface px-3 py-2.5">
                <h4 className="text-[12px] font-semibold text-ds-text-primary">Included in the signed appraisal</h4>
                <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                  {documentItems.map((item) => (
                    <li key={item} data-document-item className="flex items-center gap-1.5 text-[12px] text-ds-text-secondary">
                      <Check aria-hidden="true" className="h-3 w-3 shrink-0 text-ds-success" strokeWidth={2.5} />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section data-manager-comments aria-labelledby="signoff-comments-heading" className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h3 id="signoff-comments-heading" className="text-[13px] font-semibold text-ds-text-primary">
                Supervisor comments
              </h3>
              <p className="text-[12px] text-ds-text-secondary">Optional · Saved with the appraisal</p>
            </div>
            <AutoGrowTextarea
              value={managerComments}
              onChange={setManagerComments}
              minRows={3}
              aria-labelledby="signoff-comments-heading"
              placeholder="Add overall comments for this appraisal…"
              className="w-full resize-none overflow-y-auto rounded-[8px] border border-ds-border bg-white px-3 py-2 text-[12px] leading-relaxed text-ds-text-primary outline-none transition-colors duration-150 focus:border-ds-accent focus:ring-2 focus:ring-[var(--ds-accent)]/10"
            />
          </section>
        </>
      )}

      {uiState === "NO_AGREEMENT" && (
        <p data-signoff-no-agreement className="m-0 rounded-ds-panel border border-ds-border bg-ds-background px-4 py-3 text-[13px] text-ds-text-secondary">
          No sign-off agreement has been created for this appraisal.
        </p>
      )}

      {uiState === "COMPLETE_READ_ONLY" && (
        <div className="flex flex-col gap-4">
          <p data-signoff-complete-readonly className="m-0 rounded-ds-panel border border-ds-border bg-ds-background px-4 py-3 text-[13px] text-ds-text-secondary">
            This appraisal is complete. Sign-off actions are no longer available.
          </p>
          <section data-manager-comments aria-labelledby="signoff-comments-heading" className="space-y-2">
            <h3 id="signoff-comments-heading" className="text-[13px] font-semibold text-ds-text-primary">
              Supervisor comments
            </h3>
            <p className="m-0 whitespace-pre-wrap text-[13px] text-ds-text-primary">
              {managerComments.trim() ? managerComments : "No supervisor comments were recorded."}
            </p>
          </section>
        </div>
      )}

      {/* State B/C — In progress */}
      {uiState === "IN_PROGRESS" && agreement && (
        <div className="space-y-3">
          <div className="bg-white border border-ds-border rounded-ds-panel overflow-hidden" style={{ boxShadow: "none" }}>
            <div
              data-signoff-header
              className="flex flex-col gap-2 border-b border-ds-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <h3 className="text-[13px] font-semibold text-ds-text-primary">Sign-off via Adobe Sign</h3>
                <p className="mt-0.5 text-[12px] text-ds-text-secondary">
                  {signersLoaded ? `Sign-off in progress · ${signaturesCollected} of ${totalSigners} signed` : "Loading signers…"}
                </p>
                <p className="mt-0.5 text-[11px] text-ds-text-secondary">
                  Sent {formatDate(agreement.created_at)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span
                  data-signoff-status
                  className="inline-flex items-center gap-1.5 rounded-ds-badge border border-ds-warning-border bg-ds-warning-subtle px-2.5 py-1 text-[11px] font-semibold text-ds-warning"
                >
                  <Clock aria-hidden="true" className="h-3 w-3" />
                  Awaiting signatures
                </span>
                <button
                  type="button"
                  onClick={() => void refetchStatus()}
                  disabled={isRefreshing}
                  className="flex items-center gap-1.5 text-xs text-ds-text-secondary hover:text-ds-text-primary transition-colors disabled:opacity-50"
                >
                  <RefreshCw size={12} className={isRefreshing ? "animate-spin" : ""} />
                  {isRefreshing ? "Refreshing..." : "Refresh"}
                </button>
                <div className="flex items-center gap-1.5">
                  {signerChain.map((s, i) => (
                    <div
                      key={i}
                      className={cn(
                        "w-2.5 h-2.5 rounded-full transition-colors",
                        s.signedAt ? "bg-ds-success" : i === signaturesCollected ? "bg-ds-warning animate-pulse" : "bg-ds-border"
                      )}
                    />
                  ))}
                </div>
              </div>
            </div>
            {signerChain.map((s, idx) => (
              <div key={`${s.role}-${idx}`}>
                {idx > 0 && <div className="h-px bg-ds-border" />}
                <SignerRow
                  order={idx + 1}
                  role={s.role === "HOD" ? "HOD" : s.role === "MANAGER" ? "Supervisor" : "Employee"}
                  name={s.name}
                  email={s.email}
                  signedAt={s.signedAt}
                  isCurrent={idx === currentSignerIndex}
                  totalSigners={totalSigners}
                />
              </div>
            ))}
            {agreement.status === "OUT_FOR_SIGNATURE" && (
              <p className="text-xs text-ds-text-secondary flex items-center gap-1.5 mt-2 px-5 pb-4">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-ds-accent animate-pulse" />
                Checking for updates every 15 seconds
              </p>
            )}
          </div>

          {isCurrentSignersTurn && (
            <div className="flex items-start gap-3 px-4 py-3.5 bg-ds-warning-subtle border border-ds-warning-border rounded-ds-panel">
              <Info className="w-4 h-4 text-ds-warning flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-[12px] font-semibold text-ds-warning">It&apos;s your turn to sign</p>
                <p className="text-[11px] text-ds-warning mt-0.5">
                  Check your email for a message from Adobe Sign.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResendEmail}
                disabled={resending}
                className="flex-shrink-0 text-[11px] font-semibold text-ds-warning border border-ds-warning-border bg-white px-3 py-1.5 rounded-[7px] hover:bg-ds-warning-subtle transition-colors disabled:opacity-50"
              >
                {resending ? "Sending…" : "Resend email"}
              </button>
            </div>
          )}

          <div className="flex items-center gap-3 px-4 py-3.5 bg-white border border-ds-border rounded-ds-panel">
            <div className="w-9 h-9 rounded-[9px] bg-ds-error-subtle border border-ds-error-border flex items-center justify-center flex-shrink-0">
              <FileText className="w-5 h-5 text-ds-error" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-semibold text-ds-text-primary truncate">
                {appraisalPdfFileName(
                  (appraisal.cycleName && appraisal.cycleName !== "—" && formatCycleLabel(appraisal.cycleName)) || "current",
                  employee.full_name
                )}
              </p>
              <p className="text-[10px] text-ds-text-secondary mt-0.5">
                Generated {formatDate(agreement.created_at)} · {signaturesCollected} of {totalSigners} signatures collected
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleDownload("draft")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-ds-border text-[11px] font-semibold text-ds-text-secondary hover:border-ds-text-primary hover:text-ds-text-primary transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download draft
            </button>
          </div>

          {(canSyncWithAdobe || canCancel) && (
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex flex-wrap items-center justify-end gap-4">
                {canSyncWithAdobe && (
                  <button
                    type="button"
                    onClick={() => void pollAdobeStatus()}
                    disabled={isSyncingAdobe}
                    className="flex items-center gap-1.5 text-[11px] text-ds-text-secondary hover:text-ds-text-primary transition-colors disabled:opacity-50"
                  >
                    <RefreshCw size={12} className={isSyncingAdobe ? "animate-spin" : ""} />
                    {isSyncingAdobe ? "Syncing..." : "Sync with Adobe Sign"}
                  </button>
                )}
                {canCancel && (
                  <button type="button" onClick={() => setShowCancelModal(true)} className="text-[11px] text-ds-error hover:underline">
                    Cancel sign-off
                  </button>
                )}
              </div>
              {syncError && <p className="text-[10px] text-ds-error max-w-md text-right">{syncError}</p>}
            </div>
          )}
        </div>
      )}

      {/* State D — Complete */}
      {uiState === "COMPLETE" && agreement && (
        <div className="space-y-3">
          <div className="flex items-center gap-4 px-5 py-4 bg-ds-success-subtle border border-ds-success-border rounded-ds-panel">
            <div className="w-11 h-11 rounded-full bg-white border-[1.5px] border-ds-success-border flex items-center justify-center flex-shrink-0">
              <Check className="w-5 h-5 text-ds-success" strokeWidth={2.5} />
            </div>
            <div>
              <p className="font-sans text-[14px] font-semibold text-ds-success">Sign-off complete</p>
              <p className="text-[11px] text-ds-accent mt-0.5">
                All signatures collected · {formatDate(agreement.hr_signed_at)} · Next: HR review and completion
              </p>
            </div>
          </div>

          <div className="bg-white border border-ds-border rounded-ds-panel overflow-hidden" style={{ boxShadow: "none" }}>
            <div className="px-5 py-3.5 bg-ds-surface border-b border-ds-border flex items-center justify-between">
              <p className="text-[13px] font-semibold text-ds-text-primary">Signatures collected</p>
              <div className="flex gap-1.5">
                {Array.from({ length: totalSigners }).map((_, i) => (
                  <div key={i} className="w-2.5 h-2.5 rounded-full bg-ds-success" />
                ))}
              </div>
            </div>
            {signerChain.map((s, idx) => (
              <div key={`${s.role}-complete-${idx}`}>
                {idx > 0 && <div className="h-px bg-ds-border" />}
                <SignerRow
                  order={idx + 1}
                  role={s.role === "HOD" ? "HOD" : s.role === "MANAGER" ? "Supervisor" : "Employee"}
                  name={s.name}
                  email={s.email}
                  signedAt={s.signedAt}
                  isCurrent={false}
                  totalSigners={totalSigners}
                />
              </div>
            ))}
          </div>

          <div className="bg-white border border-ds-border rounded-ds-panel overflow-hidden" style={{ boxShadow: "none" }}>
            <div className="flex items-center justify-between gap-4 px-5 py-4 bg-ds-surface border-b border-ds-border-strong">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-ds-panel bg-ds-error-subtle border border-ds-error-border flex items-center justify-center flex-shrink-0">
                  <FileText className="w-5 h-5 text-ds-error" />
                </div>
                <div>
                  <p className="text-[13px] font-semibold text-ds-text-primary">Signed appraisal document</p>
                  <p className="text-[10px] text-ds-accent mt-0.5">
                    All signatures collected · Legally binding · {formatDate(agreement.hr_signed_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDownload("signed")}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] bg-ds-text-primary text-white text-[12px] font-semibold hover:bg-ds-accent-hover transition-colors flex-shrink-0"
              >
                <Download className="w-4 h-4" />
                Download signed PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* State E — Declined */}
      {uiState === "DECLINED" && agreement && (
        <div className="space-y-3">
          <div className="flex items-start gap-4 px-5 py-4 bg-ds-error-subtle border border-ds-error-border rounded-ds-panel">
            <div className="w-10 h-10 rounded-full bg-white border-[1.5px] border-ds-error-border flex items-center justify-center flex-shrink-0">
              <XCircle className="w-5 h-5 text-ds-error" />
            </div>
            <div className="flex-1">
              <p className="text-[13px] font-semibold text-ds-error">Sign-off declined</p>
              <p className="text-[12px] text-ds-error mt-1.5">
                <strong>{agreement.declined_by_email}</strong> declined to sign on {formatDate(agreement.declined_at)}
              </p>
              {agreement.decline_reason && (
                <div className="mt-3 px-3 py-2.5 bg-white border border-ds-error-border rounded-[8px]">
                  <p className="text-[9px] font-semibold text-ds-error uppercase tracking-[.07em] mb-1.5">Reason given</p>
                  <p className="text-[12px] text-ds-text-primary leading-relaxed">&quot;{agreement.decline_reason}&quot;</p>
                </div>
              )}
            </div>
          </div>
          <div className="px-5 py-4 bg-ds-surface border border-ds-border rounded-ds-panel text-center">
            <p className="text-[12px] text-ds-text-secondary">
              The appraisal has been returned to <strong className="text-ds-text-primary">Supervisor Review</strong>.
            </p>
            <p className="text-[11px] text-ds-text-secondary mt-1">
              Review the feedback above, make any necessary changes, and resubmit for sign-off.
            </p>
          </div>
        </div>
      )}

      {/* State F — Cancelled or Expired */}
      {uiState === "CANCELLED" && (
        <div className="px-5 py-10 bg-ds-surface border border-ds-border rounded-ds-panel text-center">
          <div className="w-12 h-12 rounded-ds-panel bg-white border border-ds-border flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-6 h-6 text-ds-text-secondary" />
          </div>
          <p className="text-[13px] font-semibold text-ds-text-primary mb-1.5">
            Sign-off {agreement?.status === "EXPIRED" ? "expired" : "cancelled"}
          </p>
          <p className="text-[12px] text-ds-text-secondary leading-relaxed">
            {agreement?.status === "EXPIRED"
              ? "The 30-day signing window expired. The appraisal has been returned to Supervisor Review."
              : `Cancelled on ${formatDate(agreement?.updated_at)}. The appraisal has been returned to Supervisor Review.`}
          </p>
        </div>
      )}

      {/* Cancel modal */}
      {showCancelModal && (
        <div className="mt-4 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.38)", borderRadius: 8, padding: 24, minHeight: 280 }}>
          <div className="bg-white rounded-ds-panel border border-ds-border w-full max-w-[440px] overflow-hidden">
            <div className="px-5 py-4 bg-ds-surface border-b border-ds-border">
              <p className="text-[13px] font-semibold text-ds-text-primary">Cancel sign-off?</p>
              <p className="text-[11px] text-ds-text-secondary mt-0.5">This will recall the Adobe Sign agreement</p>
            </div>
            <div className="px-5 py-4">
              <p className="text-[12px] text-ds-text-secondary mb-3 leading-relaxed">
                The agreement will be recalled and the appraisal returned to Supervisor Review. All signers will be notified by email.
              </p>
              <label className="text-[10px] font-semibold uppercase tracking-[.07em] text-ds-text-secondary block mb-1.5">Reason (optional)</label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={3}
                placeholder="e.g. Workplan targets need revision before sign-off..."
                className="w-full border border-ds-border rounded-[8px] px-3 py-2.5 text-[12px] resize-none outline-none focus:border-ds-accent focus:ring-2 focus:ring-[var(--ds-accent)]/10"
              />
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-ds-border">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 rounded-[8px] border border-ds-border text-[12px] font-semibold text-ds-text-secondary hover:border-ds-text-primary transition-colors"
              >
                Keep sign-off
              </button>
              <button
                type="button"
                onClick={handleCancelSignoff}
                disabled={cancelling}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-ds-error-subtle text-ds-error border border-ds-error-border text-[12px] font-semibold hover:bg-ds-error-subtle disabled:opacity-50 transition-colors"
              >
                {cancelling ? "Cancelling…" : "Cancel sign-off"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
