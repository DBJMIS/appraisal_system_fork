import type { SupabaseClient } from "@supabase/supabase-js";
import { isActiveFormalStatus } from "@/lib/midyear-lifecycle";

/**
 * Workflow exceptions HR must resolve by hand (docs/operations-and-recovery.md, "Workflow exceptions").
 * Read-only: nothing here changes a record. Each kind names the recovery action.
 */

export type WorkflowExceptionKind =
  | "NO_SUPERVISOR"
  | "SUPERVISOR_DIFFERS_FROM_HRMIS"
  | "INACTIVE_EMPLOYEE_OPEN_APPRAISAL"
  | "NO_TECHNICAL_COMPETENCIES"
  | "ANNUAL_SCORE_NO_TECHNICAL"
  | "MIDYEAR_WITHOUT_TECHNICAL"
  | "AGREEMENT_OPEN_OUTSIDE_SIGNOFF"
  | "AGREEMENT_OPEN_TOO_LONG";

export const WORKFLOW_EXCEPTION_RECOVERY: Record<WorkflowExceptionKind, string> = {
  NO_SUPERVISOR: "Assign a supervisor from the appraisal (HR action: Change supervisor).",
  SUPERVISOR_DIFFERS_FROM_HRMIS:
    "Confirm who supervises this appraisal. If HRMIS is right, change the supervisor from the appraisal; nothing changes automatically.",
  INACTIVE_EMPLOYEE_OPEN_APPRAISAL:
    "Confirm the employee has left. The appraisal and its history are kept; it is not cancelled automatically.",
  NO_TECHNICAL_COMPETENCIES:
    "The scored Mid-Year Review cannot start. Reopen planning, add technical competencies and approve the workplan again.",
  ANNUAL_SCORE_NO_TECHNICAL:
    "The annual score cannot be calculated without a technical competency, so sign-off will be refused. While the appraisal is In Progress, reopen planning and add one; at later stages HR must decide how to proceed (docs/scoring-specification.md).",
  MIDYEAR_WITHOUT_TECHNICAL:
    "This scored Mid-Year Review can never be completed. Cancel it, reopen planning, add technical competencies, approve the workplan and start the Mid-Year Review again.",
  AGREEMENT_OPEN_OUTSIDE_SIGNOFF:
    "An e-signature request is open but the appraisal is not awaiting signatures. Check its status in Adobe Sign and cancel it if it is obsolete.",
  AGREEMENT_OPEN_TOO_LONG: "Check the request in Adobe Sign and remind the signers or cancel and resend it.",
};

/** Who has to act: HR alone, HR with the system owner (MIS), or an HR policy decision that is still pending. */
export const WORKFLOW_EXCEPTION_OWNER: Record<WorkflowExceptionKind, string> = {
  NO_SUPERVISOR: "HR",
  SUPERVISOR_DIFFERS_FROM_HRMIS: "HR (and the HRMIS record owner if HRMIS is wrong)",
  INACTIVE_EMPLOYEE_OPEN_APPRAISAL: "HR policy decision: what happens to a leaver's appraisal",
  NO_TECHNICAL_COMPETENCIES: "HR, then the employee and supervisor re-plan",
  ANNUAL_SCORE_NO_TECHNICAL: "HR policy decision (Q2: empty scored section)",
  MIDYEAR_WITHOUT_TECHNICAL: "HR with the system owner (MIS)",
  AGREEMENT_OPEN_OUTSIDE_SIGNOFF: "System owner (MIS) with Adobe Sign access",
  AGREEMENT_OPEN_TOO_LONG: "Supervisor or HR, from the Sign-offs tab",
};

export interface WorkflowException {
  kind: WorkflowExceptionKind;
  appraisalId: string;
  employeeId: string;
  status: string;
  detail?: string;
}

export interface ExceptionAppraisal {
  id: string;
  employee_id: string;
  manager_employee_id: string | null;
  status: string;
  cycle_id: string | null;
}

export interface ExceptionInputs {
  appraisals: ExceptionAppraisal[];
  inactiveEmployeeIds: Set<string>;
  /** Appraisal ids in cycles with a scored Mid-Year Review. */
  scoredMidyearAppraisalIds: Set<string>;
  /** Appraisal ids that have at least one technical competency. */
  withTechnical: Set<string>;
  /** Formal scored Mid-Year check-ins that are still active, with whether their snapshot has a TECHNICAL section. */
  activeScoredCheckins: { appraisal_id: string; status: string; hasTechnical: boolean }[];
  openAgreements: { appraisal_id: string; created_at: string | null }[];
  /** HRMIS supervisor per employee; null when HRMIS could not be read (the comparison is then skipped). */
  hrmisSupervisor: Map<string, string | null> | null;
  now: Date;
  agreementMaxAgeDays?: number;
}

const CLOSED = new Set(["COMPLETE", "CANCELLED"]);
const PLANNING = new Set(["DRAFT", "PENDING_APPROVAL"]);
/** Approved workplan onwards: the technical section can no longer be filled in by the employee alone. */
const ANNUAL_SCORED = new Set(["PENDING_APPROVAL", "IN_PROGRESS", "SELF_ASSESSMENT", "SUBMITTED", "MANAGER_REVIEW", "PENDING_SIGNOFF", "HOD_REVIEW", "HR_REVIEW"]);

export function classifyWorkflowExceptions(input: ExceptionInputs): WorkflowException[] {
  const out: WorkflowException[] = [];
  const byId = new Map(input.appraisals.map((a) => [a.id, a]));
  const maxAgeMs = (input.agreementMaxAgeDays ?? 14) * 86_400_000;
  const push = (kind: WorkflowExceptionKind, a: ExceptionAppraisal, detail?: string) =>
    out.push({ kind, appraisalId: a.id, employeeId: a.employee_id, status: a.status, ...(detail ? { detail } : {}) });

  for (const a of input.appraisals) {
    if (CLOSED.has(a.status)) continue;
    if (!a.manager_employee_id) push("NO_SUPERVISOR", a);
    if (input.inactiveEmployeeIds.has(a.employee_id)) push("INACTIVE_EMPLOYEE_OPEN_APPRAISAL", a);
    if (input.hrmisSupervisor && input.hrmisSupervisor.has(a.employee_id)) {
      const hrmis = input.hrmisSupervisor.get(a.employee_id) ?? null;
      if (hrmis && a.manager_employee_id && hrmis !== a.manager_employee_id) {
        push("SUPERVISOR_DIFFERS_FROM_HRMIS", a, `HRMIS supervisor: ${hrmis}`);
      }
    }
    if (input.scoredMidyearAppraisalIds.has(a.id) && !input.withTechnical.has(a.id) && (PLANNING.has(a.status) || a.status === "IN_PROGRESS")) {
      push("NO_TECHNICAL_COMPETENCIES", a);
    } else if (!input.withTechnical.has(a.id) && ANNUAL_SCORED.has(a.status)) {
      push("ANNUAL_SCORE_NO_TECHNICAL", a);
    }
  }

  for (const c of input.activeScoredCheckins) {
    const a = byId.get(c.appraisal_id);
    if (a && !c.hasTechnical && isActiveFormalStatus(c.status)) push("MIDYEAR_WITHOUT_TECHNICAL", a, `Mid-Year status: ${c.status}`);
  }

  for (const g of input.openAgreements) {
    const a = byId.get(g.appraisal_id);
    if (!a) continue;
    if (a.status !== "PENDING_SIGNOFF") {
      push("AGREEMENT_OPEN_OUTSIDE_SIGNOFF", a);
    } else if (g.created_at && input.now.getTime() - new Date(g.created_at).getTime() > maxAgeMs) {
      push("AGREEMENT_OPEN_TOO_LONG", a, `Sent ${g.created_at.slice(0, 10)}`);
    }
  }
  return out;
}

/** Loads the inputs for one cycle. Throws on any database error so a partial report is never shown as complete. */
export async function loadWorkflowExceptions(
  supabase: SupabaseClient,
  cycleId: string,
  hrmisSupervisor: Map<string, string | null> | null
): Promise<WorkflowException[]> {
  const fail = (what: string, err: { message: string } | null) => {
    if (err) throw new Error(`${what}: ${err.message}`);
  };

  const { data: cycle, error: cycleErr } = await supabase
    .from("appraisal_cycles")
    .select("id, midyear_review_enabled, midyear_scoring_enabled")
    .eq("id", cycleId)
    .maybeSingle();
  fail("cycle", cycleErr);

  const { data: appraisalRows, error: aErr } = await supabase
    .from("appraisals")
    .select("id, employee_id, manager_employee_id, status, cycle_id")
    .eq("cycle_id", cycleId)
    .eq("review_type", "annual");
  fail("appraisals", aErr);
  const appraisals = ((appraisalRows ?? []) as ExceptionAppraisal[]).map((a) => ({
    ...a,
    status: String(a.status ?? "").toUpperCase(),
  }));
  const ids = appraisals.map((a) => a.id);
  const employeeIds = [...new Set(appraisals.map((a) => a.employee_id))];

  const inactiveEmployeeIds = new Set<string>();
  const withTechnical = new Set<string>();
  const activeScoredCheckins: ExceptionInputs["activeScoredCheckins"] = [];
  let openAgreements: ExceptionInputs["openAgreements"] = [];

  for (let i = 0; i < Math.max(ids.length, employeeIds.length); i += 200) {
    const idChunk = ids.slice(i, i + 200);
    const empChunk = employeeIds.slice(i, i + 200);
    if (empChunk.length > 0) {
      const { data, error } = await supabase.from("employees").select("employee_id, is_active").in("employee_id", empChunk);
      fail("employees", error);
      for (const e of data ?? []) if (e.is_active === false) inactiveEmployeeIds.add(e.employee_id);
    }
    if (idChunk.length === 0) continue;

    const { data: tech, error: tErr } = await supabase
      .from("appraisal_technical_competencies")
      .select("appraisal_id")
      .in("appraisal_id", idChunk);
    fail("technical competencies", tErr);
    for (const t of tech ?? []) withTechnical.add(t.appraisal_id);

    const { data: checkins, error: cErr } = await supabase
      .from("check_ins")
      .select("id, appraisal_id, status")
      .in("appraisal_id", idChunk)
      .eq("review_mode", "FORMAL_SCORED");
    fail("check-ins", cErr);
    const active = (checkins ?? []).filter((c) => isActiveFormalStatus(c.status));
    if (active.length > 0) {
      const { data: ratings, error: rErr } = await supabase
        .from("check_in_competency_ratings")
        .select("check_in_id")
        .in("check_in_id", active.map((c) => c.id))
        .eq("section", "TECHNICAL");
      fail("Mid-Year competencies", rErr);
      const hasTech = new Set((ratings ?? []).map((r) => r.check_in_id));
      for (const c of active) activeScoredCheckins.push({ appraisal_id: c.appraisal_id, status: c.status, hasTechnical: hasTech.has(c.id) });
    }

    const { data: agreements, error: gErr } = await supabase
      .from("appraisal_agreements")
      .select("appraisal_id, created_at")
      .in("appraisal_id", idChunk)
      .eq("status", "OUT_FOR_SIGNATURE");
    fail("agreements", gErr);
    openAgreements = openAgreements.concat(agreements ?? []);
  }

  const scored = cycle?.midyear_review_enabled === true && cycle?.midyear_scoring_enabled === true;
  return classifyWorkflowExceptions({
    appraisals,
    inactiveEmployeeIds,
    scoredMidyearAppraisalIds: scored ? new Set(ids) : new Set(),
    withTechnical,
    activeScoredCheckins,
    openAgreements,
    hrmisSupervisor,
    now: new Date(),
  });
}
