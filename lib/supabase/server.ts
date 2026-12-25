import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/** Thrown when the server's Supabase configuration is incomplete. Names the missing variable, never a value. */
export class SupabaseConfigError extends Error {
  constructor(missing: string[]) {
    super(`Supabase is not configured on the server (missing ${missing.join(", ")})`);
    this.name = "SupabaseConfigError";
  }
}

/**
 * Service-role Supabase client for route handlers, server components and jobs. Never falls back to the anon
 * key: without the service-role key server queries would run as anon and silently return nothing under RLS.
 * Must not be imported from client components (tests/static/supabase-client-boundaries.test.ts).
 */
export function createClient() {
  if (typeof window !== "undefined") throw new Error("The service-role Supabase client cannot be used in the browser");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missing = [!url && "NEXT_PUBLIC_SUPABASE_URL", !key && "SUPABASE_SERVICE_ROLE_KEY"].filter(Boolean) as string[];
  if (missing.length) throw new SupabaseConfigError(missing);
  return createSupabaseClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } });
}
