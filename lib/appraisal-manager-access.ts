import type { SupabaseClient } from "@supabase/supabase-js";
import { isDelegationActive, isManagerDelegationEnabled, type DelegationRow } from "@/lib/manager-delegation";

export interface ManagerAccessResult {
  isPrimaryManager: boolean;
  isDelegated: boolean;
  hasManagerAccess: boolean;
}

interface ResolveManagerAccessArgs {
  supabase: SupabaseClient;
  appraisalId: string;
  appraisalEmployeeId: string | null;
  appraisalManagerEmployeeId: string | null;
  currentEmployeeId: string | null;
}

/** Employee ids are Dataverse GUIDs; compare without braces and case. Empty never matches. */
export function normalizeEmployeeId(value: string | null | undefined): string {
  return String(value ?? "").replace(/^\{|\}$/g, "").trim().toLowerCase();
}

export function sameEmployeeId(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeEmployeeId(a);
  return x !== "" && x === normalizeEmployeeId(b);
}

const NONE: ManagerAccessResult = { isPrimaryManager: false, isDelegated: false, hasManagerAccess: false };

/**
 * Supervisor access: the supervisor of record (appraisals.manager_employee_id), or an active delegate when
 * delegation is enabled. Live HRMIS changes do not grant access; HR reassigns the supervisor instead
 * (docs/workflow-control-matrix.md section 9). The appraisee is never their own supervisor.
 */
export async function resolveManagerAccessForAppraisal(args: ResolveManagerAccessArgs): Promise<ManagerAccessResult> {
  const { supabase, appraisalId, appraisalEmployeeId, appraisalManagerEmployeeId, currentEmployeeId } = args;
  if (!normalizeEmployeeId(currentEmployeeId) || sameEmployeeId(appraisalEmployeeId, currentEmployeeId)) return NONE;

  if (sameEmployeeId(appraisalManagerEmployeeId, currentEmployeeId)) {
    return { isPrimaryManager: true, isDelegated: false, hasManagerAccess: true };
  }
  if (!isManagerDelegationEnabled()) return NONE;

  const delegation = await findActiveDelegation(supabase, appraisalId);
  const isDelegated = !!delegation && sameEmployeeId(delegation.delegated_to, currentEmployeeId);
  return { isPrimaryManager: false, isDelegated, hasManagerAccess: isDelegated };
}

/** The appraisal's active delegation, or null. A read failure (for example before migration 0082) grants nothing. */
export async function findActiveDelegation(supabase: SupabaseClient, appraisalId: string): Promise<DelegationRow | null> {
  const { data, error } = await supabase
    .from("appraisal_delegations")
    .select("id, appraisal_id, delegated_by, delegated_to, delegated_to_name, created_at, expires_at, revoked_at")
    .eq("appraisal_id", appraisalId)
    .is("revoked_at", null);
  if (error) {
    console.warn("[appraisal-manager-access] delegation lookup failed", { appraisalId, code: error.code });
    return null;
  }
  return ((data ?? []) as DelegationRow[]).find((row) => isDelegationActive(row)) ?? null;
}
