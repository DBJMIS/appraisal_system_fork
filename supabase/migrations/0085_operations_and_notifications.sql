-- 0085: HR operations, notifications and synchronisation (Batch 7). See docs/batch7-operations.md.
--
-- 1. app_notifications: in-app notifications are addressed to the employee (recipient_employee_id), so employees
--    without an app_users row receive and read them. user_id stays for HR and admin accounts and for older rows.
--    dedupe_key identifies the business event; one notification per recipient per event (partial unique indexes).
-- 2. appraisal_notification_deliveries: the reminder ledger also carries workflow-event emails, so recipient_role
--    admits 'signer' and 'hr'. Rows, keys and retry rules are unchanged.
-- 3. notification_outbox_state: the time from which the notification sweep rebuilds missed in-app notifications
--    and emails from appraisal_timeline (written in the same transaction as every status change). Set when this
--    migration runs, so transitions from before the release are never notified again.
-- 4. employee_sync_log: heartbeat, source count, page count and warnings; status values checked (NOT VALID, so
--    historical rows are not re-checked). claim_employee_sync_run() starts a run under an advisory lock, marks
--    runs without a heartbeat for p_stale_minutes as 'interrupted', and refuses while another run is active.
-- 5. appraisal_cycles: status changes limited to draft→open, draft→closed, open→closed, closed→open (reopen) and
--    closed→archived; one cycle per fiscal year and type, when existing data allows it (pre-flight D23).
-- 6. appraisal_agreements.signed_pdf_url is no longer written or returned (F-18); the column is kept for history.
--
-- Called only by the server with the service-role key; the function is not executable by anon or authenticated.
-- Additive: one new table, one function, one trigger, columns, indexes and constraints; no existing rows are
-- changed or removed.
--
-- Rollback:
--   drop trigger if exists trg_guard_cycle_status_transition on public.appraisal_cycles;
--   drop function if exists public.guard_cycle_status_transition();
--   drop index if exists public.appraisal_cycles_one_per_fiscal_year;
--   drop function if exists public.claim_employee_sync_run(text, integer);
--   alter table public.employee_sync_log drop constraint if exists employee_sync_log_status_check,
--     drop column if exists heartbeat_at, drop column if exists source_count, drop column if exists pages_fetched,
--     drop column if exists warnings;
--   drop table if exists public.notification_outbox_state;
--   restore appraisal_notification_deliveries_role_check from 0076 (only once no 'signer' or 'hr' rows remain);
--   drop index if exists public.app_notifications_employee_dedupe, public.app_notifications_user_dedupe,
--     public.app_notifications_employee_unread;
--   alter table public.app_notifications drop constraint if exists app_notifications_recipient_check,
--     drop column if exists dedupe_key, drop column if exists recipient_employee_id;
--   user_id can only be made NOT NULL again once every row has one.

-- ── 1. In-app notifications by employee ──────────────────────────────────────

ALTER TABLE public.app_notifications ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS recipient_employee_id TEXT NULL;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT NULL;

ALTER TABLE public.app_notifications DROP CONSTRAINT IF EXISTS app_notifications_recipient_check;
ALTER TABLE public.app_notifications ADD CONSTRAINT app_notifications_recipient_check
  CHECK (user_id IS NOT NULL OR recipient_employee_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS app_notifications_employee_dedupe
  ON public.app_notifications (recipient_employee_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND recipient_employee_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS app_notifications_user_dedupe
  ON public.app_notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS app_notifications_employee_unread
  ON public.app_notifications (recipient_employee_id, read_at)
  WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS app_notifications_employee_created
  ON public.app_notifications (recipient_employee_id, created_at DESC);

COMMENT ON COLUMN public.app_notifications.recipient_employee_id IS
  'HRMIS employee id of the recipient. Set on every notification since 0085; user_id is kept for HR/admin accounts and older rows.';
COMMENT ON COLUMN public.app_notifications.dedupe_key IS
  'Business event the notification reports (for example T:<appraisal_timeline id>); unique per recipient.';

-- ── 2. Delivery ledger recipients ────────────────────────────────────────────

ALTER TABLE public.appraisal_notification_deliveries DROP CONSTRAINT IF EXISTS appraisal_notification_deliveries_role_check;
ALTER TABLE public.appraisal_notification_deliveries ADD CONSTRAINT appraisal_notification_deliveries_role_check
  CHECK (recipient_role IN ('employee', 'manager', 'signer', 'hr'));

COMMENT ON TABLE public.appraisal_notification_deliveries IS
  'One row per email occurrence: scheduled reminders and workflow-event emails (reminder_key EVENT:...), unique per appraisal, recipient and key; tracks delivery state and bounded retries. Holds no message content or scores.';

-- ── 3. Notification sweep marker ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.notification_outbox_state (
  id             BOOLEAN PRIMARY KEY DEFAULT true,
  sweep_from     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_swept_at  TIMESTAMPTZ NULL,
  CONSTRAINT notification_outbox_state_single_row CHECK (id)
);
INSERT INTO public.notification_outbox_state (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.notification_outbox_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_outbox_state FROM anon, authenticated;
DROP POLICY IF EXISTS service_role_full_access ON public.notification_outbox_state;
CREATE POLICY service_role_full_access ON public.notification_outbox_state
  FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMENT ON TABLE public.notification_outbox_state IS
  'Single row. The notification sweep only rebuilds notifications for status changes recorded after sweep_from.';

-- ── 4. Employee synchronisation runs ─────────────────────────────────────────

ALTER TABLE public.employee_sync_log ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ NULL;
ALTER TABLE public.employee_sync_log ADD COLUMN IF NOT EXISTS source_count INTEGER NULL;
ALTER TABLE public.employee_sync_log ADD COLUMN IF NOT EXISTS pages_fetched INTEGER NULL;
ALTER TABLE public.employee_sync_log ADD COLUMN IF NOT EXISTS warnings JSONB NULL;

ALTER TABLE public.employee_sync_log DROP CONSTRAINT IF EXISTS employee_sync_log_status_check;
ALTER TABLE public.employee_sync_log ADD CONSTRAINT employee_sync_log_status_check
  CHECK (status IN ('running', 'completed', 'completed_with_warnings', 'failed', 'interrupted')) NOT VALID;

CREATE INDEX IF NOT EXISTS employee_sync_log_running
  ON public.employee_sync_log (triggered_at DESC) WHERE status = 'running';

CREATE OR REPLACE FUNCTION public.claim_employee_sync_run(p_triggered_by text, p_stale_minutes integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_running uuid;
  v_interrupted integer;
  v_stale integer := greatest(coalesce(p_stale_minutes, 30), 5);
BEGIN
  IF p_triggered_by IS NULL OR p_triggered_by NOT IN ('cron', 'manual') THEN
    RAISE EXCEPTION 'SYNC_TRIGGER_INVALID' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.employee_sync_log'));

  UPDATE public.employee_sync_log
     SET status = 'interrupted',
         completed_at = now(),
         error_message = coalesce(error_message, 'INTERRUPTED: no progress recorded for ' || v_stale || ' minutes')
   WHERE status = 'running'
     AND coalesce(heartbeat_at, triggered_at) < now() - make_interval(mins => v_stale);
  GET DIAGNOSTICS v_interrupted = ROW_COUNT;

  SELECT id INTO v_running FROM public.employee_sync_log
   WHERE status = 'running' ORDER BY triggered_at DESC LIMIT 1;
  IF v_running IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RUN_IN_PROGRESS', 'running_id', v_running, 'interrupted', v_interrupted);
  END IF;

  INSERT INTO public.employee_sync_log (triggered_by, triggered_at, status, heartbeat_at)
  VALUES (p_triggered_by, now(), 'running', now())
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'interrupted', v_interrupted);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_employee_sync_run(text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_employee_sync_run(text, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_employee_sync_run(text, integer) TO service_role;

-- ── 5. Appraisal cycle lifecycle ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.guard_cycle_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF (OLD.status::text, NEW.status::text) IN (
       ('draft', 'open'), ('draft', 'closed'), ('open', 'closed'), ('closed', 'open'), ('closed', 'archived')) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'CYCLE_TRANSITION_INVALID: % -> %', OLD.status, NEW.status USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_cycle_status_transition ON public.appraisal_cycles;
CREATE TRIGGER trg_guard_cycle_status_transition
  BEFORE UPDATE OF status ON public.appraisal_cycles
  FOR EACH ROW EXECUTE FUNCTION public.guard_cycle_status_transition();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.appraisal_cycles GROUP BY fiscal_year, cycle_type HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS appraisal_cycles_one_per_fiscal_year
      ON public.appraisal_cycles (fiscal_year, cycle_type);
  ELSE
    RAISE NOTICE 'appraisal_cycles has more than one cycle for a fiscal year; unique index not created (pre-flight D23)';
  END IF;
END;
$$;

-- ── 6. Long-lived signed PDF links (F-18) ────────────────────────────────────

COMMENT ON COLUMN public.appraisal_agreements.signed_pdf_url IS
  'Deprecated (F-18): no longer written or returned. Signed PDFs are served from signed_pdf_path through five-minute links issued after an authorisation check.';
