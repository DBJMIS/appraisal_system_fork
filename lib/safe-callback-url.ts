/**
 * Only same-origin relative paths may be used as a post-login destination.
 * Rejects absolute URLs, protocol-relative (`//host`), backslash variants (`/\host`) and control characters,
 * which browsers strip before resolving (so `/\t/host` would otherwise become `//host`).
 */
export function safeCallbackUrl(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/")) return fallback;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;
  return raw;
}
