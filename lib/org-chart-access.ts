import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AuthUser } from "@/lib/auth";
import {
  decideAppraisalAction,
  resolveAppraisalRelation,
  type AppraisalSubject,
} from "@/lib/appraisal-access";
import type { OrgChartPerson } from "@/lib/org-chart";

function getSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and key required");
  return createClient(url, key);
}

/** Same view rule the appraisal page uses. Does not change who may open an appraisal. */
export async function viewerMayOpenAppraisal(
  supabase: SupabaseClient,
  user: AuthUser,
  appraisal: AppraisalSubject
): Promise<boolean> {
  const relation = await resolveAppraisalRelation(supabase, user, appraisal);
  return decideAppraisalAction("view", relation, appraisal.status).allowed;
}

function collectAppraisalIds(people: OrgChartPerson[], into: Set<string>) {
  for (const person of people) {
    if (person.appraisal?.appraisalId) into.add(person.appraisal.appraisalId);
    if (person.reports.length) collectAppraisalIds(person.reports, into);
  }
}

function stripAppraisals(people: OrgChartPerson[], allowed: Set<string>): OrgChartPerson[] {
  return people.map((person) => {
    const openable = Boolean(person.appraisal && allowed.has(person.appraisal.appraisalId));
    return {
      ...person,
      appraisal: openable ? person.appraisal : null,
      appraisalWithheld: Boolean(person.appraisal && !openable),
      reports: stripAppraisals(person.reports, allowed),
    };
  });
}

/**
 * Removes status and appraisal id unless this viewer may open that appraisal.
 * The browser never receives a withheld id or status.
 */
export async function withholdUnopenableAppraisals(
  user: AuthUser,
  people: OrgChartPerson[],
  supabase?: SupabaseClient
): Promise<OrgChartPerson[]> {
  const ids = new Set<string>();
  collectAppraisalIds(people, ids);
  if (ids.size === 0) return people;
  if (!supabase && (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return stripAppraisals(people, new Set());
  }
  const client = supabase ?? getSupabase();

  const { data } = await client
    .from("appraisals")
    .select("id, employee_id, manager_employee_id, division_id, status")
    .in("id", [...ids]);

  const allowed = new Set<string>();
  for (const row of data ?? []) {
    const ok = await viewerMayOpenAppraisal(client, user, {
      id: row.id,
      employee_id: row.employee_id,
      manager_employee_id: row.manager_employee_id,
      division_id: row.division_id,
      status: row.status,
    });
    if (ok) allowed.add(row.id);
  }
  return stripAppraisals(people, allowed);
}

/** Drop every appraisal field. Used when a lookup is outside the caller's own profile. */
export function withoutAppraisalDetails(people: OrgChartPerson[]): OrgChartPerson[] {
  return people.map((person) => ({
    ...person,
    appraisal: null,
    appraisalWithheld: true,
    reports: withoutAppraisalDetails(person.reports),
  }));
}
