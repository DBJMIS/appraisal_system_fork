-- ==================================================================================================
-- ADMINISTRATIVE SCRIPT - NOT A MIGRATION. DESTROYS DATA.
--
-- Former body of supabase/migrations/0049_5_reset_appraisal_data.sql (see git history at commit df2314f).
-- It was run once, before 0050_annual_only_appraisal, to empty the appraisal tables. The migration file is
-- now a no-op so that no migration runner can execute this again. The TRUNCATE statements are unchanged;
-- they are wrapped in a single block so the confirmation check cannot be skipped by a client that keeps
-- going after an error (psql without ON_ERROR_STOP).
--
-- It TRUNCATEs every appraisal, workplan, 360 feedback and cycle table (CASCADE). Never run it against an
-- environment holding real data. It refuses to run unless the session confirms intent first:
--
--   set app.confirm_destructive_reset = 'TRUNCATE ALL APPRAISAL DATA';
--
-- Files in supabase/admin/ are never read by the Supabase CLI.
-- ==================================================================================================

DO $$
BEGIN
  IF coalesce(current_setting('app.confirm_destructive_reset', true), '') <> 'TRUNCATE ALL APPRAISAL DATA' THEN
    RAISE EXCEPTION 'reset_appraisal_data refused: set app.confirm_destructive_reset to confirm';
  END IF;

  -- Workplan children (reference workplans)
  TRUNCATE workplan_items CASCADE;
  TRUNCATE workplan_change_requests CASCADE;

  -- Workplans (reference appraisals)
  TRUNCATE workplans CASCADE;

  -- Appraisal children (reference appraisals)
  TRUNCATE appraisal_approvals CASCADE;
  TRUNCATE appraisal_signoffs CASCADE;
  TRUNCATE appraisal_timeline CASCADE;
  TRUNCATE appraisal_audit CASCADE;
  TRUNCATE appraisal_technical_competencies CASCADE;
  TRUNCATE appraisal_summary_data CASCADE;
  TRUNCATE appraisal_hr_recommendations CASCADE;
  TRUNCATE appraisal_section_scores CASCADE;
  TRUNCATE appraisal_recommendations CASCADE;
  TRUNCATE appraisal_factor_ratings CASCADE;

  -- Tables that reference appraisals (if they exist)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'achievement_suggestions') THEN
    TRUNCATE achievement_suggestions CASCADE;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'development_profile_snapshots') THEN
    TRUNCATE development_profile_snapshots CASCADE;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employee_development_profiles') THEN
    TRUNCATE employee_development_profiles CASCADE;
  END IF;

  -- Appraisals
  TRUNCATE appraisals CASCADE;

  -- Feedback cycles reference appraisal_cycles; truncate feedback_cycle and its children first
  TRUNCATE feedback_cycle CASCADE;

  -- Cycle review types (reference appraisal_cycles)
  TRUNCATE cycle_review_types CASCADE;

  -- Appraisal cycles
  TRUNCATE appraisal_cycles CASCADE;
END $$;
