-- Synthetic UAT seed. Safe only on an isolated non-production database.
-- All names and emails are labelled SYNTHETIC. No production employee is referenced.
-- Passwords are not stored here. Set them with the isolated UAT setup procedure.

insert into employees (employee_id, email, full_name, job_title, division_id, division_name, department_id, department_name, employee_type, is_active)
values
  ('SYN-HOD-01', 'syn.hod.01@uat.invalid', 'SYNTHETIC Head Finance', 'Head of Department', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'management', true),
  ('SYN-MGR-01', 'syn.mgr.01@uat.invalid', 'SYNTHETIC Supervisor Finance', 'Supervisor', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'management', true),
  ('SYN-MGR-OPS', 'syn.mgr.ops@uat.invalid', 'SYNTHETIC Supervisor Operations', 'Supervisor', 'SYN-OPS', 'SYNTHETIC Operations', 'SYN-OPS', 'SYNTHETIC Operations', 'management', true),
  ('SYN-EMP-01', 'syn.emp.01@uat.invalid', 'SYNTHETIC Employee One', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-02', 'syn.emp.02@uat.invalid', 'SYNTHETIC Manager Track', 'Manager', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'management', true),
  ('SYN-EMP-03', 'syn.emp.03@uat.invalid', 'SYNTHETIC Direct Report', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-OPS', 'syn.emp.ops@uat.invalid', 'SYNTHETIC Operations Employee', 'Officer', 'SYN-OPS', 'SYNTHETIC Operations', 'SYN-OPS', 'SYNTHETIC Operations', 'non_management', true),
  ('SYN-HR-01', 'syn.hr.01@uat.invalid', 'SYNTHETIC HR Officer', 'HR Officer', 'SYN-HR', 'SYNTHETIC HR', 'SYN-HR', 'SYNTHETIC HR', 'non_management', true),
  ('SYN-ADM-01', 'syn.adm.01@uat.invalid', 'SYNTHETIC Administrator', 'Administrator', 'SYN-ICT', 'SYNTHETIC ICT', 'SYN-ICT', 'SYNTHETIC ICT', 'non_management', true),
  ('SYN-EMP-NEW', 'syn.emp.new@uat.invalid', 'SYNTHETIC New Joiner', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-XFER', 'syn.emp.xfer@uat.invalid', 'SYNTHETIC Transferred Employee', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-INACT', 'syn.emp.inact@uat.invalid', 'SYNTHETIC Inactive Employee', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', false),
  ('SYN-EMP-NOTECH', 'syn.emp.notech@uat.invalid', 'SYNTHETIC Incomplete Competencies', 'Officer', 'SYN-OPS', 'SYNTHETIC Operations', 'SYN-OPS', 'SYNTHETIC Operations', 'non_management', true),
  ('SYN-EMP-NOSUP', 'syn.emp.nosup@uat.invalid', 'SYNTHETIC No Supervisor', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-04', 'syn.emp.04@uat.invalid', 'SYNTHETIC Pending Approval', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-05', 'syn.emp.05@uat.invalid', 'SYNTHETIC Awaiting Assessment', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-06', 'syn.emp.06@uat.invalid', 'SYNTHETIC Awaiting Signature', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-07', 'syn.emp.07@uat.invalid', 'SYNTHETIC Awaiting HR', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true),
  ('SYN-EMP-HIST', 'syn.emp.hist@uat.invalid', 'SYNTHETIC Historical Employee', 'Officer', 'SYN-FIN', 'SYNTHETIC Finance', 'SYN-FIN', 'SYNTHETIC Finance', 'non_management', true)
on conflict (employee_id) do nothing;

insert into reporting_lines (employee_id, manager_employee_id, is_primary)
select v.employee_id, v.manager_employee_id, true
from (values
  ('SYN-MGR-01', 'SYN-HOD-01'),
  ('SYN-EMP-01', 'SYN-MGR-01'),
  ('SYN-EMP-02', 'SYN-MGR-01'),
  ('SYN-EMP-03', 'SYN-EMP-02'),
  ('SYN-EMP-OPS', 'SYN-MGR-OPS'),
  ('SYN-EMP-NEW', 'SYN-MGR-01'),
  ('SYN-EMP-XFER', 'SYN-MGR-01'),
  ('SYN-EMP-INACT', 'SYN-MGR-01'),
  ('SYN-EMP-NOTECH', 'SYN-MGR-OPS'),
  ('SYN-EMP-04', 'SYN-MGR-01'),
  ('SYN-EMP-05', 'SYN-MGR-01'),
  ('SYN-EMP-06', 'SYN-MGR-01'),
  ('SYN-EMP-07', 'SYN-MGR-01'),
  ('SYN-EMP-HIST', 'SYN-MGR-01')
) as v(employee_id, manager_employee_id)
where not exists (
  select 1 from reporting_lines r
  where r.employee_id = v.employee_id and r.manager_employee_id = v.manager_employee_id
);

insert into app_users (aad_object_id, email, display_name, role, roles, employee_id, division_id, is_active)
values
  ('uat-syn-emp-01', 'uat.employee@uat.invalid', 'SYNTHETIC Employee', 'individual', '{}', 'SYN-EMP-01', 'SYN-FIN', true),
  ('uat-syn-emp-02', 'uat.employee.mgmt@uat.invalid', 'SYNTHETIC Management Employee', 'individual', '{}', 'SYN-EMP-02', 'SYN-FIN', true),
  ('uat-syn-emp-03', 'uat.employee.report@uat.invalid', 'SYNTHETIC Direct Report', 'individual', '{}', 'SYN-EMP-03', 'SYN-FIN', true),
  ('uat-syn-mgr-01', 'uat.supervisor@uat.invalid', 'SYNTHETIC Supervisor', 'manager', '{}', 'SYN-MGR-01', 'SYN-FIN', true),
  ('uat-syn-hod-01', 'uat.hod@uat.invalid', 'SYNTHETIC Head of Department', 'manager', '{}', 'SYN-HOD-01', 'SYN-FIN', true),
  ('uat-syn-ops-01', 'uat.otherdept@uat.invalid', 'SYNTHETIC Other Department', 'individual', '{}', 'SYN-EMP-OPS', 'SYN-OPS', true),
  ('uat-syn-hr-01', 'uat.hr@uat.invalid', 'SYNTHETIC HR', 'hr', '{hr}', 'SYN-HR-01', 'SYN-HR', true),
  ('uat-syn-adm-01', 'uat.admin@uat.invalid', 'SYNTHETIC Administrator', 'admin', '{admin}', 'SYN-ADM-01', 'SYN-ICT', true),
  ('uat-syn-new-01', 'uat.joiner@uat.invalid', 'SYNTHETIC Joiner', 'individual', '{}', 'SYN-EMP-NEW', 'SYN-FIN', true),
  ('uat-syn-xfer-01', 'uat.transfer@uat.invalid', 'SYNTHETIC Transfer', 'individual', '{}', 'SYN-EMP-XFER', 'SYN-FIN', true),
  ('uat-syn-inact-01', 'uat.inactive@uat.invalid', 'SYNTHETIC Inactive', 'individual', '{}', 'SYN-EMP-INACT', 'SYN-FIN', false),
  ('uat-syn-notech', 'uat.notech@uat.invalid', 'SYNTHETIC Incomplete', 'individual', '{}', 'SYN-EMP-NOTECH', 'SYN-OPS', true),
  ('uat-syn-nosup', 'uat.nosup@uat.invalid', 'SYNTHETIC No Supervisor', 'individual', '{}', 'SYN-EMP-NOSUP', 'SYN-FIN', true)
on conflict (email) do nothing;

-- Historical migration seeds insert named DBJ accounts. Disable them on isolated UAT.
update app_users
set is_active = false, updated_at = now()
where email not like 'uat.%@uat.invalid';

insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status, midyear_review_enabled, midyear_scoring_enabled, midyear_window_start, midyear_due_date)
select 'SYNTHETIC UAT-2041 Mid-Year', 'annual', 'UAT-2041', '2041-04-01', '2042-03-31', 'draft', true, true, '2041-10-01', '2041-10-31'
where not exists (select 1 from appraisal_cycles where name = 'SYNTHETIC UAT-2041 Mid-Year');

insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status, midyear_review_enabled, midyear_scoring_enabled)
select 'SYNTHETIC UAT-2041 Plain', 'annual', 'UAT-2041P', '2041-04-01', '2042-03-31', 'draft', false, false
where not exists (select 1 from appraisal_cycles where name = 'SYNTHETIC UAT-2041 Plain');

insert into appraisal_cycles (name, cycle_type, fiscal_year, start_date, end_date, status, midyear_review_enabled, midyear_scoring_enabled)
select 'SYNTHETIC UAT-2040 Historical', 'annual', 'UAT-2040', '2040-04-01', '2041-03-31', 'draft', true, true
where not exists (select 1 from appraisal_cycles where name = 'SYNTHETIC UAT-2040 Historical');

update appraisal_cycles set status = 'open' where name like 'SYNTHETIC UAT-%' and status = 'draft';

insert into cycle_review_types (cycle_id, review_type)
select id, 'annual' from appraisal_cycles where name like 'SYNTHETIC UAT-%'
on conflict (cycle_id, review_type) do nothing;

insert into appraisals (cycle_id, employee_id, manager_employee_id, division_id, review_type, status, management_track, management_track_frozen_at)
select c.id, v.employee_id, v.manager_employee_id, v.division_id, 'annual', v.status, v.management_track, v.frozen_at
from appraisal_cycles c
join (values
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-01', 'SYN-MGR-01', 'SYN-FIN', 'DRAFT', null::boolean, null::timestamptz),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-04', 'SYN-MGR-01', 'SYN-FIN', 'PENDING_APPROVAL', null, null),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-05', 'SYN-MGR-01', 'SYN-FIN', 'MANAGER_REVIEW', false, now()),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-06', 'SYN-MGR-01', 'SYN-FIN', 'PENDING_SIGNOFF', false, now()),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-07', 'SYN-MGR-01', 'SYN-FIN', 'HR_REVIEW', false, now()),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-02', 'SYN-MGR-01', 'SYN-FIN', 'IN_PROGRESS', true, now()),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-03', 'SYN-EMP-02', 'SYN-FIN', 'IN_PROGRESS', false, now()),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-INACT', 'SYN-MGR-01', 'SYN-FIN', 'DRAFT', null, null),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-NOSUP', null, 'SYN-FIN', 'DRAFT', null, null),
  ('SYNTHETIC UAT-2041 Mid-Year', 'SYN-EMP-XFER', 'SYN-MGR-01', 'SYN-FIN', 'IN_PROGRESS', false, now()),
  ('SYNTHETIC UAT-2041 Plain', 'SYN-EMP-OPS', 'SYN-MGR-OPS', 'SYN-OPS', 'IN_PROGRESS', false, now()),
  ('SYNTHETIC UAT-2041 Plain', 'SYN-EMP-NOTECH', 'SYN-MGR-OPS', 'SYN-OPS', 'IN_PROGRESS', false, now()),
  ('SYNTHETIC UAT-2040 Historical', 'SYN-EMP-HIST', 'SYN-MGR-01', 'SYN-FIN', 'COMPLETE', false, now())
) as v(cycle_name, employee_id, manager_employee_id, division_id, status, management_track, frozen_at)
  on c.name = v.cycle_name
where not exists (
  select 1 from appraisals a where a.cycle_id = c.id and a.employee_id = v.employee_id
);

insert into workplans (appraisal_id, status)
select a.id, case
  when a.status = 'DRAFT' then 'draft'
  when a.status = 'PENDING_APPROVAL' then 'submitted'
  else 'approved'
end
from appraisals a
join employees e on e.employee_id = a.employee_id
where e.employee_id like 'SYN-%'
  and not exists (select 1 from workplans w where w.appraisal_id = a.id);

insert into appraisal_technical_competencies (appraisal_id, name, required_level, display_order, weight)
select a.id, 'SYNTHETIC technical competency', 'Required', 1, 100
from appraisals a
join employees e on e.employee_id = a.employee_id
where e.employee_id like 'SYN-%'
  and e.employee_id <> 'SYN-EMP-NOTECH'
  and a.status <> 'DRAFT'
  and not exists (
    select 1 from appraisal_technical_competencies t where t.appraisal_id = a.id
  );

insert into appraisal_score_snapshots (
  appraisal_id, score_type, revision, is_management_track, total_points, overall_grade, components, inputs, engine_version
)
select a.id, 'FINAL', 1, false, 65.4, 'E',
  '[
    {"key":"cc","name":"Core Competencies","sub":"Value-based and soft skill ratings","weight":10,"actual":80,"points":8.0,"grade":"C","gradeThresholds":{"A":10,"B":8,"C":6,"D":4,"E":2},"complete":true,"required":1,"assessed":1},
    {"key":"prod","name":"Productivity Rating","sub":"Output","weight":10,"actual":70,"points":7.0,"grade":"D","gradeThresholds":{"A":10,"B":8,"C":6,"D":4,"E":2},"complete":true,"required":1,"assessed":1},
    {"key":"technical","name":"Technical Competency","sub":"Functional","weight":10,"actual":70,"points":7.0,"grade":"D","gradeThresholds":{"A":10,"B":8,"C":6,"D":4,"E":2},"complete":true,"required":1,"assessed":1},
    {"key":"workplan","name":"Workplan","sub":"Objectives","weight":70,"actual":62,"points":43.4,"grade":"E","gradeThresholds":{"A":70,"B":63,"C":56,"D":49,"E":14},"complete":true,"required":1,"assessed":1}
  ]'::jsonb,
  '{}'::jsonb, 'uat-seed'
from appraisals a
join appraisal_cycles c on c.id = a.cycle_id
where (
    (c.name = 'SYNTHETIC UAT-2040 Historical' and a.employee_id = 'SYN-EMP-HIST')
    or a.employee_id in ('SYN-EMP-06', 'SYN-EMP-07')
  )
  and not exists (
    select 1 from appraisal_score_snapshots s where s.appraisal_id = a.id and s.score_type = 'FINAL'
  );
