import type { NextRequest } from "next/server";
import { handleAdobeSignWebhookGet, handleAdobeSignWebhookPost } from "@/lib/adobe-sign-webhook";

/**
 * Legacy webhook URL, kept so an existing Adobe Sign registration pointing here keeps working.
 * It runs exactly the same verification and processing as /api/webhooks/adobe-sign.
 */
export async function GET(req: NextRequest) {
  return handleAdobeSignWebhookGet(req);
}

export async function POST(req: NextRequest) {
  return handleAdobeSignWebhookPost(req);
}
