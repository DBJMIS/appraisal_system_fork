"use client";

import { useEffect, useState } from "react";
import type { MidyearCarryForward } from "@/lib/midyear-final-review-context";
import { formatCheckInDate } from "@/lib/midyear-config";
import { MIDYEAR_BUTTON } from "@/components/appraisal/checkins/MidyearReviewWorkspace";
import { ConfirmActionDialog } from "@/components/appraisal/ConfirmActionDialog";

/** The employee's own completed Mid-Year inputs, or null while loading, when off, or on any failure. */
export function useMidyearCarryForward(appraisalId: string, enabled: boolean): MidyearCarryForward | null {
  const [data, setData] = useState<MidyearCarryForward | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(`/api/appraisals/${appraisalId}/midyear-carry-forward`)
      .then(async (res) => (res.ok ? ((await res.json()) as MidyearCarryForward) : null))
      .then((d) => {
        if (!cancelled) setData(d?.available ? d : null);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [appraisalId, enabled]);
  return enabled ? data : null;
}

export interface CarryForwardCandidate {
  id: string;
  label: string;
  /** The Mid-Year value as it will appear in the field. */
  value: string;
}

/**
 * "Use my Mid-Year …" for the employee's Final Review: previews what will be copied, copies only into blank
 * fields on confirmation, and leaves saving to the section's own Save. Existing entries are never replaced.
 */
export function MidyearCarryForwardAction({
  carryForward,
  noun,
  saveLabel,
  candidates,
  kept,
  onApply,
}: {
  carryForward: MidyearCarryForward;
  /** "figures" or "ratings". */
  noun: string;
  /** The section's save button label, e.g. "Save Assessment". */
  saveLabel: string;
  candidates: CarryForwardCandidate[];
  /** Fields that already have an annual entry and will not be changed. */
  kept: { id: string; label: string }[];
  onApply: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [applied, setApplied] = useState(0);
  const source = `your Mid-Year Review${carryForward.completedAt ? ` (completed ${formatCheckInDate(carryForward.completedAt)})` : ""}`;

  if (candidates.length === 0 && applied === 0) return null;
  return (
    <div data-midyear-carry-forward className="flex flex-col gap-1">
      {candidates.length > 0 && (
        <button type="button" data-carry-forward-open onClick={() => setOpen(true)} className={MIDYEAR_BUTTON.secondary}>
          Use my Mid-Year {noun} ({candidates.length})
        </button>
      )}
      {applied > 0 && (
        <p data-carry-forward-applied role="status" className="text-[11px] text-ds-text-secondary">
          {applied} {applied === 1 ? noun.replace(/s$/, "") : noun} copied from {source}. Check each one against your full-year
          result, then {saveLabel}.
        </p>
      )}
      <ConfirmActionDialog
        open={open}
        onOpenChange={setOpen}
        dataAttr="carry-forward"
        title={`Copy your Mid-Year ${noun}?`}
        description={
          <>
            These are the {noun} you entered in {source}. They are copied only where your Final Review entry is blank, as a starting
            point: they are not verified annual results, and nothing is saved until you choose {saveLabel}.
          </>
        }
        confirmLabel={`Copy ${candidates.length}`}
        onConfirm={async () => {
          onApply(candidates.map((c) => c.id));
          setApplied(candidates.length);
          setOpen(false);
        }}
      >
        <div data-carry-forward-preview className="space-y-3 text-[12px]">
          <div>
            <div className="font-semibold">Will be copied</div>
            <ul className="mt-1 space-y-0.5">
              {candidates.map((c) => (
                <li key={c.id} className="flex justify-between gap-3">
                  <span className="truncate">{c.label}</span>
                  <span className="shrink-0 font-medium">{c.value}</span>
                </li>
              ))}
            </ul>
          </div>
          {kept.length > 0 && (
            <div>
              <div className="font-semibold">Already entered — not changed</div>
              <ul className="mt-1 space-y-0.5 text-ds-text-secondary">
                {kept.map((k) => (
                  <li key={k.id}>{k.label}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </ConfirmActionDialog>
    </div>
  );
}
