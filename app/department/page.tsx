import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, isPlaceholderUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { statusLabel } from "@/lib/appraisal-access";
import { getDepartmentStaffHeadedBy } from "@/lib/dynamics-org-service";
import { loadScoreStandings } from "@/lib/official-scores";
import { loadReportingCycles, pickReportingCycle } from "@/lib/reporting/cycles";
import { loadDepartmentOverview, type DepartmentOverview } from "@/lib/reporting/department";
import { GRADE_BANDS } from "@/lib/summary-calc";
import { CycleChoiceNote, CyclePicker } from "@/components/reporting/CyclePicker";
import { PageHeader } from "@/components/ui/page-header";
import { formatCycleLabel } from "@/lib/midyear-config";

interface PageProps {
  searchParams: Promise<{ cycle?: string }>;
}

const th = "border-b border-ds-border bg-ds-surface px-3 py-2 text-left text-xs font-medium text-ds-text-secondary";
const td = "border-b border-ds-border px-3 py-2 text-[13px]";
const panel = "rounded-ds-panel border border-ds-border bg-ds-background";

/**
 * Head of Department: the appraisals in their HRMIS departments for one cycle. Read-only; the people listed are
 * the ones the user can already open as Head of Department.
 */
export default async function DepartmentOverviewPage({ searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!user || isPlaceholderUser(user)) redirect("/dashboard");
  const params = await searchParams;
  const supabase = createClient();
  const cycles = await loadReportingCycles(supabase);
  const choice = pickReportingCycle(cycles, params.cycle);

  let overview: DepartmentOverview | null = null;
  let loadError: string | null = null;
  if (choice.cycle && user.employee_id) {
    try {
      overview = await loadDepartmentOverview(supabase, user.employee_id, choice.cycle, {
        loadStaff: async (head) => {
          const { departmentIds, staff } = await getDepartmentStaffHeadedBy(head);
          return {
            departmentIds,
            staff: staff.map((e) => ({
              systemUserId: e._xrm1_employee_user_id_value,
              fullName: e.xrm1_fullname ?? ([e.xrm1_first_name, e.xrm1_last_name].filter(Boolean).join(" ") || null),
            })),
          };
        },
        loadStandings: loadScoreStandings,
      });
    } catch (err) {
      console.error("[department] load failed", err instanceof Error ? err.message : err);
      loadError = "HRMIS could not be read, so the department overview is unavailable. Try again later.";
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <PageHeader
          title="Department overview"
          subtitle={`Appraisals in the departments you head, for ${choice.cycle?.name ? formatCycleLabel(choice.cycle.name) : "the cycle"}. Read-only: open an appraisal to see it in full.`}
        />
        {cycles.length > 0 && <CyclePicker cycles={cycles} choice={choice} />}
      </div>
      <CycleChoiceNote choice={choice} />
      {!user.employee_id && (
        <p className="text-[13px] text-ds-text-secondary">Your account is not linked to an HRMIS employee record.</p>
      )}
      {loadError && <p className="text-[13px] text-ds-error">{loadError}</p>}

      {overview && overview.departmentCount === 0 && (
        <p className="text-[13px] text-ds-text-secondary" data-not-hod>
          HRMIS does not record you as Head of Department for any department.
        </p>
      )}

      {overview && overview.departmentCount > 0 && (
        <>
          <section className="grid grid-cols-2 gap-px overflow-hidden rounded-ds-panel border border-ds-border bg-ds-border sm:grid-cols-4" aria-label="Summary">
            {[
              ["Appraisals", overview.counted],
              ["Completed", `${overview.completed}${overview.completionRate != null ? ` (${overview.completionRate.toFixed(1)}%)` : ""}`],
              ["No appraisal in this cycle", overview.withoutAppraisal],
              ["Departments", overview.departmentCount],
            ].map(([label, value]) => (
              <div key={label} className="bg-ds-background px-4 py-3">
                <span className="block text-xs text-ds-text-secondary">{label}</span>
                <span className="block text-xl font-semibold text-ds-text-primary tabular-nums">{value}</span>
              </div>
            ))}
          </section>

          <section className={panel} aria-labelledby="dept-stages">
            <h2 id="dept-stages" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              By stage
            </h2>
            <ul className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-3 text-[13px]">
              {overview.stages.map((s) => (
                <li key={s.key}>
                  {s.label}: <span className="font-semibold tabular-nums">{s.count}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className={panel} aria-labelledby="dept-list">
            <h2 id="dept-list" className="px-4 pt-3 text-[13px] font-semibold text-ds-text-primary">
              People · {overview.rows.length}
            </h2>
            {overview.rows.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-ds-text-secondary">No one in your departments has an appraisal in this cycle.</p>
            ) : (
              <div className="overflow-x-auto">
                <table data-stack-table className="mt-2 w-full border-collapse" data-department-table>
                  <thead>
                    <tr>
                      <th className={th}>Employee</th>
                      <th className={th}>Supervisor</th>
                      <th className={th}>Status</th>
                      <th className={th}>Official grade</th>
                      <th className={th}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.rows.map((r) => (
                      <tr key={`${r.employeeId}-${r.appraisalId ?? "none"}`}>
                        <td className={td} data-label="Employee">
                          {r.employeeName}
                          {r.leaver ? <span className="ml-1 text-xs text-ds-text-secondary">(no longer active)</span> : null}
                        </td>
                        <td className={td} data-label="Supervisor">{r.supervisorName}</td>
                        <td className={td} data-label="Status">{r.status ? statusLabel(r.status) : "No appraisal yet"}</td>
                        <td className={td} data-label="Official grade">{r.grade ? `${r.grade} · ${GRADE_BANDS[r.grade].short}` : "—"}</td>
                        <td className={td} data-label="Action">
                          {r.appraisalId ? (
                            <Link href={`/appraisals/${r.appraisalId}`} className="text-ds-text-primary underline">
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
            <p className="px-4 pb-3 pt-2 text-xs text-ds-text-secondary">
              Grades appear only once an appraisal is complete. 360 feedback is not shown here.
              {overview.unlinkedStaff > 0 ? ` ${overview.unlinkedStaff} HRMIS record(s) in your departments have no login and cannot have an appraisal.` : ""}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
