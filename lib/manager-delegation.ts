/**
 * Manager delegation is withdrawn until it is redesigned (programme Phase 3). While false, existing
 * appraisal_delegations rows grant no access and are not listed; the rows themselves are kept.
 * Client-safe: imported by both server access checks and the appraisal tabs.
 */
export const MANAGER_DELEGATION_ENABLED = false;
