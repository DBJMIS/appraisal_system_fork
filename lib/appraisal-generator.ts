import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEligibleEmployeesForAppraisal } from "@/lib/dynamics-org-service";

/**
 * Appraisal generation service.
 * Creates draft appraisal records for employees eligible in Dynamics when a cycle opens, and for joiners
 * afterwards (create-missing). Both paths use resolveAppraisalTargets, so the supervisor and division are
 * resolved the same way.
 * Eligibility: statecode=0, xrm1_employee_type=693100000, _xrm1_employee_user_id_value ne null (optional: not terminated).
 * Uses SUPABASE_SERVICE_ROLE_KEY to bypass RLS.
 */

function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required"
    );
  }
  return createClient(url, key);
}

export interface AppraisalTarget {
  employee_id: string;
  division_id: string | null;
  /** HRMIS supervisor at creation; null when HRMIS has none (reported as an exception). */
  manager_employee_id: string | null;
}

export interface GenerateResult {
  cycleName: string;
  appraisalsCreated: number;
  /** Created without a supervisor because HRMIS has none: HR must assign one (reassign-supervisor). */
  createdWithoutSupervisor: string[];
}

/**
 * Eligible employees (Dynamics) that also exist in `employees`, with the supervisor and division to store.
 * Throws when Dynamics or the database cannot be read, so callers never act on a partial list.
 */
export async function resolveAppraisalTargets(
  supabase: SupabaseClient,
  options: { onlyEmployeeIds?: string[] } = {}
): Promise<{ targets: AppraisalTarget[]; notEligible: string[] }> {
  const eligibleXrm = await getEligibleEmployeesForAppraisal({
    includeTerminationCheck: true,
  });

  const xrmIdToSystemUserId = new Map<string, string>();
  for (const e of eligibleXrm) {
    if (e._xrm1_employee_user_id_value) {
      xrmIdToSystemUserId.set(e.xrm1_employeeid, e._xrm1_employee_user_id_value);
    }
  }

  let eligibleList: AppraisalTarget[] = eligibleXrm
    .filter((e) => e._xrm1_employee_user_id_value)
    .map((e) => ({
      employee_id: e._xrm1_employee_user_id_value!,
      division_id: e._dbjhr_divisions_value ?? null,
      manager_employee_id: e._xrm1_manager_employee_id_value
        ? xrmIdToSystemUserId.get(e._xrm1_manager_employee_id_value) ?? null
        : null,
    }));

  const only = options.onlyEmployeeIds ? new Set(options.onlyEmployeeIds) : null;
  if (only) eligibleList = eligibleList.filter((e) => only.has(e.employee_id));

  const eligibleIds = eligibleList.map((e) => e.employee_id);
  const existingEmployeeIds = new Set<string>();
  if (eligibleIds.length > 0) {
    const { data: existingEmployees, error: empError } = await supabase
      .from("employees")
      .select("employee_id")
      .in("employee_id", eligibleIds);
    if (empError) {
      throw new Error(`Failed to load employees: ${empError.message}`);
    }
    for (const r of existingEmployees ?? []) existingEmployeeIds.add(r.employee_id);
  }
  const targets = eligibleList.filter((e) => existingEmployeeIds.has(e.employee_id));
  const targetIds = new Set(targets.map((t) => t.employee_id));
  const notEligible = only ? [...only].filter((id) => !targetIds.has(id)) : [];
  return { targets, notEligible };
}

/**
 * Generate appraisal records for employees eligible in Dynamics (filter at generation time).
 * Creates one ANNUAL appraisal per eligible employee per cycle. Skips if one already exists.
 * Only employees that exist in Supabase `employees` are included (FK and is_management trigger).
 * Manager and division come from Dynamics xrm1_employees; is_management set by DB trigger from employees.
 */
export async function generateAppraisalsForCycle(
  cycleId: string
): Promise<GenerateResult> {
  const supabase = getSupabaseAdmin();

  const { data: cycle, error: cycleError } = await supabase
    .from("appraisal_cycles")
    .select("id, name")
    .eq("id", cycleId)
    .single();

  if (cycleError || !cycle) {
    throw new Error(
      cycleError?.message ?? "Appraisal cycle not found"
    );
  }

  const { targets: employees } = await resolveAppraisalTargets(supabase);
  if (!employees.length) {
    return { cycleName: cycle.name, appraisalsCreated: 0, createdWithoutSupervisor: [] };
  }

  const { data: existingRows, error: existingErr } = await supabase
    .from("appraisals")
    .select("employee_id")
    .eq("cycle_id", cycleId)
    .eq("review_type", "annual");
  if (existingErr) {
    throw new Error(`Failed to load existing appraisals: ${existingErr.message}`);
  }

  const hasExisting = new Set((existingRows ?? []).map((r) => r.employee_id));
  const rows = employees
    .filter((e) => !hasExisting.has(e.employee_id))
    .map((e) => appraisalRow(cycleId, e));

  if (rows.length === 0) {
    return { cycleName: cycle.name, appraisalsCreated: 0, createdWithoutSupervisor: [] };
  }

  const { error: insertError } = await supabase
    .from("appraisals")
    .insert(rows);

  if (insertError) {
    throw new Error(`Failed to create appraisals: ${insertError.message}`);
  }

  return {
    cycleName: cycle.name,
    appraisalsCreated: rows.length,
    createdWithoutSupervisor: rows.filter((r) => !r.manager_employee_id).map((r) => r.employee_id),
  };
}

/** The appraisal row both creation paths insert. */
export function appraisalRow(cycleId: string, target: AppraisalTarget) {
  return {
    cycle_id: cycleId,
    employee_id: target.employee_id,
    manager_employee_id: target.manager_employee_id,
    division_id: target.division_id,
    review_type: "annual",
    status: "DRAFT",
    purpose: "end_of_year",
    is_active: true,
  };
}
