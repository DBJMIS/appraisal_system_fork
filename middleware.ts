import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

/** Public static files (public/ and Next metadata files). Never applied under /api. */
const STATIC_ASSET_PATH = /\.(?:ico|png|jpe?g|gif|svg|webp|avif|woff2?|ttf|otf|txt|xml|webmanifest)$/i;

function isStaticAsset(pathname: string): boolean {
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  return STATIC_ASSET_PATH.test(pathname);
}

/**
 * Protect app routes: redirect to sign-in when there is no session.
 * After sign-in, user is sent back via callbackUrl so the server will have the session cookie.
 */
export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  const isAuthRoute = pathname.startsWith("/api/auth") || pathname === "/login";
  const isWebhookRoute = pathname.startsWith("/api/webhooks/adobe-sign");
  const isPublic = pathname.startsWith("/_next") || pathname.startsWith("/favicon") || isStaticAsset(pathname);
  // Vercel Cron has no session; each route itself requires CRON_SECRET (or an HR/Admin session for manual POST).
  const isScheduledJobRoute =
    pathname === "/api/cron/appraisal-reminders" ||
    pathname === "/api/cron/employee-sync" ||
    pathname === "/api/admin/midyear/window-notices";

  if (isAuthRoute || isWebhookRoute || isPublic || isScheduledJobRoute) {
    return NextResponse.next();
  }

  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) {
    console.error("[middleware] NEXTAUTH_SECRET is not configured; refusing request");
    return new NextResponse("Authentication is not configured.", { status: 503 });
  }

  const token = await getToken({
    req,
    secret,
  });

  if (!token) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", pathname + req.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  const roles: string[] = Array.isArray((token as { roles?: unknown }).roles)
    ? ((token as { roles?: unknown[] }).roles ?? []).map((r) => String(r))
    : [];

  // Appraisal and 360 content is HR's; a system administrator role alone does not grant it.
  const hrRoutes = ["/admin/appraisals", "/admin/360", "/hr/review", "/hr/operations", "/hr/analytics", "/hr/midyear", "/hr/trends"];
  // /admin/operational-plan falls through to the HR-or-admin rule: HR opens cycles from /hr/operational-plan.
  const adminRoutes = ["/admin/users"];

  if (hrRoutes.some((r) => pathname.startsWith(r)) && !roles.includes("hr")) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  if (adminRoutes.some((r) => pathname.startsWith(r)) && !roles.includes("admin")) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  if ((pathname === "/admin" || pathname.startsWith("/admin/")) && !roles.includes("hr") && !roles.includes("admin")) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all paths except:
     * - api/auth (NextAuth)
     * - api/webhooks/adobe-sign* (Adobe Sign webhook verification/callback)
     * - login
     * - _next (Next.js)
     * Paths containing a dot are NOT excluded here: static files are allowed by extension inside
     * the middleware so that dotted API/page paths still require a session.
     */
    "/((?!api/auth|api/webhooks/adobe-sign|login|_next/static|_next/image|favicon.ico).*)",
  ],
};
