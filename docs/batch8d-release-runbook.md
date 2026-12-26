# Batch 8D production release runbook

This runbook is the controlling production sequence. Do not execute it during Batch 8B or Batch 8C. Do not replay migrations 0001-0085. Do not run `supabase db push` or `supabase db reset`.

Application release candidate: the Batch 8D closeout commit on `production-readiness`. That commit includes application ancestor `ca0aecfd760835401728babc34b40d391954169f`, Batch 8C closeout `67e4aa76068fe8561d5412b2737b07a202f794f3`, the Docker-free UAT implementation, and the Summary stored-score correction. The exact SHA is recorded after the commit exists, because a commit cannot contain its own hash. Do not deploy the currently running production commit `df2314f1668a7be562e7d31bef42dc304243d4d0` as though it were this candidate.

## Sequence

1. **Confirm HR business acceptance.** Formal scripts in `docs/batch8c-uat-package.md` have recorded results, and HR has completed the acceptance template in `docs/batch8c-handover.md`. Technical rehearsal is not acceptance.
2. **Resolve mandatory policy decisions.** Record decisions that block some records: Q2 / W3, B6-3, and Q10 / W8. Keep every unapproved switch off.
3. **Confirm outstanding integration verification.** Entra, HRMIS, Adobe Sign, Graph email, and AchieveIt checks listed in the outstanding action register are complete or formally deferred by the named owner. Graph evidence collection stays disabled unless privacy approval exists.
4. **Obtain residual security risk approval.** The remaining high dependency findings and residual direct-access findings are pending formal acceptance. Do not treat them as already accepted.
5. **Confirm production backup readiness.** Record the backup identifier, confirm restore to a scratch target, and confirm storage recovery. Do not restore over production.
6. **Run the targeted pre-deployment database checks.** Read-only pre-flight, 0079 pre-checks, agreement count, duplicate open-agreement count, and `supabase/preflight/view-verification.sql`. Stop on any failed precondition.
7. **Execute the approved forward database changes.** Apply only `supabase/preflight/batch8b-required-0079.sql`, and only with explicit authorization. Do not change grants, policies, or migration history in the same step.
8. **Verify the resulting schema.** The named index definition must be unique on `appraisal_id` where `status = 'OUT_FOR_SIGNATURE'`. Accepted differences remain unchanged.
9. **Configure approved environment variables and feature switches.** Set production secrets in the hosting project. Leave unapproved policy switches and schedules off. Confirm `SUPABASE_SERVICE_ROLE_KEY` is present and the anon key is not used as a fallback.
10. **Deploy the verified application release candidate.** Deploy only the recorded commit.
11. **Execute production smoke tests using approved test identities.** Sign-in, open an appraisal as employee, supervisor, and HR, one audited workflow action on a test appraisal, and HR review of a test record. Do not use ordinary employee appraisals for the first smoke test.
12. **Activate approved operational schedules.** Activate only schedules that have explicit approval. Employee sync and Mid-Year window notices stay off until approved. Confirm whether the existing reminder cron is already active before changing it.
13. **Verify monitoring and notification delivery.** Use the approved test mailbox and recipient allow-list. Confirm failure logging and that a retry does not duplicate a delivery.
14. **Confirm business readiness.** HR confirms exception handling, support contacts, and the first live cycle population.
15. **Commence controlled rollout.** Start with the approved pilot population.
16. **Monitor and resolve post-deployment exceptions.** Use the HR exceptions report and the sign-off reconciliation report. Do not repair scores or agreements by direct table edits.

## Stop conditions

Stop and do not continue if any of the following occurs:

- No restorable backup identifier.
- Pre-change duplicate open agreements, missing required columns, or an equivalent unique index already present under another name.
- Pre-flight FAIL other than the known incomplete history finding, unless the release owner records a reviewed exception.
- View verification shows a missing view or `security_invoker` not true.
- The deployed commit is not the verified release candidate.
- Smoke-test sign-in or authorization fails.
- A production write occurs outside the approved test identities.
- Notification delivery reaches a recipient who is not on the allow-list.
- A policy switch is on without a recorded HR decision.

## Rollback triggers

Primary application rollback target: the verified production deployment immediately preceding the authorized release. That deployment is currently `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ`, commit `df2314f1668a7be562e7d31bef42dc304243d4d0`, on Vercel project `appraisal-system-fork`. If production is redeployed again before the authorized Ascend release, replace this target with the then-current verified production deployment.

Roll back the application deployment to that target, and do not continue the rollout, if smoke tests fail, authorization fails closed incorrectly, or sign-off cannot store a FINAL snapshot.

Do not use `dpl_6FBCei6suUFCRJ6jN47cPyiPBVXX` / `5d1bfae792f27fc80ee415a5a9e1daed8a047823` as the primary rollback target. That earlier deployment is not the production release immediately preceding the authorized Ascend release.

If the 0079 index was created by the approved change and must be removed before any later dependency requires it:

```sql
drop index if exists public.appraisal_agreements_one_open_per_appraisal;
```

That drop removes no rows. If users have already written data and a schema restore is required, restore the confirmed backup to a scratch review first, then follow the approved production restore. Do not restore over production as a test.

## Production execution checklist

This is the single remaining production execution checklist. Do not start an item until its prerequisite and approver are recorded. Nothing on this list has been executed.

| Step | Action | Prerequisite | Approver |
| --- | --- | --- | --- |
| 1 | Confirm formal HR acceptance or recorded conditional acceptance | HR testers complete `docs/batch8c-uat-package.md` and the acceptance template | HR leadership |
| 2 | Record mandatory HR decisions: Q2 / W3, B6-3, Q10 / W8, and the remaining blocking confirmations in the Batch 8D report | Decision log in `docs/hr-decisions.md` | HR leadership |
| 3 | Obtain formal acceptance of residual security risks, or approve a later compatible correction | Batch 8D security disposition. These risks are pending formal acceptance | MIS security owner |
| 4 | Record the production backup identifier and restore only to a scratch target | Database-administrator access | Database administrator and release owner |
| 5 | Run live read-only pre-flight, 0079 pre-checks, agreement counts, and `supabase/preflight/view-verification.sql` | Backup identifier and read-only SQL access | MIS |
| 6 | Apply only `supabase/preflight/batch8b-required-0079.sql` if the pre-checks pass | Explicit change approval. Preserve `20260506220514` | MIS and release owner |
| 7 | Approve and execute only the named production data-correction list | HR decisions W7, W2 / B7-2, and Q10 / W8 | HR leadership |
| 8 | Complete controlled live integration tests or record formal deferral | Named test identities, Adobe sandbox or approved test agreement, mail allow-list, rotated AchieveIt credential | MIS and named administrators |
| 9 | Confirm production environment variables, webhook tokens, UAT flags off, unapproved switches off, and reminder-schedule state | Hosting access | MIS |
| 10 | Promote only the recorded release-candidate SHA to the production-linked repository | Repository mapping confirmed. Do not deploy from the local `delly2k` remote | Release owner |
| 11 | Run production smoke tests with approved test identities | Successful deploy of the recorded SHA | MIS and HR |
| 12 | Keep rollback available to the verified production deployment immediately preceding this release | Current primary target: `dpl_7WUwP5NmJ6kEdJvid6hc4eDeXhrZ` / `df2314f1668a7be562e7d31bef42dc304243d4d0` | Release owner |
| 13 | Authorize controlled production rollout | All mandatory steps above, or a recorded conditional acceptance that names deferred items | Release owner |

## Production activities forbidden before authorization

- Creating the 0079 index.
- Changing migration history.
- Changing grants or policies.
- Activating unapproved schedules.
- Sending live email outside the allow-list.
- Writing to HRMIS.
- Creating production Adobe agreements for ordinary employees.
- Restoring over production.
