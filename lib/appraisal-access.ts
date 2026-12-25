/**
 * The single server-side authorisation model for appraisals (docs/workflow-control-matrix.md section 4).
 *
 * A decision depends on two things only: the signed-in user's relationship to the appraisal and the appraisal's
 * status. Read access never implies write access, a system administrator without the HR role has no content
 * access, and hierarchy relationships (head of department, division GM, reporting-line oversight) are read-only.
 * The appraisal page derives its buttons from the same rules (appraisalPermissions), so the browser and the API
 * agree; the API check is the control. Server-only: hierarchy lookups call Dataverse.
 */

import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUser } from "@/lib/auth";
import type { AppraisalStatus } from "@/types/appraisal";
import { resolveManagerAccessForAppraisal, sameEmployeeId } from "@/lib/appraisal-manager-access";
import { hasOversightReadAccess } from "@/lib/appraisal-oversight";
import { resolveDepartmentHeadSystemUserId } from "@/lib/hrmis-approval-auth";
import { allowAppraisalTestBypass } from "@/lib/appraisal-test-bypass";
import { statusConfig } from "@/lib/appraisal-status-display";

export interface AppraisalSubject {
  id: string;
  employee_id: string;
  manager_employee_id: string | null;
  division_id?: string | null;
  status?: string | null;
}

export type AccessUser = Pick<AuthUser, "id" | "roles"> & {
  employee_id?: string | null;
  division_id?: string | null;
};

export interface AppraisalRelation {
  isEmployee: boolean;
  /** Supervisor of record. */
  isPrimaryManager: boolean;
  /** Active delegate (only when delegation is enabled). */
  isDelegate: boolean;
  /** HRMIS head of department of the appraisee. Only resolved when needed. */
  isHod: boolean;
  /** `gm` role in the same non-null division. */
  isGm: boolean;
  /** Business administration. */
  isHr: boolean;
  /** Technical administration; grants nothing here on its own. */
  isSystemAdmin: boolean;
  /** Within the reporting line above the appraisee. Only resolved when needed. */
  isOversight: boolean;
  /** Development-only workflow testing (lib/appraisal-test-bypass.ts). */
  testBypass: boolean;
  hierarchyResolved: boolean;
}

type Actor = "employee" | "manager" | "delegate" | "hod" | "gm" | "hr" | "oversight";

export type AppraisalAction =
  | "view"
  | "view_audit"
  | "view_signoff"
  | "refresh_signoff"
  | "edit_plan"
  | "edit_employee_inputs"
  | "edit_manager_inputs"
  | "submit_plan"
  | "approve_plan_employee"
  | "approve_plan_manager"
  | "return_plan"
  | "start_self_assessment"
  | "submit_self_assessment"
  | "recall_self_assessment"
  | "submit_signoff"
  | "cancel_signoff"
  | "resend_signoff"
  | "dispute"
  | "view_hr_recommendations"
  | "edit_hr_recommendations"
  | "finalize"
  | "legacy_hod_signoff"
  | "reassign_supervisor"
  | "reopen_planning"
  | "cancel_appraisal"
  | "grant_delegation"
  | "revoke_delegation"
  | "midyear_participate"
  | "view_corrections"
  | "raise_correction"
  | "resolve_correction";

interface Rule {
  /** Actor → statuses in which that actor may act (undefined = any status). */
  actors: Partial<Record<Actor, readonly AppraisalStatus[] | "any">>;
  /** HR actions that may never be taken on one's own appraisal. */
  notOwn?: boolean;
  /** What the action is, for refusal messages. */
  label: string;
}

const ANY = "any" as const;
const READERS = { employee: ANY, manager: ANY, delegate: ANY, hod: ANY, gm: ANY, hr: ANY, oversight: ANY } as const;
const OPEN_STATUSES: AppraisalStatus[] = [
  "DRAFT",
  "PENDING_APPROVAL",
  "IN_PROGRESS",
  "SELF_ASSESSMENT",
  "SUBMITTED",
  "MANAGER_REVIEW",
  "PENDING_SIGNOFF",
  "HOD_REVIEW",
  "HR_REVIEW",
];
const MANAGER_REVIEW: AppraisalStatus[] = ["MANAGER_REVIEW", "SUBMITTED"];

export const APPRAISAL_ACTION_RULES: Record<AppraisalAction, Rule> = {
  view: { actors: READERS, label: "view this appraisal" },
  view_audit: { actors: { employee: ANY, manager: ANY, delegate: ANY, hr: ANY }, label: "view the audit trail" },
  view_signoff: { actors: { employee: ANY, manager: ANY, delegate: ANY, hod: ANY, hr: ANY }, label: "view the sign-off" },
  refresh_signoff: { actors: { employee: ANY, manager: ANY, delegate: ANY, hod: ANY, hr: ANY }, label: "refresh the sign-off status" },
  edit_plan: { actors: { employee: ["DRAFT"], manager: ["DRAFT"], delegate: ["DRAFT"] }, label: "change the workplan or competency structure" },
  edit_employee_inputs: { actors: { employee: ["SELF_ASSESSMENT"] }, label: "enter the employee's results and ratings" },
  edit_manager_inputs: { actors: { manager: MANAGER_REVIEW, delegate: MANAGER_REVIEW }, label: "enter the supervisor's results and ratings" },
  submit_plan: { actors: { employee: ["DRAFT"], manager: ["DRAFT"], delegate: ["DRAFT"] }, label: "submit the workplan for approval" },
  approve_plan_employee: { actors: { employee: ["PENDING_APPROVAL"] }, label: "approve the workplan as the employee" },
  approve_plan_manager: { actors: { manager: ["PENDING_APPROVAL"] }, label: "approve the workplan as the supervisor" },
  return_plan: {
    actors: { employee: ["PENDING_APPROVAL"], manager: ["PENDING_APPROVAL"], delegate: ["PENDING_APPROVAL"] },
    label: "return the workplan for changes",
  },
  start_self_assessment: { actors: { employee: ["IN_PROGRESS"] }, label: "start the self-assessment" },
  submit_self_assessment: { actors: { employee: ["SELF_ASSESSMENT"] }, label: "submit the self-assessment" },
  recall_self_assessment: { actors: { employee: ["MANAGER_REVIEW"] }, label: "recall the self-assessment" },
  submit_signoff: { actors: { manager: ["MANAGER_REVIEW"], hr: ["MANAGER_REVIEW"] }, notOwn: true, label: "send the appraisal for e-signature" },
  // MANAGER_REVIEW: withdrawing an agreement left open after the appraisal already returned
  cancel_signoff: {
    actors: { manager: ["PENDING_SIGNOFF", "MANAGER_REVIEW"], hr: ["PENDING_SIGNOFF", "MANAGER_REVIEW"] },
    notOwn: true,
    label: "cancel the e-signature request",
  },
  resend_signoff: {
    actors: { employee: ["PENDING_SIGNOFF"], manager: ["PENDING_SIGNOFF"], hod: ["PENDING_SIGNOFF"], hr: ["PENDING_SIGNOFF"] },
    label: "resend the signature email",
  },
  dispute: { actors: { employee: ["PENDING_SIGNOFF"] }, label: "dispute the appraisal" },
  view_hr_recommendations: { actors: { manager: ANY, delegate: ANY, hr: ANY }, notOwn: true, label: "view HR recommendations" },
  edit_hr_recommendations: {
    actors: { manager: MANAGER_REVIEW, hr: [...MANAGER_REVIEW, "HR_REVIEW"] },
    notOwn: true,
    label: "save HR recommendations",
  },
  finalize: { actors: { hr: ["HR_REVIEW"] }, notOwn: true, label: "complete the appraisal" },
  legacy_hod_signoff: { actors: { hod: ["HOD_REVIEW"] }, label: "sign off as head of department" },
  reassign_supervisor: { actors: { hr: ANY }, notOwn: true, label: "reassign the supervisor" },
  reopen_planning: { actors: { hr: ["IN_PROGRESS"] }, notOwn: true, label: "reopen planning" },
  cancel_appraisal: {
    actors: { hr: ["DRAFT", "PENDING_APPROVAL", "IN_PROGRESS", "SELF_ASSESSMENT", "SUBMITTED", "MANAGER_REVIEW"] },
    notOwn: true,
    label: "cancel the appraisal",
  },
  grant_delegation: { actors: { manager: OPEN_STATUSES }, label: "delegate this appraisal" },
  revoke_delegation: { actors: { manager: ANY, hr: ANY }, label: "revoke the delegation" },
  midyear_participate: {
    actors: { employee: ["IN_PROGRESS"], manager: ["IN_PROGRESS"], delegate: ["IN_PROGRESS"], hr: ["IN_PROGRESS"] },
    label: "take part in the Mid-Year Review",
  },
  view_corrections: { actors: { manager: ANY, delegate: ANY, hr: ANY }, label: "view HR corrections" },
  raise_correction: { actors: { hr: ["HR_REVIEW"] }, notOwn: true, label: "raise a correction" },
  resolve_correction: { actors: { hr: ["HR_REVIEW"] }, notOwn: true, label: "resolve a correction" },
};

const HIERARCHY_ACTORS: Actor[] = ["hod", "gm", "oversight"];

function actorsOf(rel: AppraisalRelation): Set<Actor> {
  const set = new Set<Actor>();
  if (rel.isEmployee) set.add("employee");
  // Nobody supervises their own appraisal, whatever the stored data says.
  if (rel.isPrimaryManager && !rel.isEmployee) set.add("manager");
  if (rel.isDelegate && !rel.isEmployee) set.add("delegate");
  if (rel.isHod && !rel.isEmployee) set.add("hod");
  if (rel.isGm && !rel.isEmployee) set.add("gm");
  if (rel.isHr) set.add("hr");
  if (rel.isOversight && !rel.isEmployee) set.add("oversight");
  if (rel.testBypass) {
    set.add("employee");
    set.add("manager");
  }
  return set;
}

export type AccessDecision =
  | { allowed: true }
  | { allowed: false; status: 403 | 409; code: "FORBIDDEN" | "INVALID_STAGE"; error: string };

export function statusLabel(status: string | null | undefined): string {
  return statusConfig[String(status ?? "")]?.label ?? String(status ?? "unknown");
}

/** Pure decision for one action. */
export function decideAppraisalAction(
  action: AppraisalAction,
  relation: AppraisalRelation,
  status: string | null | undefined
): AccessDecision {
  const rule = APPRAISAL_ACTION_RULES[action];
  const actors = actorsOf(relation);
  if (actors.size === 0) {
    return { allowed: false, status: 403, code: "FORBIDDEN", error: "You do not have access to this appraisal." };
  }
  const candidates = [...actors].filter((a) => rule.actors[a] !== undefined);
  if (candidates.length === 0) {
    return { allowed: false, status: 403, code: "FORBIDDEN", error: `You are not allowed to ${rule.label}.` };
  }
  if (rule.notOwn && relation.isEmployee && candidates.every((a) => a === "hr")) {
    return { allowed: false, status: 403, code: "FORBIDDEN", error: `You cannot ${rule.label} on your own appraisal.` };
  }
  const current = String(status ?? "").toUpperCase() as AppraisalStatus;
  const stageOk = candidates.some((a) => {
    const statuses = rule.actors[a];
    return statuses === ANY || (statuses ?? []).includes(current);
  });
  if (!stageOk) {
    return {
      allowed: false,
      status: 409,
      code: "INVALID_STAGE",
      error: `You cannot ${rule.label} while the appraisal is in ${statusLabel(current)}.`,
    };
  }
  return { allowed: true };
}

/** Relationships that do not need Dataverse: employee, supervisor, delegate, HR, GM. */
export async function resolveDirectRelation(
  supabase: SupabaseClient,
  user: AccessUser,
  appraisal: AppraisalSubject
): Promise<AppraisalRelation> {
  const roles = (user.roles ?? []) as string[];
  const employeeId = user.employee_id ?? null;
  const manager = await resolveManagerAccessForAppraisal({
    supabase,
    appraisalId: appraisal.id,
    appraisalEmployeeId: appraisal.employee_id,
    appraisalManagerEmployeeId: appraisal.manager_employee_id,
    currentEmployeeId: employeeId,
  });
  const isDelegate = manager.isDelegated === true;
  return {
    isEmployee: sameEmployeeId(appraisal.employee_id, employeeId),
    isPrimaryManager: manager.isPrimaryManager ?? (manager.hasManagerAccess && !isDelegate),
    isDelegate,
    isHod: false,
    isGm: roles.includes("gm") && !!user.division_id && !!appraisal.division_id && user.division_id === appraisal.division_id,
    isHr: roles.includes("hr"),
    isSystemAdmin: roles.includes("admin"),
    isOversight: false,
    testBypass: allowAppraisalTestBypass(),
    hierarchyResolved: false,
  };
}

/** Adds head-of-department and reporting-line oversight. Both fail closed when HRMIS cannot be read. */
export async function withHierarchy(
  relation: AppraisalRelation,
  user: AccessUser,
  appraisal: AppraisalSubject
): Promise<AppraisalRelation> {
  if (relation.hierarchyResolved) return relation;
  const employeeId = user.employee_id ?? null;
  let isHod = false;
  if (employeeId && !relation.isEmployee) {
    isHod = sameEmployeeId(await resolveDepartmentHeadSystemUserId(appraisal.employee_id), employeeId);
  }
  const isOversight = !relation.isEmployee && (await hasOversightReadAccess(user, appraisal));
  return { ...relation, isHod, isOversight, hierarchyResolved: true };
}

/** Full relationship, including hierarchy. Used by the appraisal page. */
export async function resolveAppraisalRelation(
  supabase: SupabaseClient,
  user: AccessUser,
  appraisal: AppraisalSubject
): Promise<AppraisalRelation> {
  return withHierarchy(await resolveDirectRelation(supabase, user, appraisal), user, appraisal);
}

/** True when the user can only read (hierarchy relationships), so the page shows no actions. */
export function isReadOnlyRelation(relation: AppraisalRelation): boolean {
  const actors = actorsOf(relation);
  return ![...actors].some((a) => !HIERARCHY_ACTORS.includes(a));
}

export function hasAnyAccess(relation: AppraisalRelation): boolean {
  return actorsOf(relation).size > 0;
}

export type AppraisalPermissions = Record<AppraisalAction, boolean>;

/** Every action's outcome for the page, from the same rules the API applies. */
export function appraisalPermissions(relation: AppraisalRelation, status: string | null | undefined): AppraisalPermissions {
  const out = {} as AppraisalPermissions;
  for (const action of Object.keys(APPRAISAL_ACTION_RULES) as AppraisalAction[]) {
    out[action] = decideAppraisalAction(action, relation, status).allowed;
  }
  return out;
}

export type AuthorizeResult =
  | { ok: true; relation: AppraisalRelation }
  | { ok: false; response: NextResponse; relation: AppraisalRelation | null };

/**
 * Route guard: resolves the relationship (hierarchy only when the direct relationship is not enough and the
 * action admits hierarchy actors) and returns a ready-made refusal response.
 */
export async function authorizeAppraisal(
  supabase: SupabaseClient,
  user: AccessUser | null | undefined,
  appraisal: AppraisalSubject,
  action: AppraisalAction
): Promise<AuthorizeResult> {
  if (!user?.id) {
    return { ok: false, relation: null, response: NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 }) };
  }
  let relation = await resolveDirectRelation(supabase, user, appraisal);
  let decision = decideAppraisalAction(action, relation, appraisal.status);
  const admitsHierarchy = HIERARCHY_ACTORS.some((a) => APPRAISAL_ACTION_RULES[action].actors[a] !== undefined);
  if (!decision.allowed && decision.code === "FORBIDDEN" && admitsHierarchy) {
    relation = await withHierarchy(relation, user, appraisal);
    decision = decideAppraisalAction(action, relation, appraisal.status);
  }
  if (decision.allowed) return { ok: true, relation };
  return {
    ok: false,
    relation,
    response: NextResponse.json({ error: decision.error, code: decision.code }, { status: decision.status }),
  };
}

/** Standard refusal for a request about an appraisal that does not exist. */
export function appraisalNotFound(): NextResponse {
  return NextResponse.json({ error: "Appraisal not found", code: "NOT_FOUND" }, { status: 404 });
}

/** The columns every authorisation decision needs. */
export const APPRAISAL_ACCESS_COLUMNS = "id, employee_id, manager_employee_id, division_id, status";

export type AppraisalRow = AppraisalSubject & Record<string, unknown>;

export type LoadedAppraisal =
  | { ok: true; appraisal: AppraisalRow; relation: AppraisalRelation }
  | { ok: false; response: NextResponse };

/** Loads the appraisal (all columns) and authorises one action on it. */
export async function loadAppraisalForAction(
  supabase: SupabaseClient,
  user: AccessUser | null | undefined,
  appraisalId: string,
  action: AppraisalAction
): Promise<LoadedAppraisal> {
  if (!user?.id) return { ok: false, response: NextResponse.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, { status: 401 }) };
  const { data, error } = await supabase.from("appraisals").select("*").eq("id", appraisalId).maybeSingle();
  if (error || !data) return { ok: false, response: appraisalNotFound() };
  const appraisal = data as AppraisalRow;
  const auth = await authorizeAppraisal(supabase, user, appraisal, action);
  if (!auth.ok) return { ok: false, response: auth.response };
  return { ok: true, appraisal, relation: auth.relation };
}
