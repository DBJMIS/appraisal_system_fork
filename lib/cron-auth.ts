import { timingSafeEqual } from "node:crypto";

export type CronAuth = "valid" | "invalid" | "absent";

/**
 * Checks the scheduler secret (CRON_SECRET) from `Authorization: Bearer <secret>` (Vercel Cron) or `x-cron-secret`
 * (the header the app's other scheduled jobs use). Constant-time comparison; an unset secret never matches.
 */
export function cronAuth(req: { headers: { get(name: string): string | null } }): CronAuth {
  const auth = req.headers.get("authorization");
  const provided = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : req.headers.get("x-cron-secret")?.trim();
  if (!provided) return "absent";
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return "invalid";
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b) ? "valid" : "invalid";
}
