"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { CompetencyAssessmentGrid, type CompetencyGridRow } from "./CompetencyAssessmentGrid";
import { useMidyearCarryForward } from "./workplan/MidyearCarryForward";
import { AppraisalSectionSkeleton } from "./AppraisalSectionSkeleton";

interface Factor {
  id: string;
  name: string;
  description: string | null;
  display_order: number;
  weight: number;
}

interface Rating {
  factor_id: string;
  self_rating_code: string | null;
  manager_rating_code: string | null;
  self_comments: string | null;
  manager_comments: string | null;
  weight?: number | null;
}

interface RatingScale {
  code: string;
  label: string;
  factor: number;
}

interface CoreCompetenciesSectionProps {
  /** Appraisal status; only affects which comment fields are displayed. */
  appraisalStatus?: string | null;
  appraisalId: string;
  canEditSelfRatings: boolean;
  canEditManagerRatings: boolean;
  /** When true (e.g. draft), weight column is editable. */
  canEditWeights?: boolean;
  /** Optional: notify parent when dirty state changes (for tab navigation guard). */
  onDirtyChange?: (dirty: boolean) => void;
  /** Optional: register save function for parent (e.g. unsaved-changes modal Save). */
  registerSave?: (save: (() => Promise<void>) | null) => void;
}

/** Get factor from rating scale (1-10 codes). Row score = weight × factor. */
function getFactorFromScale(code: string | null, scale: { code: string; factor: number }[]): number {
  if (!code) return 0;
  return scale.find((s) => s.code === code)?.factor ?? 0;
}

export function CoreCompetenciesSection({
  appraisalStatus,
  appraisalId,
  canEditSelfRatings,
  canEditManagerRatings,
  canEditWeights = false,
  onDirtyChange,
  registerSave,
}: CoreCompetenciesSectionProps) {
  const [isDirty, setIsDirty] = useState(false);
  useUnsavedChanges(isDirty);
  const midyearRatings = useMidyearCarryForward(appraisalId, canEditSelfRatings && (appraisalStatus ?? "").toUpperCase() === "SELF_ASSESSMENT");

  const [factors, setFactors] = useState<Factor[]>([]);
  const [ratings, setRatings] = useState<Map<string, Rating>>(new Map());
  const [ratingScale, setRatingScale] = useState<RatingScale[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/appraisals/${appraisalId}/factor-ratings`);
      const data = await res.json();
      const factorData = res.ok && Array.isArray(data?.factors) ? data.factors : [];

      setFactors(
        factorData
          .filter((f: { category_type?: string | null }) => f.category_type === "core")
          .map((f: { id: string; name: string; description: string | null; display_order: number; weight?: number }) => ({
            id: f.id,
            name: f.name,
            description: f.description ?? null,
            display_order: f.display_order ?? 0,
            weight: Number(f.weight) || 0,
          }))
      );

      setRatingScale(res.ok && Array.isArray(data?.ratingScale) ? data.ratingScale : []);

      const ratingData = res.ok && Array.isArray(data?.ratings) ? data.ratings : [];
      const ratingsMap = new Map<string, Rating>();
      for (const r of ratingData) {
        ratingsMap.set(r.factor_id, {
          factor_id: r.factor_id,
          self_rating_code: r.self_rating_code ?? null,
          manager_rating_code: r.manager_rating_code ?? null,
          self_comments: r.self_comments ?? null,
          manager_comments: r.manager_comments ?? null,
          weight: r.weight != null ? Number(r.weight) : null,
        });
      }
      setRatings(ratingsMap);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [appraisalId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateRating = useCallback(
    (factorId: string, field: keyof Rating, value: string | null | number) => {
      setRatings((prev) => {
        const newMap = new Map(prev);
        const existing = newMap.get(factorId) ?? {
          factor_id: factorId,
          self_rating_code: null,
          manager_rating_code: null,
          self_comments: null,
          manager_comments: null,
        };
        newMap.set(factorId, { ...existing, [field]: value });
        return newMap;
      });
      setIsDirty(true);
      onDirtyChange?.(true);
    },
    [onDirtyChange]
  );

  const saveRatings = useCallback(async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setSaveSuccess(false);
    try {
      const ratingsPayload = factors.map((factor) => {
        const r = ratings.get(factor.id);
        const effectiveWeight = r?.weight != null ? r.weight : factor.weight ?? null;
        return {
          factor_id: factor.id,
          self_rating_code: r?.self_rating_code ?? null,
          manager_rating_code: r?.manager_rating_code ?? null,
          self_comments: r?.self_comments ?? null,
          manager_comments: r?.manager_comments ?? null,
          ...(effectiveWeight !== undefined && effectiveWeight !== null ? { weight: effectiveWeight } : {}),
        };
      });
      const res = await fetch(`/api/appraisals/${appraisalId}/factor-ratings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ratings: ratingsPayload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save ratings");
      setIsDirty(false);
      onDirtyChange?.(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
      window.dispatchEvent(new CustomEvent("appraisal-completion-invalidate"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save ratings");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [appraisalId, ratings, factors]);

  const canEdit = canEditSelfRatings || canEditManagerRatings || canEditWeights;

  useEffect(() => {
    if (!registerSave) return;
    registerSave(canEdit ? saveRatings : null);
    return () => registerSave(null);
  }, [registerSave, canEdit, saveRatings]);
  const totalWeight = factors.reduce(
    (sum, factor) => sum + (ratings.get(factor.id)?.weight != null ? Number(ratings.get(factor.id)!.weight) : factor.weight ?? 0),
    0
  );
  const weightValid = !canEditWeights || Math.abs(totalWeight - 100) < 0.01;
  const saveDisabled = saving || (canEditWeights && !weightValid);

  if (loading) {
    return <AppraisalSectionSkeleton variant="competency" label="Loading core competencies…" />;
  }

  const rows: CompetencyGridRow[] = factors.map((factor) => {
    const rating = ratings.get(factor.id);
    const effectiveWeight = rating?.weight != null ? rating.weight : factor.weight ?? 0;
    const code = rating?.manager_rating_code ?? rating?.self_rating_code ?? null;
    const factorVal = getFactorFromScale(code, ratingScale);
    const rowScore = effectiveWeight * factorVal;
    return {
      id: factor.id,
      name: factor.name,
      description: factor.description,
      weight: effectiveWeight,
      selfRating: rating?.self_rating_code ?? null,
      managerRating: rating?.manager_rating_code ?? null,
      selfComments: rating?.self_comments ?? null,
      managerComments: rating?.manager_comments ?? null,
      score: code != null ? rowScore.toFixed(1) : null,
    };
  });

  const coreTotal = factors.reduce((sum, factor) => {
    const rating = ratings.get(factor.id);
    const effectiveWeight = rating?.weight != null ? rating.weight : factor.weight ?? 0;
    const code = rating?.manager_rating_code ?? rating?.self_rating_code ?? null;
    const factorVal = getFactorFromScale(code, ratingScale);
    return sum + effectiveWeight * factorVal;
  }, 0);

  return (
    <CompetencyAssessmentGrid
      workflowStatus={appraisalStatus}
      midyearRatings={midyearRatings}
      title="Core Competencies"
      subtitle={
        <>
          Value-based and soft skill competencies
          {canEditWeights && factors.length > 0 && (
            <span className={`ml-2 ${weightValid ? "text-ds-success" : "text-ds-error"}`}>
              — Total weight: {totalWeight}%. Must equal 100%.
            </span>
          )}
        </>
      }
      factorLabel="Competency"
      emptyMessage="No core competency factors configured. Contact HR to set up evaluation factors."
      rows={rows}
      canEdit={canEdit}
      canEditSelfRatings={canEditSelfRatings}
      canEditManagerRatings={canEditManagerRatings}
      canEditWeights={canEditWeights}
      onChange={updateRating}
      onSave={saveRatings}
      saveDisabled={saveDisabled}
      saving={saving}
      error={error}
      saveSuccess={saveSuccess}
      totalWeight={totalWeight}
      totalScore={coreTotal > 0 ? coreTotal.toFixed(1) : null}
    />
  );
}
