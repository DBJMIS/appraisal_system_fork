import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getToken = vi.hoisted(() => vi.fn());
vi.mock("next-auth/jwt", () => ({ getToken }));

import { config, middleware } from "@/middleware";

const req = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`https://ascend.example.test${path}`, init);

const passedThrough = (res: Response) => res.headers.get("x-middleware-next") === "1" && !res.headers.get("location");
const redirectedTo = (res: Response) => {
  const location = res.headers.get("location");
  return location ? new URL(location).pathname : null;
};

beforeEach(() => {
  vi.stubEnv("NEXTAUTH_SECRET", "test-nextauth-secret");
  getToken.mockReset();
  getToken.mockResolvedValue(null);
});

afterEach(() => vi.unstubAllEnvs());

describe("middleware: appraisal reminder cron route", () => {
  it.each([
    ["GET without a session (Vercel Cron)", "GET", { authorization: "Bearer anything" }],
    ["GET with no headers at all", "GET", {}],
    ["POST without a session", "POST", {}],
  ])("does not redirect %s to /login", async (_label, method, headers) => {
    const res = await middleware(req("/api/cron/appraisal-reminders", { method, headers }));
    expect(passedThrough(res)).toBe(true);
  });

  it("does not inspect or grant a session for the cron route", async () => {
    await middleware(req("/api/cron/appraisal-reminders"));
    expect(getToken).not.toHaveBeenCalled();
  });

  it.each([
    "/api/cron/appraisal-reminders-extra",
    "/api/cron/appraisal-reminders/run",
    "/api/cron/other-job",
    "/api/cron",
    "/api/cronjob/appraisal-reminders",
  ])("keeps the login redirect for the neighbouring path %s", async (path) => {
    const res = await middleware(req(path));
    expect(redirectedTo(res)).toBe("/login");
  });

  it("lets the Mid-Year window job reach its own CRON_SECRET check without a session", async () => {
    const res = await middleware(req("/api/admin/midyear/window-notices", { headers: { authorization: "Bearer anything" } }));
    expect(passedThrough(res)).toBe(true);
    expect(getToken).not.toHaveBeenCalled();
  });

  it("lets the scheduled employee sync reach its own CRON_SECRET check without a session", async () => {
    const res = await middleware(req("/api/cron/employee-sync", { headers: { authorization: "Bearer anything" } }));
    expect(passedThrough(res)).toBe(true);
    expect(getToken).not.toHaveBeenCalled();
  });

  it.each(["/api/cron/employee-sync/run", "/api/cron/employee-syncs", "/api/cron/employee"])(
    "keeps the login redirect for the neighbouring path %s",
    async (path) => {
      expect(redirectedTo(await middleware(req(path)))).toBe("/login");
    }
  );

  it("the matcher has no cron or dotted-path exclusion, so the bypass is the exact-path check only", () => {
    expect(config.matcher).toEqual([
      "/((?!api/auth|api/webhooks/adobe-sign|login|_next/static|_next/image|favicon.ico).*)",
    ]);
  });
});

describe("middleware: fail closed", () => {
  it.each(["/dashboard", "/api/appraisals/a-1/status"])(
    "refuses %s with 503 when NEXTAUTH_SECRET is missing instead of letting it through",
    async (path) => {
      vi.stubEnv("NEXTAUTH_SECRET", "");
      const res = await middleware(req(path));
      expect(res.status).toBe(503);
      expect(passedThrough(res)).toBe(false);
      expect(getToken).not.toHaveBeenCalled();
    }
  );

  it.each([
    "/api/appraisals/a.b/status",
    "/api/admin/users.json",
    "/api/achieveit/plan.png",
    "/appraisals/a.1",
    "/employees/jane.doe",
  ])("requires a session for the dotted path %s", async (path) => {
    const res = await middleware(req(path));
    expect(redirectedTo(res)).toBe("/login");
  });

  it.each(["/bg1.jpg", "/brand/dbj-ascend-mark.png", "/favicon.ico", "/robots.txt"])(
    "serves the static asset %s without a session",
    async (path) => {
      const res = await middleware(req(path));
      expect(passedThrough(res)).toBe(true);
    }
  );

  it.each(["/achieveit-api-tester.html", "/anything.js"])("does not treat %s as a public asset", async (path) => {
    const res = await middleware(req(path));
    expect(redirectedTo(res)).toBe("/login");
  });
});

describe("middleware: existing protection is unchanged", () => {
  it.each(["/dashboard", "/appraisals/a-1", "/admin", "/hr/midyear", "/reporting-test"])("redirects an unauthenticated visit to %s to /login", async (path) => {
    const res = await middleware(req(path));
    expect(redirectedTo(res)).toBe("/login");
    expect(new URL(res.headers.get("location")!).searchParams.get("callbackUrl")).toBe(path);
  });

  it.each([
    "/api/appraisals/a-1/status",
    "/api/admin/email-preview",
    "/api/admin/test-email",
    "/api/sync/employees",
  ])("redirects an unauthenticated API call to %s", async (path) => {
    const res = await middleware(req(path, { method: "POST", headers: { "x-cron-secret": "anything" } }));
    expect(redirectedTo(res)).toBe("/login");
  });

  it("lets a signed-in user through and still enforces admin role routes", async () => {
    getToken.mockResolvedValue({ roles: ["employee"] });
    expect(passedThrough(await middleware(req("/dashboard")))).toBe(true);
    expect(redirectedTo(await middleware(req("/admin")))).toBe("/dashboard");
    expect(redirectedTo(await middleware(req("/admin/users")))).toBe("/dashboard");

    getToken.mockResolvedValue({ roles: ["hr"] });
    expect(passedThrough(await middleware(req("/admin")))).toBe(true);
  });

  it("keeps confidential HR pages closed to a system administrator without the HR role", async () => {
    getToken.mockResolvedValue({ roles: ["admin"] });
    expect(redirectedTo(await middleware(req("/admin/appraisals")))).toBe("/dashboard");
    expect(redirectedTo(await middleware(req("/hr/review")))).toBe("/dashboard");
    expect(redirectedTo(await middleware(req("/hr/analytics")))).toBe("/dashboard");
    expect(passedThrough(await middleware(req("/hr/operational-plan")))).toBe(true);

    getToken.mockResolvedValue({ roles: ["hr"] });
    expect(passedThrough(await middleware(req("/hr/review")))).toBe(true);
    expect(passedThrough(await middleware(req("/admin/appraisals")))).toBe(true);
  });

  it("keeps the existing public exceptions", async () => {
    for (const path of ["/login", "/api/auth/session", "/api/webhooks/adobe-sign"]) {
      expect(passedThrough(await middleware(req(path)))).toBe(true);
    }
  });
});
