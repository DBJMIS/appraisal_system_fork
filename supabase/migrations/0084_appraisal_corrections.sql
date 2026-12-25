-- 0084: controlled HR correction of an appraisal in HR Review (Batch 6). See docs/hr-correction-workflow.md.
--
-- 1. appraisal_corrections: one row per correction HR raises on an appraisal in HR_REVIEW, with the issue type,
--    the reason, what blocks finalisation, the status it was raised in, who acts next, and the agreement and FINAL
--    score snapshot current at the time. Rows are history: they are resolved, never deleted.
--    At most one OPEN correction per appraisal (partial unique index), so two HR officers cannot raise competing
--    corrections.
-- 2. open_appraisal_correction(): records the correction and, only when the application asks for it, returns the
--    appraisal to MANAGER_REVIEW through transition_appraisal_status in the same transaction. The application only
--    asks when HR_RETURN_FOR_CORRECTION_ENABLED is on (off by default: re-opening a signed appraisal needs an HR
--    policy decision). Returning supersedes the current FINAL score snapshot through the 0083 trigger; the signed
--    agreement and its PDF are kept unchanged and can no longer be used to complete the appraisal (the
--    completion check requires the agreement's snapshot to be the current FINAL).
-- 3. resolve_appraisal_correction(): HR closes an open correction once the appraisal is back in HR_REVIEW.
-- 4. guard_complete_with_open_correction trigger: an appraisal with an OPEN correction cannot become COMPLETE.
-- 5. appraisal_transition_allowed(): adds HR_REVIEW → MANAGER_REVIEW (used only by open_appraisal_correction).
--
-- Called only by the server with the service-role key; the functions are not executable by anon or authenticated.
-- Additive: one new table, three functions, one trigger; no existing rows are read, changed or removed.
--
-- Rollback (only while no correction has returned an appraisal; corrections are history, export them first):
--   drop trigger if exists trg_guard_complete_with_open_correction on public.appraisals;
--   drop function if exists public.guard_complete_with_open_correction();
--   drop function if exists public.open_appraisal_correction(uuid, text, text, text, text, text, boolean, text);
--   drop function if exists public.resolve_appraisal_correction(uuid, text, text);
--   drop table if exists public.appraisal_corrections;
--   re-run the appraisal_transition_allowed definition from 0082_workflow_integrity.sql

-- ── Table ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.appraisal_corrections (
  id                            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appraisal_id                  UUID NOT NULL REFERENCES public.appraisals(id) ON DELETE RESTRICT,
  issue_type                    TEXT NOT NULL,
  reason                        TEXT NOT NULL,
  finalisation_blocker          TEXT NULL,
  original_status               TEXT NOT NULL,
  returned_to_status            TEXT NULL,
  next_responsible_role         TEXT NOT NULL,
  next_responsible_employee_id  TEXT NULL,
  agreement_id                  UUID NULL,
  score_snapshot_id             UUID NULL,
  status                        TEXT NOT NULL DEFAULT 'OPEN',
  raised_by                     TEXT NOT NULL,
  raised_at                     TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by                   TEXT NULL,
  resolved_at                   TIMESTAMPTZ NULL,
  resolution_note               TEXT NULL,
  CONSTRAINT appraisal_corrections_issue_type_check
    CHECK (issue_type IN ('ADMINISTRATIVE', 'ASSESSMENT', 'SIGNATURE_AGREEMENT', 'DATA_INTEGRITY')),
  CONSTRAINT appraisal_corrections_reason_check CHECK (char_length(btrim(reason)) >= 10),
  CONSTRAINT appraisal_corrections_next_role_check
    CHECK (next_responsible_role IN ('HR', 'SUPERVISOR', 'SYSTEM_OWNER')),
  CONSTRAINT appraisal_corrections_status_check CHECK (status IN ('OPEN', 'RESOLVED')),
  CONSTRAINT appraisal_corrections_resolution_check
    CHECK ((status = 'OPEN' AND resolved_at IS NULL AND resolved_by IS NULL)
        OR (status = 'RESOLVED' AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL
            AND char_length(btrim(coalesce(resolution_note, ''))) >= 10)),
  CONSTRAINT appraisal_corrections_return_check
    CHECK (returned_to_status IS NULL OR returned_to_status = 'MANAGER_REVIEW')
);

CREATE UNIQUE INDEX IF NOT EXISTS appraisal_corrections_one_open
  ON public.appraisal_corrections (appraisal_id) WHERE (status = 'OPEN');

CREATE INDEX IF NOT EXISTS appraisal_corrections_appraisal_idx
  ON public.appraisal_corrections (appraisal_id, raised_at DESC);

ALTER TABLE public.appraisal_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appraisal_corrections FROM anon, authenticated;

DROP POLICY IF EXISTS service_role_full_access ON public.appraisal_corrections;
CREATE POLICY service_role_full_access
ON public.appraisal_corrections
FOR ALL TO service_role
USING (true) WITH CHECK (true);

COMMENT ON TABLE public.appraisal_corrections IS
  'HR corrections raised on appraisals in HR Review (one OPEN per appraisal). History: resolved, never deleted.';

-- ── Transition table ─────────────────────────────────────────────────────────
-- Must equal VALID_TRANSITIONS in lib/appraisal-workflow.ts (tests/static/workflow-guards.test.ts compares the
-- latest definition with it).

CREATE OR REPLACE FUNCTION public.appraisal_transition_allowed(p_from text, p_to text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT (p_from, p_to) IN (
    VALUES
      ('DRAFT', 'PENDING_APPROVAL'),
      ('DRAFT', 'CANCELLED'),
      ('PENDING_APPROVAL', 'IN_PROGRESS'),
      ('PENDING_APPROVAL', 'DRAFT'),
      ('PENDING_APPROVAL', 'CANCELLED'),
      ('IN_PROGRESS', 'SELF_ASSESSMENT'),
      ('IN_PROGRESS', 'DRAFT'),
      ('IN_PROGRESS', 'CANCELLED'),
      ('SELF_ASSESSMENT', 'MANAGER_REVIEW'),
      ('SELF_ASSESSMENT', 'CANCELLED'),
      ('SUBMITTED', 'MANAGER_REVIEW'),
      ('MANAGER_REVIEW', 'SELF_ASSESSMENT'),
      ('MANAGER_REVIEW', 'PENDING_SIGNOFF'),
      ('MANAGER_REVIEW', 'CANCELLED'),
      ('PENDING_SIGNOFF', 'HR_REVIEW'),
      ('PENDING_SIGNOFF', 'MANAGER_REVIEW'),
      ('HOD_REVIEW', 'HR_REVIEW'),
      ('HR_REVIEW', 'COMPLETE'),
      ('HR_REVIEW', 'MANAGER_REVIEW')
  );
$$;

-- ── Open a correction ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.open_appraisal_correction(
  p_appraisal_id uuid,
  p_issue_type text,
  p_reason text,
  p_blocker text,
  p_next_role text,
  p_next_employee text,
  p_return_to_supervisor boolean,
  p_actor text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_id uuid;
  v_agreement uuid;
  v_snapshot uuid;
  v_transition jsonb;
  v_actor_uuid uuid;
  v_now timestamptz := now();
BEGIN
  IF p_actor IS NULL OR btrim(p_actor) = '' THEN
    RAISE EXCEPTION 'CORRECTION_ACTOR_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  SELECT status INTO v_status FROM public.appraisals WHERE id = p_appraisal_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_status IS DISTINCT FROM 'HR_REVIEW' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STATUS_MISMATCH', 'current', v_status);
  END IF;
  IF coalesce(p_return_to_supervisor, false) AND p_issue_type NOT IN ('ASSESSMENT', 'SIGNATURE_AGREEMENT') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RETURN_NOT_ALLOWED');
  END IF;
  IF EXISTS (SELECT 1 FROM public.appraisal_corrections WHERE appraisal_id = p_appraisal_id AND status = 'OPEN') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CORRECTION_ALREADY_OPEN');
  END IF;

  SELECT id INTO v_agreement FROM public.appraisal_agreements
  WHERE appraisal_id = p_appraisal_id ORDER BY created_at DESC LIMIT 1;
  SELECT id INTO v_snapshot FROM public.appraisal_score_snapshots
  WHERE appraisal_id = p_appraisal_id AND score_type = 'FINAL' AND superseded_at IS NULL
  ORDER BY revision DESC LIMIT 1;

  INSERT INTO public.appraisal_corrections (
    appraisal_id, issue_type, reason, finalisation_blocker, original_status, returned_to_status,
    next_responsible_role, next_responsible_employee_id, agreement_id, score_snapshot_id, raised_by, raised_at
  ) VALUES (
    p_appraisal_id, p_issue_type, btrim(p_reason), nullif(btrim(coalesce(p_blocker, '')), ''), v_status,
    CASE WHEN coalesce(p_return_to_supervisor, false) THEN 'MANAGER_REVIEW' ELSE NULL END,
    p_next_role, p_next_employee, v_agreement, v_snapshot, p_actor, v_now
  ) RETURNING id INTO v_id;

  IF p_actor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_actor_uuid := p_actor::uuid;
  END IF;
  INSERT INTO public.appraisal_audit (appraisal_id, action_type, actor_id, acted_at, summary, detail)
  VALUES (
    p_appraisal_id,
    'correction_opened',
    v_actor_uuid,
    v_now,
    'HR raised a correction: ' || btrim(p_reason),
    jsonb_build_object(
      'actor', p_actor, 'correction_id', v_id, 'issue_type', p_issue_type, 'original_status', v_status,
      'next_responsible_role', p_next_role, 'agreement_id', v_agreement, 'score_snapshot_id', v_snapshot,
      'returned_to_supervisor', coalesce(p_return_to_supervisor, false)
    )
  );

  IF coalesce(p_return_to_supervisor, false) THEN
    v_transition := public.transition_appraisal_status(
      p_appraisal_id, 'HR_REVIEW', 'MANAGER_REVIEW', p_actor,
      'Returned by HR for correction: ' || btrim(p_reason),
      jsonb_build_object('correction_id', v_id, 'issue_type', p_issue_type)
    );
    IF NOT coalesce((v_transition->>'ok')::boolean, false) THEN
      RAISE EXCEPTION 'CORRECTION_RETURN_FAILED %', coalesce(v_transition->>'code', '') USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'returned', coalesce(p_return_to_supervisor, false));
END;
$$;

-- ── Resolve a correction ─────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.resolve_appraisal_correction(
  p_correction_id uuid,
  p_note text,
  p_actor text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_row public.appraisal_corrections%ROWTYPE;
  v_status text;
  v_actor_uuid uuid;
  v_now timestamptz := now();
BEGIN
  IF p_actor IS NULL OR btrim(p_actor) = '' THEN
    RAISE EXCEPTION 'CORRECTION_ACTOR_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(btrim(coalesce(p_note, ''))) < 10 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOTE_REQUIRED');
  END IF;

  SELECT * INTO v_row FROM public.appraisal_corrections WHERE id = p_correction_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_row.status <> 'OPEN' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_RESOLVED');
  END IF;
  SELECT status INTO v_status FROM public.appraisals WHERE id = v_row.appraisal_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'HR_REVIEW' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_BACK_IN_HR_REVIEW', 'current', v_status);
  END IF;

  UPDATE public.appraisal_corrections
  SET status = 'RESOLVED', resolved_by = p_actor, resolved_at = v_now, resolution_note = btrim(p_note)
  WHERE id = p_correction_id;

  IF p_actor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_actor_uuid := p_actor::uuid;
  END IF;
  INSERT INTO public.appraisal_audit (appraisal_id, action_type, actor_id, acted_at, summary, detail)
  VALUES (
    v_row.appraisal_id,
    'correction_resolved',
    v_actor_uuid,
    v_now,
    'HR resolved the correction: ' || btrim(p_note),
    jsonb_build_object('actor', p_actor, 'correction_id', v_row.id, 'issue_type', v_row.issue_type)
  );

  RETURN jsonb_build_object('ok', true, 'id', v_row.id);
END;
$$;

-- ── Completion guard ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.guard_complete_with_open_correction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'COMPLETE' AND NEW.status IS DISTINCT FROM OLD.status
     AND EXISTS (SELECT 1 FROM public.appraisal_corrections WHERE appraisal_id = NEW.id AND status = 'OPEN') THEN
    RAISE EXCEPTION 'CORRECTION_OPEN' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_guard_complete_with_open_correction ON public.appraisals;
CREATE TRIGGER trg_guard_complete_with_open_correction
  BEFORE UPDATE OF status ON public.appraisals
  FOR EACH ROW EXECUTE FUNCTION public.guard_complete_with_open_correction();

REVOKE ALL ON FUNCTION public.open_appraisal_correction(uuid, text, text, text, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_appraisal_correction(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_complete_with_open_correction() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.appraisal_transition_allowed(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_appraisal_correction(uuid, text, text, text, text, text, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_appraisal_correction(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.appraisal_transition_allowed(text, text) TO service_role;
