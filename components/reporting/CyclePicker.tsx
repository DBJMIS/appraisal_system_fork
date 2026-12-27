import type { CycleChoice, ReportingCycle } from "@/lib/reporting/cycles";
import { POPULATION_RULES } from "@/lib/reporting/population";
import { formatCycleLabel } from "@/lib/midyear-config";

/** GET form: every report is for one cycle, chosen here. Extra params (filters) are kept. */
export function CyclePicker({
  cycles,
  choice,
  keep = {},
}: {
  cycles: ReportingCycle[];
  choice: CycleChoice;
  keep?: Record<string, string | null | undefined>;
}) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-2" data-cycle-picker>
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label className="space-y-1 text-xs text-ds-text-secondary">
        <span className="block">Cycle</span>
        <select
          name="cycle"
          defaultValue={choice.cycle?.id ?? ""}
          className="flex h-10 min-w-[200px] rounded-ds-control border border-ds-border-control bg-ds-background px-3 py-2 text-sm text-ds-text-primary"
        >
          {cycles.map((c) => (
            <option key={c.id} value={c.id}>
              {formatCycleLabel(c.name)}
              {String(c.status ?? "").toLowerCase() === "open" ? " (open)" : ""}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="inline-flex h-10 items-center rounded-ds-button border border-ds-border-strong bg-ds-background px-4 text-sm font-medium text-ds-text-primary hover:bg-ds-surface">
        Apply
      </button>
    </form>
  );
}

export function CycleChoiceNote({ choice }: { choice: CycleChoice }) {
  if (!choice.cycle) return <p className="text-[13px] text-ds-text-secondary">No appraisal cycle exists yet.</p>;
  if (choice.requestedNotFound) {
    return <p className="text-[13px] text-ds-warning">That cycle was not found; showing {formatCycleLabel(choice.cycle.name)} instead.</p>;
  }
  return null;
}

export function PopulationRules() {
  return (
    <details className="rounded-ds-panel border border-ds-border bg-ds-background px-4 py-3 text-[13px]" data-population-rules>
      <summary className="cursor-pointer font-medium text-ds-text-primary">Who these figures count</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-ds-text-secondary">
        {POPULATION_RULES.map((r) => (
          <li key={r.key}>{r.text}</li>
        ))}
      </ul>
    </details>
  );
}
