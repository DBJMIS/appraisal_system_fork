import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireAppraisalReportViewer } from "@/lib/reporting/access";
import { statusLabel } from "@/lib/appraisal-access";
import { reminderToday } from "@/lib/appraisal-reminder-policy";
import { loadReportingCycles, pickReportingCycle } from "@/lib/reporting/cycles";
import { employeeName, loadCyclePopulation, loadFormalCheckIns, type CyclePopulation } from "@/lib/reporting/population";
import {
  buildOperationsSummary,
  drillTitle,
  parseDrillKey,
  recordsFor,
  type OperationsSummary,
} from "@/lib/reporting/operations";
import { CycleChoiceNote, CyclePicker, PopulationRules } from "@/components/reporting/CyclePicker";
import { formatDisplayDate } from "@/lib/display-date";

interface PageProps {
  searchParams: Promise<{ cycle?: string; drill?: string }>;
}

const th = "border-b border-ds-border bg-ds-surface px-3 py-2 text-left text-xs font-medium text-ds-text-secondary";
const td = "border-b border-ds-border px-3 py-2 text-[13px] tabular-nums";
const panel = "rounded-ds-panel border border-ds-border bg-ds-background";
const WORKLOAD_ROWS = 25;

function drillHref(cycleId: string, drill: string) {
  return `/hr/operations?${new URLSearchParams({ cycle: cycleId, drill }).toString()}#records`;
}

function Figure({ label, value, href, sub }: { label: string; value: string | number; href?: string; sub?: string }) {
  const body = (
    <>
      <span className="block text-xs text-ds-text-secondary">{label}</span>
      <span className="block text-xl font-semibold text-ds-text-primary tabular-nums">{value}</span>
      {sub ? <span className="block text-xs text-ds-text-secondary">{sub}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} className="block bg-ds-background px-4 py-3 hover:bg-ds-surface" data-figure={label}>
      {body}
    </Link>
  ) : (
    <div className="bg-ds-background px-4 py-3" data-figure={label}>
      {body}
    </div>
  );
}

/** HR: where every appraisal in one cycle stands. Read-only; each figure opens the records it counts. */
export default async function HrOperationsPage({ searchParams }: PageProps) {
  await requireAppraisalReportViewer();
  const params = await searchParams;
  const supabase = createClient();
  const cycles = await loadReportingCycles(supabase);
  const choice = pickReportingCycle(cycles, params.cycle);
  const today = reminderToday(new Date());

  let pop: CyclePopulation | null = null;
  let summary: OperationsSummary | null = null;
  let formalCheckIns: { appraisal_id: string; status: string }[] = [];
  let loadError: string | null = null;
  if (choice.cycle) {
    try {
      pop = await loadCyclePopulation(supabase, choice.cycle);
      formalCheckIns = await loadFormalCheckIns(supabase, pop.counted.map((a) => a.id));
      summary = buildOperationsSummary(pop, { today, formalCheckIns });
    } catch (err) {
      console.error("[hr/operations] load failed", err instanceof Error ? err.message : err);
      loadError = "The operations figures could not be loaded. Nothing has been changed.";
    }
  }
  const drill = parseDrillKey(params.drill);
  const cycleId = choice.cycle?.id ?? "";
  const records = pop && drill ? recordsFor(drill, pop, { today, formalCheckIns }) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-ds-page-title text-ds-text-primary">HR operations</h1>
          <p className="text-muted-foreground">
            Where every appraisal in {choice.cycle?.name ?? "the cycle"} stands. Select a figure to list the appraisals it counts.
          </p>
        </div>
        {cycles.length > 0 && <CyclePicker cycles={cycles} choice={choice} />}
      </div>
      <CycleChoiceNote choice={choice} />
      {loadError && <p className="text-[13px] text-ds-error">{loadError}</p>}

      {pop && summary && (
        <>
          <section aria-labelledby="ops-population">
            <h2 id="ops-population" className="mb-2 text-[13px] font-semibold text-ds-text-primary">
              Appraisals in the cycle
            </h2>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-ds-panel border border-ds-border bg-ds-border sm:grid-cols-4 xl:grid-cols-7">
              <Figure label="Counted" value={summary.population.counted} href={drillHref(cycleId, "counted")} sub="Not cancelled" />
              <Figure
                label="Completed"
                value={summary.completion.completed}
                href={drillHref(cycleId, "completed")}
                sub={summary.completion.rate != null ? `${summary.completion.rate.toFixed(1)}% of ${summary.completion.denominator}` : "No appraisals"}
              />
              <Figure label="Overdue steps" value={summary.overdue.length} href={drillHref(cycleId, "overdue")} sub="Open cycle only" />
              <Figure label="Employees no longer active" value={summary.population.leavers} href={drillHref(cycleId, "leavers")} sub="Still counted" />
              <Figure label="Cancelled" value={summary.population.cancelled} href={drillHref(cycleId, "cancelled")} sub="Not counted" />
              <Figure
                label="No appraisal created"
                value={summary.population.notCreated ?? "—"}
                href={summary.population.notCreated != null ? drillHref(cycleId, "not_created") : undefined}
                sub={summary.population.notCreated != null ? "Active employees, not counted" : "Open cycle only"}
              />
              <Figure label="No supervisor" value={summary.missingSupervisor} href={drillHref(cycleId, "missing_supervisor")} sub="Open appraisals" />
            </div>
          </section>

          <PopulationRules />

          <section className={panel} aria-labelledby="ops-stages">
            <h2 id="ops-stages" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              By stage · {summary.population.counted} appraisals
            </h2>
            <table data-stack-table className="mt-2 w-full border-collapse" data-stage-table>
              <thead>
                <tr>
                  <th className={th}>Stage</th>
                  <th className={`${th} text-right`}>Appraisals</th>
                </tr>
              </thead>
              <tbody>
                {summary.stages.map((s) => (
                  <tr key={s.key}>
                    <td className={td} data-label="Stage">
                      <Link href={drillHref(cycleId, `stage:${s.key}`)} className="text-ds-accent underline">
                        {s.label}
                      </Link>
                    </td>
                    <td className={`${td} text-right`} data-label="Appraisals">{s.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className={panel} aria-labelledby="ops-deadlines">
            <h2 id="ops-deadlines" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              Deadlines
            </h2>
            {summary.deadlines.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-ds-text-secondary">This cycle has no configured due dates.</p>
            ) : (
              <table data-stack-table className="mt-2 w-full border-collapse">
                <thead>
                  <tr>
                    <th className={th}>Deadline</th>
                    <th className={th}>Due</th>
                    <th className={`${th} text-right`}>Days remaining</th>
                    <th className={`${th} text-right`}>Still outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.deadlines.map((d) => (
                    <tr key={d.key}>
                      <td className={td} data-label="Deadline">{d.label}</td>
                      <td className={td} data-label="Due">{formatDisplayDate(d.dueDate)}</td>
                      <td className={`${td} text-right`} data-label="Days remaining">{d.daysRemaining < 0 ? `${-d.daysRemaining} overdue` : d.daysRemaining}</td>
                      <td className={`${td} text-right`} data-label="Still outstanding">
                        <Link href={drillHref(cycleId, `deadline:${d.key}`)} className="text-ds-accent underline">
                          {d.outstanding}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="px-4 pb-3 pt-2 text-xs text-ds-text-secondary">
              Outstanding steps follow the reminder rules: only an open cycle has outstanding steps.
            </p>
          </section>

          <section className={panel} aria-labelledby="ops-workload">
            <h2 id="ops-workload" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              Supervisor workload · {summary.workload.length} supervisors
            </h2>
            {summary.workload.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-ds-text-secondary">No supervisor is recorded on any appraisal in this cycle.</p>
            ) : (
              <div className="overflow-x-auto">
                <table data-stack-table className="mt-2 w-full border-collapse">
                  <thead>
                    <tr>
                      <th className={th}>Supervisor</th>
                      <th className={`${th} text-right`}>Appraisals</th>
                      <th className={`${th} text-right`}>Awaiting the supervisor</th>
                      <th className={`${th} text-right`}>Overdue with the supervisor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.workload.slice(0, WORKLOAD_ROWS).map((w) => (
                      <tr key={w.managerId}>
                        <td className={td} data-label="Supervisor">
                          <Link href={drillHref(cycleId, `supervisor:${w.managerId}`)} className="text-ds-accent underline">
                            {employeeName(pop!, w.managerId)}
                          </Link>
                        </td>
                        <td className={`${td} text-right`} data-label="Appraisals">{w.total}</td>
                        <td className={`${td} text-right`} data-label="Awaiting the supervisor">{w.awaitingAction}</td>
                        <td className={`${td} text-right`} data-label="Overdue with the supervisor">{w.overdue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {summary.workload.length > WORKLOAD_ROWS && (
              <p className="px-4 pb-3 pt-2 text-xs text-ds-text-secondary">
                Showing the {WORKLOAD_ROWS} supervisors with the most appraisals awaiting them.
              </p>
            )}
          </section>

          <section className={`${panel} px-4 py-3 text-[13px]`} aria-labelledby="ops-exceptions">
            <h2 id="ops-exceptions" className="font-semibold text-ds-text-primary">
              Exceptions
            </h2>
            <p className="mt-1 text-ds-text-secondary">
              Synchronisation, e-signature, correction, notification and other exceptions for this cycle are listed with who resolves them on{" "}
              <Link href={`/admin/appraisals/exceptions?cycle=${cycleId}`} className="text-ds-accent underline">
                Workflow exceptions
              </Link>
              .
            </p>
          </section>

          {drill && (
            <section id="records" className={panel} aria-labelledby="ops-records" data-drill={drill}>
              <div className="flex items-center justify-between px-4 pt-3">
                <h2 id="ops-records" className="text-[13px] font-semibold text-ds-text-primary">
                  {drillTitle(drill, drill.startsWith("supervisor:") ? employeeName(pop, drill.slice(11)) : undefined)} · {records.length}
                </h2>
                <span className="flex gap-3">
                  <a
                    href={`/api/hr/reports/export?${new URLSearchParams({ report: "operations", cycle: cycleId, drill }).toString()}`}
                    className="text-xs text-ds-accent underline"
                    data-export-link
                  >
                    Download CSV
                  </a>
                  <Link href={`/hr/operations?cycle=${cycleId}`} className="text-xs text-ds-accent underline">
                    Close
                  </Link>
                </span>
              </div>
              {records.length === 0 ? (
                <p className="px-4 py-3 text-[13px] text-ds-text-secondary">No records.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table data-stack-table className="mt-2 w-full border-collapse">
                    <thead>
                      <tr>
                        <th className={th}>Employee</th>
                        <th className={th}>Status</th>
                        <th className={th}>Supervisor</th>
                        <th className={th}>Note</th>
                        <th className={th}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((r) => (
                        <tr key={`${r.appraisalId ?? "none"}-${r.employeeId}-${r.note ?? ""}`}>
                          <td className={td} data-label="Employee">{employeeName(pop!, r.employeeId)}</td>
                          <td className={td} data-label="Status">{r.status ? statusLabel(r.status) : "—"}</td>
                          <td className={td} data-label="Supervisor">{employeeName(pop!, r.managerId)}</td>
                          <td className={td} data-label="Note">{r.note ?? ""}</td>
                          <td className={td} data-label="Action">
                            {r.appraisalId ? (
                              <Link href={`/appraisals/${r.appraisalId}`} className="text-ds-accent underline">
                                Open
                              </Link>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
