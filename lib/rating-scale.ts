/**
 * The 1-10 competency rating scale. Labels and factors are the rating_scale rows of migration 0054; every label
 * shown for a rating (dropdowns, legends, PDF) comes from here. The scoring factors belong to the engine
 * (lib/summary-calc.ts) and must stay code ÷ 10.
 */

export const RATING_LABELS: Record<number, string> = {
  1: "Far below expectations",
  2: "Far below expectations",
  3: "Below expectations",
  4: "Below expectations",
  5: "Approaching expectations",
  6: "Meets expectations",
  7: "Meets expectations well",
  8: "Exceeds expectations",
  9: "Highly exceeds expectations",
  10: "Exceptional performance",
};

export interface RatingLegendBand {
  /** First code of the band. */
  from: number;
  /** "1–2" or "5". */
  range: string;
  /** Short label: "Far below", "Meets well", "Exceptional". */
  label: string;
}

const shortLabel = (label: string) => label.replace(/ expectations/, "").replace(/ performance$/, "");

/** Consecutive codes with the same label form one band. */
export const RATING_LEGEND: readonly RatingLegendBand[] = (() => {
  const bands: { from: number; to: number; label: string }[] = [];
  for (let code = 1; code <= 10; code++) {
    const last = bands[bands.length - 1];
    if (last && last.label === RATING_LABELS[code]) last.to = code;
    else bands.push({ from: code, to: code, label: RATING_LABELS[code] });
  }
  return bands.map((b) => ({
    from: b.from,
    range: b.from === b.to ? String(b.from) : `${b.from}–${b.to}`,
    label: shortLabel(b.label),
  }));
})();
