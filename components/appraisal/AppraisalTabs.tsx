"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { WorkplanSection } from "./WorkplanSection";
import { allowAppraisalTestBypassClient } from "@/lib/appraisal-test-bypass";
import { EvidenceBuilder } from "./EvidenceBuilder";
import { CoreCompetenciesSection } from "./CoreCompetenciesSection";
import { TechnicalCompetenciesSection } from "./TechnicalCompetenciesSection";
import { ProductivitySection } from "./ProductivitySection";
import { LeadershipSection } from "./LeadershipSection";
import { SummaryTab } from "./SummaryTab";
import { SignoffsTab } from "./SignoffsTab";
import { HRActionsTab } from "./HRActionsTab";
import { AuditTrailTab } from "./AuditTrailTab";
import { CheckInTab } from "./checkins/CheckInTab";
import { ScoreSnapshotsPanel } from "./ScoreSnapshotsPanel";
import { isFormalReviewMode } from "@/lib/midyear-config";
import { DelegationTab } from "./DelegationTab";
import { isManagerDelegationEnabled } from "@/lib/manager-delegation";
import type { AppraisalAction, AppraisalPermissions } from "@/lib/appraisal-access";
import { SubmitForApprovalAction } from "./SubmitForApprovalAction";
import { HrReviewPanel } from "./HrReviewPanel";
import type { WorkplanReturnNotice } from "@/lib/workplan-return-notice";
import { formatCheckInDate } from "@/lib/midyear-config";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { useDraftSubmitReadiness } from "@/hooks/useDraftSubmitReadiness";
import { canEditField, type WorkflowRole } from "@/lib/appraisal-workflow";
import type { SummaryResult } from "@/lib/summary-calc";
import type { AppraisalStatus } from "@/types/appraisal";
import { statusToneClasses } from "@/lib/appraisal-status-display";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { NoticeDialog } from "@/components/ui/notice-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface AppraisalAgreement {
  id: string;
  status: string;
  employee_signed_at?: string | null;
  manager_signed_at?: string | null;
  hr_signed_at?: string | null;
  declined_by_email?: string | null;
  decline_reason?: string | null;
  declined_at?: string | null;
  created_at?: string;
  updated_at?: string;
  draft_pdf_path?: string | null;
  signed_pdf_path?: string | null;
}

export interface AppraisalData {
  id: string;
  employee_id: string;
  manager_employee_id: string | null;
  cycle_id: string;
  status: string;
  is_management: boolean;
  employeeName: string;
  employeeEmail?: string | null;
  managerName?: string;
  managerEmail?: string | null;
  hrOfficerName?: string;
  hrOfficerEmail?: string | null;
  cycleName: string;
  cycleStartDate?: string;
  cycleEndDate?: string;
  managerComments?: string | null;
  approvals?: { role: string; approved_at?: string | null }[];
  signoffs?: { role: string; stage: string; signed_at?: string; comment?: string }[];
  agreement?: AppraisalAgreement | null;
}

interface AppraisalTabsProps {
  appraisal: AppraisalData;
  cyclePhase: string;
  currentUserId: string | null;
  currentUserEmployeeId: string | null;
  isManager: boolean;
  isDelegated?: boolean;
  isPrimaryManager?: boolean;
  delegatedByName?: string | null;
  isHR: boolean;
  isHOD?: boolean;
  showLeadership?: boolean;
  approvals?: { role: string; approved_at?: string | null }[];
  signoffs?: { role: string; stage: string; signed_at?: string; comment?: string }[];
  hrRecommendationsSaved?: boolean;
  /** The cycle has Mid-Year Review enabled; only changes the Check-ins tab label. */
  midyearEnabled?: boolean;
  /** Read-only oversight by a manager higher in the reporting line: content only, no actions. */
  readOnly?: boolean;
  /** What the signed-in user may do now, from the same rules the API enforces (lib/appraisal-access.ts). */
  permissions?: AppraisalPermissions;
  /** Why a Draft plan is back in Draft (lib/workplan-return-notice.ts). */
  returnNotice?: WorkplanReturnNotice | null;
  /** WORKPLAN_SUBMIT_APPROVAL_ENABLED: the submitter may record their agreement when submitting the plan. */
  submitApprovalEnabled?: boolean;
  /** Graph evidence collection. Off unless EVIDENCE_COLLECTION_ENABLED is true. */
  evidenceCollectionEnabled?: boolean;
  /** Why the Final Review cannot start yet (lib/midyear-lifecycle.ts midyearSelfAssessmentBlocker), or null. */
  startFinalReviewBlocker?: string | null;
}

type TabValue = "workplan" | "checkins" | "core" | "technical" | "productivity" | "leadership" | "summary" | "signoffs" | "hractions" | "delegation" | "audit";

const START_FINAL_REVIEW_HELP = "Begin your year-end self-assessment and final appraisal review.";

const SendIcon = () => (
  <svg style={{ width: 15, height: 15 }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <line x1="22" y1="2" x2="11" y2="13" />
    <polygon points="22 2 15 22 11 13 2 9 22 2" />
  </svg>
);

interface Tab {
  id: TabValue;
  label: string;
}

function ApprovalSignoffPanel({
  variant,
  appraisalId,
  statusLabel,
  subLabel,
  badges,
  actionButtonLabel,
  showActionButton,
  onAction,
  requestChangesLabel,
  onRequestChanges,
  bypassMode,
  primaryActionLabel,
  primaryActionEnabled,
  onPrimaryAction,
  secondaryActionLabel,
  secondaryActionEnabled,
  onSecondaryAction,
}: {
  variant: "approval" | "signoff";
  appraisalId: string;
  statusLabel: string;
  subLabel: string;
  badges: { label: string; done: boolean }[];
  actionButtonLabel: string;
  showActionButton: boolean;
  onAction: () => void | Promise<void>;
  requestChangesLabel?: string;
  onRequestChanges?: () => void | Promise<void>;
  bypassMode?: boolean;
  primaryActionLabel?: string;
  primaryActionEnabled?: boolean;
  onPrimaryAction?: () => void | Promise<void>;
  secondaryActionLabel?: string;
  secondaryActionEnabled?: boolean;
  onSecondaryAction?: () => void | Promise<void>;
}) {
  // Same primary CTA treatment as SubmitForApprovalAction.
  const primaryBtnClass = (enabled: boolean) =>
    `inline-flex h-9 shrink-0 items-center rounded-ds-button border px-4 text-[13px] font-medium transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-focus focus-visible:ring-offset-2 ${
      enabled
        ? "cursor-pointer border-ds-accent bg-ds-accent text-ds-on-primary hover:border-ds-accent-hover hover:bg-ds-accent-hover"
        : "cursor-not-allowed border-ds-border bg-ds-surface text-ds-text-secondary"
    }`;

  const renderActionButtons = () => {
    if (bypassMode && primaryActionLabel != null && secondaryActionLabel != null && onPrimaryAction && onSecondaryAction) {
      return (
        <>
          <button
            type="button"
            onClick={() => onPrimaryAction()}
            disabled={!primaryActionEnabled}
            className={primaryBtnClass(!!primaryActionEnabled)}
          >
            {primaryActionLabel}
          </button>
          <button
            type="button"
            onClick={() => onSecondaryAction()}
            disabled={!secondaryActionEnabled}
            className={primaryBtnClass(!!secondaryActionEnabled)}
          >
            {secondaryActionLabel}
          </button>
        </>
      );
    }
    if (showActionButton) {
      return (
        <button type="button" onClick={() => onAction()} className={primaryBtnClass(true)}>
          {actionButtonLabel}
        </button>
      );
    }
    return null;
  };

  return (
    <div
      data-approval-panel={variant}
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-ds-panel border border-ds-border bg-ds-background px-4 py-3"
    >
      <div className="min-w-0">
        <div className="text-[13px] font-semibold leading-[1.4] text-ds-text-primary">{statusLabel}</div>
        <div className="mt-0.5 text-xs leading-[1.45] text-ds-text-secondary">{subLabel}</div>
      </div>
      <div data-approval-actions className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div data-approval-status-group className="flex items-center gap-2">
          {badges.map((b) => {
            const tone = b.done ? "success" : "warning";
            return (
              <span
                key={b.label}
                data-approval-badge={b.label}
                data-tone={tone}
                title={`${b.label} ${b.done ? "approved" : "pending"}`}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-ds-badge border px-[5px] py-0.5 text-xs font-medium leading-4 ${statusToneClasses[tone].badge}`}
              >
                <span aria-hidden="true">{b.done ? "✓" : "○"}</span> {b.label}
              </span>
            );
          })}
        </div>
        <div data-approval-button-group className="flex flex-wrap items-center gap-2">
          {renderActionButtons()}
          {variant === "approval" && onRequestChanges && (
            <Button type="button" variant="outline" size="sm" className="shrink-0 text-[13px]" onClick={() => onRequestChanges()}>
              {requestChangesLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function AppraisalTabs({
  appraisal,
  cyclePhase,
  currentUserId,
  currentUserEmployeeId,
  isManager,
  isDelegated = false,
  isPrimaryManager = false,
  delegatedByName = null,
  isHR,
  isHOD = false,
  showLeadership: showLeadershipProp,
  approvals = [],
  signoffs = [],
  hrRecommendationsSaved = false,
  midyearEnabled = false,
  readOnly = false,
  permissions,
  returnNotice = null,
  submitApprovalEnabled = false,
  startFinalReviewBlocker = null,
  evidenceCollectionEnabled = false,
}: AppraisalTabsProps) {
  const [activeTab, setActiveTab] = useState<TabValue>("workplan");
  const [notice, setNotice] = useState<string | null>(null);
  const [summaryRefreshKey, setSummaryRefreshKey] = useState(0);
  const [dirtyTabs, setDirtyTabs] = useState<Set<string>>(new Set());
  const [unsavedModalOpen, setUnsavedModalOpen] = useState(false);
  const [unsavedModalAction, setUnsavedModalAction] = useState<"tab" | "leave" | null>(null);
  const [unsavedModalPayload, setUnsavedModalPayload] = useState<string | null>(null);
  const [unsavedModalSaving, setUnsavedModalSaving] = useState(false);
  const [unsavedModalError, setUnsavedModalError] = useState<string | null>(null);
  const saveCurrentTabRef = useRef<(() => Promise<void>) | null>(null);
  const saveInFlightRef = useRef(false);
  const submitInFlightRef = useRef(false);
  // Sections swallow their own save errors and only report clean on success, so this is read straight after a save.
  const dirtyRef = useRef<Set<string>>(new Set());
  const router = useRouter();

  const markDirty = useCallback((tab: string) => {
    dirtyRef.current.add(tab);
    setDirtyTabs((prev) => new Set(prev).add(tab));
  }, []);
  const markClean = useCallback((tab: string) => {
    dirtyRef.current.delete(tab);
    setDirtyTabs((prev) => {
      const next = new Set(prev);
      next.delete(tab);
      return next;
    });
  }, []);
  const hasAnyUnsaved = dirtyTabs.size > 0;

  const handleTabChange = useCallback(
    (newTab: string) => {
      if (newTab === activeTab) return;
      if (hasAnyUnsaved) {
        setUnsavedModalAction("tab");
        setUnsavedModalPayload(newTab);
        setUnsavedModalOpen(true);
        return;
      }
      setActiveTab(newTab as TabValue);
      if (newTab === "summary") setSummaryRefreshKey((k) => k + 1);
    },
    [activeTab, hasAnyUnsaved]
  );

  const safeNavigate = useCallback(
    (href: string) => {
      if (hasAnyUnsaved) {
        setUnsavedModalAction("leave");
        setUnsavedModalPayload(href);
        setUnsavedModalOpen(true);
        return;
      }
      router.push(href);
    },
    [hasAnyUnsaved, router]
  );

  const closeUnsavedModal = useCallback(() => {
    setUnsavedModalOpen(false);
    setUnsavedModalAction(null);
    setUnsavedModalPayload(null);
    setUnsavedModalError(null);
  }, []);

  const continueAfterUnsaved = useCallback(() => {
    if (unsavedModalAction === "tab" && unsavedModalPayload) {
      setActiveTab(unsavedModalPayload as TabValue);
      if (unsavedModalPayload === "summary") setSummaryRefreshKey((k) => k + 1);
    } else if (unsavedModalAction === "leave" && unsavedModalPayload) {
      router.push(unsavedModalPayload);
    }
    closeUnsavedModal();
  }, [unsavedModalAction, unsavedModalPayload, router, closeUnsavedModal]);

  const handleUnsavedModalSave = useCallback(async () => {
    const save = saveCurrentTabRef.current;
    if (!save) {
      setUnsavedModalError("This section cannot be saved from here. Cancel and use its Save button, or discard the changes.");
      return;
    }
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setUnsavedModalSaving(true);
    setUnsavedModalError(null);
    try {
      await save();
    } catch {
      // reported below: the section stays dirty
    } finally {
      saveInFlightRef.current = false;
      setUnsavedModalSaving(false);
    }
    if (dirtyRef.current.has(activeTab)) {
      setUnsavedModalError("Your changes were not saved. The problem is shown on the page — cancel to fix it, or discard the changes.");
      return;
    }
    continueAfterUnsaved();
  }, [activeTab, continueAfterUnsaved]);

  const handleUnsavedModalDiscard = useCallback(() => {
    dirtyRef.current.clear();
    setDirtyTabs(new Set());
    continueAfterUnsaved();
  }, [continueAfterUnsaved]);
  const [submitSelfAssessmentSubmitting, setSubmitSelfAssessmentSubmitting] = useState(false);
  const [selfAssessmentCanSubmit, setSelfAssessmentCanSubmit] = useState<boolean | null>(null);
  const [submitForApprovalSubmitting, setSubmitForApprovalSubmitting] = useState(false);
  const [requestChangesModalOpen, setRequestChangesModalOpen] = useState(false);
  const [requestChangesReason, setRequestChangesReason] = useState("");
  const [requestChangesSubmitting, setRequestChangesSubmitting] = useState(false);
  const [managerReviewRecallModalOpen, setManagerReviewRecallModalOpen] = useState(false);
  const [managerReviewSubmitting, setManagerReviewSubmitting] = useState(false);
  const [managerReviewCanSubmit, setManagerReviewCanSubmit] = useState<boolean | null>(null);
  const [confirmStep, setConfirmStep] = useState<"start-final" | "submit-self" | "submit-plan" | null>(null);
  const [agreeToPlan, setAgreeToPlan] = useState(false);
  const [planMeta, setPlanMeta] = useState<{ totalWeight: number; incomplete: number } | null>(null);
  const [saveReady, setSaveReady] = useState(false);

  /** Submits the plan; resolves to an error message, or reloads on success. */
  const submitPlan = async (agree: boolean): Promise<string | null> => {
    if (submitInFlightRef.current) return null;
    submitInFlightRef.current = true;
    setSubmitForApprovalSubmitting(true);
    try {
      const res = await fetch(`/api/appraisals/${appraisal.id}/submit-for-approval`, {
        method: "POST",
        ...(agree ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agreeToPlan: true }) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 422 && Array.isArray(data.blockers) && data.blockers.length > 0) {
          window.dispatchEvent(new CustomEvent("appraisal-completion-invalidate"));
          return [data.error || "Cannot submit for approval — not all sections are complete.", "", ...data.blockers].join("\n");
        }
        return data.error || "Failed to submit for approval";
      }
      window.location.reload();
      return null;
    } catch {
      return "Failed to submit for approval";
    } finally {
      submitInFlightRef.current = false;
      setSubmitForApprovalSubmitting(false);
    }
  };

  const saveCurrentTab = async () => {
    if (saveInFlightRef.current) return;
    const save = saveCurrentTabRef.current;
    if (!save) return;
    saveInFlightRef.current = true;
    try {
      await save();
    } finally {
      saveInFlightRef.current = false;
    }
  };
  const [summaryTotalPoints, setSummaryTotalPoints] = useState<number>(0);

  const handleSummaryResult = useCallback((result: SummaryResult) => {
    setSummaryTotalPoints(result.totalPoints ?? 0);
  }, []);

  const isEmployee = currentUserEmployeeId === appraisal.employee_id;
  const isAppraisalManager = isManager;
  // Without a permission map (tests, older callers) the previous role checks apply
  const can = (action: AppraisalAction, fallback: boolean) => (permissions ? permissions[action] === true : fallback);
  const showLeadership = showLeadershipProp ?? appraisal.is_management;
  const testBypass = !readOnly && allowAppraisalTestBypassClient();

  const status = ((appraisal.status ?? "DRAFT") as string).toUpperCase() as AppraisalStatus;
  const userRole: WorkflowRole = isHR ? "HR" : isAppraisalManager ? "MANAGER" : isEmployee ? "EMPLOYEE" : "MANAGER";
  const isInProgress = status === "IN_PROGRESS";

  // When employee can submit self-assessment, fetch completion to enable/disable the Submit button
  const showSelfAssessmentSubmit = status === "SELF_ASSESSMENT" && can("submit_self_assessment", isEmployee);
  useEffect(() => {
    if (!showSelfAssessmentSubmit || !appraisal.id) {
      setSelfAssessmentCanSubmit(null);
      return;
    }
    let cancelled = false;
    const fetchCompletion = () => {
      fetch(`/api/appraisals/${appraisal.id}/completion`)
        .then((res) => res.ok ? res.json() : null)
        .then((data) => {
          if (!cancelled && data && typeof data.canSubmit === "boolean") {
            setSelfAssessmentCanSubmit(data.canSubmit);
          } else if (!cancelled) {
            setSelfAssessmentCanSubmit(false);
          }
        })
        .catch(() => { if (!cancelled) setSelfAssessmentCanSubmit(false); });
    };
    fetchCompletion();
    const onInvalidate = () => fetchCompletion();
    window.addEventListener("appraisal-completion-invalidate", onInvalidate);
    return () => {
      cancelled = true;
      window.removeEventListener("appraisal-completion-invalidate", onInvalidate);
    };
  }, [showSelfAssessmentSubmit, appraisal.id, showLeadership]);

  // Listen for completion panel blocker clicks to navigate to tab
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ tabKey: string }>).detail;
      if (detail?.tabKey) handleTabChange(detail.tabKey);
    };
    window.addEventListener("appraisal-navigate-to-tab", handler);
    return () => window.removeEventListener("appraisal-navigate-to-tab", handler);
  }, [handleTabChange]);

  // When DRAFT and employee/manager, fetch full completion so Submit for Approval requires all sections
  const showSubmitForApproval = status === "DRAFT" && can("submit_plan", isEmployee || isAppraisalManager);
  const { canSubmit: canSubmitForApproval, blockers: submitForApprovalBlockers } = useDraftSubmitReadiness(
    appraisal.id,
    showSubmitForApproval,
    showLeadership
  );

  // When manager can submit review, fetch completion so Recall/Submit bar can enable/disable the Submit button
  const showManagerReviewActions = status === "MANAGER_REVIEW" && can("submit_signoff", isAppraisalManager || testBypass);
  useEffect(() => {
    if (!showManagerReviewActions || !appraisal.id) {
      setManagerReviewCanSubmit(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/appraisals/${appraisal.id}/completion`)
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (!cancelled && data && typeof data.canSubmit === "boolean") {
          setManagerReviewCanSubmit(data.canSubmit);
        } else {
          setManagerReviewCanSubmit(false);
        }
      })
      .catch(() => { if (!cancelled) setManagerReviewCanSubmit(false); });
    const onInvalidate = () => fetch(`/api/appraisals/${appraisal.id}/completion`)
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (data && typeof data.canSubmit === "boolean") setManagerReviewCanSubmit(data.canSubmit);
      });
    window.addEventListener("appraisal-completion-invalidate", onInvalidate);
    return () => {
      cancelled = true;
      window.removeEventListener("appraisal-completion-invalidate", onInvalidate);
    };
  }, [showManagerReviewActions, appraisal.id, showLeadership]);

  const [hasFormalMidyearHistory, setHasFormalMidyearHistory] = useState(false);
  useEffect(() => {
    if (isInProgress || !appraisal.id) {
      setHasFormalMidyearHistory(false);
      return;
    }
    let cancelled = false;
    fetch(`/api/appraisals/${appraisal.id}/checkins`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { checkIns?: { review_mode?: string | null }[] } | null) => {
        if (cancelled) return;
        const list = Array.isArray(data?.checkIns) ? data!.checkIns : [];
        setHasFormalMidyearHistory(list.some((c) => isFormalReviewMode(c.review_mode)));
      })
      .catch(() => { if (!cancelled) setHasFormalMidyearHistory(false); });
    return () => { cancelled = true; };
  }, [isInProgress, appraisal.id]);

  useEffect(() => {
    if (!isInProgress && !hasFormalMidyearHistory && activeTab === "checkins") {
      setActiveTab("workplan");
    }
  }, [isInProgress, hasFormalMidyearHistory, activeTab]);

  const canEditSelfRatings =
    !readOnly &&
    ((status === "SELF_ASSESSMENT" && isEmployee) ||
      canEditField("self_rating", status, userRole) ||
      canEditField("self_comments", status, userRole));
  const canEditManagerRatings =
    !readOnly && (canEditField("manager_rating", status, userRole) || canEditField("manager_comments", status, userRole));
  const effectiveCanEditManagerRatings = canEditManagerRatings || (testBypass && status === "MANAGER_REVIEW");
  const canEditWeights = !readOnly && status === "DRAFT";
  const canEditTechnicalSetup = !readOnly && status === "DRAFT" && can("edit_plan", isEmployee || isAppraisalManager);

  const checkInsLabel = midyearEnabled ? "Reviews & Check-ins" : "Check-ins";
  const tabs: Tab[] = isInProgress
    ? [
        { id: "workplan", label: "Workplan" },
        { id: "checkins", label: checkInsLabel },
        { id: "core", label: "Core Competencies" },
        { id: "technical", label: "Technical" },
        { id: "productivity", label: "Productivity" },
        ...(showLeadership ? [{ id: "leadership" as const, label: "Leadership" }] : []),
      ]
    : [
        { id: "workplan", label: "Workplan" },
        ...(hasFormalMidyearHistory ? [{ id: "checkins" as const, label: checkInsLabel }] : []),
        { id: "core", label: "Core Competencies" },
        { id: "technical", label: "Technical" },
        { id: "productivity", label: "Productivity" },
        ...(showLeadership ? [{ id: "leadership" as const, label: "Leadership" }] : []),
        ...(can("view_hr_recommendations", isHR || isAppraisalManager) && ["MANAGER_REVIEW", "PENDING_SIGNOFF", "HR_REVIEW", "COMPLETE"].includes(status) ? [{ id: "hractions" as const, label: "HR Actions" }] : []),
        { id: "summary", label: "Summary" },
        ...(can("view_signoff", !readOnly) && ((status === "MANAGER_REVIEW" && can("submit_signoff", isAppraisalManager || isHR)) || status === "PENDING_SIGNOFF" || status === "HR_REVIEW" || status === "COMPLETE") ? [{ id: "signoffs" as const, label: "Sign-offs" }] : []),
        ...(isManagerDelegationEnabled() && isPrimaryManager ? [{ id: "delegation" as const, label: "Delegation" }] : []),
        ...(can("view_audit", !readOnly) ? [{ id: "audit" as const, label: "Audit trail" }] : []),
      ];

  // ?tab= from an action-required link opens that tab once it is one this user can see.
  const requestedTab = useRef<string | null>(typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("tab"));
  const tabIds = tabs.map((t) => t.id).join(",");
  useEffect(() => {
    const wanted = requestedTab.current;
    if (!wanted || !tabIds.split(",").includes(wanted)) return;
    requestedTab.current = null;
    setActiveTab(wanted as TabValue);
  }, [tabIds]);

  const renderContent = () => {
    switch (activeTab) {
      case "workplan":
        return (
          <>
            {evidenceCollectionEnabled && !readOnly && status === "SELF_ASSESSMENT" && appraisal.cycleStartDate && appraisal.cycleEndDate && (
              <EvidenceBuilder
                appraisalId={appraisal.id}
                employeeId={appraisal.employee_id}
                reviewStart={appraisal.cycleStartDate}
                reviewEnd={appraisal.cycleEndDate}
                status={appraisal.status}
              />
            )}
            {planAgreement && (
              <p data-plan-agreement className="mb-3 text-[12px] text-ds-text-secondary">
                {planAgreement}
              </p>
            )}
            <WorkplanSection
              appraisalId={appraisal.id}
              appraisalStatus={appraisal.status}
              cyclePhase={cyclePhase}
              isEmployee={isEmployee}
              isManager={isAppraisalManager}
              isHR={isHR}
              oversight={readOnly}
              onDirtyChange={(dirty) => (dirty ? markDirty("workplan") : markClean("workplan"))}
              registerSave={(fn) => { saveCurrentTabRef.current = fn; setSaveReady(!!fn); }}
              onBarMeta={setPlanMeta}
            />
          </>
        );
      case "core":
        return (
          <CoreCompetenciesSection
            appraisalId={appraisal.id}
            appraisalStatus={status}
            canEditSelfRatings={canEditSelfRatings}
            canEditManagerRatings={effectiveCanEditManagerRatings}
            canEditWeights={canEditWeights}
            onDirtyChange={(dirty) => (dirty ? markDirty("core") : markClean("core"))}
            registerSave={(fn) => { saveCurrentTabRef.current = fn; setSaveReady(!!fn); }}
          />
        );
      case "technical":
        return (
          <TechnicalCompetenciesSection
            appraisalId={appraisal.id}
            appraisalStatus={status}
            canEditSetup={canEditTechnicalSetup}
            canDeleteCompetencies={canEditTechnicalSetup}
            canEditSelfRatings={canEditSelfRatings}
            canEditManagerRatings={effectiveCanEditManagerRatings}
            onDirtyChange={(dirty) => (dirty ? markDirty("technical") : markClean("technical"))}
            registerSave={(fn) => { saveCurrentTabRef.current = fn; setSaveReady(!!fn); }}
          />
        );
      case "productivity":
        return (
          <ProductivitySection
            appraisalId={appraisal.id}
            appraisalStatus={status}
            canEditSelfRatings={canEditSelfRatings}
            canEditManagerRatings={effectiveCanEditManagerRatings}
            canEditWeights={canEditWeights}
            onDirtyChange={(dirty) => (dirty ? markDirty("productivity") : markClean("productivity"))}
            registerSave={(fn) => { saveCurrentTabRef.current = fn; setSaveReady(!!fn); }}
          />
        );
      case "leadership":
        return showLeadership ? (
          <LeadershipSection
            appraisalId={appraisal.id}
            appraisalStatus={status}
            canEditSelfRatings={canEditSelfRatings}
            canEditManagerRatings={effectiveCanEditManagerRatings}
            canEditWeights={canEditWeights}
            onDirtyChange={(dirty) => (dirty ? markDirty("leadership") : markClean("leadership"))}
            registerSave={(fn) => { saveCurrentTabRef.current = fn; setSaveReady(!!fn); }}
          />
        ) : null;
      case "summary":
        return (
          <>
          <ScoreSnapshotsPanel appraisalId={appraisal.id} refreshKey={summaryRefreshKey} omitFinalScore />
          <SummaryTab
            appraisalId={appraisal.id}
            appraisal={appraisal}
            showLeadership={showLeadership}
            isHR={isHR}
            isManager={isAppraisalManager}
            isEmployee={isEmployee}
            currentUserEmployeeId={currentUserEmployeeId}
            onSummaryResult={handleSummaryResult}
            refreshKey={summaryRefreshKey}
          />
          </>
        );
      case "signoffs":
        return (
          <SignoffsTab
            appraisalId={appraisal.id}
            appraisal={appraisal}
            signoffs={signoffs}
            isEmployee={isEmployee}
            isAppraisalManager={isAppraisalManager && !isDelegated}
            isHOD={isHOD}
            isHR={isHR}
            showLeadership={showLeadership}
          />
        );
      case "hractions":
        return (
          <HRActionsTab
            appraisalId={appraisal.id}
            status={status}
            isHR={isHR}
            isManager={isAppraisalManager && !isDelegated}
          />
        );
      case "audit":
        return <AuditTrailTab appraisalId={appraisal.id} />;
      case "delegation":
        return isManagerDelegationEnabled() ? <DelegationTab appraisalId={appraisal.id} /> : null;
      case "checkins":
        return (
          <CheckInTab
            appraisalId={appraisal.id}
            isManager={isAppraisalManager}
            isHR={isHR}
            isEmployee={isEmployee}
            testBypass={testBypass}
            readOnly={readOnly || !isInProgress}
          />
        );
      default:
        return null;
    }
  };

  const isPendingApproval = status === "PENDING_APPROVAL";
  const isPendingSignoff = status === "PENDING_SIGNOFF";
  const approvedEmployee = approvals.some((a) => a.role === "EMPLOYEE");
  const approvedManager = approvals.some((a) => a.role === "MANAGER");
  const approvalDate = (role: string) => {
    const at = approvals.find((a) => a.role === role)?.approved_at;
    return at ? formatCheckInDate(at.slice(0, 10)) : null;
  };
  const planAgreement =
    status !== "DRAFT" && status !== "PENDING_APPROVAL" && approvedEmployee && approvedManager
      ? `Workplan agreed by ${appraisal.employeeName || "the employee"}${approvalDate("EMPLOYEE") ? ` on ${approvalDate("EMPLOYEE")}` : ""} and by ${
          appraisal.managerName || "the supervisor"
        }${approvalDate("MANAGER") ? ` on ${approvalDate("MANAGER")}` : ""}.`
      : null;
  const agreement = appraisal.agreement as { status?: string; employee_signed_at?: string | null; manager_signed_at?: string | null; hr_signed_at?: string | null } | undefined | null;
  const signedEmployee = !!agreement?.employee_signed_at;
  const signedManager = !!agreement?.manager_signed_at;
  const signedHR = !!agreement?.hr_signed_at;
  const allSignoffsComplete = agreement?.status === "SIGNED";
  const managerSignoff = signoffs.find((s) => s.role === "MANAGER");
  const employeeSignoff = signoffs.find((s) => s.role === "EMPLOYEE");
  const canManagerSign = false;
  const canEmployeeSign = false;
  const currentUserRoleForApproval: "EMPLOYEE" | "MANAGER" | null = can("approve_plan_employee", isEmployee)
    ? "EMPLOYEE"
    : can("approve_plan_manager", isAppraisalManager)
      ? "MANAGER"
      : null;
  const currentUserHasNotApproved = currentUserRoleForApproval && !approvals.some((a) => a.role === currentUserRoleForApproval);
  const currentUserHasNotSigned = false;
  const showBottomBar =
    saveReady ||
    Boolean(planMeta && activeTab === "workplan") ||
    showSubmitForApproval ||
    (isInProgress && can("start_self_assessment", isEmployee)) ||
    (status === "SELF_ASSESSMENT" && can("submit_self_assessment", isEmployee)) ||
    (status === "MANAGER_REVIEW" && can("recall_self_assessment", isEmployee)) ||
    (status === "MANAGER_REVIEW" && showManagerReviewActions && activeTab !== "signoffs");

  return (
    <div>
      <NoticeDialog message={notice} onClose={() => setNotice(null)} />
      {isDelegated && (
        <div
          className="mb-4 w-full rounded-ds-panel px-4 py-3 text-[13px]"
          style={{
            background: "var(--ds-surface)",
            borderLeft: "2px solid var(--ds-lavender)",
            color: "var(--ds-accent-hover)",
          }}
        >
          You are acting as a delegate for {delegatedByName ?? appraisal.managerName ?? "the supervisor"}. You can enter supervisor results, ratings and comments. Approving the workplan, sending the appraisal for signature and signing remain with the supervisor.
        </div>
      )}

      {status === "DRAFT" && returnNotice && (
        <div
          data-return-notice={returnNotice.kind}
          role="status"
          className="mb-4 rounded-ds-panel border border-ds-warning-border bg-ds-warning-subtle px-4 py-3 text-[13px]"
        >
          <div className="font-semibold text-ds-warning">
            {returnNotice.kind === "returned" ? "Workplan returned for changes" : "Planning reopened by HR"}
          </div>
          <p className="mt-1 text-ds-text-primary">
            {returnNotice.reason ?? "No reason was given."}
          </p>
          <p className="mt-1 text-[12px] text-ds-text-secondary">
            {returnNotice.kind === "returned" ? "Returned" : "Reopened"}
            {returnNotice.byName ? ` by ${returnNotice.byName}` : ""}
            {formatCheckInDate(returnNotice.at.slice(0, 10)) ? ` on ${formatCheckInDate(returnNotice.at.slice(0, 10))}` : ""}. Both
            approvals were cleared. Make the changes, save, then submit for approval again; the employee and the supervisor
            each approve the revised plan.
          </p>
        </div>
      )}

      {/* Approval panel (PENDING_APPROVAL) */}
      {isPendingApproval && (
        <ApprovalSignoffPanel
          variant="approval"
          appraisalId={appraisal.id}
          statusLabel="Awaiting Workplan Approval"
          subLabel={`${approvedEmployee ? "Employee ✓" : "Employee ○"} · ${approvedManager ? "Supervisor ✓" : "Supervisor ○"} — both must approve to proceed`}
          badges={[
            { label: "Employee", done: approvedEmployee },
            { label: "Supervisor", done: approvedManager },
          ]}
          actionButtonLabel="Approve Workplan"
          showActionButton={!testBypass && !!currentUserHasNotApproved}
          onAction={async () => {
            if (!currentUserRoleForApproval) return;
            const res = await fetch(`/api/appraisals/${appraisal.id}/approve`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ role: currentUserRoleForApproval }),
            });
            const data = await res.json();
            if (res.ok) window.location.reload();
            else setNotice(data.error || "Failed to approve");
          }}
          requestChangesLabel="Request Changes"
          onRequestChanges={readOnly || !can("return_plan", true) ? undefined : () => setRequestChangesModalOpen(true)}
          bypassMode={testBypass}
          primaryActionLabel={testBypass ? "Approve as Employee" : undefined}
          primaryActionEnabled={testBypass ? !approvedEmployee : undefined}
          onPrimaryAction={testBypass ? async () => {
            const res = await fetch(`/api/appraisals/${appraisal.id}/approve`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ role: "EMPLOYEE" }),
            });
            const data = await res.json();
            if (res.ok) window.location.reload();
            else setNotice(data.error || "Failed to approve");
          } : undefined}
          secondaryActionLabel={testBypass ? "Approve as Supervisor" : undefined}
          secondaryActionEnabled={testBypass ? !!approvedEmployee && !approvedManager : undefined}
          onSecondaryAction={testBypass ? async () => {
            const res = await fetch(`/api/appraisals/${appraisal.id}/approve`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ role: "MANAGER" }),
            });
            const data = await res.json();
            if (res.ok) window.location.reload();
            else setNotice(data.error || "Failed to approve");
          } : undefined}
        />
      )}

      {/* Unsaved changes confirmation — modal with full-page overlay (replaces browser confirm) */}
      <Dialog open={unsavedModalOpen} onOpenChange={(open) => { if (!open) closeUnsavedModal(); }}>
        <DialogContent className="sm:max-w-[425px]" showClose={false}>
          <DialogHeader>
            <DialogTitle>Unsaved changes</DialogTitle>
            <DialogDescription>
              {unsavedModalAction === "tab"
                ? "You have changes on this tab that are not saved yet. Save them before switching tabs, or discard them."
                : "You have changes on this tab that are not saved yet. Save them before leaving, or discard them."}
            </DialogDescription>
          </DialogHeader>
          {unsavedModalError && (
            <p role="alert" data-unsaved-error className="text-[12px] text-ds-error">
              {unsavedModalError}
            </p>
          )}
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={closeUnsavedModal} disabled={unsavedModalSaving}>
              Cancel
            </Button>
            <Button variant="outline" data-unsaved-discard onClick={handleUnsavedModalDiscard} disabled={unsavedModalSaving}>
              Discard changes
            </Button>
            <Button data-unsaved-save onClick={() => void handleUnsavedModalSave()} disabled={unsavedModalSaving}>
              {unsavedModalSaving ? "Saving…" : "Save and continue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Request Changes modal (replaces browser prompt) */}
      <Dialog open={requestChangesModalOpen} onOpenChange={(open) => { if (!open) { setRequestChangesModalOpen(false); setRequestChangesReason(""); } }}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Request Changes</DialogTitle>
            <DialogDescription>Provide a reason for requesting revision. The workplan returns to draft and both approvals are cleared.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="request-changes-reason">Reason for revision (optional)</Label>
              <Input
                id="request-changes-reason"
                value={requestChangesReason}
                onChange={(e) => setRequestChangesReason(e.target.value)}
                placeholder="Enter reason..."
                className="w-full"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => { setRequestChangesModalOpen(false); setRequestChangesReason(""); }}
              disabled={requestChangesSubmitting}
            >
              Cancel
            </Button>
            <Button
              onClick={async () => {
                setRequestChangesSubmitting(true);
                try {
                  const res = await fetch(`/api/appraisals/${appraisal.id}/request-changes`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ reason: requestChangesReason ?? "" }),
                  });
                  if (res.ok) {
                    setRequestChangesModalOpen(false);
                    setRequestChangesReason("");
                    window.location.reload();
                  } else {
                    const data = await res.json();
                    setNotice(data.error || "Failed");
                  }
                } finally {
                  setRequestChangesSubmitting(false);
                }
              }}
              disabled={requestChangesSubmitting}
            >
              {requestChangesSubmitting ? "Submitting…" : "Request changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* HR Review: completion with confirmation, and HR corrections; supervisors see a correction returned to them */}
      {!readOnly && (status === "HR_REVIEW" || status === "MANAGER_REVIEW") && (
        <HrReviewPanel
          appraisalId={appraisal.id}
          status={status}
          canFinalize={can("finalize", isHR)}
          canRaise={can("raise_correction", isHR)}
          canView={can("view_corrections", isHR || isAppraisalManager)}
          supervisorName={appraisal.managerName}
        />
      )}

      {/* Adobe Sign strip (PENDING_SIGNOFF): three signers + status */}
      {isPendingSignoff && agreement && agreement.status !== "SIGNED" && (
        <div
          className="flex items-center gap-3 px-5 py-3 bg-ds-warning-subtle border border-ds-warning-border rounded-ds-panel mb-4"
        >
          <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" style={{ color: "var(--ds-warning)" }} aria-hidden>
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15h2v-6h-2v6zm0-8h2V7h-2v2z" />
          </svg>
          <p className="text-[12px] font-semibold text-ds-warning">Sign-off sent via Adobe Sign</p>
          <p className="text-[11px] text-ds-warning">· Check the Sign-offs tab for status</p>
          <div className="flex items-center gap-1.5 ml-auto">
            {[signedEmployee, signedManager, signedHR].map((signed, i) => (
                <div key={i} className="flex items-center gap-1.5" title={["Employee", "Supervisor", "HOD"][i] + (signed ? " — signed" : " — pending")}>
                <span className={`w-2 h-2 rounded-full ${signed ? "bg-ds-success" : "bg-ds-border"}`} aria-hidden />
              </div>
            ))}
          </div>
        </div>
      )}
      {(status === "PENDING_SIGNOFF" || status === "HR_REVIEW" || status === "COMPLETE") &&
        agreement?.status === "SIGNED" && (
          <div
            className="flex items-center gap-3 px-5 py-3 bg-ds-success-subtle border border-ds-success-border rounded-ds-panel"
            style={{ marginBottom: 12 }}
          >
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span className="text-[12px] font-semibold text-ds-success">Sign-off complete · All signatures collected</span>
          </div>
        )}

      {/* Tab bar — flat text tabs, active tab underlined */}
      <div className="relative mb-4 flex w-full items-center gap-4 shadow-[inset_0_-1px_0_var(--ds-border)]">
        <div className="flex min-w-0 flex-1 items-center gap-5 overflow-x-auto overflow-y-hidden" role="tablist" data-appraisal-tabs>
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleTabChange(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 py-2.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ds-focus ${
                  isActive ? "border-ds-accent text-ds-text-primary" : "border-transparent text-ds-text-secondary hover:text-ds-text-primary"
                }`}
              >
                {tab.id === "summary" && (
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${summaryTotalPoints > 0 ? "bg-ds-success" : "bg-ds-text-muted"}`}
                    aria-hidden
                  />
                )}
                {tab.id === "signoffs" && (
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      status !== "PENDING_SIGNOFF" && status !== "HR_REVIEW" && status !== "COMPLETE"
                        ? "bg-ds-text-muted"
                        : allSignoffsComplete
                          ? "bg-ds-success"
                          : "bg-ds-warning"
                    }`}
                    aria-hidden
                  />
                )}
                {tab.id === "hractions" && (
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${hrRecommendationsSaved ? "bg-ds-success" : "bg-ds-warning"}`}
                    aria-hidden
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </div>
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-ds-canvas to-transparent md:hidden" data-tab-scroll-cue />
        {hasAnyUnsaved && (
          <div className="flex shrink-0 items-center gap-1.5 rounded-ds-badge border border-ds-warning-border bg-ds-warning-subtle px-1.5 py-0.5" role="status">
            <span className="h-1.5 w-1.5 rounded-full bg-ds-amber" aria-hidden />
            <span className="text-xs font-medium text-ds-warning">Unsaved changes</span>
          </div>
        )}
      </div>

      {showSubmitForApproval && submitApprovalEnabled && (
        <ConfirmActionDialog
          open={confirmStep === "submit-plan"}
          onOpenChange={(o) => setConfirmStep(o ? "submit-plan" : null)}
          dataAttr="submit-plan"
          title="Submit the workplan for approval?"
          description={
            <>
              The workplan goes to {isEmployee ? appraisal.managerName || "your supervisor" : appraisal.employeeName} for
              approval. It cannot be edited while it awaits approval; if changes are needed it is returned to Draft and
              any approvals are cleared.
            </>
          }
          confirmLabel={agreeToPlan ? "Submit and approve" : "Submit for approval"}
          busyLabel="Submitting…"
          onConfirm={() => submitPlan(agreeToPlan)}
        >
          <label className="flex cursor-pointer items-start gap-2 rounded-[8px] border border-ds-border px-3 py-2">
            <input
              type="checkbox"
              data-agree-to-plan
              checked={agreeToPlan}
              onChange={(e) => setAgreeToPlan(e.target.checked)}
              className="mt-0.5"
            />
            <span className="text-[12px]">
              <span className="block text-[13px] font-medium">I agree with this workplan as submitted</span>
              Your approval is recorded now, for exactly this version, so only{" "}
              {isEmployee ? appraisal.managerName || "your supervisor" : appraisal.employeeName} still has to approve. Saving
              a draft is never an approval. Leave this unticked to approve later instead.
            </span>
          </label>
        </ConfirmActionDialog>
      )}

      <ConfirmActionDialog
        open={confirmStep === "start-final"}
        onOpenChange={(o) => setConfirmStep(o ? "start-final" : null)}
        dataAttr="start-final-review"
        title="Start your final review?"
        description={
          <>
            Your appraisal moves from the in-year stage to your year-end self-assessment. You will record your final
            results and self-ratings, then submit them to {appraisal.managerName || "your supervisor"} for review. The
            in-year stage cannot be reopened from here; check-ins and any Mid-Year Review stay on record.
          </>
        }
        confirmLabel="Start final review"
        busyLabel="Starting…"
        onConfirm={async () => {
          const res = await fetch(`/api/appraisals/${appraisal.id}/start-self-assessment`, { method: "POST" });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) return data.error || "The final review could not be started. Nothing was changed.";
          window.location.reload();
        }}
      />

      <ConfirmActionDialog
        open={confirmStep === "submit-self"}
        onOpenChange={(o) => setConfirmStep(o ? "submit-self" : null)}
        dataAttr="submit-self-assessment"
        title="Submit your self-assessment?"
        description={
          <>
            Your results, self-ratings and comments go to {appraisal.managerName || "your supervisor"} for the supervisor
            assessment. You can recall the submission to make changes until your supervisor starts the review; after that
            it is read-only for you.
          </>
        }
        confirmLabel="Submit self-assessment"
        busyLabel="Submitting…"
        onConfirm={async () => {
          setSubmitSelfAssessmentSubmitting(true);
          try {
            const res = await fetch(`/api/appraisals/${appraisal.id}/submit-self-assessment`, { method: "POST" });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) return data.error || "The self-assessment could not be submitted. Nothing was changed.";
            window.location.reload();
          } finally {
            setSubmitSelfAssessmentSubmitting(false);
          }
        }}
      />

      {/* Tab content with animation */}
      <div
        key={activeTab}
        className={`w-full ${showBottomBar ? "pb-28" : ""}`}
        style={{ animation: "fadeUp 0.3s ease both" }}
      >
        {isInProgress && ["core", "technical", "productivity", "leadership"].includes(activeTab) && (
          <p data-reference-notice className="mb-4 text-[12px] text-ds-text-secondary">
            Reference — the competencies and weights agreed in the workplan, with the rating scale. Nothing can be changed
            here; you and your supervisor rate these in the Final Review.
          </p>
        )}
        {renderContent()}
      </div>

      {/* Recall Submission confirmation modal — portaled so overlay covers full screen */}
      {managerReviewRecallModalOpen && typeof document !== "undefined" && createPortal(
        <div style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10000 }}>
          <div style={{ background: "white", borderRadius: "8px", width: "100%", maxWidth: "400px", boxShadow: "var(--ds-shadow-dialog)" }}>
            <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--ds-border)" }}>
              <h3 style={{ fontFamily: "var(--ds-font-sans)", fontSize: "18px", fontWeight: 600, color: "var(--ds-text-primary)", margin: 0 }}>Recall submission?</h3>
              <p style={{ fontSize: "13px", color: "var(--ds-text-secondary)", marginTop: "8px", marginBottom: 0 }}>You can edit and resubmit. Recall is only possible until your supervisor starts the review.</p>
            </div>
            <div style={{ padding: "16px 24px", display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button
                type="button"
                onClick={() => setManagerReviewRecallModalOpen(false)}
                style={{
                  padding: "9px 20px",
                  borderRadius: "8px",
                  background: "white",
                  border: "1px solid var(--ds-border)",
                  fontSize: "13px",
                  fontWeight: 500,
                  color: "var(--ds-text-secondary)",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setManagerReviewRecallModalOpen(false);
                  setManagerReviewSubmitting(true);
                  try {
                    const res = await fetch(`/api/appraisals/${appraisal.id}/recall`, { method: "POST" });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || "Failed");
                    window.location.reload();
                  } catch (e) {
                    setNotice(e instanceof Error ? e.message : "Failed to recall the self-assessment");
                  } finally {
                    setManagerReviewSubmitting(false);
                  }
                }}
                disabled={managerReviewSubmitting}
                style={{
                  padding: "9px 20px",
                  borderRadius: "8px",
                  background: "var(--ds-accent)",
                  border: "none",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "white",
                  cursor: "pointer",
                }}
              >
                Recall submission
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showBottomBar ? (
      <div data-appraisal-bottom-bar className="sticky bottom-0 z-20 mt-6 flex min-w-0 max-w-full flex-wrap items-center justify-between gap-3 border-t border-ds-border bg-white px-4 py-3 max-md:flex-col max-md:items-stretch">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-4 text-[13px] max-md:w-full">
          {planMeta && activeTab === "workplan" ? (
            <span className="tabular-nums text-ds-text-primary">
              Total weight {planMeta.totalWeight.toFixed(1)}% of 100%
            </span>
          ) : null}
          {planMeta && planMeta.incomplete > 0 && activeTab === "workplan" ? (
            <button
              type="button"
              className="font-medium text-ds-warning underline-offset-2 hover:underline"
              onClick={() => {
                document.querySelector<HTMLElement>("[data-workplan-row-incomplete]")?.scrollIntoView({ block: "center" });
              }}
            >
              {planMeta.incomplete === 1 ? "Show 1 incomplete objective" : `Show ${planMeta.incomplete} incomplete objectives`}
            </button>
          ) : null}
          {showSubmitForApproval && canSubmitForApproval !== true ? (
            <span className="text-ds-text-secondary">
              {canSubmitForApproval === null
                ? "Checking that the plan is complete…"
                : "Submit for Approval stays unavailable until the incomplete items are resolved."}
            </span>
          ) : null}
          {isInProgress && can("start_self_assessment", isEmployee) && startFinalReviewBlocker ? (
            <p data-start-final-blocker className="m-0 text-ds-text-secondary">
              {startFinalReviewBlocker}
            </p>
          ) : null}
          {status === "SELF_ASSESSMENT" && can("submit_self_assessment", isEmployee) && selfAssessmentCanSubmit !== true ? (
            <span className="text-ds-text-secondary">
              {selfAssessmentCanSubmit === null
                ? "Checking that the self-assessment is complete…"
                : "Submit Self-Assessment stays unavailable until the incomplete items are resolved."}
            </span>
          ) : null}
          {status === "MANAGER_REVIEW" && showManagerReviewActions && activeTab !== "signoffs" && managerReviewCanSubmit !== true ? (
            <span className="text-ds-text-secondary">
              Finish the outstanding results, ratings and comments shown in the progress bar first.
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 max-md:w-full max-md:justify-start">
          {saveReady ? (
            <button
              type="button"
              data-bottom-save
              className="inline-flex h-10 items-center rounded-ds-button border border-ds-border-strong bg-white px-4 text-[13px] font-medium text-ds-text-primary"
              onClick={() => { void saveCurrentTab(); }}
            >
              Save
            </button>
          ) : null}
          {showSubmitForApproval ? (
            <SubmitForApprovalAction
              canSubmit={canSubmitForApproval}
              blockers={submitForApprovalBlockers}
              submitting={submitForApprovalSubmitting}
              onSubmit={async () => {
                if (submitApprovalEnabled) {
                  setAgreeToPlan(false);
                  setConfirmStep("submit-plan");
                  return;
                }
                const failure = await submitPlan(false);
                if (failure) setNotice(failure);
              }}
            />
          ) : null}
          {isInProgress && can("start_self_assessment", isEmployee) ? (
            <>
              <button
                type="button"
                data-start-final-review
                disabled={!!startFinalReviewBlocker}
                title={startFinalReviewBlocker ?? START_FINAL_REVIEW_HELP}
                aria-describedby="start-final-review-help"
                className="inline-flex h-10 items-center gap-1.5 rounded-ds-button px-4 text-[13px] font-medium"
                style={{
                  background: startFinalReviewBlocker ? "var(--ds-border)" : "var(--ds-accent)",
                  color: startFinalReviewBlocker ? "var(--ds-text-secondary)" : "white",
                  border: "none",
                  cursor: startFinalReviewBlocker ? "not-allowed" : "pointer",
                }}
                onClick={() => setConfirmStep("start-final")}
              >
                <SendIcon /> Start Final Review
              </button>
              <span id="start-final-review-help" className="sr-only">
                {START_FINAL_REVIEW_HELP}
              </span>
            </>
          ) : null}
          {status === "SELF_ASSESSMENT" && can("submit_self_assessment", isEmployee) ? (
            <button
              type="button"
              data-submit-self-assessment
              onClick={() => setConfirmStep("submit-self")}
              disabled={submitSelfAssessmentSubmitting || selfAssessmentCanSubmit !== true}
              className="inline-flex h-10 items-center gap-1.5 rounded-ds-button px-4 text-[13px] font-medium"
              style={{
                background: !submitSelfAssessmentSubmitting && selfAssessmentCanSubmit === true ? "var(--ds-accent)" : "var(--ds-border)",
                color: !submitSelfAssessmentSubmitting && selfAssessmentCanSubmit === true ? "white" : "var(--ds-text-secondary)",
                border: "none",
                cursor: !submitSelfAssessmentSubmitting && selfAssessmentCanSubmit === true ? "pointer" : "not-allowed",
              }}
            >
              <SendIcon /> {submitSelfAssessmentSubmitting ? "Submitting…" : "Submit Self-Assessment"}
            </button>
          ) : null}
          {status === "MANAGER_REVIEW" && can("recall_self_assessment", isEmployee) ? (
            <button
              type="button"
              onClick={() => setManagerReviewRecallModalOpen(true)}
              disabled={managerReviewSubmitting}
              className="inline-flex h-10 items-center rounded-ds-button border border-ds-border-strong bg-white px-4 text-[13px] font-medium text-ds-text-primary"
            >
              Recall Submission
            </button>
          ) : null}
          {status === "MANAGER_REVIEW" && showManagerReviewActions && activeTab !== "signoffs" ? (
            <button
              type="button"
              onClick={() => handleTabChange("signoffs")}
              disabled={managerReviewCanSubmit !== true}
              title={managerReviewCanSubmit !== true ? "Finish the outstanding results, ratings and comments shown in the progress bar first" : undefined}
              className="inline-flex h-10 items-center gap-1.5 rounded-ds-button bg-ds-accent px-4 text-[13px] font-medium text-ds-on-primary disabled:cursor-not-allowed disabled:bg-ds-surface disabled:text-ds-text-secondary"
            >
              <SendIcon /> Proceed to Sign-off →
            </button>
          ) : null}
        </div>
      </div>
      ) : null}
    </div>
  );
}
