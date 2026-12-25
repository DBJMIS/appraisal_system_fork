/**
 * Manager delegation feature switch. Off unless NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED is "true".
 * While off, appraisal_delegations rows grant no access and are not listed; the rows themselves are kept.
 * Rules when on: docs/workflow-control-matrix.md section 8. Delegation never confers signing authority.
 * Client-safe: imported by both server access checks and the appraisal tabs.
 */
export function isManagerDelegationEnabled(): boolean {
  return process.env.NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED === "true";
}

export interface DelegationRow {
  id: string;
  appraisal_id?: string;
  delegated_by?: string | null;
  delegated_to: string;
  delegated_to_name?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
  revoked_at?: string | null;
}

/** Active means not revoked and not past its expiry. */
export function isDelegationActive(row: Pick<DelegationRow, "expires_at" | "revoked_at">, now: Date = new Date()): boolean {
  if (row.revoked_at) return false;
  if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) return false;
  return true;
}
