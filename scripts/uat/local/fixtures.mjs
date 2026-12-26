/** Synthetic HRMIS directory for isolated UAT. Not production data. */

export const DIVISION_FIN = "SYN-FIN";
export const DIVISION_OPS = "SYN-OPS";
export const DEPT_FIN = "SYN-FIN";
export const DEPT_OPS = "SYN-OPS";
export const DEPT_HR = "SYN-HR";
export const DEPT_ICT = "SYN-ICT";

export const PEOPLE = [
  { id: "SYN-HOD-01", name: "SYNTHETIC Head Finance", title: "Head of Department", manager: null, dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.hod.01@uat.invalid" },
  { id: "SYN-MGR-01", name: "SYNTHETIC Supervisor Finance", title: "Supervisor", manager: "SYN-HOD-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.mgr.01@uat.invalid" },
  { id: "SYN-MGR-OPS", name: "SYNTHETIC Supervisor Operations", title: "Supervisor", manager: null, dept: DEPT_OPS, division: DIVISION_OPS, email: "syn.mgr.ops@uat.invalid" },
  { id: "SYN-EMP-01", name: "SYNTHETIC Employee One", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.01@uat.invalid" },
  { id: "SYN-EMP-02", name: "SYNTHETIC Manager Track", title: "Manager", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.02@uat.invalid" },
  { id: "SYN-EMP-03", name: "SYNTHETIC Direct Report", title: "Officer", manager: "SYN-EMP-02", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.03@uat.invalid" },
  { id: "SYN-EMP-OPS", name: "SYNTHETIC Operations Employee", title: "Officer", manager: "SYN-MGR-OPS", dept: DEPT_OPS, division: DIVISION_OPS, email: "syn.emp.ops@uat.invalid" },
  { id: "SYN-HR-01", name: "SYNTHETIC HR Officer", title: "HR Officer", manager: null, dept: DEPT_HR, division: DEPT_HR, email: "syn.hr.01@uat.invalid" },
  { id: "SYN-ADM-01", name: "SYNTHETIC Administrator", title: "Administrator", manager: null, dept: DEPT_ICT, division: DEPT_ICT, email: "syn.adm.01@uat.invalid" },
  { id: "SYN-EMP-NEW", name: "SYNTHETIC New Joiner", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.new@uat.invalid" },
  { id: "SYN-EMP-XFER", name: "SYNTHETIC Transferred Employee", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.xfer@uat.invalid" },
  { id: "SYN-EMP-INACT", name: "SYNTHETIC Inactive Employee", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.inact@uat.invalid" },
  { id: "SYN-EMP-NOTECH", name: "SYNTHETIC Incomplete Competencies", title: "Officer", manager: "SYN-MGR-OPS", dept: DEPT_OPS, division: DIVISION_OPS, email: "syn.emp.notech@uat.invalid" },
  { id: "SYN-EMP-NOSUP", name: "SYNTHETIC No Supervisor", title: "Officer", manager: null, dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.nosup@uat.invalid" },
  { id: "SYN-EMP-04", name: "SYNTHETIC Pending Approval", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.04@uat.invalid" },
  { id: "SYN-EMP-05", name: "SYNTHETIC Awaiting Assessment", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.05@uat.invalid" },
  { id: "SYN-EMP-06", name: "SYNTHETIC Awaiting Signature", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.06@uat.invalid" },
  { id: "SYN-EMP-07", name: "SYNTHETIC Awaiting HR", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.07@uat.invalid" },
  { id: "SYN-EMP-HIST", name: "SYNTHETIC Historical Employee", title: "Officer", manager: "SYN-MGR-01", dept: DEPT_FIN, division: DIVISION_FIN, email: "syn.emp.hist@uat.invalid" },
];

const HEADS = {
  [DEPT_FIN]: "SYN-HOD-01",
  [DEPT_OPS]: "SYN-MGR-OPS",
  [DEPT_HR]: "SYN-HR-01",
  [DEPT_ICT]: "SYN-ADM-01",
};

export function xrmEmployees() {
  return PEOPLE.map((person) => ({
    xrm1_employeeid: person.id,
    xrm1_employee_number: person.id,
    xrm1_fullname: person.name,
    emailaddress: person.email,
    internalemailaddress: person.email,
    xrm1_job_title: person.title,
    _dbjhr_divisions_value: person.division,
    _xrm1_employee_department_id_value: person.dept,
    _xrm1_manager_employee_id_value: person.manager,
    _xrm1_employee_department_head_id_value: HEADS[person.dept] ?? null,
    _xrm1_employee_user_id_value: person.id,
    statecode: 0,
    xrm1_employee_type: 693100000,
  }));
}

export function systemUsers() {
  return PEOPLE.map((person) => ({
    systemuserid: person.id,
    fullname: person.name,
    internalemailaddress: person.email,
    domainname: person.email,
    isdisabled: person.id === "SYN-EMP-INACT",
  }));
}

export const DEPARTMENTS = [
  { xrm1_departmentid: DEPT_FIN, xrm1_name: "SYNTHETIC Finance", _xrm1_department_manager_employee_id_value: HEADS[DEPT_FIN] },
  { xrm1_departmentid: DEPT_OPS, xrm1_name: "SYNTHETIC Operations", _xrm1_department_manager_employee_id_value: HEADS[DEPT_OPS] },
  { xrm1_departmentid: DEPT_HR, xrm1_name: "SYNTHETIC HR", _xrm1_department_manager_employee_id_value: HEADS[DEPT_HR] },
  { xrm1_departmentid: DEPT_ICT, xrm1_name: "SYNTHETIC ICT", _xrm1_department_manager_employee_id_value: HEADS[DEPT_ICT] },
];
