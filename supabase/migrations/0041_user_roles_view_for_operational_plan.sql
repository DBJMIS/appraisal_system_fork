-- Provide user_roles view expected by operational_plan RLS (app_users has id, role).
-- role is exposed as text, as in the live project: 0042's policies compare it with 'super_admin', which is
-- not a user_role enum label, so an enum-typed view makes 0042 fail on a new installation.
create or replace view user_roles as
  select id as user_id, role::text as role from app_users;
