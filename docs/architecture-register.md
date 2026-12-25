# Architecture register

The application has been built in three overlapping generations:

- an early prototype: browser Supabase client, lowercase statuses, a placeholder Dynamics client;
- a first DBJ workflow: SQL workplan RPCs, an unweighted score engine, manual sign-off rows;
- the current DBJ implementation: NextAuth, service-role server routes, `lib/appraisal-workflow.ts`, `lib/summary-calc.ts`, score snapshots, Adobe Sign.

This register names the **authoritative** implementation of each capability. Further work consolidates onto these, and **no new parallel implementation should be introduced**. The legacy register below lists what remains of the older generations and what happened to it in Batch 3.

Evidence was gathered from the repository and a full migration replay. Findings are marked:

- **(L)**: verified locally in code or tests;
- **(E)**: depends on the live environment and is unverified;
- **(P)**: needs a business or policy decision.

## Batch 4 status

Batch 4 consolidated the workflow. The capability sections below keep the findings as they were recorded; this table says what changed. The workflow specification is [the workflow control matrix](workflow-control-matrix.md).

| Capability | Batch 4 change | Still open |
| --- | --- | --- |
| 2. Supervisor relationships | The stored supervisor is authoritative; HRMIS differences are reported, and HR reassigns with `reassign_appraisal_supervisor` (0082). `create-missing` uses the generator's `resolveAppraisalTargets`. The management track comes from the appraisee and is frozen at approval (`appraisals.management_track`) | `reporting_lines`, the division source **(P)**, the `is_management` trigger; backfill of frozen tracks (deployment) |
| 3. Authorization | One model, `lib/appraisal-access.ts` (`loadAppraisalForAction`, `appraisalPermissions`), used by every `/api/appraisals/[id]` route and by the page. A system administrator alone gets no appraisal content. The live-HRMIS manager fallback is gone. Middleware: `/admin/operational-plan` follows the HR-or-admin rule | Role normalisation helper (capability 1) |
| 4. Status transitions | `transition_appraisal_status` (0082) is the only status writer, atomic with timeline and audit; static guard `tests/static/workflow-guards.test.ts`. `IN_PROGRESS` added to the dashboard stages; `CANCELLED` is a real status behind a switch | Enabling cancellation **(P)** |
| 5. Workplan | Dual approval with a fingerprint of the approved revision; RPC approve/reject routes retired; structure edits `DRAFT` only; supervisor required before submission | `workplans.status` remains `draft` (set only by the retired RPC) |
| 6. Competencies | `technical-competencies` has stage and owner checks, validates before writing, and HR can no longer overwrite ratings | Leadership seed weights **(P)** |
| 7. Completion | Weight totals and explicit supervisor results per objective are in `calcCompletion`; readiness equals submission validation | Technical competencies optional in annual **(P)** |
| 8. Scoring | `calculate-score` and `recommendation` are HR-only through the access model | Retirement of the second engine (Batch 5) |
| 9. Snapshots | FINAL snapshots are never deleted; `complete` requires the signed current agreement and both approvals | FINAL on withdrawal; snapshot write failure is still logged, not blocking (Batch 5) |
| 11. Signatures | Signer routing in `lib/signoff-routing.ts` (employee, supervisor of record, HRMIS head of department); application roles no longer change it; delegates never sign; signers stored in `signer_chain`; cycle names from the cycle record (`lib/appraisal-cycle-label.ts`) | Re-checking `signer_chain` at finalisation (Batch 5); webhook URL **(E)** |
| 12. Notifications | Approve, return, recall, dispute, complete, reopen planning, reassignment and delegation notify the parties in-app (`lib/appraisal-notify.ts`); failures never reverse a transition | Template consolidation and in-app delivery without `app_users` (Batch 5) |
| 14. Audit | Status changes, reassignment and their audit rows are atomic | Actor names for employees without `app_users`; timeline retirement |

## Batch 5 status

Batch 5 consolidated scoring. The definitive rules, the lifecycle and the HR questions are in [the scoring specification](scoring-specification.md).

| Capability | Batch 5 change | Still open |
| --- | --- | --- |
| 6. Competencies | Rating labels from one module (`lib/rating-scale.ts`, equal to 0054); legend corrected | Label confirmation (Q9) **(P)** |
| 7. Completion | An empty scored section blocks sign-off with a named blocker; `ANNUAL_SCORE_NO_TECHNICAL` exception; pre-flight D20 | Exemption or reweighting (Q2) **(P)** |
| 8. Scoring | One engine (`calcSummary`, `summary-calc/v2`) and one KPI rule (`calcKpiResult`). The second engine, `recommendation-engine` and their routes are retired (410); the legacy summary page redirects. Supervisor results only, no fallback; missing means no points and no total; decimal-exact rounding; one display format | Floor, caps, DATE rule and thresholds await confirmation (Q1, Q4, Q6, Q7) **(P)** |
| 9. Snapshots | FINAL revisions with reasons, immutable rows and supersession in the status transaction (0083); a failed snapshot blocks sign-off; agreement and PDF hash linked; rules and input fingerprint stored; reports read `lib/official-scores.ts` (OFFICIAL, AWAITING_FINALISATION or IN_PROGRESS) | 0083 live **(E)**; HR Review has no return route (R-B5-2) |
| 11. Signatures | Provider completion must match the stored chain; finalisation re-checks the chain and the snapshot link | Live signer emails **(E)** |
| 2. Supervisor relationships | The track is the same for every viewer and output; read-only backfill preview | Reviewed backfill and classification (Q10) **(P)** |

## Batch 6 status

Batch 6 simplified the journeys on top of the Batch 4 and 5 implementations. It added no parallel implementation: every new screen calls the existing routes, the access model and `transition_appraisal_status`. Details are in [Batch 6 user experience](batch6-user-experience.md).

| Capability | Batch 6 change | Still open |
| --- | --- | --- |
| 3. Authorization | New actions in `lib/appraisal-access.ts`: `view_corrections` (HR, supervisor, delegate), `raise_correction` and `resolve_correction` (HR in `HR_REVIEW`, not own) | — |
| 4. Status transitions | `HR_REVIEW` → `MANAGER_REVIEW`, used only by `open_appraisal_correction` (0084) and behind `HR_RETURN_FOR_CORRECTION_ENABLED`; trigger `guard_complete_with_open_correction` | HR decision B6-3 **(P)**; 0084 live **(E)** |
| 5. Workplan | Optional agreement at submission (`lib/workplan-approval.ts`, `WORKPLAN_SUBMIT_APPROVAL_ENABLED`), using the same fingerprinted approval record; return notice (`lib/workplan-return-notice.ts`) | B6-1, B6-2 **(P)** |
| 7. Completion | Start Final Review uses the route's `midyearSelfAssessmentBlocker` before the click; HR finalisation checks are one module (`lib/appraisal-finalisation.ts`), used by `complete` and the HR Review panel | — |
| 9. Snapshots | A return supersedes the FINAL through the 0083 trigger; signed agreements are never cancelled | — |
| 10. Mid-year | Read-only carry-forward of the employee's own Mid-Year inputs (`/api/appraisals/[id]/midyear-carry-forward`, `loadMidyearCarryForward`); informal check-ins never write annual results | B6-8 confirmation **(P)** |
| 12. Notifications | `appraisal.returned_for_correction` (in-app) | Joiner notification (B6-7) **(P)** |
| Dashboard | One source of "what to do next": `lib/action-items.ts` (employee, supervisor, HR), also feeding "Pending reviews" | HOD department summary (G-05) |
| Confirmations | One dialog component, `components/appraisal/ConfirmActionDialog.tsx`, for every consequential action added or changed in Batch 6 | — |

## 1. Authentication and identity

- **Authoritative:**
  - `lib/auth-options.ts`: NextAuth JWT; Entra ID plus UAT credentials outside production; roles reloaded from active `app_users` on refresh.
  - `lib/auth.ts` `getCurrentUser()`: the only server identity resolver. It uses active `app_users` first and `employees` second.
  - `middleware.ts`: session gate and coarse `/admin` role gate.
- **Alternatives:** none remain.
  - Retired in Batch 3: `/api/auth/resolve-user` and `lib/dynamics-user-resolver.ts` (which wrote `employees` and `reporting_lines` on a GET), `lib/supabase-server.ts`, and the `signIn`/`signOut` stubs.
  - `GET /api/me` and `useAuth` remain as the browser's view of the session.
- **Database objects:** `app_users` (`roles text[]`, legacy `role` enum), `employees`, `uat_login_credentials`.
- **Conflicts:**
  - Role fallback differs by path **(L)**. `getCurrentUser()` and the UAT refresh fall back to the legacy `role` when `roles` is empty; the Entra JWT and `/api/me` read only `roles`. A legacy HR user with empty `roles` therefore has server access but no admin navigation. Pre-flight D11 counts such users.
  - `AuthUser.id` is `app_users.id` for users with an `app_users` row, but the Dataverse GUID otherwise **(L)**.
- **Action:** one role-normalisation helper shared by the JWT, `/api/me` and `getCurrentUser()`; separate `appUserId` and `employeeId` on `AuthUser`. **Batch 4.**

## 2. Employee and supervisor relationships

- **Authoritative:** live Dataverse through `lib/dynamics-org-service.ts`, wrapped by `lib/reporting-structure.ts` (`getReportingStructureFromDynamics`) and `lib/hrmis-approval-auth.ts`. Employees are copied into `employees` by `/api/sync/employees`.
- **Alternatives:** the `reporting_lines` table, read in about eight places (development profile, 360 reviewer eligibility, reminder escalation, the DB fallback in `reporting-structure.ts`).
  - Nothing writes it any more: the only writers, `dynamics-user-resolver` and the unused `syncReportingLines`, are retired or dead.
  - **Retired in Batch 3:** `lib/dynamics.ts` (stub) and `lib/manager-reviews-data.ts`. The read of `employees.department_head_system_user_id`, which never existed live, was removed.
- **Database objects:** `employees`, `reporting_lines`, `employee_sync_log`, `appraisals.manager_employee_id` and `division_id`, trigger `trg_set_management_flag`.
- **Conflicts:**
  - `reporting_lines` is stale or empty, yet still read **(L, E)**. The admin sync message still reports a "reporting lines" count, which the sync never produces.
  - `division_id` comes from three different Dataverse fields: sync uses the department, the appraisal generator uses the custom division, and the session uses `systemusers` division. `isGmForDivision` compares them **(L)**.
  - The 0002 trigger derives `appraisals.is_management` from `employees.employee_type`. The sync never sets it, so the column keeps its `non_management` default and the flag is always false **(L)**. Pages, PDFs and FINAL snapshots resolve the track live from Dynamics instead (`lib/management-track.ts`). But `submit-for-approval` uses only the flag, so it does not require leadership weights for managers **(L)**.
  - `create-missing` inserts appraisals with no `manager_employee_id` **(L)**; pre-flight D6 counts them.
- **Action:** see [HRMIS readiness](hrmis-readiness.md); decide the division source **(P)**; populate or retire `reporting_lines`; make `submit-for-approval` use `resolveManagementTrack`. **Batch 4.**

## 3. Authorization

- **Authoritative:**
  - `lib/route-guards.ts`: `requireAdmin`, `requireHrOrAdmin`, `isGmForDivision`.
  - `lib/appraisal-manager-access.ts`: the live HRMIS manager, falling back to `manager_employee_id`.
  - `lib/appraisal-oversight.ts`: read-only access up the management chain.
  - `lib/evidence-auth.ts`.
  - `lib/appraisal-test-bypass.ts`: inert outside development.
- **Alternatives:** inline `canAccess` helpers in about 15 appraisal routes.
  - **Retired in Batch 3:** `lib/permissions.ts` and `hooks/use-permissions.ts`.
  - Delegation is withdrawn (Batch 1).
- **Database objects:** RLS on every table. The server uses the service role, so RLS is defence in depth. 0074 and 0077 removed the remaining anon-readable policies.
- **Conflicts (L):**
  - Some routes accept the live HRMIS manager while others (technical competencies, summary, completion, audit, sign-off status and download) check only `manager_employee_id`.
  - Oversight and GM read access are applied inconsistently across the appraisal tabs.
  - The middleware requires `hr` for `/admin/appraisals` and `/admin/360`, where the APIs accept `admin`.
  - `/hr/operational-plan` links to `/admin/operational-plan/[id]`, which the middleware restricts to `admin`.
- **Action:** a single `authorizeAppraisalAccess(user, appraisal, { oversight, gm })` used by every appraisal route; align the middleware with `isHrOrAdmin`. **Batch 4.**

## 4. Appraisal status transitions

- **Authoritative:** `lib/appraisal-workflow.ts` (`VALID_TRANSITIONS`, `transitionStatus` compare-and-set), backed by the `appraisals_status_check` constraint. The vocabulary comes from `types/appraisal.ts`.
- **Alternatives:**
  - **Retired in Batch 3:** `lib/appraisal-state-machine.ts` (lowercase phases). The browser pages `/self-assessment/[id]` and `/manager/reviews/[id]` wrote invalid lowercase statuses; they now redirect to `/appraisals/[id]`. The `submit-manager-review` route is retired too.
  - The routes `status`, `create-checkin`, `dashboard/[employeeId]`, `copy-previous` and `cycles/[id]/open-assessment` remain only as 410 tombstones; the containment tests probe the first four. The dead "Start Assessment" button that called `open-assessment` was removed in Batch 3.
- **Conflicts:**
  - `CANCELLED` is allowed by the constraint but is not in `APPRAISAL_STATUS` **(L)**.
  - `IN_PROGRESS` is missing from `DASHBOARD_WORKFLOW_ORDER`, so the employee dashboard strip shows it as stage 0 **(L)**.
  - The status update, timeline row and audit row are written separately, not atomically **(L)**.
- **Action:** derive dashboard stage lists from `APPRAISAL_STATUS`; decide whether `CANCELLED` is a real state **(P)**; make transitions atomic (see [Operations and recovery](operations-and-recovery.md)). **Batch 4.**

## 5. Workplan management and approval

- **Authoritative:**
  - `/api/appraisals/[id]/workplan` (GET, POST) and `/api/workplan-items/[id]/manager`.
  - Dual approval: `submit-for-approval`, `approve` and `request-changes` over `appraisal_approvals`.
  - Excel import and export, and evidence uploads.
- **Alternatives:**
  - The RPC flow: `workplan/approve` and `workplan/reject`, which call `approve_workplan`/`reject_workplan`; the `/workplan-approvals` page; `WorkplanApprovalList`; and the dead branch in `WorkplanSection` (`canApproveWorkplan = false`). All of them depend on `workplans.status = 'submitted'`, which nothing sets.
  - **Retired in Batch 3:** `workplan/submit` (whose RPC always failed), `workplan-can-submit`, `/api/workplans/pending-approval`, `lib/workplan-copy.ts`, and the `/workplans` pages (now redirects).
- **Conflicts:**
  - `workplans.status` stays `draft` under the authoritative flow **(L)**.
  - The workplan POST allows structural edits up to `MANAGER_REVIEW`, while `canEditField` says DRAFT only **(L, P)**.
  - The inline `calcPoints` in the workplan route has no 20% floor, unlike `summary-calc` **(L, P)**. The stored `points` are display-only; official scores use `summary-calc`.
- **Action:** retire the RPC flow and its functions. Approval policy is out of scope until decided **(P)**. **Batch 4.**

## 6. Competency assessment

- **Authoritative:** `/api/appraisals/[id]/factor-ratings` (core, productivity, leadership) and `/api/appraisals/[id]/technical-competencies`; reference data through `lib/admin-reference-data.ts`.
- **Alternatives:** none active; the legacy browser pages were redirected in Batch 3.
- **Conflicts (L):**
  - `technical-competencies` POST has no stage check.
  - Its PUT persists weights before validating that they total 100%, and lets HR overwrite self and manager ratings.
  - Rating codes are not constrained to 1-10 on that table.
  - The 0016 seed gives the five Leadership factors weights totalling 135 (35, 35, 20, 10, 35) **(L)**. Section scores divide by the weight total, so the result stays in range, but each factor counts for its share of 135. The live values may have been edited through reference data **(E)**. Whether the weights are as intended is a policy question **(P)**.
  - `factor-ratings` enforces all of these.
- **Action:** apply the `factor-ratings` rules to `technical-competencies`. **Batch 4.**

## 7. Completion validation

- **Authoritative:** `lib/appraisal-completion.ts` (`calcCompletion`) through `lib/appraisal-completion-report.ts`, used by `/completion`, `submit-for-approval`, `submit-self-assessment` and `signoff/submit`. Mid-year uses `lib/midyear-lifecycle.ts`.
- **Conflicts:**
  - `calcCompletion` does not check that workplan weights total 100%, while `submit-for-approval` does. The button can be enabled and the submission then refused **(L)**.
  - `MANAGER_REVIEW` completion does not require manager results on workplan items **(L, P)**.
  - Technical competencies are optional in the annual workflow but required for mid-year **(P)**.
- **Action:** move the workplan weight check into `calcCompletion`. **Batch 4.**

## 8. Scoring

- **Authoritative:** `lib/summary-calc.ts` (`calcSummary`, `calcPoints` with a 20% floor, `GRADE_BANDS`), fed by `lib/appraisal-summary-input.ts` (annual) and `lib/midyear-summary-input.ts`.
- **Alternatives, retained temporarily:**
  - `lib/score-engine.ts` with `/calculate-score` (an unweighted average that double-weights items and has a rating-band gap), `lib/recommendation-engine.ts` with `/recommendation`, and `/api/hr/recommendations`.
  - None has a UI caller since Batch 3 removed `SummarySection`. They are kept because `appraisal_section_scores` history is still read through `lib/official-scores.ts`.
- **Conflicts:** described above **(L)**. The PDF's per-table rows recompute section scores inline; its headline uses `calcSummary`.
- **Action:** retire `score-engine`, `calculate-score`, `recommendation-engine` and the routes together, keeping the read-only historical fallback. **Batch 4.** Scoring formulas themselves are out of scope.
- **Batch 5 outcome:** done. See the Batch 5 status table above and [the scoring specification](scoring-specification.md).

## 9. Score snapshots

- **Authoritative:** `lib/appraisal-score-snapshot.ts`, the sole writer of `appraisal_score_snapshots`. FINAL is written at `signoff/submit`; MIDYEAR when a formal mid-year review completes. `lib/official-scores.ts` is the reporting reader.
- **Conflicts:**
  - The FINAL snapshot is not cleared or superseded when sign-off is cancelled, declined or disputed. 0075 forbids superseding FINAL rows, so a stale FINAL remains until the next submission overwrites it **(L)**; pre-flight D14 counts these.
  - A failure to write FINAL is logged and ignored **(L)**.
  - The employee dashboard strip reads `appraisal_section_scores` directly, so it shows no score for modern appraisals **(L)**.
- **Action:** decide the FINAL lifecycle on withdrawal **(P)**; switch the dashboard strip to `loadOfficialScores`. **Batch 4.**
- **Batch 5 outcome:** withdrawal supersedes the FINAL (0083 trigger), a failed write blocks sign-off, and the dashboard strip, history and HR review read the official-score interface.

## 10. Mid-year assessments

- **Authoritative:** the `lib/midyear-*` modules, `/checkins` routes, `/midyear-context`, 0071-0075 (locks, revisions, `reopen_midyear_review`).
- **Alternatives:**
  - The `checkins/[id]/responses` PATCH has no UI caller but is covered by security tests; it is retained temporarily.
  - **Retired in Batch 3:** the standalone `/appraisals/[id]/checkins` page (now redirects) and its card components.
- **Conflicts:**
  - Informal check-ins let HR save employee responses; formal ones do not **(L, P)**.
  - Window-open notices exist in two ledgers: `midyear_window_notices` and `appraisal_notification_deliveries` **(L)**.
- **Action:** retire the `responses` route after its tests move to the main route; choose one window-notice mechanism. **Batch 4.**

## 11. Electronic signatures

- **Authoritative:**
  - `lib/signoff-agreements.ts` (agreement state machine and provider sync), `lib/adobe-sign.ts` and `lib/adobe-sign-webhook.ts` (shared by both webhook URLs).
  - The `signoff/*` routes and `check-adobe-status`.
  - New in Batch 3: the read-only reconciliation report `lib/signoff-reconciliation.ts`.
- **Alternatives:**
  - The legacy `/api/appraisals/[id]/signoff` route writes manual `appraisal_signoffs` rows for `HOD_REVIEW`/`HR_REVIEW`. It has no UI caller and is covered by lifecycle tests.
  - The `/api/webhooks/adobe-sign-v2` URL is kept until the registered URL is confirmed **(E)**.
  - **Retired in Batch 3:** `lib/appraisal-html-template.ts`.
- **Conflicts:**
  - 2- or 3-signer routing checks `app_users.role in ('gm','admin')`, but `gm` can no longer be assigned **(L, P)**.
  - The "HR officer" shown is an arbitrary active HR row **(L)**. The Adobe agreement has no HR signer (employee, manager, optional HOD), yet the PDF template and sign-off status still show an HR Officer stage **(L, P)**.
  - `FY 2026` is hardcoded in agreement names, file names and messages **(L)**.
- **Action:** see [Operations and recovery](operations-and-recovery.md); routing and cycle naming fixes in **Batch 4**.

## 12. Notifications

- **Authoritative:**
  - Transport: `lib/email.ts` (Microsoft Graph).
  - In-app notifications: `lib/notifications/create.ts`.
  - Scheduled reminders: `lib/email-templates.ts`, the reminder planner and delivery modules, the 0076 ledger and the daily cron.
- **Alternatives:** `lib/notifications.ts` (plain-text workflow mail plus sign-off HTML), `lib/midyear-notifications.ts` and `lib/feedback-email.ts`. These are four template systems with different base-URL rules.
- **Conflicts:**
  - In-app notifications need an `app_users` row, so most employees receive none **(L, E)**.
  - Several transitions send nothing: approve, request changes, dispute, recall and complete **(L, P)**.
- **Action:** consolidate onto `email-templates` and `email.ts`; key in-app notifications by employee. **Batch 4.**

## 13. Reporting

- **Authoritative:**
  - `lib/official-scores.ts`;
  - the dashboard modules (`dashboard-hr-stats`, `dashboard-manager-stats`, `dashboard-employee-strip`);
  - `lib/appraisals-list-data.ts`;
  - `lib/midyear-report-data.ts` (`/hr/midyear`);
  - outstanding actions.
- **Alternatives:**
  - `/hr/analytics`, `/hr/trends`, `/hr/review` and `/history` filter on lowercase statuses, so they return nothing for current appraisals **(L)**. Whether to revive or retire them is a business decision **(P)**. They are unlinked.
  - **Retired in Batch 3:** `lib/dashboard-data.ts`, the `/api/dashboard/hr-stats` and `/api/dashboard/manager-stats` routes (the dashboard calls the library directly), and the HR deadlines mock-up.
- **Conflicts:** three score-band definitions; divisions resolved through Dynamics in one module and `employees.division_name` in others; `FY 2026` in the AI-insights prompt **(L)**.
- **Action:** decide the fate of the legacy reports **(P)**; reuse `GRADE_BANDS`. **Batch 4.**

## 14. Audit and timeline

- **Authoritative:** see [Operations and recovery](operations-and-recovery.md) for which store records which event.
  - `appraisal_audit` records appraisal events.
  - `audit_log` records user administration, written atomically by 0081.
  - `feedback_audit_log` records 360 events, `midyear_review_revisions` records mid-year reopenings, and `ai_audit_log` records AI suggestions.
- **Alternatives:** `appraisal_timeline` duplicates the status rows in `appraisal_audit`; it is read only by the HR dashboard activity feed.
- **Conflicts:** the audit reader resolves actors only against `app_users`, so actions by employees without an `app_users` row show "Unknown" **(L)**; all appraisal audit writes are best-effort **(L)**. Only the evidence-suggestion route writes `ai_audit_log`; the workplan column analysis, row enrichment and dashboard insight AI calls are not recorded, and nothing reads `ai_audit_log` or `audit_log` in the UI **(L)**.
- **Action:** resolve actors against `employees` as well; move the activity feed to `appraisal_audit`; retire `appraisal_timeline` writes. **Batch 4.**

## Legacy register

Classification: **Retired** (removed in Batch 3 after verifying no callers), **Retain**, **Retain temporarily** (needed until a named dependency is resolved), **Consolidate**, **Replace**, **Unverified** (depends on something outside the repository).

| Component | Classification | Evidence and condition |
| --- | --- | --- |
| `lib/supabase.ts` (browser anon client) | Retired | Last caller `SummaryTab` moved to the server summary API |
| `lib/supabase-server.ts`, `lib/dynamics.ts`, `lib/dynamics-user-resolver.ts`, `/api/auth/resolve-user` | Retired | No callers |
| `lib/appraisal-state-machine.ts`, `lib/appraisal-html-template.ts`, `lib/evidence-engine.ts`, `lib/permissions.ts`, `hooks/use-permissions.ts`, `lib/workplan-copy.ts`, `lib/app-user-legacy-role.ts` | Retired | No callers |
| `lib/dashboard-data.ts`, `lib/manager-reviews-data.ts`, `components/appraisal/SummarySection.tsx`, `components/appraisal/AchievementTimeline.tsx` | Retired | No callers |
| `/api/appraisals/[id]/workplan/submit`, `workplan-can-submit`, `submit-manager-review`, `/api/workplans/pending-approval` | Retired | No callers; the first called an RPC that always fails |
| `/api/dashboard/hr-stats`, `/api/dashboard/manager-stats`, `/api/evidence/collect/appraisal`, `/api/evidence/timeline/[employeeId]`, `/api/achieveit/plans/[planId]` | Retired | No callers and no tests; each duplicated an in-process call |
| `/reporting-test` page, `ExpandableDirectReports`, and its unauthenticated middleware bypass | Retired | Development diagnostic; `/profile` shows the same data |
| `/self-assessment/[id]`, `/manager/reviews/[id]`, `/workplans/[id]`, `/appraisals/[id]/checkins` | Replaced by redirect to `/appraisals/[id]` | Old bookmarks keep working |
| `/workplans`, `/manager/reviews`, `/appraisals/team` | Replaced by redirect to `/appraisals` | Dashboard "My Workplan" tile repointed |
| `/hr/deadlines` and `components/hr-deadlines/*` | Retired | Static mock-up with fictitious names |
| Unused UI primitives (`cycle-banner`, `quick-action-item`, `stat-card`, `textarea`, `version-badge`, `forms/index.ts`), standalone check-in card components | Retired | No importers |
| Sidebar dev link to `/achieveit-api-tester.html`, "Start Assessment" button, `AppraisalTabs` debug log | Retired | Dead target or 410 endpoint |
| `scripts/_probe_cycle_schema.mjs` (read `.env`), `supabase/scripts/purge_cycles_and_appraisals.sql` (unguarded) | Retired | Replaced by `scripts/db/*` and the guarded `supabase/admin/reset_appraisal_data.sql` |
| `.eslintrc.json` | Retired | Replaced by `eslint.config.mjs` (flat config) |
| `lib/score-engine.ts`, `/calculate-score`, `lib/recommendation-engine.ts`, `/recommendation`, `/api/hr/recommendations`, `/appraisals/[id]/summary` | Retain temporarily | No UI callers. Batch 4 restricted the routes to HR through the access model; retire with scoring consolidation (Batch 5) |
| `/api/appraisals/[id]/workplan/approve` and `/reject` | Retired (410) in Batch 4 | Bypassed dual approval through `approve_workplan`/`reject_workplan`; 0082 revokes those functions from anon and authenticated |
| `/workplan-approvals`, `WorkplanApprovalList`, the `WorkplanSection` approve/reject branch | Retired in Batch 4 | The page redirects to `/appraisals`; the component had no other importer |
| `/api/appraisals/[id]/signoff` (manual `appraisal_signoffs`) | Retained for legacy `HOD_REVIEW` only | Batch 4: every other role and stage answers 410; the HOD of the appraisee can still move a legacy `HOD_REVIEW` record to `HR_REVIEW`. History stays readable |
| `/api/appraisals/[id]/team-members` | Behind the delegation switch | Batch 4: 410 while delegation is off; otherwise only the primary supervisor, to pick a delegate |
| `/api/appraisals/[id]/checkins/[id]/responses` | Retain temporarily | Security tests depend on it |
| `/api/webhooks/adobe-sign-v2` | Unverified | Retire once Adobe confirms which URL is registered (E) |
| `supabase/functions/sync-employees` | Unverified | Calls `/api/sync/employees`. No schedule is visible in the repository, and the middleware would redirect it without a session (E) |
| `/api/health` | Unverified | Redirects to login without a session; check whether a monitor uses it (E) |
| `/hr/analytics`, `/hr/trends`, `/hr/review`, `/history` | Replace or retire | Return nothing for current statuses; business decision (P) |
| `/api/cycles`, `/api/cycles/[id]/generate-appraisals`, `/api/cycles/[id]/open-assessment` (410), `createCycle`/`createCheckin`/`getDashboardDataForEmployee` in `lib/appraisal-service.ts` | Consolidate | `openCycle` is live (`admin-panel`); move it, then retire the rest (Batch 4) |
| `/api/feedback/cycles/[id]/results` | Retain temporarily | No UI caller, but carries the anonymity rules; decide alongside the 360 report page |
| `/api/achieveit/plans`, `/achieveit` | Retain | HR/admin diagnostic, guarded and tested (Batch 1) |
| `/admin/360/questions` vs the 360 settings tab | Consolidate | Duplicate question bank editor (Batch 4) |
| `/development-profile` | Retain | Redirect to `/development` |
| `lib/appraisal-test-bypass.ts`, UAT credentials | Retain temporarily | Inert in production; remove after UAT |
| `RecommendationRulesTab` (admin) and `recommendation_rules` | Retire with scoring consolidation | Edits rules that only the legacy recommendation engine reads; HR decisions use `appraisal_hr_recommendations` (Batch 4) |
| `components/ui/status-badge.tsx` | Consolidated in Batch 4 | Appraisal statuses come from `lib/appraisal-status-display.ts`; non-appraisal labels kept |
| `/api/feedback/test-notification` | Retain temporarily | Guarded and tested, but no UI caller; `/api/admin/test-email` covers mail verification |
| `/hr/midyear` | Retain | Current and tested, but only reachable by direct URL; a navigation link is a UX decision (P) |
| `/api/appraisals/[id]/pdf-preview` | Retain | Development-only PDF layout preview, 403 elsewhere |
| Small leftovers: `countDirectReports` export, `getHierarchyTree`, sidebar checks for `/admin/settings` and `/admin/360-settings`, the `/manager/reviews` breadcrumb label, `components/ui/tabs.tsx` (test-only), the local points preview in `WorkplanSection` | Retire | Harmless; remove with the Batch 4 changes to those files |

Database objects proposed for retirement are listed in [Database deployment](database-deployment.md#planned-retirement-of-database-objects); none is removed in this release.

## Duplicate utilities to consolidate (Batch 4)

- Inline service-role client helpers in about 50 route files. They all fail closed now, but they should use `lib/supabase/server.ts`.
- UUID patterns (6 copies) and Dataverse GUID normalisation (5 copies).
- Base-URL resolution for emails (4 different precedence chains).
- Role normalisation (4 copies; see capability 1).
- Workplan weight-total validation (in several places, missing from `calcCompletion`).
