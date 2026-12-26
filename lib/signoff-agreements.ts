/**
 * Appraisal sign-off agreement lifecycle: the only code that changes appraisal_agreements state or moves an
 * appraisal out of PENDING_SIGNOFF in response to the e-signature provider.
 *
 * Rules:
 * - State is always taken from the provider API, never from a webhook payload.
 * - Only the appraisal's current (most recent) agreement can move the appraisal.
 * - Every write is conditional on the state that was read, so duplicate, replayed or out-of-order
 *   notifications cannot apply a transition twice.
 * - Appraisal transitions go through transitionStatus, which records timeline and audit rows.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cancelAgreement,
  downloadSignedPDF,
  getAgreementState,
  type AgreementLifecycle,
  type ProviderAgreementState,
} from "@/lib/adobe-sign";
import { transitionStatus } from "@/lib/appraisal-workflow";
import { sendNotification, type SignoffNotificationType, type SupabaseLike } from "@/lib/notifications";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";
import { appraisalCycleLabel } from "@/lib/appraisal-cycle-label";
import { sameEmployeeId } from "@/lib/appraisal-manager-access";
import { allowAppraisalTestBypass } from "@/lib/appraisal-test-bypass";
import { storedSignerChain, type RoutedSigner } from "@/lib/signoff-routing";

export const ESIGN_SYSTEM_ACTOR = "system:e-signature";
export const SIGNED_PDF_BUCKET = "appraisal-pdfs";

const AGREEMENT_COLUMNS =
  "id, appraisal_id, adobe_agreement_id, status, employee_signed_at, manager_signed_at, hr_signed_at, signed_pdf_path, signer_chain, score_snapshot_id, created_at";

/**
 * Agreement columns that may be sent to a browser. Storage paths and the deprecated signed_pdf_url (F-18) are
 * excluded; documents are served only through the download route after an authorisation check.
 */
export const AGREEMENT_VIEW_COLUMNS =
  "id, appraisal_id, status, employee_signed_at, manager_signed_at, hr_signed_at, declined_by_email, decline_reason, declined_at, signer_chain, score_snapshot_id, created_at, updated_at";

export type AgreementStatus = "OUT_FOR_SIGNATURE" | "SIGNED" | "DECLINED" | "CANCELLED" | "EXPIRED";

export interface AgreementRow {
  id: string;
  appraisal_id: string;
  adobe_agreement_id: string;
  status: AgreementStatus;
  employee_signed_at: string | null;
  manager_signed_at: string | null;
  hr_signed_at: string | null;
  signed_pdf_path: string | null;
  /** Signers fixed at submission (migration 0082); null on agreements sent before it. */
  signer_chain?: unknown;
  /** The FINAL score revision the document was generated from (migration 0083); null on older agreements. */
  score_snapshot_id?: string | null;
  created_at: string | null;
}

interface AppraisalRow {
  id: string;
  status: string;
  employee_id: string;
  manager_employee_id: string | null;
  cycle_id?: string | null;
}

export type SyncOutcome =
  | "unknown_agreement"
  | "obsolete_agreement"
  | "no_change"
  | "signatures_recorded"
  | "completed"
  | "returned_to_manager"
  | "incomplete_signatures"
  | "conflict";

export interface SyncResult {
  outcome: SyncOutcome;
  agreementId?: string;
  appraisalId?: string;
  providerStatus?: string;
}

export interface SyncContext {
  source: "webhook" | "reconcile";
  /** Provider notification id, for the audit trail. */
  notificationId?: string | null;
  event?: string | null;
  /** Signed-in user for reconcile; webhooks act as ESIGN_SYSTEM_ACTOR. */
  actorId?: string | null;
}

/** Database or storage failure after which the caller should report an error so the work is retried. */
export class SignoffPersistenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignoffPersistenceError";
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

export async function recordAgreementAudit(
  supabase: SupabaseClient,
  params: { appraisalId: string; actor: string; summary: string; detail: Record<string, unknown> }
): Promise<void> {
  const { error } = await supabase.from("appraisal_audit").insert({
    appraisal_id: params.appraisalId,
    action_type: "esignature",
    actor_id: UUID_PATTERN.test(params.actor) ? params.actor : null,
    summary: params.summary,
    detail: { actor: params.actor, ...params.detail },
  });
  if (error) {
    console.error("[signoff-agreements] audit insert failed", { appraisalId: params.appraisalId, code: error.code });
  }
}

/** The appraisal's most recent agreement; older agreements are superseded and can never move the appraisal. */
export async function getCurrentAgreement(supabase: SupabaseClient, appraisalId: string): Promise<AgreementRow | null> {
  const { data, error } = await supabase
    .from("appraisal_agreements")
    .select(AGREEMENT_COLUMNS)
    .eq("appraisal_id", appraisalId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new SignoffPersistenceError("Could not load the current agreement");
  return (data as AgreementRow | null) ?? null;
}

async function notifyEmployeeId(
  supabase: SupabaseClient,
  recipientEmployeeId: string | null | undefined,
  type: SignoffNotificationType,
  message: string,
  appraisalId: string,
  ref: string,
  emailRole: "manager" | "signer" | null = null
): Promise<void> {
  if (!recipientEmployeeId) return;
  try {
    await sendNotification({ recipientEmployeeId, type, message, appraisalId, ref, emailRole }, supabase as unknown as SupabaseLike);
  } catch (err) {
    console.error("[signoff-agreements] notification failed", { appraisalId, type, err });
  }
}

async function employeeIdForEmail(supabase: SupabaseClient, email: string): Promise<string | null> {
  if (!email) return null;
  const { data } = await supabase.from("employees").select("employee_id").ilike("email", email).limit(1).maybeSingle();
  return (data?.employee_id as string | undefined) ?? null;
}

/**
 * Signature columns follow signing order: the first participant is the employee, the last is the final approver
 * (hr_signed_at, the Manager or Head of Department), and a middle participant is the manager.
 */
function signatureColumnFor(index: number, count: number): "employee_signed_at" | "manager_signed_at" | "hr_signed_at" | null {
  if (index === 0) return "employee_signed_at";
  if (index === count - 1) return "hr_signed_at";
  if (index === 1 && count === 3) return "manager_signed_at";
  return null;
}

/**
 * All participants must have completed, and they must be the signers fixed at submission, in order (by email).
 * Agreements sent before the chain was stored fall back to checking that the first signer is the employee.
 */
export function assessCompletion(
  state: ProviderAgreementState,
  employeeEmail: string | null,
  chain: RoutedSigner[] | null = null
): { ok: true } | { ok: false; reason: string } {
  if (state.lifecycle !== "SIGNED") return { ok: false, reason: `Provider status is ${state.rawStatus || "unknown"}` };
  if (state.participants.length === 0) return { ok: false, reason: "Provider returned no participants" };
  const pending = state.participants.filter((p) => !p.completed).length;
  if (pending > 0) return { ok: false, reason: `${pending} participant(s) have not completed` };
  if (employeeEmail && normEmail(state.participants[0].email) !== normEmail(employeeEmail)) {
    return { ok: false, reason: "The first signer is not the appraisal's employee" };
  }
  if (chain) {
    if (state.participants.length !== chain.length) {
      return { ok: false, reason: `Adobe Sign lists ${state.participants.length} signer(s); ${chain.length} were sent` };
    }
    for (const [index, signer] of chain.entries()) {
      if (!signer.email || normEmail(state.participants[index].email) !== normEmail(signer.email)) {
        return { ok: false, reason: `Signer ${index + 1} is not the ${signer.role.toLowerCase()} the agreement was sent to` };
      }
    }
  }
  return { ok: true };
}

/**
 * Whether a SIGNED agreement carries the signatures required to close the appraisal: every signer in the stored
 * chain has signed, the first is the appraisee, and the supervisor signed. Legacy agreements without a chain need
 * the employee's and the final approver's signatures. The supervisor of record can be reassigned after signing,
 * so the supervisor signature is checked against the chain, not the current supervisor.
 */
export function signedChainBlocker(
  agreement: Pick<AgreementRow, "employee_signed_at" | "manager_signed_at" | "hr_signed_at" | "signer_chain">,
  appraisal: { employee_id: string }
): string | null {
  const chain = storedSignerChain(agreement.signer_chain);
  if (!chain) {
    return agreement.employee_signed_at && agreement.hr_signed_at
      ? null
      : "The signed agreement does not record the employee's and the final approver's signatures.";
  }
  const unsigned = chain.filter((s) => !agreement[s.column]);
  if (unsigned.length > 0) {
    return `The signed agreement does not record the ${unsigned.map((s) => s.role.toLowerCase()).join(" and ")} signature(s).`;
  }
  if (chain[0].role !== "EMPLOYEE" || !sameEmployeeId(chain[0].employeeId, appraisal.employee_id)) {
    return "The first signer on the agreement is not the appraisee.";
  }
  if (!chain.some((s) => s.role === "MANAGER") && !allowAppraisalTestBypass()) {
    return "The agreement has no supervisor signature.";
  }
  return null;
}

const WITHDRAWN_LABEL: Record<"DECLINED" | "EXPIRED" | "CANCELLED", string> = {
  DECLINED: "declined",
  EXPIRED: "expired",
  CANCELLED: "cancelled",
};

/**
 * Bring the local agreement (and, for the current agreement, the appraisal) in line with the provider.
 * Throws when the provider cannot be reached or a write fails, so webhooks return an error and are retried.
 */
export async function syncAgreementWithProvider(
  supabase: SupabaseClient,
  providerAgreementId: string,
  ctx: SyncContext
): Promise<SyncResult> {
  const { data: agreementData, error: agreementErr } = await supabase
    .from("appraisal_agreements")
    .select(AGREEMENT_COLUMNS)
    .eq("adobe_agreement_id", providerAgreementId)
    .maybeSingle();
  if (agreementErr) throw new SignoffPersistenceError("Could not load the agreement");
  const agreement = agreementData as AgreementRow | null;
  if (!agreement) return { outcome: "unknown_agreement" };

  const { data: appraisalData, error: appraisalErr } = await supabase
    .from("appraisals")
    .select("id, status, employee_id, manager_employee_id, cycle_id")
    .eq("id", agreement.appraisal_id)
    .maybeSingle();
  if (appraisalErr) throw new SignoffPersistenceError("Could not load the appraisal");
  const appraisal = appraisalData as AppraisalRow | null;
  if (!appraisal) return { outcome: "unknown_agreement" };

  const current = await getCurrentAgreement(supabase, appraisal.id);
  const state = await getAgreementState(providerAgreementId);
  const base = { agreementId: agreement.id, appraisalId: appraisal.id, providerStatus: state.rawStatus };
  const actor = ctx.actorId ?? ESIGN_SYSTEM_ACTOR;
  const auditDetail = {
    agreement_id: agreement.id,
    provider_agreement_id: providerAgreementId,
    source: ctx.source,
    notification_id: ctx.notificationId ?? null,
    event: ctx.event ?? null,
    provider_status: state.rawStatus,
  };
  const audit = (summary: string, extra: Record<string, unknown> = {}) =>
    recordAgreementAudit(supabase, { appraisalId: appraisal.id, actor, summary, detail: { ...auditDetail, ...extra } });

  if (current?.id !== agreement.id) {
    if (state.lifecycle === "SIGNED" && agreement.status !== "SIGNED") {
      await audit("Adobe Sign reports a superseded agreement as signed. It was ignored; HR should review.");
      return { ...base, outcome: "conflict" };
    }
    if (agreement.status === "OUT_FOR_SIGNATURE" && isWithdrawn(state.lifecycle)) {
      await supabase
        .from("appraisal_agreements")
        .update({ status: state.lifecycle, updated_at: new Date().toISOString() })
        .eq("id", agreement.id)
        .eq("status", "OUT_FOR_SIGNATURE");
    }
    return { ...base, outcome: "obsolete_agreement" };
  }

  const { data: employee } = await supabase
    .from("employees")
    .select("full_name, email")
    .eq("employee_id", appraisal.employee_id)
    .maybeSingle();
  const employeeName = (employee?.full_name as string | undefined) ?? "Employee";
  const employeeEmail = (employee?.email as string | undefined) ?? null;

  const recorded = await recordSignatureTimes(supabase, agreement, state);
  for (const column of recorded) {
    await audit(`Signature recorded from Adobe Sign (${column.replace("_signed_at", "")})`, { column });
  }

  if (state.lifecycle === "SIGNED") {
    return completeAgreement({ supabase, agreement, appraisal, state, employeeName, employeeEmail, audit, base, actor });
  }
  if (isWithdrawn(state.lifecycle)) {
    return closeAgreement({ supabase, agreement, appraisal, state, lifecycle: state.lifecycle, employeeName, audit, base, actor });
  }

  if (recorded.length > 0 && agreement.status === "OUT_FOR_SIGNATURE") {
    await notifyNextSigner(supabase, state, recorded, employeeName, appraisal.id, agreement.id);
  }
  return { ...base, outcome: recorded.length > 0 ? "signatures_recorded" : "no_change" };
}

function isWithdrawn(lifecycle: AgreementLifecycle): lifecycle is "DECLINED" | "EXPIRED" | "CANCELLED" {
  return lifecycle === "DECLINED" || lifecycle === "EXPIRED" || lifecycle === "CANCELLED";
}

/**
 * Fills empty signature columns with provider event times. Existing values are never overwritten. With a stored
 * chain a participant is matched to its signer by email, so a reordered or unexpected participant records nothing;
 * agreements sent before the chain was stored fall back to signing order.
 */
export function signatureColumnForParticipant(
  chain: RoutedSigner[] | null,
  participant: { email: string },
  index: number,
  count: number
): "employee_signed_at" | "manager_signed_at" | "hr_signed_at" | null {
  if (!chain) return signatureColumnFor(index, count);
  const email = normEmail(participant.email);
  if (!email) return null;
  const matches = chain.filter((s) => normEmail(s.email) === email);
  return matches.length === 1 ? matches[0].column : null;
}

async function recordSignatureTimes(
  supabase: SupabaseClient,
  agreement: AgreementRow,
  state: ProviderAgreementState
): Promise<string[]> {
  const recorded: string[] = [];
  const count = state.participants.length;
  const chain = storedSignerChain(agreement.signer_chain);
  for (const [index, participant] of state.participants.entries()) {
    const column = signatureColumnForParticipant(chain, participant, index, count);
    if (!column || !participant.completedAt || agreement[column]) continue;
    const { data, error } = await supabase
      .from("appraisal_agreements")
      .update({ [column]: participant.completedAt, updated_at: new Date().toISOString() })
      .eq("id", agreement.id)
      .is(column, null)
      .select("id");
    if (error) throw new SignoffPersistenceError("Could not record a signature time");
    if (data && data.length > 0) recorded.push(column);
  }
  return recorded;
}

/** Same recipients as before consolidation: the next signer is notified only when a manager sits between employee and approver. */
async function notifyNextSigner(
  supabase: SupabaseClient,
  state: ProviderAgreementState,
  recorded: string[],
  employeeName: string,
  appraisalId: string,
  agreementId: string
): Promise<void> {
  if (state.participants.length < 3) return;
  const next = state.participants.find((p) => !p.completed);
  if (!next) return;
  const recipient = await employeeIdForEmail(supabase, next.email);
  const message = recorded.includes("manager_signed_at")
    ? `Manager has signed the appraisal for ${employeeName}. Check your email from Adobe Sign to complete sign-off.`
    : `${employeeName} has signed their appraisal. Check your email from Adobe Sign to add your signature.`;
  await notifyEmployeeId(supabase, recipient, "SIGNOFF_ACTION_REQUIRED", message, appraisalId, `A:${agreementId}:next:${normEmail(next.email)}`, "signer");
}

interface LifecycleStep {
  supabase: SupabaseClient;
  agreement: AgreementRow;
  appraisal: AppraisalRow;
  state: ProviderAgreementState;
  employeeName: string;
  audit: (summary: string, extra?: Record<string, unknown>) => Promise<void>;
  base: Omit<SyncResult, "outcome">;
  actor: string;
}

async function completeAgreement(step: LifecycleStep & { employeeEmail: string | null }): Promise<SyncResult> {
  const { supabase, agreement, appraisal, state, employeeName, employeeEmail, audit, base, actor } = step;

  if (agreement.status !== "OUT_FOR_SIGNATURE" && agreement.status !== "SIGNED") {
    await audit(`Adobe Sign reports this agreement as signed, but it was ${agreement.status.toLowerCase()} here. No status change was made; HR should review.`);
    return { ...base, outcome: "conflict" };
  }

  const completion = assessCompletion(state, employeeEmail, storedSignerChain(agreement.signer_chain));
  if (!completion.ok) {
    if (agreement.status === "OUT_FOR_SIGNATURE") {
      await audit("Adobe Sign reported completion, but the required signatures could not be confirmed. No status change was made.", {
        reason: completion.reason,
      });
    }
    return { ...base, outcome: "incomplete_signatures" };
  }

  let signedPdfPath = agreement.signed_pdf_path;
  if (agreement.status === "OUT_FOR_SIGNATURE") {
    const pdf = await downloadSignedPDF(agreement.adobe_agreement_id);
    signedPdfPath = `${appraisal.id}/signed-${agreement.id}.pdf`;
    const { error: uploadErr } = await supabase.storage
      .from(SIGNED_PDF_BUCKET)
      .upload(signedPdfPath, pdf, { contentType: "application/pdf", upsert: true });
    if (uploadErr) throw new SignoffPersistenceError("Could not store the signed PDF");
  }

  // The appraisal moves before the agreement row is marked SIGNED: if the second write fails, the retry
  // still sees OUT_FOR_SIGNATURE and finishes, and the status change cannot be repeated.
  let transitioned = false;
  if (appraisal.status === "PENDING_SIGNOFF") {
    const result = await transitionStatus(
      supabase,
      appraisal.id,
      "HR_REVIEW",
      actor,
      "All required signatures completed in Adobe Sign",
      { expectedFrom: "PENDING_SIGNOFF", detail: { provider_agreement_id: agreement.adobe_agreement_id } }
    );
    if (result.error && result.code !== "STATUS_MISMATCH" && result.code !== "CONFLICT") {
      throw new SignoffPersistenceError(result.error);
    }
    transitioned = !result.error;
  } else if (appraisal.status !== "HR_REVIEW" && appraisal.status !== "COMPLETE") {
    await audit(`The agreement was signed while the appraisal was ${appraisal.status}. No status change was made; HR should review.`);
  }

  // Sent only by the call that made the transition, so retries and duplicates never notify twice.
  if (transitioned) {
    const recipients = new Set<string>([appraisal.employee_id]);
    for (const participant of state.participants) {
      const id = await employeeIdForEmail(supabase, participant.email);
      if (id) recipients.add(id);
    }
    const cycleLabel = await appraisalCycleLabel(supabase, appraisal.cycle_id);
    for (const recipient of recipients) {
      await notifyEmployeeId(
        supabase,
        recipient,
        "SIGNOFF_COMPLETE",
        `Sign-off is complete for ${employeeName}'s ${cycleLabel} appraisal. The appraisal is now moving to HR Review.`,
        appraisal.id,
        `A:${agreement.id}`
      );
    }
    await notifyAppraisalParties(
      appraisal,
      {
        event: "READY_FOR_HR",
        title: "Appraisal ready for HR review",
        body: `${employeeName}'s ${cycleLabel} appraisal is fully signed and waiting in the HR Review queue.`,
        to: [],
        hr: true,
      },
      supabase
    );
  }

  if (agreement.status === "OUT_FOR_SIGNATURE") {
    const { error: claimErr } = await supabase
      .from("appraisal_agreements")
      .update({ status: "SIGNED", signed_pdf_path: signedPdfPath, updated_at: new Date().toISOString() })
      .eq("id", agreement.id)
      .eq("status", "OUT_FOR_SIGNATURE")
      .select("id");
    if (claimErr) throw new SignoffPersistenceError("Could not mark the agreement as signed");
  }

  return { ...base, outcome: transitioned ? "completed" : "no_change" };
}

async function closeAgreement(
  step: LifecycleStep & { lifecycle: "DECLINED" | "EXPIRED" | "CANCELLED" }
): Promise<SyncResult> {
  const { supabase, agreement, appraisal, state, lifecycle, employeeName, audit, base, actor } = step;

  if (agreement.status === "SIGNED") {
    await audit(`Adobe Sign reports a signed agreement as ${WITHDRAWN_LABEL[lifecycle]}. No status change was made; HR should review.`);
    return { ...base, outcome: "conflict" };
  }
  // Already closed here (for example cancelled from the app): nothing further to do.
  if (agreement.status !== "OUT_FOR_SIGNATURE") return { ...base, outcome: "no_change" };

  let transitioned = false;
  if (appraisal.status === "PENDING_SIGNOFF") {
    const reason = lifecycle === "DECLINED" && state.decline?.reason ? `: ${state.decline.reason}` : "";
    const result = await transitionStatus(
      supabase,
      appraisal.id,
      "MANAGER_REVIEW",
      actor,
      `Sign-off agreement ${WITHDRAWN_LABEL[lifecycle]} in Adobe Sign${reason}`,
      { expectedFrom: "PENDING_SIGNOFF", detail: { provider_agreement_id: agreement.adobe_agreement_id } }
    );
    if (result.error && result.code !== "STATUS_MISMATCH" && result.code !== "CONFLICT") {
      throw new SignoffPersistenceError(result.error);
    }
    transitioned = !result.error;
  }

  if (transitioned) await notifyWithdrawal(supabase, appraisal, state, lifecycle, employeeName, agreement.id);

  const update: Record<string, unknown> = { status: lifecycle, updated_at: new Date().toISOString() };
  if (lifecycle === "DECLINED") {
    update.declined_by_email = state.decline?.email ?? null;
    update.decline_reason = state.decline?.reason ?? null;
    update.declined_at = state.decline?.at ?? null;
  }
  const { data: claimed, error: claimErr } = await supabase
    .from("appraisal_agreements")
    .update(update)
    .eq("id", agreement.id)
    .eq("status", "OUT_FOR_SIGNATURE")
    .select("id");
  if (claimErr) throw new SignoffPersistenceError("Could not update the agreement status");
  if (claimed && claimed.length > 0) await audit(`Sign-off agreement ${WITHDRAWN_LABEL[lifecycle]} in Adobe Sign`);

  return { ...base, outcome: transitioned ? "returned_to_manager" : "no_change" };
}

async function notifyWithdrawal(
  supabase: SupabaseClient,
  appraisal: AppraisalRow,
  state: ProviderAgreementState,
  lifecycle: "DECLINED" | "EXPIRED" | "CANCELLED",
  employeeName: string,
  agreementId: string
): Promise<void> {
  if (lifecycle === "DECLINED") {
    const decliner = state.decline?.email || "A signer";
    const reasonText = state.decline?.reason ? ` Reason: "${state.decline.reason}".` : "";
    await notifyEmployeeId(
      supabase,
      appraisal.manager_employee_id,
      "SIGNOFF_DECLINED",
      `${decliner} has declined to sign the appraisal for ${employeeName}.${reasonText} Please review and resubmit for sign-off.`,
      appraisal.id,
      `A:${agreementId}`,
      "manager"
    );
  } else if (lifecycle === "EXPIRED") {
    const finalSigner = state.participants[state.participants.length - 1];
    await notifyEmployeeId(
      supabase,
      finalSigner ? await employeeIdForEmail(supabase, finalSigner.email) : null,
      "SIGNOFF_EXPIRED",
      `The sign-off agreement for ${employeeName}'s appraisal has expired after 30 days. The appraisal has been returned to Manager Review.`,
      appraisal.id,
      `A:${agreementId}`,
      "signer"
    );
  }
}

export type WithdrawResult =
  | { ok: true; withdrawn: AgreementRow | null; current: AgreementRow | null }
  | { ok: false; status: number; error: string };

/**
 * Cancel the current agreement with the provider and locally (manager/HR cancel, employee dispute).
 * Nothing changes locally unless the provider confirms the agreement is no longer open for signature.
 */
export async function withdrawCurrentAgreement(
  supabase: SupabaseClient,
  appraisalId: string,
  params: { reason: string; actorId: string; kind: "cancelled" | "disputed" }
): Promise<WithdrawResult> {
  const current = await getCurrentAgreement(supabase, appraisalId);
  if (!current || current.status !== "OUT_FOR_SIGNATURE") return { ok: true, withdrawn: null, current };

  try {
    await cancelAgreement(current.adobe_agreement_id, params.reason);
  } catch (cancelErr) {
    let state: ProviderAgreementState | null = null;
    try {
      state = await getAgreementState(current.adobe_agreement_id);
    } catch {
      state = null;
    }
    if (state?.lifecycle === "SIGNED") {
      return {
        ok: false,
        status: 409,
        error: "All signatures were completed in Adobe Sign before the request could be withdrawn. Refresh the page.",
      };
    }
    if (!state || !isWithdrawn(state.lifecycle)) {
      console.error("[signoff-agreements] provider cancel failed", { appraisalId, err: cancelErr });
      return {
        ok: false,
        status: 502,
        error: "Adobe Sign could not withdraw the signature request. Nothing was changed; please try again.",
      };
    }
  }

  const { error: claimErr } = await supabase
    .from("appraisal_agreements")
    .update({ status: "CANCELLED", updated_at: new Date().toISOString() })
    .eq("id", current.id)
    .eq("status", "OUT_FOR_SIGNATURE")
    .select("id");
  if (claimErr) {
    return {
      ok: false,
      status: 500,
      error: "The request was withdrawn in Adobe Sign but could not be saved here. Please try again.",
    };
  }

  await recordAgreementAudit(supabase, {
    appraisalId,
    actor: params.actorId,
    summary: params.kind === "disputed" ? "Sign-off agreement withdrawn after a dispute" : "Sign-off agreement cancelled",
    detail: { agreement_id: current.id, provider_agreement_id: current.adobe_agreement_id, reason: params.reason },
  });
  return { ok: true, withdrawn: current, current: { ...current, status: "CANCELLED" } };
}
