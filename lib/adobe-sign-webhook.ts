/**
 * Adobe Sign webhook endpoint logic, shared by /api/webhooks/adobe-sign and /api/webhooks/adobe-sign-v2.
 *
 * Adobe Sign does not sign webhook payloads. Its documented controls are:
 * - every request (verification GET and notification POST) carries X-AdobeSign-ClientId, the client id of the
 *   API application that registered the webhook; the endpoint must echo it back, and must refuse ids it does not
 *   recognise;
 * - optional webhook mutual TLS, configured in Adobe Sign and terminated in front of the application.
 * The client id identifies an application but is not a secret. Production therefore also requires a shared secret
 * in the registered URL (ADOBE_SIGN_WEBHOOK_URL_TOKEN). Missing production configuration fails closed.
 * Payload content is never trusted: agreement state is re-read from the Adobe API with the integration key
 * before anything changes.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { AdobeSignConfigError, isAdobeSignConfigured } from "@/lib/adobe-sign";
import { syncAgreementWithProvider } from "@/lib/signoff-agreements";

const CLIENT_ID_HEADER = "x-adobesign-clientid";
const MAX_BODY_BYTES = 256 * 1024;

/** Events that can change sign-off state; anything else is acknowledged without calling Adobe. */
const HANDLED_EVENTS = new Set([
  "AGREEMENT_ACTION_COMPLETED",
  "AGREEMENT_WORKFLOW_COMPLETED",
  "AGREEMENT_REJECTED",
  "AGREEMENT_EXPIRED",
  "AGREEMENT_RECALLED",
  "AGREEMENT_ACTION_DELEGATED",
  "AGREEMENT_ACTION_REPLACED_SIGNER",
]);

export function configuredWebhookClientIds(): string[] {
  return (process.env.ADOBE_SIGN_WEBHOOK_CLIENT_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export type WebhookIdentity = { ok: true; clientId: string } | { ok: false; status: 401 | 403 | 503; error: string };

export function verifyWebhookIdentity(req: NextRequest): WebhookIdentity {
  const allowed = configuredWebhookClientIds();
  if (allowed.length === 0) {
    console.error("[adobe-sign-webhook] ADOBE_SIGN_WEBHOOK_CLIENT_IDS is not configured; refusing request");
    return { ok: false, status: 503, error: "Webhook is not configured" };
  }

  const urlToken = process.env.ADOBE_SIGN_WEBHOOK_URL_TOKEN?.trim();
  const production = process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
  if (production && !urlToken) {
    console.error("[adobe-sign-webhook] ADOBE_SIGN_WEBHOOK_URL_TOKEN is required in production; refusing request");
    return { ok: false, status: 503, error: "Webhook is not configured" };
  }
  if (urlToken) {
    const supplied = req.nextUrl.searchParams.get("token") ?? "";
    if (!supplied || !safeEqual(supplied, urlToken)) return { ok: false, status: 401, error: "Unauthorized" };
  }

  const clientId = req.headers.get(CLIENT_ID_HEADER)?.trim() ?? "";
  if (!clientId) return { ok: false, status: 401, error: "Unauthorized" };
  // Compare every configured id so timing does not reveal which one matched.
  const matched = allowed.reduce((found, id) => safeEqual(clientId, id) || found, false);
  if (!matched) {
    // Adobe documents the client id as an application identifier, not a secret; logging it lets an
    // administrator confirm which id to allow. The URL token is never logged.
    console.warn("[adobe-sign-webhook] refused unrecognised client id", { clientId: clientId.slice(0, 64) });
    return { ok: false, status: 403, error: "Forbidden" };
  }
  return { ok: true, clientId };
}

export interface WebhookNotification {
  agreementId: string | null;
  event: string | null;
  notificationId: string | null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Only routing fields are read from the payload; participant data in it is never used. */
export function parseWebhookNotification(body: unknown): WebhookNotification | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const agreement = b.agreement as Record<string, unknown> | undefined;
  return {
    agreementId: str(agreement?.id) ?? str(b.agreementId),
    event: str(b.event)?.toUpperCase() ?? null,
    notificationId: str(b.webhookNotificationId),
  };
}

function withClientId(response: NextResponse, clientId: string): NextResponse {
  response.headers.set("X-AdobeSign-ClientId", clientId);
  return response;
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

/** Verification of intent: echo the client id only when it is one we recognise. */
export async function handleAdobeSignWebhookGet(req: NextRequest): Promise<NextResponse> {
  const identity = verifyWebhookIdentity(req);
  if (!identity.ok) return NextResponse.json({ error: identity.error }, { status: identity.status });
  return withClientId(NextResponse.json({ xAdobeSignClientId: identity.clientId }), identity.clientId);
}

export async function handleAdobeSignWebhookPost(req: NextRequest): Promise<NextResponse> {
  const identity = verifyWebhookIdentity(req);
  if (!identity.ok) return NextResponse.json({ error: identity.error }, { status: identity.status });
  const reply = (body: Record<string, unknown>, status = 200) =>
    withClientId(NextResponse.json(body, { status }), identity.clientId);

  const supabase = getSupabaseAdmin();
  if (!supabase || !isAdobeSignConfigured()) {
    console.error("[adobe-sign-webhook] Supabase or Adobe Sign credentials are not configured");
    return reply({ ok: false }, 503);
  }

  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return reply({ error: "Payload too large" }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return reply({ error: "Payload too large" }, 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ error: "Malformed JSON" }, 400);
  }
  const notification = parseWebhookNotification(body);
  if (!notification) return reply({ error: "Malformed notification" }, 400);
  if (!notification.agreementId || !notification.event || !HANDLED_EVENTS.has(notification.event)) {
    return reply({ ok: true, ignored: true });
  }

  try {
    const result = await syncAgreementWithProvider(supabase, notification.agreementId, {
      source: "webhook",
      notificationId: notification.notificationId,
      event: notification.event,
    });
    if (result.outcome === "unknown_agreement") {
      console.warn("[adobe-sign-webhook] notification for an agreement this application did not create", {
        event: notification.event,
      });
    }
    return reply({ ok: true, outcome: result.outcome });
  } catch (err) {
    // A non-2xx response makes Adobe retry (up to 72 hours), which also recovers from partial failures.
    console.error("[adobe-sign-webhook] processing failed", {
      event: notification.event,
      error: err instanceof Error ? err.name : "unknown",
    });
    return reply({ ok: false }, err instanceof AdobeSignConfigError ? 503 : 500);
  }
}
