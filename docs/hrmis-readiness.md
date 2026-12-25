# HRMIS readiness: Dynamics 365 dependencies and the path to another HR system

This page records how the application depends on Microsoft Dynamics 365 / Dataverse today, and the smallest set of changes that would let another HR system (for example Frappe HRMS) replace it. Nothing here is implemented; no integration has been started.

## Current dependencies

About 15 server modules call Dataverse directly; none of the browser code does. The entities used are `systemusers`, `xrm1_employees` and `xrm1_departments`. Configuration comes from the `DYNAMICS_*` variables in `.env.example`.

| Dependency | Where | When it runs | Effect if Dataverse is unavailable |
| --- | --- | --- | --- |
| Employee identity (`employee_id` and `division_id` in the session) | `lib/auth-options.ts` JWT callback: `systemusers` lookup by email | **Every session refresh** | The user signs in but has no employee identity, so they cannot see their own appraisal until the next successful refresh |
| Manager, department head, direct reports, management chain | `lib/dynamics-org-service.ts`, used by `lib/reporting-structure.ts`, `lib/hrmis-approval-auth.ts`, `lib/appraisal-manager-access.ts`, `lib/appraisal-oversight.ts`, `lib/appraisals-list-data.ts`, dashboards, 360 assignment | Per request | Manager access falls back to `appraisals.manager_employee_id` where implemented; team lists and oversight go empty |
| Management track (leadership section) | `lib/management-track.ts` | Page load, PDF, FINAL snapshot | Treated as non-management if it cannot be resolved |
| Division names | `lib/dynamics-divisions.ts` | HR dashboard | Fallback name map |
| Appraisal generation | `lib/appraisal-generator.ts` (`xrm1_employees`, custom `_dbjhr_divisions_value`) | HR action | Generation fails |
| Employee copy | `/api/sync/employees`: `xrm1_employees` and `systemusers` into `employees`, logged in `employee_sync_log` | HR action, or a caller presenting `x-cron-secret` | Sync fails and is logged; existing rows are kept |

### Identifiers

- `employees.employee_id`, `appraisals.employee_id` and `appraisals.manager_employee_id`, and `app_users.employee_id` all hold the **Dataverse `systemuserid` GUID**. Some columns that receive these ids are typed `uuid`. That works only because Dataverse ids are GUIDs (L).
- Other places assume Dataverse ids or values (L). Each needs revisiting when another source is added:
  - audit writers drop an actor id that is not UUID-shaped, and the delegation API rejects one;
  - `lib/notifications/create.ts` uses a UUID pattern to tell `app_users.id` apart from employee ids;
  - several modules strip braces and lowercase ids before comparing them;
  - the sync hardcodes the `@dbankjm.com` email filter and Dataverse option-set values (`statecode eq 0`, employee type `693100000`).
- `division_id` is filled from three different Dataverse fields: the department on sync, the custom division on generation, and the `systemusers` division in the session. GM division checks compare them (L). **Which field is authoritative is a business decision (P).**

### Known gaps

- **No employee sync is scheduled (L, E).** `vercel.json` schedules only the reminder job. `supabase/functions/sync-employees` would call `/api/sync/employees` with `x-cron-secret`, but the middleware only lets `/api/cron/appraisal-reminders` through without a session, so that call would be redirected to the sign-in page before the route sees the secret. Whether the edge function is scheduled in the Supabase project is unverified.
- **`reporting_lines` is not maintained (L).** No current code writes it; the writers were dead code removed in Batch 3. It is still read for development-profile access, 360 reviewer eligibility and reminder escalation, so those paths use whatever rows existed before.
- **`employees.employee_type` is never synced (L).** The 0002 trigger therefore always sets `appraisals.is_management` to false. Code that resolves the track live is unaffected; `submit-for-approval` is affected (see the [Architecture register](architecture-register.md)).

## Minimal path to a replaceable HR source

Ordered so each step is useful on its own and none needs the next. Effort is indicative.

1. **Introduce an `HrDirectory` interface** in `lib/hr/`, with methods such as `findPersonByEmail`, `getManager`, `getDirectReports`, `getDepartmentHead`, `getManagementChain`, `listActiveEmployees` and `getDivision`. Implement it with the existing `dynamics-org-service` code and change callers to use it. This needs no behaviour change. (Medium)
2. **Resolve the session identity from the local `employees` table** (synced), not a live Dataverse call on every refresh. This removes the per-request dependency and the silent loss of identity when Dataverse is unavailable. (Small)
3. **Add `hr_source` and `hr_external_id` columns to `employees`** in an additive migration, so ids from another system need not be GUIDs. Keep `employee_id` as the internal key. (Small)
4. **Make the sync write the hierarchy:** manager id, department, division, employee type. Then serve `getManager`, `getDirectReports` and the management track from local tables. This also fixes `reporting_lines` (populate it or retire its readers) and `is_management`. (Medium)
5. **Make the sync source-agnostic:** sync reads from `HrDirectory.listActiveEmployees()` and writes the same tables whatever the source. (Small, once steps 1 and 4 are done)
6. **Schedule the sync properly:** add it to `vercel.json` with `CRON_SECRET`, as the reminder job is, and exempt that exact path in the middleware. Or retire the Supabase edge function. (Small)
7. **Remove dead Dataverse paths:** the unused `syncEmployees`/`syncReportingLines` exports in `lib/dynamics-sync.ts` and the unused `getHierarchyTree`. (Small)
8. **Settle the division field (P)** and store one `division_id` everywhere. (Small, after the decision)

A Frappe HRMS implementation would then be a second `HrDirectory` adapter calling Frappe's REST API (Employee doctype: `reports_to`, `department`, `company`, `status`, `user_id`), selected by configuration. No appraisal workflow code would change.
