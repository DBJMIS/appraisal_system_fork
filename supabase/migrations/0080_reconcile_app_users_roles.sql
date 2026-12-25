-- 0080: bring app_users.roles into the migration chain.
--
-- The application reads and writes app_users.roles (text[]), but the column was added to the live project
-- outside the migration chain, so new installations never had it.
--
-- Existing installations that already have the column: nothing is changed (no rows, no default, no constraint).
-- New installations: the column is added as text[] NOT NULL, matching the live project, and each row is
-- backfilled from the legacy role column. Only 'admin' and 'hr' are carried over, because those are the only
-- values the application stores in roles; for every other user roles stays empty and the application keeps
-- falling back to the legacy role (lib/auth.ts), exactly as before.
--
-- Non-destructive and safe to re-run.
-- Rollback (new installations only, never where the column pre-existed): alter table public.app_users drop column roles;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'app_users' AND column_name = 'roles'
  ) THEN
    ALTER TABLE public.app_users ADD COLUMN roles text[];
    UPDATE public.app_users
      SET roles = CASE WHEN role::text IN ('admin', 'hr') THEN ARRAY[role::text] ELSE '{}'::text[] END;
    ALTER TABLE public.app_users ALTER COLUMN roles SET NOT NULL;
    COMMENT ON COLUMN public.app_users.roles IS
      'Application roles (admin, hr). Empty means the legacy role column applies. Added to the chain by 0080.';
  END IF;
END
$$;
