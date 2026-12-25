import { afterEach, describe, expect, it, vi } from "vitest";
import { safeCallbackUrl } from "@/lib/safe-callback-url";
import { DEFAULT_SESSION_MAX_AGE_SECONDS, sessionMaxAgeSeconds } from "@/lib/session-config";
import { isUatCredentialsLoginVisible } from "@/lib/uat-credentials-constants";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn() }));

import { isUatCredentialsEnabled, verifyUatLogin } from "@/lib/uat-credentials";

afterEach(() => vi.unstubAllEnvs());

describe("safeCallbackUrl", () => {
  it.each(["/dashboard", "/appraisals/a-1?tab=summary", "/feedback/cycles/c1#x"])("keeps the relative path %s", (url) => {
    expect(safeCallbackUrl(url)).toBe(url);
  });

  it.each([
    null,
    "",
    "https://evil.example",
    "javascript:alert(1)",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/a\\b",
    "dashboard",
  ])("falls back to /dashboard for %s", (url) => {
    expect(safeCallbackUrl(url as string | null)).toBe("/dashboard");
  });
});

describe("sessionMaxAgeSeconds", () => {
  it("defaults to 30 days", () => {
    vi.stubEnv("SESSION_MAX_AGE_HOURS", "");
    expect(sessionMaxAgeSeconds()).toBe(DEFAULT_SESSION_MAX_AGE_SECONDS);
  });

  it("uses SESSION_MAX_AGE_HOURS when valid", () => {
    vi.stubEnv("SESSION_MAX_AGE_HOURS", "12");
    expect(sessionMaxAgeSeconds()).toBe(12 * 3600);
  });

  it.each(["0", "-4", "abc"])("ignores the invalid value %s", (v) => {
    vi.stubEnv("SESSION_MAX_AGE_HOURS", v);
    expect(sessionMaxAgeSeconds()).toBe(DEFAULT_SESSION_MAX_AGE_SECONDS);
  });
});

describe("UAT credentials are never available on the production deployment", () => {
  it("is enabled outside production when the flag is set", () => {
    vi.stubEnv("ENABLE_UAT_CREDENTIALS", "true");
    vi.stubEnv("NEXT_PUBLIC_ENABLE_UAT_CREDENTIALS", "true");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(isUatCredentialsEnabled()).toBe(true);
    expect(isUatCredentialsLoginVisible()).toBe(true);
  });

  it.each(["VERCEL_ENV", "NEXT_PUBLIC_VERCEL_ENV"])("is disabled when %s=production even if the flags are set", async (key) => {
    vi.stubEnv("ENABLE_UAT_CREDENTIALS", "true");
    vi.stubEnv("NEXT_PUBLIC_ENABLE_UAT_CREDENTIALS", "true");
    vi.stubEnv(key, "production");
    expect(isUatCredentialsEnabled()).toBe(false);
    expect(isUatCredentialsLoginVisible()).toBe(false);
    expect(await verifyUatLogin("hr@dbj.test", "pw")).toBeNull();
  });
});
