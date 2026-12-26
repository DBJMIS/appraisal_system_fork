import type { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import { createClient } from "@supabase/supabase-js";
import { createDataverseApiClient } from "@/lib/dynamics-sync";
import { createUatCredentialsProvider } from "@/lib/auth-uat-provider";
import {
  UAT_CREDENTIALS_PROVIDER_ID,
  isUatCredentialsEnabled,
  type UatAuthorizedUser,
} from "@/lib/uat-credentials";
import { sessionMaxAgeSeconds } from "@/lib/session-config";

function getSupabaseService() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

type ActiveAppUser = {
  roles: string[];
  legacyRole: string | null;
  employee_id: string | null;
  division_id: string | null;
};

/** Deactivated or missing app_users rows yield null, so a refreshed token carries no elevated roles. */
async function loadActiveAppUser(email: string): Promise<ActiveAppUser | null> {
  const supabase = getSupabaseService();
  if (!supabase) return null;
  const { data } = await supabase
    .from("app_users")
    .select("roles, role, employee_id, division_id")
    .ilike("email", email)
    .eq("is_active", true)
    .maybeSingle();
  if (!data) return null;
  const roles = Array.isArray(data.roles) ? data.roles.map((r: unknown) => String(r)) : [];
  return {
    roles,
    legacyRole: typeof data.role === "string" ? data.role : null,
    employee_id: (data.employee_id as string | null) ?? null,
    division_id: (data.division_id as string | null) ?? null,
  };
}

const azureAdProvider = AzureADProvider({
  clientId: process.env.AZURE_AD_CLIENT_ID!,
  clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
  tenantId: process.env.AZURE_AD_TENANT_ID!,
  authorization: {
    params: {
      scope: "openid profile email User.Read",
    },
  },
});

export const authOptions: NextAuthOptions = {
  providers: [
    azureAdProvider,
    ...(isUatCredentialsEnabled() ? [createUatCredentialsProvider()] : []),
  ],
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt", maxAge: sessionMaxAgeSeconds() },
  callbacks: {
    async jwt({ token, account, profile, user }) {
      // Optional UAT path — skipped entirely when ENABLE_UAT_CREDENTIALS is not set.
      if (account?.provider === UAT_CREDENTIALS_PROVIDER_ID && user) {
        const u = user as UatAuthorizedUser;
        token.email = u.email;
        token.name = u.name;
        token.employee_id = u.employee_id;
        token.division_id = u.division_id ?? null;
        token.roles = u.roles;
        token.authSource = "uat";
        return token;
      }

      if (token.authSource === "uat") {
        // UAT identity comes from app_users, so a deactivated account loses its roles and identity.
        const active = token.email ? await loadActiveAppUser(String(token.email)) : null;
        if (!active) {
          token.roles = [];
          token.employee_id = null;
          token.division_id = null;
          return token;
        }
        token.roles =
          active.roles.length > 0
            ? active.roles
            : active.legacyRole && active.legacyRole !== "individual"
              ? [active.legacyRole]
              : [];
        token.employee_id = active.employee_id;
        token.division_id = active.division_id;
        return token;
      }

      // Azure AD SSO (unchanged)
      if (account && profile) {
        const p = profile as { email?: string; name?: string };
        token.email = p?.email ?? token.email;
        token.name = p?.name ?? token.name;
      }

      if (token.email) {
        // Identity from Dynamics HRMIS (systemusers) only.
        try {
          const client = await createDataverseApiClient();
          const email = String(token.email).trim().replace(/'/g, "''");
          const baseFilter = `internalemailaddress eq '${email}' and isdisabled eq false`;

          let hrmisUser: { systemuserid?: string | null; _xrm1_division_value?: string | null } | null = null;
          try {
            const withDivision = await client.get<{
              value?: Array<{ systemuserid?: string | null; _xrm1_division_value?: string | null }>;
            }>(
              `/systemusers?$select=systemuserid,_xrm1_division_value&$filter=${encodeURIComponent(baseFilter)}&$top=1`
            );
            hrmisUser = withDivision.data?.value?.[0] ?? null;
          } catch {
            // Fallback if custom division field is not present in this Dataverse schema.
            const basic = await client.get<{ value?: Array<{ systemuserid?: string | null }> }>(
              `/systemusers?$select=systemuserid&$filter=${encodeURIComponent(baseFilter)}&$top=1`
            );
            const u = basic.data?.value?.[0];
            hrmisUser = u ? { systemuserid: u.systemuserid ?? null, _xrm1_division_value: null } : null;
          }

          token.employee_id = hrmisUser?.systemuserid ?? null;
          token.division_id = hrmisUser?._xrm1_division_value ?? null;
        } catch (e) {
          // A temporary HRMIS outage must not erase an identity already issued to this session.
          // Request-time access still requires the local employee row to be active.
          console.warn("[auth] HRMIS lookup failed:", e);
        }
      } else {
        token.employee_id = null;
        token.division_id = null;
      }

      // Roles from active app_users rows only.
      token.roles = token.email ? ((await loadActiveAppUser(String(token.email)))?.roles ?? []) : [];
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.email = (token.email as string) ?? session.user.email ?? null;
        session.user.name = (token.name as string) ?? session.user.name ?? null;
        session.user.roles = ((token.roles as string[] | undefined) ?? []);
        session.user.employee_id = (token.employee_id as string | null | undefined) ?? null;
        session.user.division_id = (token.division_id as string | null | undefined) ?? null;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
};
