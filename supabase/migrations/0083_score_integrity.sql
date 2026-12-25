-- 0083: scoring integrity and official appraisal records (Batch 5). See docs/scoring-specification.md.
--
-- 1. FINAL score snapshots get revisions. Each sign-off attempt records a new FINAL revision; the previous one
--    is marked superseded (never deleted, never edited). Migration 0075 limited FINAL to revision 1, which made
--    a resubmission after a dispute overwrite the earlier FINAL row.
-- 2. FINAL rows are immutable once written, like MIDYEAR rows (0075): only superseded_at/by/reason may be set,
--    once.
-- 3. When an appraisal leaves the sign-off stages backwards (dispute, cancel, decline, expiry, or a failed
--    sign-off request returning it to Manager Review), its current FINAL snapshot is superseded in the same
--    transaction as the status change. An obsolete snapshot can therefore never be shown as current.
-- 4. Reproducibility: calculation_rules (the engine's rules at calculation time), inputs_sha256 (fingerprint of
--    the scored inputs) and, for FINAL, the unsigned PDF's storage path and SHA-256.
-- 5. appraisal_agreements.score_snapshot_id: the FINAL snapshot each agreement was sent with. Finalisation
--    requires it to be the current FINAL snapshot.
-- 6. workplan_items.mgr_assessment / mgr_assessed_at / mgr_assessed_by: whether the supervisor explicitly
--    ACCEPTED the employee's figure or OVERRODE it. The employee's own figures are never modified.
--
-- Non-destructive: adds nullable columns, drops one CHECK constraint (FINAL single revision), adds two triggers.
-- Existing rows are not changed. Stale current FINAL rows on appraisals that are back in Manager Review
-- (pre-flight D14) are superseded by the application on the next sign-off attempt, or by the trigger on the
-- next backwards status change.
--
-- Rollback (only before any FINAL revision 2 exists; check with
--   select count(*) from appraisal_score_snapshots where score_type = 'FINAL' and revision > 1;):
--   drop trigger if exists trg_supersede_final_score_on_reopen on public.appraisals;
--   drop function if exists public.supersede_final_score_on_reopen();
--   drop trigger if exists trg_guard_final_score_snapshot on public.appraisal_score_snapshots;
--   drop function if exists public.guard_final_score_snapshot();
--   alter table public.appraisal_agreements drop column if exists score_snapshot_id;
--   alter table public.workplan_items drop column if exists mgr_assessment, drop column if exists mgr_assessed_at,
--     drop column if exists mgr_assessed_by;
--   alter table public.appraisal_score_snapshots drop constraint if exists appraisal_score_snapshots_superseded_reason_check,
--     drop column if exists superseded_reason, drop column if exists calculation_rules, drop column if exists inputs_sha256,
--     drop column if exists document_path, drop column if exists document_sha256;
--   alter table public.appraisal_score_snapshots add constraint appraisal_score_snapshots_final_single_revision
--     check (score_type <> 'FINAL' or (revision = 1 and superseded_at is null));
--   (the last statement fails if any FINAL row is superseded; such rows are history and must not be removed)

-- ── 1, 4. Snapshot columns and FINAL revisions ───────────────────────────────

ALTER TABLE public.appraisal_score_snapshots
  ADD COLUMN IF NOT EXISTS superseded_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS calculation_rules JSONB NULL,
  ADD COLUMN IF NOT EXISTS inputs_sha256 TEXT NULL,
  ADD COLUMN IF NOT EXISTS document_path TEXT NULL,
  ADD COLUMN IF NOT EXISTS document_sha256 TEXT NULL;

ALTER TABLE public.appraisal_score_snapshots DROP CONSTRAINT IF EXISTS appraisal_score_snapshots_final_single_revision;

ALTER TABLE public.appraisal_score_snapshots DROP CONSTRAINT IF EXISTS appraisal_score_snapshots_superseded_reason_check;
ALTER TABLE public.appraisal_score_snapshots
  ADD CONSTRAINT appraisal_score_snapshots_superseded_reason_check
  CHECK (superseded_reason IS NULL OR superseded_at IS NOT NULL);

COMMENT ON COLUMN public.appraisal_score_snapshots.superseded_reason IS
  'FINAL only: why the snapshot stopped being current (SIGNOFF_WITHDRAWN, APPRAISAL_REOPENED, RESUBMITTED, INPUTS_CHANGED, SIGNOFF_NOT_SENT). MIDYEAR revisions are superseded by reopen_midyear_review (0075) without a reason.';
COMMENT ON COLUMN public.appraisal_score_snapshots.calculation_rules IS
  'The engine rules (section weights, rating factors, floor, grade thresholds, rounding) used for this snapshot.';
COMMENT ON COLUMN public.appraisal_score_snapshots.inputs_sha256 IS 'SHA-256 of the canonical JSON of inputs.';
COMMENT ON COLUMN public.appraisal_score_snapshots.document_path IS 'FINAL: storage path of the unsigned PDF sent for signature.';
COMMENT ON COLUMN public.appraisal_score_snapshots.document_sha256 IS 'FINAL: SHA-256 of the unsigned PDF sent for signature.';

-- ── 2. FINAL immutability ─────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.guard_final_score_snapshot()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.score_type <> 'FINAL' THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'superseded_at' - 'superseded_by' - 'superseded_reason')
       IS DISTINCT FROM (to_jsonb(OLD) - 'superseded_at' - 'superseded_by' - 'superseded_reason')
     OR (OLD.superseded_at IS NOT NULL
         AND (NEW.superseded_at IS DISTINCT FROM OLD.superseded_at
              OR NEW.superseded_by IS DISTINCT FROM OLD.superseded_by
              OR NEW.superseded_reason IS DISTINCT FROM OLD.superseded_reason))
     OR (OLD.superseded_at IS NULL AND NEW.superseded_at IS NULL
         AND (NEW.superseded_by IS NOT NULL OR NEW.superseded_reason IS NOT NULL)) THEN
    RAISE EXCEPTION 'final_score_snapshot_immutable: FINAL score revision % cannot be changed', OLD.revision
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_guard_final_score_snapshot ON public.appraisal_score_snapshots;
CREATE TRIGGER trg_guard_final_score_snapshot
  BEFORE UPDATE ON public.appraisal_score_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.guard_final_score_snapshot();

-- ── 3. Supersede the current FINAL when the appraisal leaves the sign-off stages backwards ──

CREATE OR REPLACE FUNCTION public.supersede_final_score_on_reopen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status NOT IN ('PENDING_SIGNOFF', 'HOD_REVIEW', 'HR_REVIEW', 'COMPLETE') THEN
    UPDATE public.appraisal_score_snapshots
    SET superseded_at = now(),
        superseded_by = 'system:workflow',
        superseded_reason = CASE WHEN OLD.status = 'PENDING_SIGNOFF' THEN 'SIGNOFF_WITHDRAWN' ELSE 'APPRAISAL_REOPENED' END
    WHERE appraisal_id = NEW.id
      AND score_type = 'FINAL'
      AND superseded_at IS NULL;
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.supersede_final_score_on_reopen() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_supersede_final_score_on_reopen ON public.appraisals;
CREATE TRIGGER trg_supersede_final_score_on_reopen
  AFTER UPDATE OF status ON public.appraisals
  FOR EACH ROW EXECUTE FUNCTION public.supersede_final_score_on_reopen();

-- ── 5. Agreement → snapshot link ──────────────────────────────────────────────

ALTER TABLE public.appraisal_agreements
  ADD COLUMN IF NOT EXISTS score_snapshot_id UUID NULL
    REFERENCES public.appraisal_score_snapshots(id);

CREATE INDEX IF NOT EXISTS idx_appraisal_agreements_score_snapshot_id
  ON public.appraisal_agreements (score_snapshot_id);

COMMENT ON COLUMN public.appraisal_agreements.score_snapshot_id IS
  'The FINAL score snapshot (and unsigned PDF) this agreement was sent with. NULL for agreements sent before 0083.';

-- ── 6. Supervisor acceptance or override per objective ────────────────────────

ALTER TABLE public.workplan_items
  ADD COLUMN IF NOT EXISTS mgr_assessment TEXT NULL,
  ADD COLUMN IF NOT EXISTS mgr_assessed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS mgr_assessed_by TEXT NULL;

ALTER TABLE public.workplan_items DROP CONSTRAINT IF EXISTS workplan_items_mgr_assessment_check;
ALTER TABLE public.workplan_items
  ADD CONSTRAINT workplan_items_mgr_assessment_check
  CHECK (mgr_assessment IS NULL OR mgr_assessment IN ('ACCEPTED', 'OVERRIDDEN'));

COMMENT ON COLUMN public.workplan_items.mgr_assessment IS
  'ACCEPTED: the supervisor accepted the employee''s figure. OVERRIDDEN: the supervisor entered a different figure. NULL: not verified, or verified before 0083.';

COMMENT ON TABLE public.appraisal_score_snapshots IS
  'Point-in-time copies of the canonical appraisal score (calcSummary). MIDYEAR and FINAL each keep every revision; exactly one current (not superseded) row per type. Rows are never edited or deleted by the application.';
