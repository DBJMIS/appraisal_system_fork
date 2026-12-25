import type { NextRequest } from "next/server";
import { handleAdobeSignWebhookGet, handleAdobeSignWebhookPost } from "@/lib/adobe-sign-webhook";

/** Registered Adobe Sign webhook URL. All processing is in lib/adobe-sign-webhook.ts. */
export async function GET(req: NextRequest) {
  return handleAdobeSignWebhookGet(req);
}

export async function POST(req: NextRequest) {
  return handleAdobeSignWebhookPost(req);
}
