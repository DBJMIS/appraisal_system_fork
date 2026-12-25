/** NextAuth's default session lifetime; kept as the default until HR/IT set a policy (BC-15). */
export const DEFAULT_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Session lifetime from SESSION_MAX_AGE_HOURS; falls back to the default when unset or invalid. */
export function sessionMaxAgeSeconds(): number {
  const hours = Number(process.env.SESSION_MAX_AGE_HOURS);
  return Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60 * 60) : DEFAULT_SESSION_MAX_AGE_SECONDS;
}
