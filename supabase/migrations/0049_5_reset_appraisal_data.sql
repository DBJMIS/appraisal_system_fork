-- 0049_5: RETIRED. Intentionally performs no operation.
--
-- This file originally TRUNCATEd every appraisal, workplan, 360 feedback and cycle table so that
-- 0050_annual_only_appraisal could run on empty tables. That one-off reset has already served its purpose,
-- and on a new installation the tables are empty anyway, so the chain's resulting schema is unchanged.
--
-- The filename and version are kept so that recorded migration history stays valid: the Supabase CLI
-- tracks migrations by version only and never re-executes a version it has recorded, so environments
-- that already ran the reset are unaffected. Environments that never recorded it now run this no-op
-- instead of wiping their data.
--
-- The original statements are preserved verbatim, behind an explicit confirmation guard, in
-- supabase/admin/reset_appraisal_data.sql (not a migration; never run by the CLI).

SELECT 1;
