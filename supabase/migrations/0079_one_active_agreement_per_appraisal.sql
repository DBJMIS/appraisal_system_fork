-- 0079: at most one Adobe Sign agreement per appraisal may be open for signature.
--
-- Backs the application check in /signoff/submit with a database guarantee, so two concurrent submissions
-- can never leave two signable agreements for the same appraisal.
--
-- Non-destructive: adds one partial unique index and changes no rows. If existing data already has an
-- appraisal with more than one OUT_FOR_SIGNATURE agreement, the migration stops before creating the index
-- and nothing is changed; resolve those agreements (cancel the superseded one in Adobe Sign and in the app)
-- and apply it again. Safe to re-run.
--
-- Pre-check (read-only):
--   select appraisal_id, count(*) from public.appraisal_agreements
--   where status = 'OUT_FOR_SIGNATURE' group by appraisal_id having count(*) > 1;
--
-- Rollback: drop index if exists public.appraisal_agreements_one_open_per_appraisal;

DO $$
DECLARE
  duplicate_appraisals integer;
BEGIN
  SELECT count(*) INTO duplicate_appraisals
  FROM (
    SELECT appraisal_id
    FROM public.appraisal_agreements
    WHERE status = 'OUT_FOR_SIGNATURE'
    GROUP BY appraisal_id
    HAVING count(*) > 1
  ) duplicates;

  IF duplicate_appraisals > 0 THEN
    RAISE EXCEPTION '0079: % appraisal(s) have more than one OUT_FOR_SIGNATURE agreement; resolve them before applying this migration', duplicate_appraisals;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS appraisal_agreements_one_open_per_appraisal
  ON public.appraisal_agreements (appraisal_id)
  WHERE status = 'OUT_FOR_SIGNATURE';

COMMENT ON INDEX public.appraisal_agreements_one_open_per_appraisal IS
  'At most one agreement per appraisal can be OUT_FOR_SIGNATURE (Batch 2, agreement integrity).';
