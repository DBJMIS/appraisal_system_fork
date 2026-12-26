"use client";

import { useCallback, useEffect, useState } from "react";
import { AppraisalData } from "./AppraisalTabs";
import type { SummaryResult } from "@/lib/summary-calc";
import SummaryTabContent, { type SummaryEmployeeView, type SummaryStanding } from "./SummaryTabContent";
import { AppraisalSectionSkeleton } from "./AppraisalSectionSkeleton";

interface SummaryTabProps {
  appraisalId: string;
  appraisal: AppraisalData;
  showLeadership: boolean;
  isHR: boolean;
  isManager: boolean;
  isEmployee: boolean;
  currentUserEmployeeId: string | null;
  /** Optional: called when summary result is available (e.g. for tab indicator dot). */
  onSummaryResult?: (result: SummaryResult) => void;
  /** Incremented when user switches to Summary tab; triggers refetch. */
  refreshKey?: number;
}

export function SummaryTab({
  appraisalId,
  appraisal,
  showLeadership,
  isHR,
  isManager,
  isEmployee,
  currentUserEmployeeId,
  onSummaryResult,
  refreshKey = 0,
}: SummaryTabProps) {
  const [loading, setLoading] = useState(true);
  const [employee, setEmployee] = useState<{
    full_name: string | null;
    employee_id: string;
    division_name: string | null;
  } | null>(null);
  const [cycle, setCycle] = useState<{ name: string; fiscal_year: string } | null>(null);
  const [summaryResult, setSummaryResult] = useState<SummaryResult | null>(null);
  const [standing, setStanding] = useState<SummaryStanding | null>(null);
  const [employeeView, setEmployeeView] = useState<SummaryEmployeeView | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const summaryRes = await fetch(
        `/api/appraisals/${appraisalId}/summary`,
        { cache: "no-store" }
      ).then((r) => (r.ok ? r.json() : null));
      const header = summaryRes && !summaryRes.error ? summaryRes.header : null;

      setEmployee(header?.employee ?? { full_name: appraisal.employeeName, employee_id: appraisal.employee_id, division_name: null });
      setCycle(header?.cycle ?? { name: appraisal.cycleName, fiscal_year: "" });
      if (summaryRes && !summaryRes.error) {
        const { header: _header, standing: st, source: _source, snapshot: _snapshot, employeeView: ev, ...result } = summaryRes;
        setSummaryResult(result as SummaryResult);
        setStanding((st as SummaryStanding | undefined) ?? null);
        setEmployeeView((ev as SummaryEmployeeView | null | undefined) ?? null);
      } else {
        setSummaryResult(null);
        setStanding(null);
        setEmployeeView(null);
      }
    } finally {
      setLoading(false);
    }
  }, [appraisalId, appraisal]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  useEffect(() => {
    const handler = () => loadData();
    window.addEventListener("appraisal-completion-invalidate", handler);
    return () => window.removeEventListener("appraisal-completion-invalidate", handler);
  }, [loadData]);

  const displayResult: SummaryResult = summaryResult ?? {
    components: [],
    totalWeight: 100,
    totalPoints: null,
    overallPct: null,
    overallGrade: null,
    gradeBand: null,
    isManagementTrack: showLeadership,
    perspective: "supervisor",
    complete: false,
    missing: [],
    warnings: [],
  };
  const storedScore = (standing === "OFFICIAL" || standing === "SIGNOFF") && displayResult.totalPoints != null;
  const isEmptyScore = !storedScore && displayResult.components.every((c) => c.actual == null);

  useEffect(() => {
    if (onSummaryResult) onSummaryResult(displayResult);
  }, [displayResult, onSummaryResult]);

  return loading ? (
    <AppraisalSectionSkeleton variant="summary" label="Loading summary…" />
  ) : (
    <SummaryTabContent
      employee={employee}
      cycle={cycle}
      appraisal={appraisal}
      summaryResult={displayResult}
      isEmptyScore={isEmptyScore}
      standing={standing}
      employeeView={employeeView}
    />
  );
}
