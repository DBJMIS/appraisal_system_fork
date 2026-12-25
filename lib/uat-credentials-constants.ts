/** Client-safe UAT auth constants (no Node crypto). */
export const UAT_CREDENTIALS_PROVIDER_ID = "uat-credentials";

/** UAT test accounts are never accepted on the production deployment, whatever the UAT flags say. */
export function isProductionDeployment(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.NEXT_PUBLIC_VERCEL_ENV === "production";
}

/** Client-side: show the UAT login form on /login. */
export function isUatCredentialsLoginVisible(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_UAT_CREDENTIALS === "true" && !isProductionDeployment();
}
