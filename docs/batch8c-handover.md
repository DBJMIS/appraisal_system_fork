# Batch 8C operational handover

Isolated Docker-free UAT is operational on this workstation. Formal HR UAT is pending tester execution. Automated checks and this handover are not HR acceptance.

Previous verified candidate: `64aad0a7caf7f8b1a44c76f20f8b08f7347209ee` on `production-readiness`. Proposed UI candidate: `f33452ceb9d0a1a938d27ac32ff8bcf8dd7b929d`. The proposal is not a production release.

Related documents: `docs/batch8c-uat-package.md`, `docs/batch8c-hr-decision-pack.md`, `docs/batch8c-user-guides.md`, `docs/outstanding-action-register.md`, `docs/batch8d-release-runbook.md`.

Do not start the application from the workstation `.env` file. That file points at the production database host.

## 1. Current status

| Item | Status |
| --- | --- |
| Previous verified candidate | `64aad0a` |
| Proposed UI candidate | `f33452c` |
| Isolated UAT application | Running at `http://localhost:3000` |
| Isolated UAT database | Local `127.0.0.1:54329/dbj_uat` through `http://127.0.0.1:54321` |
| Production database | Not used and not changed |
| Remote HR preview | Not available. The only Vercel project is production-linked |
| Formal HR testing | Not started |
| Batch 8D | Technical closeout recorded in `docs/batch8d-final-production-readiness.md`. Production release not authorized |
| Infrastructure cost | None. No paid resource was created |

## 2. Working UAT URL and access

Local UAT application URL: `http://localhost:3000`

This URL is reachable on this workstation only. It is not a remote HR deployment.

Use the **Test account access** form on `/login`. Do not use Microsoft sign-in for these synthetic accounts.

MIS issues the shared UAT password from `.env.uat` (`UAT_SEED_PASSWORD`). That file is gitignored. Do not commit it, paste it into tickets, or send it in ordinary email.

## 3. Reusable Docker-free startup procedure

This procedure does not use Docker and does not read `.env`.

Prerequisites:

- This repository checked out at the Batch 8C closeout commit or a later authorized correction.
- Portable local runtime present at `%LOCALAPPDATA%\dbj-local` with Postgres, PostgREST, and `pg`.
- Node.js available.

```text
npm run uat:setup
npm run uat:start
npm run uat:verify
```

`npm run uat:setup`:

- Refuses the production host `qvbjqzghoinghipiauyx.supabase.co`.
- Starts portable Postgres on `127.0.0.1:54329` if needed.
- Recreates isolated database `dbj_uat`.
- Replays migration files in filename order, including the 0079 unique index. It does not use `supabase db push` or `supabase db reset`.
- Seeds synthetic employees, supervisors, department heads, HR users, administrators, cycles, and representative appraisals.
- Starts PostgREST on `54330`, the local API stand-in on `54321`, and the local HRMIS mock on `54340`.
- Writes `.env.uat`.
- Sets UAT passwords from `UAT_SEED_PASSWORD`.
- Disables leftover accounts created by historical migration seeds.

`npm run uat:start` starts the application with `.env.uat` only. Workstation environment values are blanked. Policy switches stay off. Live email, Adobe Sign, scheduled jobs, and AI stay unset. Local HRMIS mock lookups are enabled only for this localhost deployment.

`npm run uat:verify` confirms the database host is not production, the synthetic accounts exist, and, when the application is running, each active test identity can sign in. The inactive identity must be refused.

To reuse the environment later, run the same three commands. Setup rebuilds `dbj_uat` from the current migrations and seed.

## 4. Shutdown procedure

Stop the application, API stand-in, PostgREST, and HRMIS mock:

```text
npm run uat:stop
```

Stop portable Postgres as well:

```text
npm run uat:stop -- --postgres
```

Do not stop production services. There are none on this UAT path.

## 5. Test account setup

All identities are synthetic. Passwords stay in `.env.uat` and are issued by MIS. Do not map these accounts to ordinary employees.

| Sign-in email | Role | Employee id | Expected access |
| --- | --- | --- | --- |
| `uat.employee@uat.invalid` | Employee | `SYN-EMP-01` | Own draft appraisal |
| `uat.employee.mgmt@uat.invalid` | Employee | `SYN-EMP-02` | Management-track appraisal |
| `uat.employee.report@uat.invalid` | Employee | `SYN-EMP-03` | Own appraisal; reports to `SYN-EMP-02` |
| `uat.supervisor@uat.invalid` | Supervisor | `SYN-MGR-01` | Finance team appraisals |
| `uat.hod@uat.invalid` | Head of department | `SYN-HOD-01` | Department oversight |
| `uat.otherdept@uat.invalid` | Employee | `SYN-EMP-OPS` | Own Operations appraisal only |
| `uat.hr@uat.invalid` | HR | `SYN-HR-01` | Cycles, exceptions, finalisation, reports |
| `uat.admin@uat.invalid` | Administrator | `SYN-ADM-01` | Appraisal content refused |
| `uat.joiner@uat.invalid` | New employee | `SYN-EMP-NEW` | No appraisal until HR creates one |
| `uat.transfer@uat.invalid` | Employee | `SYN-EMP-XFER` | Reassignment case |
| `uat.inactive@uat.invalid` | Inactive employee | `SYN-EMP-INACT` | Sign-in and access refused |
| `uat.notech@uat.invalid` | Employee | `SYN-EMP-NOTECH` | Missing technical competency |
| `uat.nosup@uat.invalid` | Employee | `SYN-EMP-NOSUP` | No supervisor |

Synthetic cycles:

| Cycle name | Fiscal label | Purpose |
| --- | --- | --- |
| `SYNTHETIC UAT-2041 Mid-Year` | `UAT-2041` | Annual cycle with scored Mid-Year |
| `SYNTHETIC UAT-2041 Plain` | `UAT-2041P` | Annual cycle without Mid-Year |
| `SYNTHETIC UAT-2040 Historical` | `UAT-2040` | Completed historical appraisal |

Representative records:

- `SYN-EMP-01`: draft
- `SYN-EMP-04`: pending approval
- `SYN-EMP-05`: awaiting supervisor assessment
- `SYN-EMP-06`: awaiting signature
- `SYN-EMP-07`: awaiting HR finalisation
- `SYN-EMP-02` and `SYN-EMP-03`: management track and direct report
- `SYN-EMP-INACT`: inactive employee with an open appraisal
- `SYN-EMP-NOSUP`: no supervisor
- `SYN-EMP-NOTECH`: missing technical competency
- `SYN-EMP-HIST`: completed historical appraisal with a stored official score

Role guides: `docs/batch8c-user-guides.md`.

## 6. Isolation and integration limits

Confirmed for this activation:

- Database host is `127.0.0.1`, not the production Supabase host.
- The application was started from `.env.uat`, with workstation production credentials blanked.
- Live email, Adobe Sign, scheduled jobs, and AI keys are unset.
- Test bypass remains off.
- Unapproved HR policy switches remain off.
- Production authorization and stage-lock controls remain in force.

Local HRMIS mock:

- Enabled only for this localhost UAT process.
- Used so department-head and directory lookups can be exercised without live HRMIS.
- Results from that mock are not live HRMIS acceptance.

Keep these off unless a named owner separately authorizes controlled testing:

- Production or ordinary-employee email
- Production Adobe Sign
- Scheduled employee sync and other unapproved jobs
- Live AI processing
- Graph evidence collection
- Unapproved HR policy switches

Signature, live HRMIS, and live email steps stay Deferred. Deferred is not a pass.

## 7. Instructions for HR testers

1. Use only `http://localhost:3000` on the MIS workstation, or wait until MIS provides an isolated remote deployment.
2. Sign in with the assigned synthetic email and the password issued by MIS.
3. Confirm the signed-in name is labelled SYNTHETIC. Use Dashboard and My Appraisals. On screen, the reviewer is called Supervisor.
4. Execute HR-01 to HR-20 in `docs/batch8c-uat-package.md`. Leave the formal result columns blank until the tester completes each step.
5. Record Actual outcome, Pass/Fail, Evidence, and Comments.
6. Mark signature, live HRMIS, and live email steps Deferred if those external systems are not authorized.
7. Do not open production Ascend, and do not use ordinary employee accounts.
8. Report defects through section 9. Do not repair data by direct table edits.

Remote testers cannot reach this localhost deployment. Do not treat a production or current Vercel preview URL as UAT.

## 8. Remaining remote-access action

Remote HR access is blocked until an isolated cloud database exists.

Exact action required:

1. Authenticate the authorized Supabase account, or sign in at `https://supabase.com/dashboard`.
2. Create or identify a free-tier non-production project. Do not use `qvbjqzghoinghipiauyx.supabase.co`.
3. Do not create a paid resource without approval.
4. Provide that project's URL, service role key, and database URL for `.env.uat`.
5. Do not deploy the existing Vercel project `appraisal-system-fork`. Its production, preview, and development environments currently point at the production database and live integration secrets.

Until that isolated project exists, local UAT on this workstation is the operational environment.

## 9. Defect reporting

1. Stop the scenario. Do not repair data by direct table edits.
2. Record the script id, account, synthetic employee id, actual result, screenshot or export, and time.
3. Classify the finding as application defect, configuration, missing HR decision, or external integration dependency.
4. Add the finding to the UAT issue register in `docs/batch8c-uat-package.md`.
5. A suggestion that is not required for the approved process stays an enhancement request.
6. Development resumes only for a genuine defect that blocks an approved process. No redesign or new feature is opened from UAT feedback alone.

## 10. Mandatory HR policy decisions

None of these is approved. Current behaviour stays in force. Detail: `docs/batch8c-hr-decision-pack.md`.

| Decision | Why it is mandatory |
| --- | --- |
| Q2 / W3 technical competency eligibility | Some records cannot receive an official score |
| B6-3 return of a signed appraisal | Signed corrections cannot be reopened while the switch is off |
| Q10 / W8 management-track rule and backfill | One production record has no frozen track |
| Q1 scoring floor | Changes official scores |
| Q4 grade thresholds | Changes official grades |
| W9 required signatories | Signature routing must match DBJ practice |
| W2 / B7-2 departing employees | Inactive employees currently keep open appraisals |
| W7 appraisals with no supervisor | Those appraisals cannot proceed |

Record each decision, approver, and date in `docs/hr-decisions.md`. Do not ask MIS to turn on a switch until that record exists.

## 11. Acceptance and sign-off

HR completes this only after formal testers have recorded results.

| Item | HR entry |
| --- | --- |
| Environment used | |
| Testers and dates | |
| Mandatory workflows completed | Yes / No |
| Official scores accepted | Yes / No |
| Permissions accepted | Yes / No |
| Exception handling accepted | Yes / No |
| Mandatory decisions recorded | Yes / No |
| Critical or high defects remaining | |
| Deferred integration scenarios | |
| Decision | Accept / Conditional accept / Reject |
| Conditions, if any | |
| Approver name and date | |

MIS must not complete the decision line on HR's behalf.

## 12. Remaining production deployment prerequisites

Production execution still requires explicit authorization. Batch 8D technical preparation is recorded separately. Before production release:

- Formal HR acceptance, or a recorded conditional acceptance.
- Mandatory HR decisions recorded.
- Isolated UAT completed, with deferred integrations either verified or formally deferred by the owner.
- Production backup confirmed.
- 0079 change authorized.
- Residual security risks accepted.
- Production exception execution list approved.

The controlling sequence remains `docs/batch8d-release-runbook.md`. Do not replay historical production migrations. Do not change the production database in this stage.

## 13. Outstanding operational checklist

The single remaining-action register is `docs/outstanding-action-register.md`. Items that still block formal UAT or later production are:

| Ref | Owner | Action |
| --- | --- | --- |
| A-02 | MIS and HR | Designated testers sign in on the isolated deployment |
| A-24 | HR | Execute HR-01 to HR-20 and complete the acceptance template |
| A-03 to A-06 | HR | Record mandatory and remaining policy decisions |
| A-07, A-08 | HR | Review production supervisor and inactive-employee exceptions. Do not change them during UAT |
| A-11 to A-14 | MIS | Verify live integrations or formally defer them |
| A-15, A-16 | MIS | Residual security acceptance before production |
| A-17 to A-21 | MIS | Backup, 0079 index, view verification, history entry if approved, reminder schedule |

## Verdict

The Docker-free isolated UAT environment is operational at `http://localhost:3000`. Formal HR UAT remains pending until designated business users record their results. Remote HR access remains blocked until an isolated non-production cloud database is authorized.
