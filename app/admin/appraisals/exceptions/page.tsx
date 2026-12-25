import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { resolveAppraisalTargets } from "@/lib/appraisal-generator";
import { statusLabel } from "@/lib/appraisal-access";
import {
  loadWorkflowExceptions,
  WORKFLOW_EXCEPTION_OWNER,
  WORKFLOW_EXCEPTION_RECOVERY,
  type WorkflowException,
  type WorkflowExceptionKind,
} from "@/lib/workflow-exceptions";

const KIND_LABELS: Record<WorkflowExceptionKind, string> = {
  NO_SUPERVISOR: "No supervisor",
  SUPERVISOR_DIFFERS_FROM_HRMIS: "Supervisor differs from HRMIS",
  INACTIVE_EMPLOYEE_OPEN_APPRAISAL: "Inactive employee with an open appraisal",
  NO_TECHNICAL_COMPETENCIES: "No technical competencies (scored Mid-Year cycle)",
  ANNUAL_SCORE_NO_TECHNICAL: "No technical competencies (annual score cannot be calculated)",
  MIDYEAR_WITHOUT_TECHNICAL: "Scored Mid-Year Review without technical competencies",
  AGREEMENT_OPEN_OUTSIDE_SIGNOFF: "E-signature open outside Pending Sign-off",
  AGREEMENT_OPEN_TOO_LONG: "E-signature open for more than 14 days",
};

const th = "border-b border-ds-border bg-ds-surface px-3 py-2 text-left text-xs font-medium text-ds-text-secondary";
const td = "border-b border-ds-border px-3 py-2 text-[13px]";

/** HR: appraisals that need a manual decision. Read-only; every fix is made from the appraisal itself. */
export default async function WorkflowExceptionsPage() {
  const user = await getCurrentUser();
  if (!user?.roles?.includes("hr")) redirect("/dashboard");

  const supabase = createClient();
  const { data: cycle } = await supabase
    .from("appraisal_cycles")
    .select("id, name")
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let hrmisNote: string | null = null;
  let hrmisSupervisor: Map<string, string | null> | null = null;
  try {
    const { targets } = await resolveAppraisalTargets(supabase);
    hrmisSupervisor = new Map(targets.map((t) => [t.employee_id, t.manager_employee_id]));
  } catch (err) {
    console.error("[workflow-exceptions] HRMIS unavailable", err instanceof Error ? err.message : err);
    hrmisNote = "HRMIS could not be read, so supervisors were not compared with HRMIS.";
  }

  let rows: WorkflowException[] = [];
  let loadError: string | null = null;
  const names = new Map<string, string>();
  if (cycle?.id) {
    try {
      rows = await loadWorkflowExceptions(supabase, cycle.id, hrmisSupervisor);
      const ids = [...new Set(rows.map((r) => r.employeeId))];
      if (ids.length > 0) {
        const { data } = await supabase.from("employees").select("employee_id, full_name").in("employee_id", ids);
        for (const e of data ?? []) names.set(e.employee_id, e.full_name ?? e.employee_id);
      }
    } catch (err) {
      console.error("[workflow-exceptions] load failed", err instanceof Error ? err.message : err);
      loadError = "The exceptions report could not be loaded. Nothing has been changed.";
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-ds-page-title text-ds-text-primary">Workflow exceptions</h1>
        <p className="text-muted-foreground">
          Appraisals in {cycle?.name ?? "the active cycle"} that need an HR decision. This report changes nothing; open the
          appraisal to act.
        </p>
      </div>
      {!cycle?.id && <p className="text-[13px] text-ds-text-secondary">There is no open appraisal cycle.</p>}
      {hrmisNote && <p className="text-[13px] text-ds-text-secondary">{hrmisNote}</p>}
      {loadError && <p className="text-[13px] text-ds-error">{loadError}</p>}
      {cycle?.id && !loadError && rows.length === 0 && (
        <p className="text-[13px] text-ds-text-secondary">No exceptions found.</p>
      )}
      {rows.length > 0 && (
        <table className="w-full border-collapse rounded-ds-panel border border-ds-border bg-ds-background" data-workflow-exceptions>
          <thead>
            <tr>
              <th className={th}>Employee</th>
              <th className={th}>Exception</th>
              <th className={th}>Status</th>
              <th className={th}>What to do</th>
              <th className={th}>Who resolves it</th>
              <th className={th}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.kind}-${r.appraisalId}`}>
                <td className={td}>{names.get(r.employeeId) ?? r.employeeId}</td>
                <td className={td}>
                  {KIND_LABELS[r.kind]}
                  {r.detail ? <span className="block text-xs text-ds-text-secondary">{r.detail}</span> : null}
                </td>
                <td className={td}>{statusLabel(r.status)}</td>
                <td className={td}>{WORKFLOW_EXCEPTION_RECOVERY[r.kind]}</td>
                <td className={td}>{WORKFLOW_EXCEPTION_OWNER[r.kind]}</td>
                <td className={td}>
                  <Link href={`/appraisals/${r.appraisalId}`} className="text-ds-accent underline">
                    Open
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
