-- 0081: user administration changes and their audit_log rows are written in one transaction.
--
-- Until now /api/admin/users wrote app_users, then audit_log, and tried to undo the first write when the second
-- failed. That compensation is best-effort: a crash or a failed undo left an unaudited change. These functions
-- make the change and its audit row a single statement, so either both are committed or neither is.
--
-- The "at least one active admin must remain" rule is enforced here under a transaction-scoped advisory lock,
-- so two concurrent changes can no longer each remove a different last admin.
--
-- Called only by the server with the service-role key; not executable by anon or authenticated.
-- Non-destructive: adds four functions, changes no tables or rows. Requires 0080 (app_users.roles).
-- Rollback: drop function if exists public.admin_update_app_user(uuid, uuid, jsonb);
--           drop function if exists public.admin_create_app_user(uuid, jsonb);
--           drop function if exists public.app_user_legacy_role(text[]);
--           drop function if exists public.app_user_audit_row(public.app_users);
-- (the application then returns 503 for user administration until it is rolled back too).

CREATE OR REPLACE FUNCTION public.app_user_audit_row(u public.app_users)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', u.id, 'email', u.email, 'display_name', u.display_name, 'role', u.role, 'roles', to_jsonb(u.roles),
    'employee_id', u.employee_id, 'division_id', u.division_id, 'is_active', u.is_active
  );
$$;

CREATE OR REPLACE FUNCTION public.app_user_legacy_role(p_roles text[])
RETURNS public.user_role
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN 'admin' = ANY (p_roles) THEN 'admin'::public.user_role
    WHEN 'hr' = ANY (p_roles) THEN 'hr'::public.user_role
    ELSE 'individual'::public.user_role
  END;
$$;

CREATE OR REPLACE FUNCTION public.admin_create_app_user(p_actor_id uuid, p_user jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_roles text[] := coalesce(ARRAY(SELECT jsonb_array_elements_text(p_user -> 'roles')), '{}');
  v_row public.app_users;
BEGIN
  INSERT INTO public.app_users (aad_object_id, email, display_name, role, roles, employee_id, division_id, is_active)
  VALUES (
    gen_random_uuid()::text,
    lower(trim(p_user ->> 'email')),
    nullif(trim(p_user ->> 'display_name'), ''),
    public.app_user_legacy_role(v_roles),
    v_roles,
    nullif(trim(p_user ->> 'employee_id'), ''),
    nullif(trim(p_user ->> 'division_id'), ''),
    coalesce((p_user ->> 'is_active')::boolean, true)
  )
  RETURNING * INTO v_row;

  INSERT INTO public.audit_log (user_id, entity_type, entity_id, action, previous_data, new_data)
  VALUES (p_actor_id, 'app_user', v_row.id, 'create', NULL, public.app_user_audit_row(v_row));

  RETURN public.app_user_audit_row(v_row) || jsonb_build_object('created_at', v_row.created_at);
END;
$$;

-- p_changes may contain display_name, roles, employee_id, division_id, is_active; absent keys are left unchanged.
CREATE OR REPLACE FUNCTION public.admin_update_app_user(p_actor_id uuid, p_target_id uuid, p_changes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_before public.app_users;
  v_after public.app_users;
  v_roles text[];
  v_was_admin boolean;
  v_is_admin boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.app_users.admin_changes'));

  SELECT * INTO v_before FROM public.app_users WHERE id = p_target_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'APP_USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  v_roles := CASE
    WHEN p_changes ? 'roles' THEN coalesce(ARRAY(SELECT jsonb_array_elements_text(p_changes -> 'roles')), '{}')
    ELSE v_before.roles
  END;

  UPDATE public.app_users SET
    display_name = CASE WHEN p_changes ? 'display_name' THEN nullif(trim(p_changes ->> 'display_name'), '') ELSE display_name END,
    roles = v_roles,
    role = CASE WHEN p_changes ? 'roles' THEN public.app_user_legacy_role(v_roles) ELSE role END,
    employee_id = CASE WHEN p_changes ? 'employee_id' THEN nullif(trim(p_changes ->> 'employee_id'), '') ELSE employee_id END,
    division_id = CASE WHEN p_changes ? 'division_id' THEN nullif(trim(p_changes ->> 'division_id'), '') ELSE division_id END,
    is_active = CASE WHEN p_changes ? 'is_active' THEN (p_changes ->> 'is_active')::boolean ELSE is_active END,
    updated_at = now()
  WHERE id = p_target_id
  RETURNING * INTO v_after;

  v_was_admin := coalesce(v_before.is_active, true) AND (
    'admin' = ANY (v_before.roles) OR (cardinality(v_before.roles) = 0 AND v_before.role = 'admin'));
  v_is_admin := coalesce(v_after.is_active, true) AND (
    'admin' = ANY (v_after.roles) OR (cardinality(v_after.roles) = 0 AND v_after.role = 'admin'));

  IF v_was_admin AND NOT v_is_admin AND NOT EXISTS (
    SELECT 1 FROM public.app_users u
    WHERE u.id <> p_target_id
      AND coalesce(u.is_active, true)
      AND ('admin' = ANY (u.roles) OR (cardinality(u.roles) = 0 AND u.role = 'admin'))
  ) THEN
    RAISE EXCEPTION 'LAST_ACTIVE_ADMIN' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.audit_log (user_id, entity_type, entity_id, action, previous_data, new_data)
  VALUES (p_actor_id, 'app_user', p_target_id, 'update', public.app_user_audit_row(v_before), public.app_user_audit_row(v_after));

  RETURN public.app_user_audit_row(v_after);
END;
$$;

REVOKE ALL ON FUNCTION public.app_user_audit_row(public.app_users) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_user_legacy_role(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_app_user(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_update_app_user(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_user_audit_row(public.app_users) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_user_legacy_role(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_app_user(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_app_user(uuid, uuid, jsonb) TO service_role;
