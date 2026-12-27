import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireAppraisalReportViewer } from "@/lib/reporting/access";
import { getHRAnalyticsReport, type HRAnalyticsReport } from "@/lib/hr-analytics-data";
import { GRADE_LETTERS, type DistributionBlock } from "@/lib/reporting/analytics";
import { loadReportingCycles, pickReportingCycle } from "@/lib/reporting/cycles";
import { GRADE_BANDS } from "@/lib/summary-calc";
import { CycleChoiceNote, CyclePicker, PopulationRules } from "@/components/reporting/CyclePicker";
import { formatCycleLabel } from "@/lib/midyear-config";

interface PageProps {
  searchParams: Promise<{ cycle?: string }>;
}

const th = "border-b border-ds-border bg-ds-surface px-3 py-2 text-left text-xs font-medium text-ds-text-secondary";
const td = "border-b border-ds-border px-3 py-2 text-[13px] tabular-nums";
const panel = "rounded-ds-panel border border-ds-border bg-ds-background";

const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);

function GradeTable({ block, caption, testId }: { block: DistributionBlock; caption: string; testId: string }) {
  return (
    <table data-stack-table className="mt-2 w-full border-collapse" data-grade-table={testId}>
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th className={th}>Grade</th>
          <th className={th}>Range</th>
          <th className={`${th} text-right`}>Appraisals</th>
          <th className={`${th} text-right`}>Share of {block.graded}</th>
        </tr>
      </thead>
      <tbody>
        {GRADE_LETTERS.map((g) => (
          <tr key={g}>
            <td className={td} data-label="Grade">
              {g} · {GRADE_BANDS[g].label}
            </td>
            <td className={td} data-label="Range">{GRADE_BANDS[g].range}</td>
            <td className={`${td} text-right`} data-label="Appraisals">{block.counts[g]}</td>
            <td className={`${td} text-right`} data-label="Share">{pct(block.percentages[g])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** HR: results for one cycle from official (completed) scores. No rankings, pay or promotion. */
export default async function HRAnalyticsPage({ searchParams }: PageProps) {
  await requireAppraisalReportViewer();
  const params = await searchParams;
  const supabase = createClient();
  const cycles = await loadReportingCycles(supabase);
  const choice = pickReportingCycle(cycles, params.cycle);

  let report: HRAnalyticsReport | null = null;
  let loadError: string | null = null;
  if (choice.cycle) {
    try {
      report = await getHRAnalyticsReport(supabase, cycles, choice.cycle);
    } catch (err) {
      console.error("[hr/analytics] load failed", err instanceof Error ? err.message : err);
      loadError = "Performance analytics could not be loaded.";
    }
  }
  const s = report?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-ds-page-title text-ds-text-primary">Performance analytics</h1>
          <p className="text-muted-foreground">
            Official results for {choice.cycle?.name ?? "the cycle"}: completed appraisals only. Appraisals awaiting finalisation are shown
            separately and are not official.
          </p>
        </div>
        {cycles.length > 0 && <CyclePicker cycles={cycles} choice={choice} />}
      </div>
      <CycleChoiceNote choice={choice} />
      {loadError && <p className="text-[13px] text-ds-error">{loadError}</p>}

      {report && s && (
        <>
          <section className="grid grid-cols-2 gap-px overflow-hidden rounded-ds-panel border border-ds-border bg-ds-border sm:grid-cols-5" aria-label="Population">
            {[
              ["Appraisals counted", s.population.counted],
              ["Completed (official)", s.completed],
              ["Awaiting finalisation", s.awaitingFinalisation],
              ["In progress (no score yet)", s.inProgress],
              ["Completed, no stored score", s.missingScore],
            ].map(([label, value]) => (
              <div key={label} className="bg-ds-background px-4 py-3" data-figure={label}>
                <span className="block text-xs text-ds-text-secondary">{label}</span>
                <span className="block text-xl font-semibold text-ds-text-primary tabular-nums">{value}</span>
              </div>
            ))}
          </section>
          <PopulationRules />

          <section className={panel} aria-labelledby="an-official">
            <h2 id="an-official" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              Official grade distribution · {s.official.graded} completed with a score
            </h2>
            {s.official.graded === 0 ? (
              <p className="px-4 py-3 text-[13px] text-ds-text-secondary">No appraisal in this cycle is complete yet.</p>
            ) : (
              <GradeTable block={s.official} caption="Official grades" testId="official" />
            )}
            <p className="px-4 pb-3 pt-2 text-xs text-ds-text-secondary">
              Grades are the ones stored when each appraisal was signed. Shares are of completed appraisals with a stored score
              {s.missingScore > 0 ? `; ${s.missingScore} completed appraisal(s) have no stored score and are not counted as zero` : ""}.
              {s.derivedGrades > 0 ? ` ${s.derivedGrades} older record(s) had no stored grade, so the grade was taken from the stored total.` : ""}
            </p>
            {s.gradeMismatches.length > 0 && (
              <p className="px-4 pb-3 text-xs text-ds-warning" data-grade-mismatch>
                {s.gradeMismatches.length} record(s) have a stored grade that does not match the stored total; the stored grade is reported.
                Check: {s.gradeMismatches.slice(0, 5).map((id) => (
                  <Link key={id} href={`/appraisals/${id}`} className="mr-1 underline">
                    {id.slice(0, 8)}
                  </Link>
                ))}
              </p>
            )}
          </section>

          <section className={panel} aria-labelledby="an-provisional">
            <h2 id="an-provisional" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              Provisional · awaiting finalisation · {s.provisional.graded}
            </h2>
            {s.provisional.graded === 0 ? (
              <p className="px-4 py-3 text-[13px] text-ds-text-secondary">No appraisal is awaiting finalisation.</p>
            ) : (
              <GradeTable block={s.provisional} caption="Provisional grades" testId="provisional" />
            )}
            <p className="px-4 pb-3 pt-2 text-xs text-ds-text-secondary">
              The score sent for signature. It becomes official when HR completes the appraisal and may still change if the appraisal is
              corrected.
            </p>
          </section>

          <section className={panel} aria-labelledby="an-divisions">
            <h2 id="an-divisions" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              Official grades by division
            </h2>
            <div className="overflow-x-auto">
              <table data-stack-table className="mt-2 w-full border-collapse" data-division-table>
                <thead>
                  <tr>
                    <th className={th}>Division</th>
                    <th className={`${th} text-right`}>Appraisals</th>
                    <th className={`${th} text-right`}>Completed</th>
                    {GRADE_LETTERS.map((g) => (
                      <th key={g} className={`${th} text-right`} title={GRADE_BANDS[g].label}>
                        {g}
                      </th>
                    ))}
                    <th className={`${th} text-right`}>No stored score</th>
                  </tr>
                </thead>
                <tbody>
                  {report.divisions.map((d) => (
                    <tr key={d.divisionId ?? "unassigned"}>
                      <td className={td} data-label="Division">{d.name}</td>
                      <td className={`${td} text-right`} data-label="Appraisals">{d.counted}</td>
                      <td className={`${td} text-right`} data-label="Completed">{d.completed}</td>
                      {GRADE_LETTERS.map((g) => (
                        <td key={g} className={`${td} text-right`} data-label={g}>
                          {d.official[g]}
                        </td>
                      ))}
                      <td className={`${td} text-right`} data-label="No stored score">{d.missingScore}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 pb-3 pt-2 text-xs text-ds-text-secondary">Counts only, in alphabetical order. Divisions are not ranked.</p>
          </section>

          <section className={panel} aria-labelledby="an-trend">
            <h2 id="an-trend" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              By cycle
            </h2>
            <div className="overflow-x-auto">
              <table data-stack-table className="mt-2 w-full border-collapse" data-trend-table>
                <thead>
                  <tr>
                    <th className={th}>Cycle</th>
                    <th className={`${th} text-right`}>Appraisals</th>
                    <th className={`${th} text-right`}>Completed</th>
                    {GRADE_LETTERS.map((g) => (
                      <th key={g} className={`${th} text-right`}>
                        {g}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.trend.map((t) => (
                    <tr key={t.cycleId}>
                      <td className={td} data-label="Cycle">
                        <Link href={`/hr/analytics?cycle=${t.cycleId}`} className="text-ds-accent underline">
                          {formatCycleLabel(t.cycleName)}
                        </Link>
                      </td>
                      <td className={`${td} text-right`} data-label="Appraisals">{t.counted}</td>
                      <td className={`${td} text-right`} data-label="Completed">{t.completed}</td>
                      {GRADE_LETTERS.map((g) => (
                        <td key={g} className={`${td} text-right`} data-label={g}>
                          {t.official.graded === 0 ? "—" : pct(t.official.percentages[g])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 pb-3 pt-2 text-xs text-ds-text-secondary">
              Each row uses only its own cycle&apos;s appraisals. Grade shares are of that cycle&apos;s completed appraisals with a score.
            </p>
          </section>

          <p className="text-xs text-ds-text-secondary">
            Mid-Year Review results are reported separately on the{" "}
            <Link href="/hr/midyear" className="underline">
              Mid-Year Review report
            </Link>{" "}
            and are never included here.
          </p>
        </>
      )}
    </div>
  );
}
