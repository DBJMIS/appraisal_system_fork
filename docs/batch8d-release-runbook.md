# Batch 8D production release runbook

This runbook is the controlling production sequence. Do not execute it during Batch 8B or Batch 8C. Do not replay migrations 0001-0085. Do not run `supabase db push` or `supabase db reset`.

Application release candidate: `ca0aecfd760835401728babc34b40d391954169f`, unless a later authorized correction replaces it. Batch 8C closeout adds documentation and isolated UAT setup only.

## Sequence

1. **Confirm HR business acceptance.** Formal scripts in `docs/batch8c-uat-package.md` have recorded results, and HR has completed the acceptance template in `docs/batch8c-handover.md`. Technical rehearsal is not acceptance.
2. **Resolve mandatory policy decisions.** Record decisions that block some records: Q2 / W3, B6-3, and Q10 / W8. Keep every unapproved switch off.
3. **Confirm outstanding integration verification.** Entra, HRMIS, Adobe Sign, Graph email, and AchieveIt checks listed in the outstanding action register are complete or formally deferred by the named owner. Graph evidence collection stays disabled unless privacy approval exists.
4. **Obtain residual security risk approval.** MIS accepts the remaining high dependency findings and the residual direct-access findings, or a further approved correction is completed first.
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

Roll back the application deployment, and do not continue the rollout, if smoke tests fail, authorization fails closed incorrectly, or sign-off cannot store a FINAL snapshot.

If the 0079 index was created by the approved change and must be removed before any later dependency requires it:

```sql
drop index if exists public.appraisal_agreements_one_open_per_appraisal;
```

That drop removes no rows. If users have already written data and a schema restore is required, restore the confirmed backup to a scratch review first, then follow the approved production restore. Do not restore over production as a test.

## Production activities forbidden before authorization

- Creating the 0079 index.
- Changing migration history.
- Changing grants or policies.
- Activating unapproved schedules.
- Sending live email outside the allow-list.
- Writing to HRMIS.
- Creating production Adobe agreements for ordinary employees.
- Restoring over production.
