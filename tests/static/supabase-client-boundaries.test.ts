import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = join(__dirname, "..", "..");
const SCAN_DIRS = ["app", "lib", "components", "hooks"];

function sourceFiles(): { path: string; text: string }[] {
  const files: { path: string; text: string }[] = [];
  for (const dir of SCAN_DIRS) {
    for (const entry of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      const full = join(ROOT, dir, entry);
      files.push({ path: relative(ROOT, full).split(sep).join("/"), text: readFileSync(full, "utf8") });
    }
  }
  files.push({ path: "middleware.ts", text: readFileSync(join(ROOT, "middleware.ts"), "utf8") });
  return files;
}

const files = sourceFiles();
const isClientModule = (text: string) => /^\s*["']use client["']/.test(text);
const valueImports = (text: string) =>
  [...text.matchAll(/^\s*import\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);

describe("Supabase client boundaries (static)", () => {
  it("no application code uses the anon key: every server query runs with the service role, and there is no browser client", () => {
    const users = files.filter((f) => f.text.includes("NEXT_PUBLIC_SUPABASE_ANON_KEY")).map((f) => f.path);
    expect(users).toEqual([]);
    expect(existsSync(join(ROOT, "lib", "supabase.ts"))).toBe(false);
    expect(existsSync(join(ROOT, "lib", "supabase-server.ts"))).toBe(false);
  });

  it("the service-role key never falls back to another value", () => {
    const fallbacks = files.filter((f) => /SUPABASE_SERVICE_ROLE_KEY\s*(\?\?|\|\|)/.test(f.text)).map((f) => f.path);
    expect(fallbacks).toEqual([]);
  });

  it("client components never import Supabase, the server factory, server auth, or read the service-role key", () => {
    const offenders = files
      .filter((f) => isClientModule(f.text))
      .filter(
        (f) =>
          f.text.includes("SUPABASE_SERVICE_ROLE_KEY") ||
          valueImports(f.text).some((m) => m === "@supabase/supabase-js" || m.startsWith("@/lib/supabase") || m === "@/lib/auth" || m === "@/lib/auth-options")
      )
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("only NEXT_PUBLIC_ variables can reach the browser bundle, and the service-role key is not one of them", () => {
    const publicSecrets = files.filter((f) => /NEXT_PUBLIC_[A-Z_]*(SERVICE_ROLE|SECRET|PRIVATE)/.test(f.text)).map((f) => f.path);
    expect(publicSecrets).toEqual([]);
  });
});

describe("lib/supabase/server createClient (fail closed)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function load() {
    vi.resetModules();
    return import("@/lib/supabase/server");
  }

  it("refuses to build a client without the service-role key, naming the variable but not any value", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-value-must-not-be-used");
    const { createClient, SupabaseConfigError } = await load();
    let thrown: unknown;
    try {
      createClient();
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(SupabaseConfigError);
    expect((thrown as Error).message).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect((thrown as Error).message).not.toContain("anon-value-must-not-be-used");
    expect((thrown as Error).message).not.toContain("http://supabase.test");
  });

  it("refuses without the URL", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-secret-value");
    const { createClient } = await load();
    expect(() => createClient()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(() => createClient()).not.toThrow(/service-secret-value/);
  });

  it("refuses to run in a browser context", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-secret-value");
    vi.stubGlobal("window", {});
    const { createClient } = await load();
    expect(() => createClient()).toThrow(/cannot be used in the browser/);
  });

  it("builds a client when configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-secret-value");
    const { createClient } = await load();
    expect(typeof createClient().from).toBe("function");
  });
});
