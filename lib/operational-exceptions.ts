/**
 * Operational exceptions for one cycle: everything HR has to look at by hand, with who resolves it, whether HR can
 * resolve it alone and whether the system owner (MIS) is needed. Read-only: nothing here changes a record, and the
 * page offers no bulk action. The appraisal-level workflow checks come from lib/workflow-exceptions.ts unchanged.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  classifyWorkflowExceptions,
  WORKFLOW_EXCEPTION_OWNER,
  WORKFLOW_EXCEPTION_RECOVERY,
  type ExceptionInputs,
  type WorkflowExceptionKind,
} from "@/lib/workflow-exceptions";
import type { ReminderFormalCheckIn } from "@/lib/appraisal-reminder-planner";
import { isActiveFormalStatus } from "@/lib/midyear-lifecycle";
import { overdueList } from "@/lib/reporting/operations";
import {
  buildPopulation,
  loadFormalCheckIns,
  selectAllRows,
  type ReportAppraisal,
  type ReportEmployee,
} from "@/lib/reporting/population";
import type { ReportingCycle } from "@/lib/reporting/cycles";

export const EXCEPTION_CATEGORIES = {
  COVERAGE: "Missing appraisals",
  SUPERVISOR: "Supervisors",
  SYNC: "HRMIS synchronisation",
  ORGANISATION: "Organisation mappings",
  TRACK: "Management track",
  COMPETENCY: "Competency set-up",
  OVERDUE: "Overdue steps",
  SIGNATURE: "E-signature",
  HISTORICAL_APPROVAL: "Missing historical approvals",
  CORRECTION: "Open corrections",
  NOTIFICATION: "Notification failures",
} as const;

export type ExceptionCategory = keyof typeof EXCEPTION_CATEGORIES;

export type OperationalExceptionKind =
  | WorkflowExceptionKind
  | "APPRAISAL_NOT_CREATED"
  | "SYNC_RUN_FAILED"
  | "SYNC_DEACTIVATION_HELD"
  | "HRMIS_SUPERVISOR_MISSING"
  | "HRMIS_ORGANISATION_MISSING"
  | "APPRAISAL_DIVISION_MISSING"
  | "TRACK_NOT_RECORDED"
  | "STEP_OVERDUE"
  | "AGREEMENT_DECLINED"
  | "COMPLETED_WITHOUT_SIGNOFF"
  | "WORKPLAN_APPROVAL_MISSING"
  | "CORRECTION_OPEN"
  | "NOTIFICATION_FAILED";

/** YES: HR can resolve it in the application. NO: someone else must act. POLICY: waits on an HR decision. */
export type HrResolvable = "YES" | "NO" | "POLICY";
/** YES: the system owner (MIS) must act. MAYBE: only if the first step does not resolve it. */
export type MisNeeded = "YES" | "NO" | "MAYBE";

export interface ExceptionKindInfo {
  label: string;
  category: ExceptionCategory;
  owner: string;
  action: string;
  hr: HrResolvable;
  mis: MisNeeded;
}

const fromWorkflow = (
  kind: WorkflowExceptionKind,
  label: string,
  category: ExceptionCategory,
  hr: HrResolvable,
  mis: MisNeeded
): ExceptionKindInfo => ({ label, category, owner: WORKFLOW_EXCEPTION_OWNER[kind], action: WORKFLOW_EXCEPTION_RECOVERY[kind], hr, mis });

export const EXCEPTION_KINDS: Record<OperationalExceptionKind, ExceptionKindInfo> = {
  APPRAISAL_NOT_CREATED: {
    label: "Active employee with no appraisal",
    category: "COVERAGE",
    owner: "HR",
    action:
      "Preview and create it from HR Administration → Create missing appraisals. Whether a late joiner needs one is HR decision B6-7.",
    hr: "YES",
    mis: "NO",
  },
  NO_SUPERVISOR: fromWorkflow("NO_SUPERVISOR", "No supervisor", "SUPERVISOR", "YES", "NO"),
  SUPERVISOR_DIFFERS_FROM_HRMIS: fromWorkflow("SUPERVISOR_DIFFERS_FROM_HRMIS", "Supervisor differs from HRMIS", "SUPERVISOR", "YES", "MAYBE"),
  HRMIS_SUPERVISOR_MISSING: {
    label: "HRMIS has no active supervisor for this employee",
    category: "SUPERVISOR",
    owner: "HRMIS record owner",
    action: "Correct the employee's supervisor in HRMIS; the next synchronisation picks it up. Appraisals are not reassigned automatically.",
    hr: "NO",
    mis: "MAYBE",
  },
  SYNC_RUN_FAILED: {
    label: "Employee synchronisation did not complete",
    category: "SYNC",
    owner: "HR, then the system owner (MIS) if it fails again",
    action: "Run the synchronisation again from HR Administration → Employee sync. Nothing was deactivated by the failed run.",
    hr: "YES",
    mis: "MAYBE",
  },
  SYNC_DEACTIVATION_HELD: {
    label: "Deactivations held for confirmation",
    category: "SYNC",
    owner: "HR",
    action: "Check that the listed number of leavers is expected, then confirm from HR Administration → Employee sync.",
    hr: "YES",
    mis: "MAYBE",
  },
  HRMIS_ORGANISATION_MISSING: {
    label: "HRMIS has no division or department for this employee",
    category: "ORGANISATION",
    owner: "HRMIS record owner",
    action: "Record the division and department in HRMIS; reports show the employee as Unassigned until then.",
    hr: "NO",
    mis: "MAYBE",
  },
  APPRAISAL_DIVISION_MISSING: {
    label: "Appraisal has no division",
    category: "ORGANISATION",
    owner: "System owner (MIS)",
    action: "The appraisal is reported as Unassigned. The division is set when the appraisal is created; correcting it needs the system owner.",
    hr: "NO",
    mis: "YES",
  },
  TRACK_NOT_RECORDED: {
    label: "Management track not recorded",
    category: "TRACK",
    owner: "System owner (MIS)",
    action:
      "The workplan was approved before the track was recorded. Review the management track backfill preview with HR; nothing is changed automatically.",
    hr: "NO",
    mis: "YES",
  },
  NO_TECHNICAL_COMPETENCIES: fromWorkflow("NO_TECHNICAL_COMPETENCIES", "No technical competencies (scored Mid-Year cycle)", "COMPETENCY", "YES", "NO"),
  ANNUAL_SCORE_NO_TECHNICAL: fromWorkflow("ANNUAL_SCORE_NO_TECHNICAL", "No technical competencies (annual score cannot be calculated)", "COMPETENCY", "POLICY", "NO"),
  MIDYEAR_WITHOUT_TECHNICAL: fromWorkflow("MIDYEAR_WITHOUT_TECHNICAL", "Scored Mid-Year Review without technical competencies", "COMPETENCY", "NO", "YES"),
  STEP_OVERDUE: {
    label: "Step overdue",
    category: "OVERDUE",
    owner: "The employee or supervisor named in the detail",
    action: "Follow up with the person responsible. Reminders continue on the configured schedule; no deadline is extended automatically.",
    hr: "YES",
    mis: "NO",
  },
  AGREEMENT_OPEN_OUTSIDE_SIGNOFF: fromWorkflow("AGREEMENT_OPEN_OUTSIDE_SIGNOFF", "E-signature open outside Pending Sign-off", "SIGNATURE", "NO", "YES"),
  AGREEMENT_OPEN_TOO_LONG: fromWorkflow("AGREEMENT_OPEN_TOO_LONG", "E-signature open for more than 14 days", "SIGNATURE", "YES", "NO"),
  AGREEMENT_DECLINED: {
    label: "E-signature declined",
    category: "SIGNATURE",
    owner: "Supervisor or HR",
    action: "Read the decline reason on the Sign-offs tab, correct the appraisal and send it for signature again.",
    hr: "YES",
    mis: "NO",
  },
  INACTIVE_EMPLOYEE_OPEN_APPRAISAL: fromWorkflow("INACTIVE_EMPLOYEE_OPEN_APPRAISAL", "Inactive employee with an open appraisal", "COVERAGE", "POLICY", "NO"),
  COMPLETED_WITHOUT_SIGNOFF: {
    label: "Completed with no recorded sign-off",
    category: "HISTORICAL_APPROVAL",
    owner: "HR",
    action: "Check the paper or archived sign-off. The record is kept as it is; the History page marks it as not reconciled.",
    hr: "YES",
    mis: "NO",
  },
  WORKPLAN_APPROVAL_MISSING: {
    label: "Workplan approval not recorded",
    category: "HISTORICAL_APPROVAL",
    owner: "HR",
    action: "The workplan passed planning without a recorded supervisor approval (older records). Confirm with the supervisor; nothing is changed.",
    hr: "YES",
    mis: "NO",
  },
  CORRECTION_OPEN: {
    label: "Open correction",
    category: "CORRECTION",
    owner: "The role named in the correction",
    action: "Open the appraisal's correction panel. HR resolves the correction once the returned step is done.",
    hr: "YES",
    mis: "NO",
  },
  NOTIFICATION_FAILED: {
    label: "Email not delivered",
    category: "NOTIFICATION",
    owner: "Administrator, then the system owner (MIS)",
    action:
      "Failed emails are retried automatically. Once retries are exhausted an administrator can retry from Reminder operations; repeated failures need the system owner to check email delivery.",
    hr: "NO",
    mis: "MAYBE",
  },
};

export const HR_LABELS: Record<HrResolvable, string> = { YES: "Yes", NO: "No", POLICY: "Needs HR decision" };
export const MIS_LABELS: Record<MisNeeded, string> = { YES: "Yes", NO: "No", MAYBE: "If not resolved" };

export interface OperationalException {
  kind: OperationalExceptionKind;
  appraisalId: string | null;
  employeeId: string | null;
  status: string | null;
  detail?: string;
}

export interface SyncRunRow {
  id: string;
  status: string | null;
  triggered_at: string | null;
  error_message: string | null;
  warnings: unknown;
}

export interface OperationalInputs {
  cycle: ReportingCycle;
  appraisals: (ReportAppraisal & { management_track?: boolean | null })[];
  employees: ReportEmployee[];
  workflow: Omit<ExceptionInputs, "appraisals" | "inactiveEmployeeIds" | "now">;
  formalCheckIns: ReminderFormalCheckIn[];
  /** Latest agreement per appraisal (any status). */
  latestAgreements: { appraisal_id: string; status: string; declined_at?: string | null }[];
  signedAppraisalIds: Set<string>;
  legacySignoffAppraisalIds: Set<string>;
  managerApprovalAppraisalIds: Set<string>;
  openCorrections: { appraisal_id: string; issue_type: string; next_responsible_role: string }[];
  failedDeliveries: { appraisal_id: string; recipient_employee_id: string; notification_kind: string; next_retry_at: string | null }[];
  latestSyncRun: SyncRunRow | null;
  /** False when the management track column cannot be read (migration 0082 not applied). */
  trackAvailable: boolean;
  now: Date;
  today: string;
}

const PAST_PLANNING = new Set(["IN_PROGRESS", "SELF_ASSESSMENT", "SUBMITTED", "MANAGER_REVIEW", "PENDING_SIGNOFF", "HOD_REVIEW", "HR_REVIEW", "COMPLETE"]);

function syncWarnings(run: SyncRunRow | null): { code: string; employee_id?: string; full_name?: string | null; count?: number }[] {
  return Array.isArray(run?.warnings) ? (run!.warnings as { code: string }[]).filter((w) => w && typeof w.code === "string") : [];
}

export function classifyOperationalExceptions(input: OperationalInputs): OperationalException[] {
  const out: OperationalException[] = [];
  const pop = buildPopulation(input.cycle, input.appraisals, input.employees);
  const byId = new Map(pop.all.map((a) => [a.id, a]));
  const push = (kind: OperationalExceptionKind, a: { id: string; employee_id: string; status: string } | null, detail?: string, employeeId?: string) =>
    out.push({ kind, appraisalId: a?.id ?? null, employeeId: a?.employee_id ?? employeeId ?? null, status: a?.status ?? null, ...(detail ? { detail } : {}) });

  for (const e of pop.notCreated ?? []) push("APPRAISAL_NOT_CREATED", null, undefined, e.employee_id);

  const inactive = new Set(input.employees.filter((e) => e.is_active === false).map((e) => e.employee_id));
  for (const w of classifyWorkflowExceptions({ ...input.workflow, appraisals: pop.all.map((a) => ({ ...a, cycle_id: input.cycle.id })), inactiveEmployeeIds: inactive, now: input.now })) {
    out.push({ kind: w.kind, appraisalId: w.appraisalId, employeeId: w.employeeId, status: w.status, ...(w.detail ? { detail: w.detail } : {}) });
  }

  const run = input.latestSyncRun;
  const runStatus = String(run?.status ?? "").toLowerCase();
  if (run && (runStatus === "failed" || runStatus === "interrupted")) {
    push("SYNC_RUN_FAILED", null, `${runStatus === "failed" ? "Failed" : "Interrupted"} ${String(run.triggered_at ?? "").slice(0, 16).replace("T", " ")}${run.error_message ? `: ${run.error_message}` : ""}`);
  }
  const counted = new Set(pop.counted.map((a) => a.employee_id));
  for (const w of syncWarnings(run)) {
    if (w.code === "DEACTIVATION_HELD") push("SYNC_DEACTIVATION_HELD", null, `${w.count ?? "Several"} employee(s) not deactivated`);
    else if (!w.employee_id || !counted.has(w.employee_id)) continue;
    else if (w.code === "MISSING_SUPERVISOR") push("HRMIS_SUPERVISOR_MISSING", null, "No supervisor in HRMIS", w.employee_id);
    else if (w.code === "SUPERVISOR_NOT_ACTIVE") push("HRMIS_SUPERVISOR_MISSING", null, "HRMIS supervisor is not an active employee", w.employee_id);
    else if (w.code === "MISSING_DIVISION") push("HRMIS_ORGANISATION_MISSING", null, "No division in HRMIS", w.employee_id);
    else if (w.code === "MISSING_DEPARTMENT") push("HRMIS_ORGANISATION_MISSING", null, "No department in HRMIS", w.employee_id);
  }

  const trackById = new Map(input.appraisals.map((a) => [a.id, a.management_track]));
  for (const a of pop.counted) {
    if (!a.division_id) push("APPRAISAL_DIVISION_MISSING", a);
    const track = trackById.get(a.id);
    if (input.trackAvailable && PAST_PLANNING.has(a.status) && a.status !== "COMPLETE" && track == null) push("TRACK_NOT_RECORDED", a);
    if (PAST_PLANNING.has(a.status) && !input.managerApprovalAppraisalIds.has(a.id)) push("WORKPLAN_APPROVAL_MISSING", a);
    if (a.status === "COMPLETE" && !input.signedAppraisalIds.has(a.id) && !input.legacySignoffAppraisalIds.has(a.id)) push("COMPLETED_WITHOUT_SIGNOFF", a);
  }

  for (const o of overdueList(pop, { today: input.today, formalCheckIns: input.formalCheckIns })) {
    const a = byId.get(o.appraisalId)!;
    push("STEP_OVERDUE", a, `${o.deadline === "MIDYEAR" ? "Mid-Year Review" : "Final Review"} due ${o.dueDate}, ${o.daysOverdue} day(s) overdue, waiting on the ${o.responsible}`);
  }

  for (const g of input.latestAgreements) {
    const a = byId.get(g.appraisal_id);
    if (a && g.status === "DECLINED" && a.status === "PENDING_SIGNOFF") push("AGREEMENT_DECLINED", a, g.declined_at ? `Declined ${g.declined_at.slice(0, 10)}` : undefined);
  }

  for (const c of input.openCorrections) {
    const a = byId.get(c.appraisal_id);
    if (a) push("CORRECTION_OPEN", a, `${c.issue_type.replace(/_/g, " ").toLowerCase()} · next: ${c.next_responsible_role.toLowerCase()}`);
  }

  for (const d of input.failedDeliveries) {
    const a = byId.get(d.appraisal_id);
    if (!a) continue;
    push("NOTIFICATION_FAILED", a, `${d.notification_kind.replace(/_/g, " ").toLowerCase()} to ${d.recipient_employee_id === a.employee_id ? "the employee" : "another recipient"} · ${d.next_retry_at ? `retry scheduled ${d.next_retry_at.slice(0, 16).replace("T", " ")}` : "retries exhausted"}`);
  }

  const order = Object.keys(EXCEPTION_KINDS);
  return out.sort(
    (x, y) =>
      Object.keys(EXCEPTION_CATEGORIES).indexOf(EXCEPTION_KINDS[x.kind].category) - Object.keys(EXCEPTION_CATEGORIES).indexOf(EXCEPTION_KINDS[y.kind].category) ||
      order.indexOf(x.kind) - order.indexOf(y.kind) ||
      String(x.employeeId).localeCompare(String(y.employeeId))
  );
}

export interface ExceptionFilters {
  category: ExceptionCategory | null;
  hr: HrResolvable | null;
  mis: MisNeeded | null;
  q: string;
}

export function parseExceptionFilters(params: Record<string, string | undefined>): ExceptionFilters {
  const category = params.category && params.category in EXCEPTION_CATEGORIES ? (params.category as ExceptionCategory) : null;
  const hr = params.hr && ["YES", "NO", "POLICY"].includes(params.hr) ? (params.hr as HrResolvable) : null;
  const mis = params.mis && ["YES", "NO", "MAYBE"].includes(params.mis) ? (params.mis as MisNeeded) : null;
  return { category, hr, mis, q: String(params.q ?? "").trim().slice(0, 100) };
}

export function filterExceptions(rows: OperationalException[], f: ExceptionFilters, names: Map<string, string>): OperationalException[] {
  const q = f.q.toLowerCase();
  return rows.filter((r) => {
    const info = EXCEPTION_KINDS[r.kind];
    if (f.category && info.category !== f.category) return false;
    if (f.hr && info.hr !== f.hr) return false;
    if (f.mis && info.mis !== f.mis) return false;
    if (!q) return true;
    const name = r.employeeId ? names.get(r.employeeId) ?? r.employeeId : "";
    return [name, info.label, r.detail ?? ""].some((s) => s.toLowerCase().includes(q));
  });
}

export function countByCategory(rows: OperationalException[]): Record<ExceptionCategory, number> {
  const out = Object.fromEntries(Object.keys(EXCEPTION_CATEGORIES).map((k) => [k, 0])) as Record<ExceptionCategory, number>;
  for (const r of rows) out[EXCEPTION_KINDS[r.kind].category]++;
  return out;
}

const CHUNK = 200;
const MISSING_RELATION = new Set(["42P01", "PGRST205"]);
const CORRECTIONS_UNAVAILABLE = "Open corrections are unavailable until migration 0084 is applied.";

/** Loads one cycle's inputs. Throws on any read error so a partial report is never shown as complete. */
export async function loadOperationalExceptions(
  supabase: SupabaseClient,
  cycle: ReportingCycle & { midyear_scoring_enabled?: boolean | null },
  opts: { hrmisSupervisor: Map<string, string | null> | null; now: Date; today: string }
): Promise<{ rows: OperationalException[]; notes: string[] }> {
  const notes: string[] = [];
  const fail = (what: string, err: { message: string } | null) => {
    if (err) throw new Error(`${what}: ${err.message}`);
  };

  let trackAvailable = true;
  const appraisalsWith = (columns: string) =>
    selectAllRows<ReportAppraisal & { management_track?: boolean | null }>((from, to) =>
      supabase.from("appraisals").select(columns).eq("cycle_id", cycle.id).eq("review_type", "annual").order("id").range(from, to)
    );
  let appraisals: (ReportAppraisal & { management_track?: boolean | null })[];
  try {
    appraisals = await appraisalsWith("id, employee_id, manager_employee_id, division_id, status, updated_at, management_track");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/management_track/.test(msg)) throw new Error(`appraisals: ${msg}`);
    trackAvailable = false;
    notes.push("The management track check is unavailable until migration 0082 is applied.");
    appraisals = await appraisalsWith("id, employee_id, manager_employee_id, division_id, status, updated_at");
  }
  appraisals = appraisals.map((a) => ({ ...a, status: String(a.status ?? "").toUpperCase() }));
  const employees = await selectAllRows<ReportEmployee>((from, to) =>
    supabase.from("employees").select("employee_id, full_name, is_active, division_id, department_id").order("employee_id").range(from, to)
  );

  const ids = appraisals.map((a) => a.id);
  const withTechnical = new Set<string>();
  const activeScoredCheckins: ExceptionInputs["activeScoredCheckins"] = [];
  const openAgreements: ExceptionInputs["openAgreements"] = [];
  const formalCheckIns: ReminderFormalCheckIn[] = [];
  const latest = new Map<string, { appraisal_id: string; status: string; declined_at: string | null; created_at: string | null }>();
  const signed = new Set<string>();
  const legacySignoff = new Set<string>();
  const managerApproval = new Set<string>();
  const openCorrections: OperationalInputs["openCorrections"] = [];
  const failedDeliveries: OperationalInputs["failedDeliveries"] = [];

  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const tech = await supabase.from("appraisal_technical_competencies").select("appraisal_id").in("appraisal_id", chunk);
    fail("technical competencies", tech.error);
    for (const t of tech.data ?? []) withTechnical.add(t.appraisal_id);

    const checkins = await loadFormalCheckIns(supabase, chunk);
    for (const c of checkins) formalCheckIns.push({ appraisal_id: c.appraisal_id, status: c.status });
    const active = checkins.filter((c) => c.review_mode === "FORMAL_SCORED" && isActiveFormalStatus(c.status));
    if (active.length > 0) {
      const ratings = await supabase.from("check_in_competency_ratings").select("check_in_id").in("check_in_id", active.map((c) => c.id)).eq("section", "TECHNICAL");
      fail("Mid-Year competencies", ratings.error);
      const hasTech = new Set((ratings.data ?? []).map((r) => r.check_in_id));
      for (const c of active) activeScoredCheckins.push({ appraisal_id: c.appraisal_id, status: c.status, hasTechnical: hasTech.has(c.id) });
    }

    const agreements = await supabase.from("appraisal_agreements").select("appraisal_id, status, created_at, declined_at").in("appraisal_id", chunk);
    fail("agreements", agreements.error);
    for (const g of (agreements.data ?? []) as { appraisal_id: string; status: string; created_at: string | null; declined_at: string | null }[]) {
      if (g.status === "OUT_FOR_SIGNATURE") openAgreements.push({ appraisal_id: g.appraisal_id, created_at: g.created_at });
      if (g.status === "SIGNED") signed.add(g.appraisal_id);
      const prev = latest.get(g.appraisal_id);
      if (!prev || String(g.created_at ?? "") > String(prev.created_at ?? "")) latest.set(g.appraisal_id, g);
    }

    const signoffs = await supabase.from("appraisal_signoffs").select("appraisal_id").in("appraisal_id", chunk);
    fail("sign-offs", signoffs.error);
    for (const s of signoffs.data ?? []) legacySignoff.add(s.appraisal_id);

    const approvals = await supabase.from("appraisal_approvals").select("appraisal_id, role").in("appraisal_id", chunk).eq("role", "MANAGER");
    fail("workplan approvals", approvals.error);
    for (const p of approvals.data ?? []) managerApproval.add(p.appraisal_id);

    const corrections = await supabase
      .from("appraisal_corrections")
      .select("appraisal_id, issue_type, next_responsible_role")
      .in("appraisal_id", chunk)
      .eq("status", "OPEN");
    if (corrections.error) {
      if (!MISSING_RELATION.has(String((corrections.error as { code?: string }).code))) fail("corrections", corrections.error);
      if (!notes.includes(CORRECTIONS_UNAVAILABLE)) notes.push(CORRECTIONS_UNAVAILABLE);
    } else openCorrections.push(...((corrections.data ?? []) as OperationalInputs["openCorrections"]));

    const deliveries = await supabase
      .from("appraisal_notification_deliveries")
      .select("appraisal_id, recipient_employee_id, notification_kind, next_retry_at")
      .in("appraisal_id", chunk)
      .eq("status", "FAILED");
    fail("notification deliveries", deliveries.error);
    failedDeliveries.push(...((deliveries.data ?? []) as OperationalInputs["failedDeliveries"]));
  }

  const runs = await supabase
    .from("employee_sync_log")
    .select("id, status, triggered_at, error_message, warnings")
    .neq("status", "running")
    .order("triggered_at", { ascending: false })
    .limit(1);
  let latestSyncRun: SyncRunRow | null = null;
  if (runs.error) {
    notes.push("The latest employee synchronisation could not be read, so synchronisation exceptions are not shown.");
  } else latestSyncRun = ((runs.data ?? [])[0] as SyncRunRow | undefined) ?? null;

  const scored = cycle.midyear_review_enabled === true && cycle.midyear_scoring_enabled === true;
  const rows = classifyOperationalExceptions({
    cycle,
    appraisals,
    employees,
    workflow: {
      scoredMidyearAppraisalIds: scored ? new Set(ids) : new Set(),
      withTechnical,
      activeScoredCheckins,
      openAgreements,
      hrmisSupervisor: opts.hrmisSupervisor,
    },
    formalCheckIns,
    latestAgreements: [...latest.values()],
    signedAppraisalIds: signed,
    legacySignoffAppraisalIds: legacySignoff,
    managerApprovalAppraisalIds: managerApproval,
    openCorrections,
    failedDeliveries,
    latestSyncRun,
    trackAvailable,
    now: opts.now,
    today: opts.today,
  });
  return { rows, notes };
}
