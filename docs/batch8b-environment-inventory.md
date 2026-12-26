# Batch 8B: environment inventory and approval gates

Read-only inventory for release candidate `6301dbcb00d2df7b4198f24fdbc4bcd3715eea6f` on `production-readiness`. No credential or environment-variable value is recorded here. Production was inspected only through schema metadata and aggregate counts. No staging resource was created. Nothing was deployed, pushed, or migrated.

## Repository and release candidate

| Item | Finding | Classification |
| --- | --- | --- |
| Working tree | This inventory document is the only local addition | Local |
| Branch | `production-readiness` at `6301dbc` | Local release candidate |
| Remote | `origin` is `https://github.com/delly2k/appraisal_system.git` | Unverified hosting link |
| `production-readiness` on origin | Not present. Only `origin/master` was listed | Not pushed |
| Local `master` | `ebcad9d`, not merged into `production-readiness` | Local |
| Vercel project link | `.vercel/project.json` is absent | Unverified |
| Supabase CLI link | `supabase/.temp` is absent | Unverified |

`vercel.json` schedules only `/api/cron/appraisal-reminders` at `0 13 * * *`. Employee synchronisation and the Mid-Year window job are not scheduled. Whether a deployed production project currently runs that reminder schedule is unverified.

## Environments

| Environment | Identity | Classification | Writes to production? |
| --- | --- | --- | --- |
| Production hosting | Not identified in this session. Vercel access was not available | Unverified | Unknown until the project and its environment variables are inspected |
| Staging or preview hosting | No staging project is recorded in the repository | Unverified | Must be confirmed before any deployment |
| Local development | This workstation and the repository | Development | Must not be pointed at production credentials during Batch 8B |
| Production Supabase | Confirmed by the user as host `qvbjqzghoinghipiauyx.supabase.co`. Previously inferred at migration 0068 from a 2026-09-28 schema snapshot | Production, inspection authorized as read-only | SQL pre-flight still requires a database connection |
| Staging Supabase | None identified | Unverified | Must be a separate project |
| Microsoft Entra ID | Application registration not inspected | Unverified | Unknown |
| Dynamics 365 HRMIS | Configuration names only: `DYNAMICS_*`. Live access not used | Unverified | Staging must use read-only or synthetic data |
| Microsoft Graph mail | `AZURE_FROM_EMAIL` and application `Mail.Send`. Live delivery not tested | Unverified | Staging must not mail ordinary employees |
| Adobe Sign | Integration key, client-id allow-list, and production URL token. Live registration not inspected | Unverified | Staging must not use the production account or change production webhooks |
| AchieveIt | `ACHIEVEIT_API_KEY` and `ACHIEVEIT_PLAN_ID` | Unverified | Staging must not write production AchieveIt data |
| Backups | Documented procedure only. No backup identifier or restore test was available | Unverified | Production must not be restored during Batch 8B |

No remote staging service was identified. The approved next staging step is a local isolated plan only. No paid staging resource is to be created yet.

Batch 8B closeout used the local PGlite replay because no staging environment, local Supabase installation, or running Docker engine was available. Docker is installed, but the engine was not running, and `psql` and the Supabase CLI are absent. That local replay is not a deployed staging environment.

## Staging deployment checklist

Use this only after an isolated environment is approved. Do not point it at production records.

1. Create or identify a non-production application deployment and a separate database.
2. Apply the accepted schema baseline, including the 0079 index, without replaying destructive historical operations.
3. Configure staging-only secrets. Keep policy switches, employee-sync schedule, and evidence collection off.
4. Create the synthetic UAT identities in `docs/batch8b-hr-uat-package.md`.
5. Confirm Entra test sign-in, or record that identity verification is deferred.
6. Use Adobe sandbox, HRMIS read-only access, and a mail allow-list only when those credentials are approved.
7. Run the UAT scenarios and record pass or fail.
8. Do not activate production jobs, production webhooks, or production notification recipients.


## Pre-flight coverage

`supabase/preflight/preflight.sql` is read-only. It runs in a read-only transaction, returns aggregates only, and rolls back. It covers migration history through 0085, duplicate versions 0049 and 0063, one marker object for each migration from 0069 to 0085, selected schema drift, RLS, storage buckets, and the aggregate data checks D1 to D25.

It does not fully cover the Batch 8B inspection list:

- It does not compare a recorded migration with the repository file contents.
- Each migration from 0069 is represented by one marker, not every table, column, function, trigger, index, and constraint that migration creates.
- It does not count completed appraisals that have no modern score snapshot.
- It does not count inactive employees who still have an open appraisal.

Those gaps need supplemental read-only checks after production inspection is authorized. The script itself was not changed.

## Production inspection so far

The user confirmed `qvbjqzghoinghipiauyx.supabase.co` as the production database and authorized read-only inspection. `supabase/preflight/preflight.sql` was not executed: this workstation has no `psql`, no database URL, and no Supabase access token. The inspection used PostgREST schema metadata and aggregate counts only. No row contents were retained.

Schema markers for migrations 0069 through 0085 were present in the earlier PostgREST inspection, including `transition_appraisal_status`, `appraisal_score_snapshots`, `appraisal_corrections`, and `claim_employee_sync_run`. The earlier inference that production was still at 0068 is no longer supported. MIS later ran the SQL pre-flight: only version `20260506220514` is recorded, versions 0001-0085 are not recorded, markers for 0069-0078 and 0080-0085 are present, and the 0079 marker is absent. The reconciliation is in `docs/batch8b-schema-reconciliation.md`.

| Aggregate | Count |
| --- | --- |
| Employees | 150, of which 127 active and 23 inactive |
| Appraisals | 125: 124 `DRAFT`, 1 `MANAGER_REVIEW` |
| Open appraisals with no supervisor | 8 |
| Inactive employees with an open appraisal | 7 |
| Appraisals past planning with no frozen management track | 1 |
| Duplicate employee and cycle pairs | 0 |
| Signature agreements | 0 |
| Score snapshots | 1, type `MIDYEAR`; 0 `FINAL` |
| Open HR corrections | 0 |
| Active admin accounts | 4 |
| Stored signed PDF links | 0 |
| Tables visible to the anonymous key | 0 |
| Storage buckets | `appraisal-pdfs` and `workplan-evidence`, both private |

RLS policies, triggers, indexes, constraints, and storage policies were not visible through this inspection.

## Approval required before the next step

1. Provide a read-only SQL connection, or have MIS run `supabase/preflight/preflight.sql`, so migration history can be read.
2. Confirm the production hosting project, and confirm that `production-readiness` is not connected to a production deployment.
3. Paid staging remains unapproved. The current approval is a local isolated staging plan only.

Local staging plan, approved and not yet executed against production:

- Keep the local application and local migration replay off the production Supabase host.
- Use synthetic records only. Do not copy production appraisal rows.
- Leave notification schedules, employee sync, Graph evidence collection, and policy switches off.
- Demonstrate backup and restore on a local or otherwise isolated database before any remote staging project is created.

Proposed remote staging arrangement, not yet provisioned:

- A separate Supabase project and storage, with synthetic records only.
- A separate application deployment that cannot deploy production.
- Staging-only credentials, a restricted session lifetime, and the unapproved policy switches left off.
- No production notification schedule, employee-sync schedule, Adobe production account, HRMIS write access, AchieveIt write access, or paid AI processing.
- A backup and restore demonstration on staging only.

## Production pre-flight instructions for MIS

The database identity is confirmed. Run this only as a read-only inspection.

1. Confirm the project name and reference with the database owner. Do not paste keys into chat or the repository.
2. Use a read-only database role if one exists. Otherwise use the SQL editor only for this script.
3. Run `supabase/preflight/preflight.sql` with `psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/preflight/preflight.sql`, or paste it into the SQL editor.
4. Save the result rows: check id, result, and detail. Do not export employee rows.
5. Stop on any FAIL. Do not apply migrations from this inspection.
6. Return the aggregate output so the migration register can be based on actual history rather than the 0068 inference.
