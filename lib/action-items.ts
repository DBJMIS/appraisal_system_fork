/**
 * What each person has to do next, from the stored workflow state: the appraisal status, the recorded workplan
 * approvals and the check-in status. Who must act follows the same relationships as access control (the appraisal's
 * employee and its recorded supervisor), so every item links to a task the user can actually perform. Read-only.
 * Server-only: callers pass a service-role client.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { isFormalReviewMode } from "@/lib/midyear-config";

export type ActionAudience = "employee" | "supervisor" | "hr";

export interface ActionItem {
  key: string;
  audience: ActionAudience;
  appraisalId: string;
  title: string;
  detail: string;
  href: string;
}

export interface ActionItems {
  employee: ActionItem[];
  supervisor: ActionItem[];
  hr: ActionItem[];
  /** Parts that could not be read; the panel says so instead of showing a count it cannot vouch for. */
  unavailable: ActionAudience[];
}

type AppraisalRef = { id: string; employee_id: string; manager_employee_id: string | null; status: string };
type CheckInRef = { id: string; appraisal_id: string; status: string; review_mode: string | null; check_in_type: string | null };

const CLOSED = ["COMPLETE", "CANCELLED"];
const link = (appraisalId: string, tab?: string) => `/appraisals/${appraisalId}${tab ? `?tab=${tab}` : ""}`;

async function names(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabase.from("employees").select("employee_id, full_name").in("employee_id", ids);
  return new Map(((data ?? []) as { employee_id: string; full_name: string | null }[]).map((e) => [e.employee_id, e.full_name ?? "Employee"]));
}

async function approvalsFor(supabase: SupabaseClient, appraisalIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (appraisalIds.length === 0) return out;
  const { data, error } = await supabase.from("appraisal_approvals").select("appraisal_id, role").in("appraisal_id", appraisalIds);
  if (error) throw new Error(`approvals: ${error.message}`);
  for (const a of (data ?? []) as { appraisal_id: string; role: string }[]) {
    if (!out.has(a.appraisal_id)) out.set(a.appraisal_id, new Set());
    out.get(a.appraisal_id)!.add(String(a.role).toUpperCase());
  }
  return out;
}

async function activeCheckIns(supabase: SupabaseClient, appraisalIds: string[]): Promise<CheckInRef[]> {
  if (appraisalIds.length === 0) return [];
  const { data, error } = await supabase
    .from("check_ins")
    .select("id, appraisal_id, status, review_mode, check_in_type")
    .in("appraisal_id", appraisalIds)
    .in("status", ["OPEN", "EMPLOYEE_SUBMITTED", "MANAGER_REVIEWED"]);
  if (error) throw new Error(`check-ins: ${error.message}`);
  return (data ?? []) as CheckInRef[];
}

const reviewName = (c: CheckInRef) => (isFormalReviewMode(c.review_mode) ? "Mid-Year Review" : "check-in");

/** The employee's own next steps. */
export function employeeActions(appraisals: AppraisalRef[], approvals: Map<string, Set<string>>, checkIns: CheckInRef[], returned: Set<string>): ActionItem[] {
  const items: ActionItem[] = [];
  for (const a of appraisals) {
    const status = a.status.toUpperCase();
    const item = (key: string, title: string, detail: string, tab?: string) =>
      items.push({ key: `${key}:${a.id}`, audience: "employee", appraisalId: a.id, title, detail, href: link(a.id, tab) });
    if (status === "DRAFT") {
      if (returned.has(a.id)) item("plan-returned", "Your workplan was returned", "Read the reason, update the plan and submit it again.", "workplan");
      else item("plan-draft", "Complete and submit your workplan", "Agree objectives, weights and competencies, then submit for approval.", "workplan");
    } else if (status === "PENDING_APPROVAL" && !approvals.get(a.id)?.has("EMPLOYEE")) {
      item("plan-approve", "Approve your workplan", "Both you and your supervisor approve the same version before the year starts.", "workplan");
    } else if (status === "SELF_ASSESSMENT") {
      item("self-assessment", "Complete your self-assessment", "Enter your results and ratings, then submit them to your supervisor.", "workplan");
    }
    for (const c of checkIns.filter((x) => x.appraisal_id === a.id && x.status === "OPEN")) {
      items.push({
        key: `checkin:${c.id}`,
        audience: "employee",
        appraisalId: a.id,
        title: `Complete your ${reviewName(c)}`,
        detail: "Your supervisor is waiting for your input.",
        href: link(a.id, "checkins"),
      });
    }
  }
  return items;
}

/** Steps waiting for the recorded supervisor of each appraisal. */
export function supervisorActions(
  appraisals: AppraisalRef[],
  approvals: Map<string, Set<string>>,
  checkIns: CheckInRef[],
  nameOf: (employeeId: string) => string,
  returnedByHr: Set<string> = new Set()
): ActionItem[] {
  const items: ActionItem[] = [];
  for (const a of appraisals) {
    const status = a.status.toUpperCase();
    const who = nameOf(a.employee_id);
    if (status === "PENDING_APPROVAL" && !approvals.get(a.id)?.has("MANAGER")) {
      items.push({ key: `plan-approve:${a.id}`, audience: "supervisor", appraisalId: a.id, title: `Approve ${who}'s workplan`, detail: "Approve it or return it with the changes needed.", href: link(a.id, "workplan") });
    } else if (status === "MANAGER_REVIEW" && returnedByHr.has(a.id)) {
      items.push({ key: `hr-returned:${a.id}`, audience: "supervisor", appraisalId: a.id, title: `Correct ${who}'s appraisal — returned by HR`, detail: "Read HR's reason on the appraisal, make the correction, then send it for e-signature again.", href: link(a.id, "workplan") });
    } else if (status === "MANAGER_REVIEW") {
      items.push({ key: `assess:${a.id}`, audience: "supervisor", appraisalId: a.id, title: `Assess ${who}'s results`, detail: "Verify each result, rate the competencies and prepare the sign-off.", href: link(a.id, "workplan") });
    }
    for (const c of checkIns.filter((x) => x.appraisal_id === a.id && x.status !== "OPEN")) {
      const completing = c.status === "MANAGER_REVIEWED";
      items.push({
        key: `checkin:${c.id}`,
        audience: "supervisor",
        appraisalId: a.id,
        title: completing ? `Complete ${who}'s ${reviewName(c)}` : `Review ${who}'s ${reviewName(c)}`,
        detail: completing ? "Your review is saved; complete it to record the result." : `${who} has submitted; add your response.`,
        href: link(a.id, "checkins"),
      });
    }
  }
  return items;
}

/** Appraisals with an OPEN HR correction; `returnedOnly` keeps those HR sent back to the supervisor. */
async function openCorrections(supabase: SupabaseClient, ids: string[], returnedOnly = false): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  let query = supabase.from("appraisal_corrections").select("appraisal_id").in("appraisal_id", ids).eq("status", "OPEN");
  if (returnedOnly) query = query.not("returned_to_status", "is", null);
  const { data, error } = await query;
  // Before migration 0084 there are no corrections to show.
  if (error && error.code !== "42P01" && error.code !== "PGRST205") throw new Error(error.message);
  return new Set(((data ?? []) as { appraisal_id: string }[]).map((c) => c.appraisal_id));
}

/** Appraisals DRAFT-returned from PENDING_APPROVAL (the latest move into DRAFT). */
async function returnedPlans(supabase: SupabaseClient, draftIds: string[]): Promise<Set<string>> {
  if (draftIds.length === 0) return new Set();
  const { data } = await supabase
    .from("appraisal_timeline")
    .select("appraisal_id, from_status, changed_at")
    .in("appraisal_id", draftIds)
    .eq("to_status", "DRAFT")
    .order("changed_at", { ascending: false });
  const latest = new Map<string, string>();
  for (const r of (data ?? []) as { appraisal_id: string; from_status: string | null }[]) {
    if (!latest.has(r.appraisal_id)) latest.set(r.appraisal_id, String(r.from_status ?? "").toUpperCase());
  }
  return new Set([...latest].filter(([, from]) => from === "PENDING_APPROVAL").map(([id]) => id));
}

export async function loadActionItems(
  supabase: SupabaseClient,
  user: { employee_id?: string | null },
  opts: { isHR: boolean }
): Promise<ActionItems> {
  const result: ActionItems = { employee: [], supervisor: [], hr: [], unavailable: [] };
  const me = user.employee_id ?? null;

  if (me) {
    try {
      const [{ data: own, error: ownErr }, { data: team, error: teamErr }] = await Promise.all([
        supabase.from("appraisals").select("id, employee_id, manager_employee_id, status").eq("employee_id", me).eq("is_active", true),
        supabase
          .from("appraisals")
          .select("id, employee_id, manager_employee_id, status")
          .eq("manager_employee_id", me)
          .eq("is_active", true)
          .in("status", ["PENDING_APPROVAL", "IN_PROGRESS", "MANAGER_REVIEW"]),
      ]);
      if (ownErr || teamErr) throw new Error((ownErr ?? teamErr)!.message);
      const mine = ((own ?? []) as AppraisalRef[]).filter((a) => !CLOSED.includes(String(a.status).toUpperCase()));
      const reports = ((team ?? []) as AppraisalRef[]).filter((a) => a.employee_id !== me);
      const all = [...mine, ...reports];
      const [approvals, checkIns, returned, nameMap, returnedByHr] = await Promise.all([
        approvalsFor(supabase, all.filter((a) => a.status.toUpperCase() === "PENDING_APPROVAL").map((a) => a.id)),
        activeCheckIns(supabase, all.filter((a) => a.status.toUpperCase() === "IN_PROGRESS").map((a) => a.id)),
        returnedPlans(supabase, mine.filter((a) => a.status.toUpperCase() === "DRAFT").map((a) => a.id)),
        names(supabase, [...new Set(reports.map((a) => a.employee_id))]),
        openCorrections(supabase, reports.filter((a) => a.status.toUpperCase() === "MANAGER_REVIEW").map((a) => a.id), true),
      ]);
      result.employee = employeeActions(mine, approvals, checkIns, returned);
      result.supervisor = supervisorActions(reports, approvals, checkIns, (id) => nameMap.get(id) ?? "Employee", returnedByHr);
    } catch (err) {
      console.error("[action-items]", err instanceof Error ? err.message : err);
      result.unavailable.push("employee", "supervisor");
    }
  }

  if (opts.isHR) {
    try {
      const { data, error } = await supabase
        .from("appraisals")
        .select("id, employee_id, manager_employee_id, status")
        .eq("is_active", true)
        .eq("status", "HR_REVIEW");
      if (error) throw new Error(error.message);
      const inReview = (data ?? []) as AppraisalRef[];
      const [withCorrection, nameMap] = await Promise.all([
        openCorrections(supabase, inReview.map((a) => a.id)),
        names(supabase, [...new Set(inReview.map((a) => a.employee_id))]),
      ]);
      result.hr = inReview.map((a) => {
        const who = nameMap.get(a.employee_id) ?? "Employee";
        return withCorrection.has(a.id)
          ? { key: `correction:${a.id}`, audience: "hr" as const, appraisalId: a.id, title: `Resolve the correction on ${who}'s appraisal`, detail: "A correction is open; resolve it before the appraisal can be completed.", href: link(a.id) }
          : { key: `finalise:${a.id}`, audience: "hr" as const, appraisalId: a.id, title: `Finalise ${who}'s appraisal`, detail: "Signed by everyone; check it and mark it complete, or record a correction.", href: link(a.id) };
      });
    } catch (err) {
      console.error("[action-items] hr", err instanceof Error ? err.message : err);
      result.unavailable.push("hr");
    }
  }
  return result;
}
