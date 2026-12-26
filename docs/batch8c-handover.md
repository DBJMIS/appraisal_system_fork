# Batch 8C operational handover

Batch 8C technical preparation is closed. Formal HR UAT is pending. Automated tests and this handover are not HR acceptance.

Application release candidate: `ca0aecfd760835401728babc34b40d391954169f` on `production-readiness`.

Related documents: `docs/batch8c-uat-package.md`, `docs/batch8c-hr-decision-pack.md`, `docs/batch8c-user-guides.md`, `docs/outstanding-action-register.md`, `docs/batch8d-release-runbook.md`.

Do not start the application from the workstation `.env` file. That file points at the production database host.

## 1. Current status

| Item | Status |
| --- | --- |
| Application release candidate | Preserved at `ca0aecf` |
| Isolated UAT environment | Not operational on this workstation |
| Docker Desktop | Installed. Engine and `com.docker.service` are stopped |
| Production database | Not used and not changed |
| Formal HR testing | Not started |
| Batch 8D | Not started |

## 2. Exact action required before UAT can start

MIS:

1. Sign in as an administrator who can start Docker Desktop.
2. Start Docker Desktop from `C:\Program Files\Docker\Docker\frontend\Docker Desktop.exe`.
3. Wait until `docker info` succeeds.
4. Authorize isolated setup on this workstation, or provide another approved non-production database that is not `qvbjqzghoinghipiauyx.supabase.co`.
5. From the project root run `npm run uat:setup`, then `npm run uat:start`, then `npm run uat:verify`.

HR:

1. Record the mandatory decisions in section 6.
2. After MIS confirms the isolated environment, assign testers and execute the scripts in section 7.
3. Complete the acceptance template in section 9. MIS must not complete the decision line.

## 3. Reusable startup procedure

This procedure is the single setup path. It does not use `.env`.

Prerequisites: Docker Desktop running, and this repository checked out at the Batch 8C closeout commit or a later authorized correction.

```text
npm run uat:setup
npm run uat:start
npm run uat:verify
```

`npm run uat:setup`:

- Refuses the production host.
- Starts a local Supabase stack with project id `dbj-ascend-uat` if one is not already running.
- Writes `.env.uat`. That file is gitignored.
- Replays migration files in filename order on an empty isolated database. It does not use `supabase db push` or `supabase db reset`.
- Seeds synthetic employees, supervisors, department heads, HR users, administrators, cycles, and representative appraisals.
- Sets UAT passwords from `UAT_SEED_PASSWORD` in `.env.uat`.
- Disables leftover accounts created by historical migration seeds.

`npm run uat:start` starts the application with `.env.uat` only. Policy switches stay off. External email, production Adobe Sign, scheduled jobs, live HRMIS, and live AI stay unset unless separately authorized.

`npm run uat:verify` confirms the database host is not production, the synthetic accounts exist, and, when the application is running, each active test identity can sign in. The inactive identity must be refused.

To reuse the environment later, start Docker, then run the same three commands. If the isolated schema is already present, setup skips migration replay and reseeds idempotently.

Local UAT application URL: `http://localhost:3000`

If MIS later authorizes a remote non-production project, set `.env.uat` with `UAT_ENVIRONMENT=isolated`, the approved host in `UAT_ALLOWED_HOST`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXTAUTH_SECRET`, `UAT_SEED_PASSWORD`, and `UAT_DATABASE_URL`. The production host is refused.

## 4. Test account setup

All identities are synthetic. Passwords stay in `.env.uat` and are issued by MIS. Do not map these accounts to ordinary employees.

| Sign-in email | Role | Employee id | Expected access |
| --- | --- | --- | --- |
| `uat.employee@uat.invalid` | Employee | `SYN-EMP-01` | Own draft appraisal |
| `uat.employee.mgmt@uat.invalid` | Employee | `SYN-EMP-02` | Management-track appraisal |
| `uat.employee.report@uat.invalid` | Employee | `SYN-EMP-03` | Own appraisal; reports to `SYN-EMP-02` |
| `uat.supervisor@uat.invalid` | Supervisor | `SYN-MGR-01` | Finance team appraisals |
| `uat.hod@uat.invalid` | Head of department | `SYN-HOD-01` | Department oversight, subject to HRMIS |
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

## 5. Integration limits for this UAT

Keep these off unless a named owner separately authorizes controlled testing:

- Production or ordinary-employee email
- Production Adobe Sign
- Scheduled employee sync and other unapproved jobs
- Live AI processing
- Graph evidence collection
- Unapproved HR policy switches

Head-of-department oversight and sign-off routing currently read HRMIS. Isolated synthetic employees are not HRMIS records. Until a separately authorized read-only HRMIS mapping exists, mark HR-07 and HR-13 Deferred rather than Passed if those lookups fail closed. Deferred is not a pass.

## 6. Mandatory HR policy decisions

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

## 7. UAT scripts and expected outcomes

Use the formal scripts HR-01 to HR-20 in `docs/batch8c-uat-package.md`. Testers record Actual outcome, Pass/Fail, Evidence, and Comments. Leave those columns blank until the tester completes the step.

Common starting condition: isolated UAT deployment, synthetic accounts, policy switches off, no production records.

Expected outcomes are the Expected outcome column of that table. Signature, HRMIS, and email steps that need an external system stay Deferred if the sandbox, read-only directory, or mail allow-list is not available.

## 8. Defect reporting

1. Stop the scenario. Do not repair data by direct table edits.
2. Record the script id, account, synthetic employee id, actual result, screenshot or export, and time.
3. Classify the finding as application defect, configuration, missing HR decision, or external integration dependency.
4. Add the finding to the UAT issue register in `docs/batch8c-uat-package.md`.
5. A suggestion that is not required for the approved process stays an enhancement request.
6. Development resumes only for a genuine defect that blocks an approved process. No redesign or new feature is opened from UAT feedback alone.

## 9. Acceptance and sign-off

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

## 10. Remaining production deployment prerequisites

Batch 8D must not start without explicit authorization. Before that stage:

- Formal HR acceptance, or a recorded conditional acceptance.
- Mandatory HR decisions recorded.
- Isolated UAT completed, with deferred integrations either verified or formally deferred by the owner.
- Production backup confirmed.
- 0079 change authorized.
- Residual security risks accepted.
- Production exception execution list approved.

The controlling sequence remains `docs/batch8d-release-runbook.md`. Do not replay historical production migrations. Do not change the production database in this stage.

## 11. Outstanding operational checklist

The single remaining-action register is `docs/outstanding-action-register.md`. Items that still block formal UAT or later production are:

| Ref | Owner | Action |
| --- | --- | --- |
| A-01 | MIS | Start Docker Desktop, authorize isolated setup, run the startup procedure |
| A-02 | MIS | Confirm each synthetic identity can sign in on the isolated deployment |
| A-24 | HR | Execute HR-01 to HR-20 and complete the acceptance template |
| A-03 to A-06 | HR | Record mandatory and remaining policy decisions |
| A-07, A-08 | HR | Review production supervisor and inactive-employee exceptions. Do not change them during UAT |
| A-11 to A-14 | MIS | Verify live integrations or formally defer them |
| A-15, A-16 | MIS | Residual security acceptance before production |
| A-17 to A-21 | MIS | Backup, 0079 index, view verification, history entry if approved, reminder schedule |

## Verdict

Batch 8C technical preparation is closed when this handover and the reusable startup procedure are committed. Formal HR UAT remains pending until the isolated environment is activated and designated business users record their results.
