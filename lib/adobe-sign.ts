/**
 * Adobe Sign (Acrobat Sign) REST v6 operations for the appraisal e-signature flow.
 * Provider-specific code lives here and in lib/adobe-sign-webhook.ts; sign-off rules live in lib/signoff-agreements.ts.
 * Uses integration key (Bearer) auth; configure ADOBE_SIGN_INTEGRATION_KEY and ADOBE_SIGN_API_BASE.
 */

/** Match your Adobe shard (na2 if you use na2.documents.adobe.com). Set ADOBE_SIGN_API_BASE on Vercel if different. */
const DEFAULT_API_BASE = "https://api.na2.adobesign.com/api/rest/v6";

export class AdobeSignConfigError extends Error {
  constructor() {
    super("Adobe Sign is not configured (ADOBE_SIGN_INTEGRATION_KEY is missing).");
    this.name = "AdobeSignConfigError";
  }
}

export class AdobeSignRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number | null
  ) {
    super(message);
    this.name = "AdobeSignRequestError";
  }
}

export function isAdobeSignConfigured(): boolean {
  return Boolean(process.env.ADOBE_SIGN_INTEGRATION_KEY?.trim());
}

function adobeConfig(): { base: string; key: string } {
  const key = process.env.ADOBE_SIGN_INTEGRATION_KEY?.trim();
  if (!key) throw new AdobeSignConfigError();
  const base = (process.env.ADOBE_SIGN_API_BASE?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
  return { base, key };
}

/** Adobe error bodies are `{ code, message }`; only the code is kept so no document or participant data is echoed. */
async function adobeError(res: Response, operation: string): Promise<AdobeSignRequestError> {
  let code: string | null = null;
  try {
    const body = (await res.json()) as { code?: unknown };
    code = typeof body.code === "string" ? body.code : null;
  } catch {
    /* non-JSON error body */
  }
  return new AdobeSignRequestError(
    `Adobe Sign ${operation} failed: HTTP ${res.status}${code ? ` (${code})` : ""}`,
    res.status
  );
}

async function adobeGetJson(path: string, operation: string): Promise<Record<string, unknown>> {
  const { base, key } = adobeConfig();
  const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
  if (!res.ok) throw await adobeError(res, operation);
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    throw new AdobeSignRequestError(`Adobe Sign ${operation} returned invalid JSON`, res.status);
  }
}

/** Upload a PDF as a transient document; returns transientDocumentId. */
export async function uploadTransientDocument(
  pdfBuffer: Buffer,
  filename: string
): Promise<string> {
  const { base, key } = adobeConfig();
  const form = new FormData();
  form.append("File", new Blob([new Uint8Array(pdfBuffer)], { type: "application/pdf" }), filename);
  form.append("File-Name", filename);

  const res = await fetch(`${base}/transientDocuments`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  if (!res.ok) throw await adobeError(res, "document upload");

  const data = (await res.json()) as { transientDocumentId?: string };
  if (!data.transientDocumentId) throw new AdobeSignRequestError("Adobe Sign document upload returned no id", res.status);
  return data.transientDocumentId;
}

export interface CreateAgreementParams {
  transientDocumentId: string;
  agreementName: string;
  /** Signers in signing order. Notifications reach the app through the account-level webhook registration. */
  signers: { email: string; name: string }[];
  /** Stored by Adobe as externalId.id so an agreement the app failed to record can be traced to its appraisal. */
  externalId?: string;
}

/** Create agreement with signers in the provided order. */
export async function createAgreement(params: CreateAgreementParams): Promise<string> {
  const { base, key } = adobeConfig();
  const { transientDocumentId, agreementName, signers, externalId } = params;

  const participantSetsInfo = signers.map((signer, idx) => ({
    order: idx + 1,
    role: "SIGNER",
    memberInfos: [{ email: signer.email, name: signer.name }],
  }));

  const body = {
    fileInfos: [{ transientDocumentId }],
    name: agreementName,
    ...(externalId ? { externalId: { id: externalId } } : {}),
    participantSetsInfo,
    signatureType: "ESIGN",
    state: "IN_PROCESS",
    expirationTime: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    reminderFrequency: "WEEKLY_UNTIL_SIGNED",
    emailOption: {
      sendOptions: {
        initEmails: "ALL",
        inFlightEmails: "ALL",
        completionEmails: "ALL",
      },
    },
  };

  const res = await fetch(`${base}/agreements`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await adobeError(res, "agreement creation");

  const data = (await res.json()) as { id?: string };
  if (!data.id) throw new AdobeSignRequestError("Adobe Sign agreement creation returned no id", res.status);
  return data.id;
}

/** Cancel an agreement. */
export async function cancelAgreement(agreementId: string, reason: string): Promise<void> {
  const { base, key } = adobeConfig();
  const res = await fetch(`${base}/agreements/${encodeURIComponent(agreementId)}/state`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      state: "CANCELLED",
      agreementCancellationInfo: { comment: reason },
    }),
  });
  if (!res.ok) throw await adobeError(res, "cancel");
}

/** Download the combined signed PDF. */
export async function downloadSignedPDF(agreementId: string): Promise<Buffer> {
  const { base, key } = adobeConfig();
  const res = await fetch(`${base}/agreements/${encodeURIComponent(agreementId)}/combinedDocument`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw await adobeError(res, "signed document download");
  return Buffer.from(await res.arrayBuffer());
}

/** Send a reminder to the next signer(s). */
export async function sendReminder(agreementId: string): Promise<void> {
  const { base, key } = adobeConfig();
  const res = await fetch(`${base}/agreements/${encodeURIComponent(agreementId)}/reminders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!res.ok) throw await adobeError(res, "reminder");
}

// ---------------------------------------------------------------------------
// Agreement state, normalised for the sign-off lifecycle.
// ---------------------------------------------------------------------------

export type AgreementLifecycle = "OUT_FOR_SIGNATURE" | "SIGNED" | "DECLINED" | "EXPIRED" | "CANCELLED" | "OTHER";

export interface ProviderParticipant {
  /** Signing order, starting at 1. */
  order: number;
  email: string;
  completed: boolean;
  /** From the provider's own audit events; null when the provider reports no time. */
  completedAt: string | null;
}

export interface ProviderAgreementState {
  lifecycle: AgreementLifecycle;
  rawStatus: string;
  participants: ProviderParticipant[];
  decline: { email: string | null; reason: string | null; at: string | null } | null;
}

const IN_PROGRESS_STATUSES = new Set([
  "OUT_FOR_SIGNATURE",
  "IN_PROCESS",
  "WAITING_FOR_MY_SIGNATURE",
  "WAITING_FOR_COUNTER_SIGNATURE",
  "WAITING_FOR_VERIFICATION",
  "WAITING_FOR_AUTHORING",
  "DOCUMENTS_NOT_YET_PROCESSED",
]);
const SIGNED_STATUSES = new Set(["SIGNED", "COMPLETED"]);
const CANCELLED_STATUSES = new Set(["CANCELLED", "CANCELED", "RECALLED", "ABORTED"]);
const DECLINED_STATUSES = new Set(["DECLINED", "REJECTED"]);
const SIGNATURE_EVENT_TYPES = new Set(["ESIGNED", "DIGSIGNED", "SIGNED", "WRITTEN_SIGNED", "ACTION_COMPLETED"]);
const DECLINE_EVENT_TYPES = new Set(["REJECTED", "DECLINED"]);

function statusKey(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase().replace(/-/g, "_");
}

/** Exact status names only, so an unfamiliar status is never mistaken for a completed agreement. */
export function lifecycleFromStatus(raw: unknown): AgreementLifecycle {
  const key = statusKey(raw);
  if (SIGNED_STATUSES.has(key)) return "SIGNED";
  if (IN_PROGRESS_STATUSES.has(key)) return "OUT_FOR_SIGNATURE";
  if (CANCELLED_STATUSES.has(key)) return "CANCELLED";
  if (DECLINED_STATUSES.has(key)) return "DECLINED";
  if (key === "EXPIRED") return "EXPIRED";
  return "OTHER";
}

function normEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

type AdobeEvent = { type?: unknown; date?: unknown; participantEmail?: unknown; actingUserEmail?: unknown; comment?: unknown };
type AdobeParticipantSet = { order?: unknown; status?: unknown; memberInfos?: { email?: unknown; status?: unknown }[] };

/** Pure mapping from the three Adobe responses; exported for tests. */
export function buildAgreementState(
  agreement: Record<string, unknown>,
  members: Record<string, unknown>,
  events: Record<string, unknown>
): ProviderAgreementState {
  const rawStatus = statusKey(agreement.status);
  const eventList = (Array.isArray(events.events) ? events.events : []) as AdobeEvent[];

  const signedAtByEmail = new Map<string, string>();
  let decline: ProviderAgreementState["decline"] = null;
  for (const event of eventList) {
    const type = statusKey(event.type);
    const email = normEmail(event.participantEmail) || normEmail(event.actingUserEmail);
    const date = typeof event.date === "string" ? event.date : null;
    if (SIGNATURE_EVENT_TYPES.has(type) && email && date) {
      const prev = signedAtByEmail.get(email);
      if (!prev || date < prev) signedAtByEmail.set(email, date);
    }
    if (DECLINE_EVENT_TYPES.has(type)) {
      decline = {
        email: email || null,
        reason: typeof event.comment === "string" && event.comment.trim() ? event.comment.trim() : null,
        at: date,
      };
    }
  }

  const sets = (Array.isArray(members.participantSets) ? members.participantSets : []) as AdobeParticipantSet[];
  const participants: ProviderParticipant[] = sets
    .map((set, idx) => {
      const member = set.memberInfos?.[0];
      const email = normEmail(member?.email);
      const completedAt = email ? signedAtByEmail.get(email) ?? null : null;
      const completed =
        statusKey(set.status) === "COMPLETED" || statusKey(member?.status) === "COMPLETED" || completedAt !== null;
      return { order: typeof set.order === "number" ? set.order : idx + 1, email, completed, completedAt };
    })
    .sort((a, b) => a.order - b.order);

  let lifecycle = lifecycleFromStatus(rawStatus);
  // Adobe can report a declined agreement as CANCELLED; the REJECTED audit event tells them apart.
  if (lifecycle === "CANCELLED" && decline) lifecycle = "DECLINED";

  return { lifecycle, rawStatus, participants, decline };
}

/** Current agreement state from Adobe: GET /agreements/{id}, /members and /events. */
export async function getAgreementState(agreementId: string): Promise<ProviderAgreementState> {
  const id = encodeURIComponent(agreementId);
  const [agreement, members, events] = await Promise.all([
    adobeGetJson(`/agreements/${id}`, "agreement status"),
    adobeGetJson(`/agreements/${id}/members`, "agreement members"),
    adobeGetJson(`/agreements/${id}/events`, "agreement events"),
  ]);
  return buildAgreementState(agreement, members, events);
}
