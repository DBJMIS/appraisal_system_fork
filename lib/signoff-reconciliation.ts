import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Read-only detection of sign-off records that need an authorized person to act. It never changes an
 * appraisal or agreement and never calls Adobe Sign: every recommended action goes through the existing
 * audited routes (Cancel sign-off, Sync with Adobe Sign) or through HR in Adobe Sign itself.
 */

export type SignoffIssue =
  | "claim_without_agreement"
  | "closed_agreement_still_pending"
  | "completed_not_advanced"
  | "open_agreement_outside_signoff"
  | "multiple_open_agreements"
  | "unrecorded_provider_agreement";

export interface SignoffIntervention {
  issue: SignoffIssue;
  appraisalId: string;
  appraisalStatus: string | null;
  providerAgreementId: string | null;
  since: string | null;
  action: string;
}

const ACTIONS: Record<SignoffIssue, string> = {
  claim_without_agreement:
    "Use Cancel sign-off to return the appraisal to Manager Review. An agreement may have been created in Adobe Sign without being recorded here; this report cannot tell. Before resubmitting, ask HR to search Adobe Sign for an agreement whose external id is this appraisal id and cancel any that is found.",
  closed_agreement_still_pending:
    "The agreement was cancelled, declined or expired. Use Cancel sign-off to return the appraisal to Manager Review.",
  completed_not_advanced:
    "Every signature is recorded but the appraisal did not move on. Use Sync with Adobe Sign to complete the move to HR Review.",
  open_agreement_outside_signoff:
    "An agreement is still out for signature although the appraisal is no longer awaiting sign-off. HR should check it in Adobe Sign and cancel it there if it must not be signed, then use Sync with Adobe Sign.",
  multiple_open_agreements:
    "More than one agreement is out for signature. HR should keep the most recent, cancel the others in Adobe Sign, then use Sync with Adobe Sign on each.",
  unrecorded_provider_agreement:
    "Suspected: the audit trail shows Adobe Sign returned this agreement id but the appraisal system could not record or withdraw it. This report reads only the appraisal database and cannot confirm the agreement's current state. HR must look it up in Adobe Sign and cancel it if it is still open.",
};

const CLOSED = new Set(["CANCELLED", "DECLINED", "EXPIRED"]);
const UNRECORDED_LOOKBACK_DAYS = 180;

interface AgreementRow {
  appraisal_id: string;
  adobe_agreement_id: string;
  status: string;
  created_at: string | null;
}

export async function findSignoffInterventions(
  supabase: SupabaseClient,
  options: { now?: Date; staleAfterMinutes?: number } = {}
): Promise<SignoffIntervention[]> {
  const now = options.now ?? new Date();
  const staleBefore = new Date(now.getTime() - (options.staleAfterMinutes ?? 30) * 60_000).toISOString();
  const found: SignoffIntervention[] = [];
  const add = (issue: SignoffIssue, row: Omit<SignoffIntervention, "issue" | "action">) =>
    found.push({ issue, action: ACTIONS[issue], ...row });

  const { data: pending, error: pendingErr } = await supabase
    .from("appraisals")
    .select("id")
    .eq("status", "PENDING_SIGNOFF");
  if (pendingErr) throw new Error("Pending sign-offs could not be read");
  const pendingIds = (pending ?? []).map((a) => a.id as string);

  const claimedAt = new Map<string, string>();
  if (pendingIds.length) {
    const { data, error } = await supabase
      .from("appraisal_timeline")
      .select("appraisal_id, changed_at")
      .in("appraisal_id", pendingIds)
      .eq("to_status", "PENDING_SIGNOFF");
    if (error) throw new Error("Sign-off claim times could not be read");
    for (const row of data ?? []) {
      const at = row.changed_at as string;
      const id = row.appraisal_id as string;
      if (at && at > (claimedAt.get(id) ?? "")) claimedAt.set(id, at);
    }
  }

  const { data: openRows, error: openErr } = await supabase
    .from("appraisal_agreements")
    .select("appraisal_id, adobe_agreement_id, status, created_at")
    .eq("status", "OUT_FOR_SIGNATURE");
  if (openErr) throw new Error("Open agreements could not be read");

  let pendingAgreements: AgreementRow[] = [];
  if (pendingIds.length) {
    const { data, error } = await supabase
      .from("appraisal_agreements")
      .select("appraisal_id, adobe_agreement_id, status, created_at")
      .in("appraisal_id", pendingIds);
    if (error) throw new Error("Agreements for pending sign-offs could not be read");
    pendingAgreements = (data ?? []) as AgreementRow[];
  }

  const latestByAppraisal = new Map<string, AgreementRow>();
  for (const row of pendingAgreements) {
    const prev = latestByAppraisal.get(row.appraisal_id);
    if (!prev || (row.created_at ?? "") > (prev.created_at ?? "")) latestByAppraisal.set(row.appraisal_id, row);
  }

  for (const id of pendingIds) {
    const since = claimedAt.get(id) ?? null;
    const latest = latestByAppraisal.get(id);
    const claimedAfterLatest = !!latest && !!since && (latest.created_at ?? "") < since;
    if (!latest || (CLOSED.has(latest.status) && claimedAfterLatest)) {
      if (!since || since < staleBefore) {
        add("claim_without_agreement", { appraisalId: id, appraisalStatus: "PENDING_SIGNOFF", providerAgreementId: null, since });
      }
    } else if (latest.status === "SIGNED") {
      add("completed_not_advanced", {
        appraisalId: id,
        appraisalStatus: "PENDING_SIGNOFF",
        providerAgreementId: latest.adobe_agreement_id,
        since,
      });
    } else if (CLOSED.has(latest.status)) {
      add("closed_agreement_still_pending", {
        appraisalId: id,
        appraisalStatus: "PENDING_SIGNOFF",
        providerAgreementId: latest.adobe_agreement_id,
        since,
      });
    }
  }

  const openByAppraisal = new Map<string, AgreementRow[]>();
  for (const row of (openRows ?? []) as AgreementRow[]) {
    openByAppraisal.set(row.appraisal_id, [...(openByAppraisal.get(row.appraisal_id) ?? []), row]);
  }
  const outsideIds = [...openByAppraisal.keys()].filter((id) => !pendingIds.includes(id));
  const statusById = new Map<string, string>();
  if (outsideIds.length) {
    const { data, error } = await supabase.from("appraisals").select("id, status").in("id", outsideIds);
    if (error) throw new Error("Appraisal statuses could not be read");
    for (const a of data ?? []) statusById.set(a.id as string, a.status as string);
  }
  for (const [appraisalId, rows] of openByAppraisal) {
    const appraisalStatus = pendingIds.includes(appraisalId) ? "PENDING_SIGNOFF" : statusById.get(appraisalId) ?? null;
    if (rows.length > 1) {
      add("multiple_open_agreements", { appraisalId, appraisalStatus, providerAgreementId: null, since: null });
    }
    if (appraisalStatus !== "PENDING_SIGNOFF") {
      for (const row of rows) {
        add("open_agreement_outside_signoff", {
          appraisalId,
          appraisalStatus,
          providerAgreementId: row.adobe_agreement_id,
          since: row.created_at,
        });
      }
    }
  }

  const lookback = new Date(now.getTime() - UNRECORDED_LOOKBACK_DAYS * 86_400_000).toISOString();
  const { data: audits, error: auditErr } = await supabase
    .from("appraisal_audit")
    .select("appraisal_id, acted_at, detail")
    .eq("action_type", "esignature")
    .gte("acted_at", lookback);
  if (auditErr) throw new Error("E-signature audit entries could not be read");
  for (const entry of audits ?? []) {
    const detail = (entry.detail ?? {}) as { provider_agreement_id?: unknown; withdrawn?: unknown };
    if (detail.withdrawn === false && typeof detail.provider_agreement_id === "string") {
      add("unrecorded_provider_agreement", {
        appraisalId: entry.appraisal_id as string,
        appraisalStatus: null,
        providerAgreementId: detail.provider_agreement_id,
        since: (entry.acted_at as string | null) ?? null,
      });
    }
  }

  return found;
}
