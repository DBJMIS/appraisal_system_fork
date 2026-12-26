/**
 * Known exceptions in the current migration chain, recorded during the database
 * baseline review. Tests in tests/db/ fail when the chain drifts from this register,
 * so any new exception has to be added here deliberately.
 */

/**
 * Supabase versions shared by more than one file; schema_migrations can record only one file per version.
 * Renumbering either file changes recorded history, so it waits until the live schema_migrations table has
 * been read (docs/database-deployment.md, "Duplicate versions").
 */
export const KNOWN_DUPLICATE_VERSIONS = {
  "0049": ["0049_360_manager_and_audit.sql", "0049_5_reset_appraisal_data.sql"],
  "0063": ["0063_appraisal_delegations.sql", "0063_employee_sync_log.sql"],
};

/** Data-destroying statements permitted in active migrations, per file. */
export const DESTRUCTIVE_ALLOWLIST = {
  "0019_workplan_dbj_schema.sql": { "drop column": "actual_result converted from text to numeric" },
  "0020_full_appraisal_workflow.sql": { "drop column": "appraisals.status converted from enum to text" },
  "0050_annual_only_appraisal.sql": { "delete from": "deletes duplicate appraisals and non-annual cycle_review_types" },
  "0051_process_driven_workflow.sql": { "drop column": "appraisal_cycles.phase removed" },
  "0054_rating_scale_1_to_10.sql": { "delete from": "replaces A-E rating_scale and deletes A-E factor ratings" },
  "0062_eq_employee_id.sql": { "drop table": "eq_drafts and eq_results recreated keyed by employee_id" },
  "0064_development_profile_employees_employee_id.sql": {
    "delete from": "deletes development profiles that cannot be mapped to employee_id",
    "drop column": "uuid employee_id replaced by text employee_id",
  },
  "0082_workflow_integrity.sql": {
    "delete from":
      "inside transition_appraisal_status(): clears a workplan's approvals when the appraisal returns to DRAFT, as request-changes did before; applying the migration deletes no rows",
  },
};

/**
 * Administrative scripts kept outside the migration chain. Each must refuse to run without the named
 * session confirmation, and none may be placed back under supabase/migrations.
 */
export const ADMIN_SCRIPTS = {
  "reset_appraisal_data.sql": {
    origin: "0049_5_reset_appraisal_data.sql (now a no-op migration)",
    confirmation: "app.confirm_destructive_reset",
  },
};

/**
 * Corrections made to already-recorded migrations. The Supabase CLI tracks versions only and never re-runs a
 * recorded version, so these change new installations and nothing else.
 */
export const HISTORICAL_MIGRATION_CORRECTIONS = {
  "0041_user_roles_view_for_operational_plan.sql":
    "user_roles.role exposed as text, as in the live project; the enum-typed view made 0042, 0043 and 0048 fail on new installations",
  "0049_5_reset_appraisal_data.sql":
    "TRUNCATE of 19 tables replaced by a no-op; original kept in supabase/admin/reset_appraisal_data.sql",
};

/** Columns the application references that the migration chain does not create. */
export const KNOWN_APP_SCHEMA_DRIFT = {};

/**
 * Differences between the chain and the live project, from live schema metadata (2026-09-28).
 * Not asserted offline; checked by supabase/preflight/preflight.sql.
 */
export const KNOWN_LIVE_DRIFT = {
  "employees.department_head_system_user_id":
    "added by 0013 but absent live; never populated by any sync; the application no longer reads it",
  "app_users.roles": "added outside the chain live (text[] NOT NULL); 0080 adds it only where missing",
};

/**
 * Classification of every non-extension function in the public schema.
 * active | active_inconsistent | legacy_referenced | dead | unknown
 */
export const FUNCTION_REGISTER = {
  set_management_flag: { status: "active", note: "BEFORE INSERT/UPDATE trigger on appraisals" },
  set_initial_appraisal_status: { status: "active", note: "trigger on appraisals; defaults status to DRAFT" },
  appraisal_cycle_activate_360: { status: "active", note: "trigger on appraisal_cycles" },
  feedback_cycle_activate_participants: { status: "active", note: "trigger on feedback_cycle" },
  feedback_participant_generate_reviewers: { status: "active", note: "trigger on feedback_participant" },
  feedback_response_lock_after_submit: { status: "active", note: "trigger on feedback_response" },
  approve_workplan: {
    status: "dead",
    note: "workplan/approve route retired (410) in Batch 4; bypassed dual approval; EXECUTE revoked from anon/authenticated in 0082; kept for history",
  },
  reject_workplan: {
    status: "dead",
    note: "workplan/reject route retired (410) in Batch 4; writes 'workplan_draft', rejected by the status CHECK; EXECUTE revoked in 0082",
  },
  submit_workplan_for_approval: {
    status: "dead",
    note: "its only caller, the workplan/submit route, was retired in Batch 3; writes 'workplan_submitted', rejected by the status CHECK",
  },
  can_edit_workplan: { status: "dead", note: "no application, policy or trigger caller" },
  can_edit_assessment: { status: "dead", note: "no application, policy or trigger caller" },
  get_360_anonymous_report: {
    status: "unknown",
    note: "no application caller; exposed through PostgREST RPC; SECURITY INVOKER over a security_invoker view",
  },
  midyear_correction_enabled: { status: "active", note: "0074: true only when app.midyear_correction = 'on' in the transaction" },
  guard_completed_midyear_check_in: { status: "active", note: "0074: BEFORE UPDATE trigger on check_ins; locks COMPLETE formal reviews" },
  guard_completed_midyear_child: {
    status: "active",
    note: "0074: BEFORE INSERT/UPDATE trigger on check_in_responses and check_in_competency_ratings of COMPLETE formal reviews",
  },
  guard_midyear_score_revision: {
    status: "active",
    note: "0075: BEFORE UPDATE trigger on appraisal_score_snapshots; MIDYEAR revisions are immutable apart from being superseded once",
  },
  guard_midyear_review_revision: {
    status: "active",
    note: "0075: BEFORE UPDATE trigger on midyear_review_revisions; reopen facts are immutable, an open revision may be completed once",
  },
  reopen_midyear_review: {
    status: "active",
    note: "0075: called by the check-in PATCH route (REOPEN); service_role only; reopens a COMPLETE formal review while IN_PROGRESS",
  },
  admin_create_app_user: { status: "active", note: "0081: POST /api/admin/users; inserts app_users and audit_log atomically; service_role only" },
  admin_update_app_user: {
    status: "active",
    note: "0081: PATCH /api/admin/users/[id]; update, last-admin rule and audit_log atomically; service_role only",
  },
  app_user_audit_row: { status: "active", note: "0081: helper for the audit_log row shape" },
  app_user_legacy_role: { status: "active", note: "0081: mirrors lib/app-user-legacy-role.ts" },
  transition_appraisal_status: {
    status: "active",
    note: "0082: transitionStatus() in lib/appraisal-workflow.ts; compare-and-set status change with timeline and audit; service_role only",
  },
  appraisal_transition_allowed: { status: "active", note: "0082: transition table; must equal VALID_TRANSITIONS" },
  reassign_appraisal_supervisor: {
    status: "active",
    note: "0082: POST /api/appraisals/[id]/reassign-supervisor; reassignment, delegation revocation and audit atomically; service_role only",
  },
  guard_final_score_snapshot: {
    status: "active",
    note: "0083: BEFORE UPDATE trigger on appraisal_score_snapshots; FINAL revisions are immutable apart from being superseded once",
  },
  supersede_final_score_on_reopen: {
    status: "active",
    note: "0083: AFTER UPDATE OF status trigger on appraisals; supersedes the current FINAL when the appraisal leaves the sign-off stages backwards",
  },
  open_appraisal_correction: {
    status: "active",
    note: "0084: POST /api/appraisals/[id]/corrections; records an HR correction and, only when asked (switch), returns HR_REVIEW to MANAGER_REVIEW; service_role only",
  },
  resolve_appraisal_correction: {
    status: "active",
    note: "0084: POST /api/appraisals/[id]/corrections/[correctionId]/resolve; closes an open correction once back in HR_REVIEW; service_role only",
  },
  guard_complete_with_open_correction: {
    status: "active",
    note: "0084: BEFORE UPDATE OF status trigger on appraisals; an appraisal with an OPEN correction cannot become COMPLETE",
  },
  claim_employee_sync_run: {
    status: "active",
    note: "0085: lib/employee-sync.ts; starts an employee synchronisation run under an advisory lock, marks stale runs interrupted, refuses overlapping runs; service_role only",
  },
  guard_cycle_status_transition: {
    status: "active",
    note: "0085: BEFORE UPDATE OF status trigger on appraisal_cycles; draft→open/closed, open→closed, closed→open/archived only",
  },
};
