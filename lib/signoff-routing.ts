/**
 * Who signs an appraisal, in which order (docs/workflow-control-matrix.md section 12). Used by sign-off submission,
 * the sign-off status panel and resend, so all three agree.
 *
 * - The employee signs first, then the supervisor of record, then the appraisee's head of department (HRMIS) as
 *   final approver.
 * - When the supervisor is the head of department (or HRMIS names the appraisee as their own head of department),
 *   the supervisor is the final approver and signs once.
 * - Application roles (gm, admin) do not change the routing, and a delegate is never a signer.
 * - No head of department in HRMIS: refused, never guessed.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveDepartmentHeadSystemUserId } from "@/lib/hrmis-approval-auth";
import { sameEmployeeId } from "@/lib/appraisal-manager-access";

export type SignerRole = "EMPLOYEE" | "MANAGER" | "HOD";
export type SignatureColumn = "employee_signed_at" | "manager_signed_at" | "hr_signed_at";

export interface RoutedSigner {
  role: SignerRole;
  employeeId: string | null;
  name: string;
  email: string | null;
  /** appraisal_agreements column that records this signature. */
  column: SignatureColumn;
}

export type RoutingErrorCode =
  | "EMPLOYEE_EMAIL_MISSING"
  | "SUPERVISOR_MISSING"
  | "SUPERVISOR_EMAIL_MISSING"
  | "HOD_UNAVAILABLE"
  | "HOD_EMAIL_MISSING";

export type RoutingResult =
  | { ok: true; signers: RoutedSigner[]; supervisorIsFinal: boolean }
  | { ok: false; code: RoutingErrorCode; error: string };

async function employee(supabase: SupabaseClient, employeeId: string) {
  const { data } = await supabase.from("employees").select("full_name, email").eq("employee_id", employeeId).maybeSingle();
  return (data as { full_name: string | null; email: string | null } | null) ?? null;
}

export async function resolveSignoffRouting(
  supabase: SupabaseClient,
  appraisal: { employee_id: string; manager_employee_id: string | null },
  options: { employeeOnly?: boolean } = {}
): Promise<RoutingResult> {
  const emp = await employee(supabase, appraisal.employee_id);
  if (!emp?.email) return { ok: false, code: "EMPLOYEE_EMAIL_MISSING", error: "The employee's email address is not recorded. Contact HR." };
  const signers: RoutedSigner[] = [
    { role: "EMPLOYEE", employeeId: appraisal.employee_id, name: emp.full_name ?? "Employee", email: emp.email, column: "employee_signed_at" },
  ];
  // Development-only bypass (lib/appraisal-test-bypass.ts): the employee is the only signer
  if (options.employeeOnly) return { ok: true, signers, supervisorIsFinal: false };

  if (!appraisal.manager_employee_id) {
    return { ok: false, code: "SUPERVISOR_MISSING", error: "This appraisal has no supervisor. HR must assign one before sign-off." };
  }
  const mgr = await employee(supabase, appraisal.manager_employee_id);
  if (!mgr?.email) return { ok: false, code: "SUPERVISOR_EMAIL_MISSING", error: "The supervisor's email address is not recorded. Contact HR." };

  const hodId = await resolveDepartmentHeadSystemUserId(appraisal.employee_id);
  const supervisorIsFinal =
    !!hodId && (sameEmployeeId(hodId, appraisal.manager_employee_id) || sameEmployeeId(hodId, appraisal.employee_id));
  if (supervisorIsFinal) {
    signers.push({ role: "MANAGER", employeeId: appraisal.manager_employee_id, name: mgr.full_name ?? "Manager", email: mgr.email, column: "hr_signed_at" });
    return { ok: true, signers, supervisorIsFinal };
  }
  if (!hodId) {
    return {
      ok: false,
      code: "HOD_UNAVAILABLE",
      error: "The head of department could not be confirmed from HR, so the sign-off cannot be routed. Try again later or contact HR.",
    };
  }
  const hod = await employee(supabase, hodId);
  if (!hod?.email) return { ok: false, code: "HOD_EMAIL_MISSING", error: "The head of department's email address is not recorded. Contact HR." };
  signers.push(
    { role: "MANAGER", employeeId: appraisal.manager_employee_id, name: mgr.full_name ?? "Manager", email: mgr.email, column: "manager_signed_at" },
    { role: "HOD", employeeId: hodId, name: hod.full_name ?? "Head of Department", email: hod.email, column: "hr_signed_at" }
  );
  return { ok: true, signers, supervisorIsFinal };
}

/** Signer chain stored on the agreement at submission (appraisal_agreements.signer_chain, migration 0082). */
export function storedSignerChain(value: unknown): RoutedSigner[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const chain = value.filter(
    (s): s is RoutedSigner =>
      !!s && typeof s === "object" && typeof (s as RoutedSigner).role === "string" && typeof (s as RoutedSigner).column === "string"
  );
  return chain.length === value.length ? chain : null;
}

/** The first signer who has not signed yet, or null when all have. */
export function currentSigner(chain: RoutedSigner[], agreement: Partial<Record<SignatureColumn, string | null>>): RoutedSigner | null {
  return chain.find((s) => !agreement[s.column]) ?? null;
}
