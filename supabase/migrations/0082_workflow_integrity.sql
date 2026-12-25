-- 0082: appraisal workflow integrity (Batch 4). See docs/workflow-control-matrix.md.
--
-- 1. transition_appraisal_status(): the only way the application changes appraisals.status. It locks the row,
--    refuses the change unless the status is still the one the caller validated (compare-and-set), refuses any
--    pair outside the transition table, and writes appraisal_timeline and appraisal_audit in the same
--    transaction. Returning to DRAFT clears workplan approvals in that transaction too. It performs no
--    authorisation: API routes decide who may act.
-- 2. reassign_appraisal_supervisor(): HR supervisor reassignment, compare-and-set on the previous supervisor,
--    refused while an agreement is open, with its audit row and the revocation of active delegations.
-- 3. appraisal_approvals.workplan_fingerprint: each approval records the workplan structure it approved.
-- 4. appraisals.management_track: frozen when the workplan is approved (NULL until then, and for appraisals
--    approved before this migration).
-- 5. appraisal_delegations: expiry, revocation (rows are kept as history) and one active delegation per
--    appraisal instead of one row per appraisal.
-- 6. appraisal_agreements.signer_chain: the signers fixed when the agreement was sent.
-- 7. approve_workplan, reject_workplan, submit_workplan_for_approval: EXECUTE revoked from anon/authenticated
--    (their routes are retired; the functions are kept).
--
-- Called only by the server with the service-role key; the functions are not executable by anon or authenticated.
-- Non-destructive: adds nullable columns and functions, replaces one unique constraint with an equivalent partial
-- unique index, changes no existing rows.
--
-- Rollback (the application then returns 503 for every workflow action until it is rolled back too):
--   drop function if exists public.transition_appraisal_status(uuid, text, text, text, text, jsonb, boolean);
--   drop function if exists public.reassign_appraisal_supervisor(uuid, text, text, text, text);
--   drop function if exists public.appraisal_transition_allowed(text, text);
--   alter table public.appraisal_approvals drop column if exists workplan_fingerprint;
--   alter table public.appraisal_agreements drop column if exists signer_chain;
--   (the legacy workplan function grants need not be restored: nothing calls them)
--   alter table public.appraisals drop column if exists management_track, drop column if exists management_track_frozen_at;
--   drop index if exists public.appraisal_delegations_one_active;
--   -- only if no appraisal has more than one delegation row:
--   alter table public.appraisal_delegations add constraint appraisal_delegations_appraisal_id_key unique (appraisal_id);
--   alter table public.appraisal_delegations drop column if exists expires_at, drop column if exists revoked_at,
--     drop column if exists revoked_by, drop column if exists revoke_reason;

-- ── Columns ──────────────────────────────────────────────────────────────────

ALTER TABLE public.appraisal_approvals ADD COLUMN IF NOT EXISTS workplan_fingerprint TEXT NULL;
COMMENT ON COLUMN public.appraisal_approvals.workplan_fingerprint IS
  'SHA-256 of the workplan, technical competency structure and competency weights this approval applies to (lib/workplan-plan-fields.ts).';

ALTER TABLE public.appraisal_agreements ADD COLUMN IF NOT EXISTS signer_chain JSONB NULL;
COMMENT ON COLUMN public.appraisal_agreements.signer_chain IS
  'Signers in order, fixed at submission (lib/signoff-routing.ts). NULL for agreements created before 0082.';

ALTER TABLE public.appraisals ADD COLUMN IF NOT EXISTS management_track BOOLEAN NULL;
ALTER TABLE public.appraisals ADD COLUMN IF NOT EXISTS management_track_frozen_at TIMESTAMPTZ NULL;
COMMENT ON COLUMN public.appraisals.management_track IS
  'Management track frozen at workplan approval; NULL means not frozen yet (resolved live from HRMIS). Not touched by trg_set_management_flag.';

ALTER TABLE public.appraisal_delegations ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL;
ALTER TABLE public.appraisal_delegations ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ NULL;
ALTER TABLE public.appraisal_delegations ADD COLUMN IF NOT EXISTS revoked_by TEXT NULL;
ALTER TABLE public.appraisal_delegations ADD COLUMN IF NOT EXISTS revoke_reason TEXT NULL;
ALTER TABLE public.appraisal_delegations DROP CONSTRAINT IF EXISTS appraisal_delegations_appraisal_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS appraisal_delegations_one_active
  ON public.appraisal_delegations (appraisal_id) WHERE (revoked_at IS NULL);

-- ── Transition table ─────────────────────────────────────────────────────────
-- Must equal VALID_TRANSITIONS in lib/appraisal-workflow.ts (tests/static/workflow-guards.test.ts compares them).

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
      ('HR_REVIEW', 'COMPLETE')
  );
$$;

-- ── Atomic status transition ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.transition_appraisal_status(
  p_appraisal_id uuid,
  p_expected_from text,
  p_to_status text,
  p_actor text,
  p_note text DEFAULT NULL,
  p_detail jsonb DEFAULT NULL,
  p_management_track boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_current text;
  v_now timestamptz := now();
  v_actor_uuid uuid;
BEGIN
  IF p_actor IS NULL OR btrim(p_actor) = '' THEN
    RAISE EXCEPTION 'TRANSITION_ACTOR_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  SELECT status INTO v_current FROM public.appraisals WHERE id = p_appraisal_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_current IS DISTINCT FROM p_expected_from THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STATUS_MISMATCH', 'current', v_current);
  END IF;
  IF NOT public.appraisal_transition_allowed(v_current, p_to_status) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'current', v_current);
  END IF;

  UPDATE public.appraisals SET
    status = p_to_status,
    submitted_at = CASE WHEN p_to_status IN ('SUBMITTED', 'MANAGER_REVIEW') THEN v_now ELSE submitted_at END,
    manager_completed_at = CASE WHEN p_to_status = 'PENDING_SIGNOFF' THEN v_now ELSE manager_completed_at END,
    hr_closed_at = CASE WHEN p_to_status = 'COMPLETE' THEN v_now ELSE hr_closed_at END,
    management_track = CASE
      WHEN p_to_status = 'IN_PROGRESS' AND p_management_track IS NOT NULL THEN p_management_track
      WHEN p_to_status = 'DRAFT' THEN NULL
      ELSE management_track END,
    management_track_frozen_at = CASE
      WHEN p_to_status = 'IN_PROGRESS' AND p_management_track IS NOT NULL THEN v_now
      WHEN p_to_status = 'DRAFT' THEN NULL
      ELSE management_track_frozen_at END,
    updated_at = v_now
  WHERE id = p_appraisal_id;

  -- A workplan back in DRAFT can change, so every earlier approval is void.
  IF p_to_status = 'DRAFT' THEN
    DELETE FROM public.appraisal_approvals WHERE appraisal_id = p_appraisal_id;
  END IF;

  INSERT INTO public.appraisal_timeline (appraisal_id, from_status, to_status, changed_by, changed_at, note)
  VALUES (p_appraisal_id, v_current, p_to_status, p_actor, v_now, p_note);

  IF p_actor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_actor_uuid := p_actor::uuid;
  END IF;
  INSERT INTO public.appraisal_audit (appraisal_id, action_type, actor_id, acted_at, summary, detail)
  VALUES (
    p_appraisal_id,
    'status_change',
    v_actor_uuid,
    v_now,
    coalesce(nullif(btrim(p_note), ''), v_current || ' → ' || p_to_status),
    jsonb_build_object('actor', p_actor, 'from_status', v_current, 'to_status', p_to_status) || coalesce(p_detail, '{}'::jsonb)
  );

  RETURN jsonb_build_object('ok', true, 'from', v_current, 'to', p_to_status);
END;
$$;

-- ── Supervisor reassignment ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.reassign_appraisal_supervisor(
  p_appraisal_id uuid,
  p_expected_manager text,
  p_new_manager text,
  p_actor text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_row record;
  v_revoked integer;
  v_now timestamptz := now();
  v_actor_uuid uuid;
BEGIN
  IF p_actor IS NULL OR btrim(p_actor) = '' THEN
    RAISE EXCEPTION 'REASSIGN_ACTOR_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'REASSIGN_REASON_REQUIRED' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, status, employee_id, manager_employee_id INTO v_row
  FROM public.appraisals WHERE id = p_appraisal_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_row.manager_employee_id IS DISTINCT FROM p_expected_manager THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STATUS_MISMATCH', 'current_manager', v_row.manager_employee_id);
  END IF;
  IF v_row.status IN ('PENDING_SIGNOFF', 'COMPLETE', 'CANCELLED') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STAGE', 'status', v_row.status);
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.appraisal_agreements WHERE appraisal_id = p_appraisal_id AND status = 'OUT_FOR_SIGNATURE'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AGREEMENT_OPEN');
  END IF;
  IF p_new_manager IS NULL OR p_new_manager = v_row.employee_id OR p_new_manager IS NOT DISTINCT FROM v_row.manager_employee_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SUPERVISOR');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE employee_id = p_new_manager) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNKNOWN_EMPLOYEE');
  END IF;

  UPDATE public.appraisals SET manager_employee_id = p_new_manager, updated_at = v_now WHERE id = p_appraisal_id;

  UPDATE public.appraisal_delegations
  SET revoked_at = v_now, revoked_by = p_actor, revoke_reason = 'Supervisor reassigned'
  WHERE appraisal_id = p_appraisal_id AND revoked_at IS NULL;
  GET DIAGNOSTICS v_revoked = ROW_COUNT;

  IF p_actor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_actor_uuid := p_actor::uuid;
  END IF;
  INSERT INTO public.appraisal_audit (appraisal_id, action_type, actor_id, acted_at, summary, detail)
  VALUES (
    p_appraisal_id,
    'supervisor_reassigned',
    v_actor_uuid,
    v_now,
    'Supervisor reassigned by HR: ' || btrim(p_reason),
    jsonb_build_object(
      'actor', p_actor,
      'from_manager', v_row.manager_employee_id,
      'to_manager', p_new_manager,
      'reason', btrim(p_reason),
      'status', v_row.status,
      'revoked_delegations', v_revoked
    )
  );

  RETURN jsonb_build_object('ok', true, 'from_manager', v_row.manager_employee_id, 'to_manager', p_new_manager, 'revoked_delegations', v_revoked);
END;
$$;

REVOKE ALL ON FUNCTION public.appraisal_transition_allowed(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.transition_appraisal_status(uuid, text, text, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reassign_appraisal_supervisor(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.appraisal_transition_allowed(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_appraisal_status(uuid, text, text, text, text, jsonb, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.reassign_appraisal_supervisor(uuid, text, text, text, text) TO service_role;

-- ── Legacy workplan functions ────────────────────────────────────────────────
-- They changed appraisals.status without dual approval, timeline or audit. Their routes now return 410; the
-- functions are kept (history) but can no longer be called through the API with an anon or user token.
DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.approve_workplan(uuid, text)',
    'public.reject_workplan(uuid, text, text)',
    'public.submit_workplan_for_approval(uuid, text)'
  ] LOOP
    IF to_regprocedure(v_fn) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_fn);
    END IF;
  END LOOP;
END;
$$;
