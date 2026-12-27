import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { resolveAppraisalTargets } from "@/lib/appraisal-generator";
import { statusLabel } from "@/lib/appraisal-access";
import { reminderToday } from "@/lib/appraisal-reminder-policy";
import {
  countByCategory,
  EXCEPTION_CATEGORIES,
  EXCEPTION_KINDS,
  filterExceptions,
  HR_LABELS,
  loadOperationalExceptions,
  MIS_LABELS,
  parseExceptionFilters,
  type ExceptionCategory,
  type OperationalException,
} from "@/lib/operational-exceptions";
import { requireAppraisalReportViewer } from "@/lib/reporting/access";
import { isOpenCycle, loadReportingCycles, pickReportingCycle } from "@/lib/reporting/cycles";
import { CycleChoiceNote, CyclePicker } from "@/components/reporting/CyclePicker";

interface PageProps {
  searchParams: Promise<Record<string, string | undefined>>;
}

const th = "border-b border-ds-border bg-ds-surface px-3 py-2 text-left text-xs font-medium text-ds-text-secondary";
const td = "border-b border-ds-border px-3 py-2 align-top text-[13px]";
const select = "flex h-9 rounded-md border border-input bg-background px-3 py-2 text-sm";

/** HR: everything in one cycle that needs a manual decision. Read-only; every fix is made from the record itself. */
export default async function WorkflowExceptionsPage({ searchParams }: PageProps) {
  await requireAppraisalReportViewer();
  const params = await searchParams;
  const supabase = createClient();
  const cycles = await loadReportingCycles(supabase);
  const choice = pickReportingCycle(cycles, params.cycle);
  const filters = parseExceptionFilters(params);

  let hrmisNote: string | null = null;
  let hrmisSupervisor: Map<string, string | null> | null = null;
  if (isOpenCycle(choice.cycle)) {
    try {
      const { targets } = await resolveAppraisalTargets(supabase);
      hrmisSupervisor = new Map(targets.map((t) => [t.employee_id, t.manager_employee_id]));
    } catch (err) {
      console.error("[workflow-exceptions] HRMIS unavailable", err instanceof Error ? err.message : err);
      hrmisNote = "HRMIS could not be read, so supervisors were not compared with HRMIS.";
    }
  }

  let rows: OperationalException[] = [];
  let notes: string[] = [];
  let loadError: string | null = null;
  const names = new Map<string, string>();
  if (choice.cycle) {
    try {
      const { data: cycleRow } = await supabase.from("appraisal_cycles").select("midyear_scoring_enabled").eq("id", choice.cycle.id).maybeSingle();
      const loaded = await loadOperationalExceptions(
        supabase,
        { ...choice.cycle, midyear_scoring_enabled: (cycleRow as { midyear_scoring_enabled?: boolean | null } | null)?.midyear_scoring_enabled ?? null },
        { hrmisSupervisor, now: new Date(), today: reminderToday(new Date()) }
      );
      rows = loaded.rows;
      notes = loaded.notes;
      const ids = [...new Set(rows.map((r) => r.employeeId).filter((x): x is string => !!x))];
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase.from("employees").select("employee_id, full_name").in("employee_id", ids.slice(i, i + 200));
        for (const e of data ?? []) names.set(e.employee_id, e.full_name ?? e.employee_id);
      }
    } catch (err) {
      console.error("[workflow-exceptions] load failed", err instanceof Error ? err.message : err);
      loadError = "The exceptions report could not be loaded. Nothing has been changed.";
    }
  }

  const counts = countByCategory(rows);
  const shown = filterExceptions(rows, filters, names);
  const exportQuery = new URLSearchParams(
    Object.entries({ cycle: choice.cycle?.id, category: filters.category, hr: filters.hr, mis: filters.mis, q: filters.q || null }).filter(
      (e): e is [string, string] => !!e[1]
    )
  ).toString();

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-ds-page-title text-ds-text-primary">Workflow exceptions</h1>
          <p className="text-ds-text-secondary">
            Records in {choice.cycle?.name ?? "the cycle"} that need someone to act. This report changes nothing; open the record to act.
          </p>
        </div>
        {cycles.length > 0 && <CyclePicker cycles={cycles} choice={choice} />}
      </div>
      <CycleChoiceNote choice={choice} />
      {hrmisNote && <p className="text-[13px] text-ds-text-secondary">{hrmisNote}</p>}
      {notes.map((n) => (
        <p key={n} className="text-[13px] text-ds-text-secondary">
          {n}
        </p>
      ))}
      {loadError && <p className="text-[13px] text-ds-error">{loadError}</p>}

      {choice.cycle && !loadError && (
        <>
          <nav aria-label="Exception categories" className="flex flex-wrap gap-2 text-[13px]" data-exception-categories>
            {(Object.keys(EXCEPTION_CATEGORIES) as ExceptionCategory[]).map((c) => {
              const active = filters.category === c;
              const q = new URLSearchParams({ cycle: choice.cycle!.id, ...(active ? {} : { category: c }) });
              return (
                <Link
                  key={c}
                  href={`/admin/appraisals/exceptions?${q.toString()}`}
                  aria-current={active ? "true" : undefined}
                  className={`rounded-full border px-3 py-1 ${active ? "border-ds-accent bg-ds-surface font-medium" : "border-ds-border"}`}
                >
                  {EXCEPTION_CATEGORIES[c]} · {counts[c]}
                </Link>
              );
            })}
          </nav>

          <form method="get" className="flex flex-wrap items-end gap-2" data-exception-filters>
            <input type="hidden" name="cycle" value={choice.cycle.id} />
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Category</span>
              <select name="category" defaultValue={filters.category ?? ""} className={select}>
                <option value="">All</option>
                {(Object.keys(EXCEPTION_CATEGORIES) as ExceptionCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {EXCEPTION_CATEGORIES[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">HR can resolve</span>
              <select name="hr" defaultValue={filters.hr ?? ""} className={select}>
                <option value="">Any</option>
                {Object.entries(HR_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">MIS needed</span>
              <select name="mis" defaultValue={filters.mis ?? ""} className={select}>
                <option value="">Any</option>
                {Object.entries(MIS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              <span className="block">Search</span>
              <input name="q" type="search" defaultValue={filters.q} placeholder="Name or problem" className={`${select} w-48`} />
            </label>
            <button type="submit" className="h-9 rounded-md border border-input px-3 text-sm">
              Apply
            </button>
            <a href={`/api/hr/reports/export?report=exceptions&${exportQuery}`} className="h-9 rounded-md border border-input px-3 py-2 text-sm" data-export-link>
              Download CSV
            </a>
          </form>

          <p className="text-[13px] text-ds-text-secondary" data-exception-count>
            {shown.length} of {rows.length} exception{rows.length === 1 ? "" : "s"}
          </p>
          {shown.length === 0 ? (
            <p className="text-[13px] text-ds-text-secondary">{rows.length === 0 ? "No exceptions found." : "No exceptions match these filters."}</p>
          ) : (
            <div className="overflow-x-auto rounded-ds-panel border border-ds-border bg-ds-background">
              <table data-stack-table className="w-full border-collapse" data-workflow-exceptions>
                <thead>
                  <tr>
                    <th className={th}>Record</th>
                    <th className={th}>Problem</th>
                    <th className={th}>Who resolves it</th>
                    <th className={th}>What to do</th>
                    <th className={th}>HR can resolve</th>
                    <th className={th}>MIS needed</th>
                    <th className={th}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => {
                    const info = EXCEPTION_KINDS[r.kind];
                    return (
                      <tr key={`${r.kind}-${r.appraisalId ?? r.employeeId ?? i}-${i}`} data-exception-kind={r.kind}>
                        <td className={`${td} max-w-[14rem] whitespace-normal`} data-label="Record">
                          {r.employeeId ? names.get(r.employeeId) ?? r.employeeId : "Employee synchronisation"}
                          {r.status ? <span className="block text-xs text-ds-text-secondary">{statusLabel(r.status)}</span> : null}
                        </td>
                        <td className={`${td} max-w-[16rem] whitespace-normal`} data-label="Problem">
                          {info.label}
                          <span className="block text-xs text-ds-text-secondary">{EXCEPTION_CATEGORIES[info.category]}</span>
                          {r.detail ? <span className="block text-xs text-ds-text-secondary">{r.detail}</span> : null}
                        </td>
                        <td className={`${td} whitespace-normal`} data-label="Who resolves it">{info.owner}</td>
                        <td className={`${td} max-w-[18rem] whitespace-normal`} data-label="What to do">{info.action}</td>
                        <td className={`${td} whitespace-normal`} data-label="HR can resolve">{HR_LABELS[info.hr]}</td>
                        <td className={`${td} whitespace-normal`} data-label="MIS needed">{MIS_LABELS[info.mis]}</td>
                        <td className={td} data-label="Action">
                          {r.appraisalId ? (
                            <Link href={`/appraisals/${r.appraisalId}`} className="text-ds-text-primary underline">
                              Open
                            </Link>
                          ) : r.kind === "APPRAISAL_NOT_CREATED" ? (
                            <Link href="/admin/appraisals/create-missing" className="text-ds-text-primary underline">
                              Create missing
                            </Link>
                          ) : r.kind === "SYNC_RUN_FAILED" || r.kind === "SYNC_DEACTIVATION_HELD" ? (
                            <Link href="/admin" className="text-ds-text-primary underline">
                              HR Administration (Employee sync tab)
                            </Link>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
