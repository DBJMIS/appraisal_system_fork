import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = join(__dirname, "..", "..");

function sourceFiles(): { path: string; text: string }[] {
  const files: { path: string; text: string }[] = [];
  for (const dir of ["app", "lib", "components"]) {
    const entries = readdirSync(join(ROOT, dir), { recursive: true }) as string[];
    for (const entry of entries) {
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      const full = join(ROOT, dir, entry);
      files.push({ path: relative(ROOT, full).split(sep).join("/"), text: readFileSync(full, "utf8") });
    }
  }
  return files;
}

const files = sourceFiles();
const WEBHOOK_ROUTES = ["app/api/webhooks/adobe-sign/route.ts", "app/api/webhooks/adobe-sign-v2/route.ts"];

describe("e-signature consolidation guards", () => {
  it("every Adobe Sign webhook URL delegates to the single verified handler and does nothing else", () => {
    for (const path of WEBHOOK_ROUTES) {
      const text = files.find((f) => f.path === path)?.text ?? "";
      expect(text, path).toMatch(/from "@\/lib\/adobe-sign-webhook"/);
      expect(text, path).not.toMatch(/supabase|from "@\/lib\/adobe-sign"|console\./);
    }
    const otherWebhooks = files.filter(
      (f) => f.path.startsWith("app/api/webhooks/") && /adobe/i.test(f.path) && !WEBHOOK_ROUTES.includes(f.path)
    );
    expect(otherWebhooks.map((f) => f.path)).toEqual([]);
  });

  it("only the lifecycle service and the submit route's compensation call the provider's state-changing operations", () => {
    const callers = files
      .filter((f) => /\b(getAgreementState|cancelAgreement|downloadSignedPDF)\(/.test(f.text))
      .map((f) => f.path)
      .sort();
    expect(callers).toEqual([
      "app/api/appraisals/[id]/signoff/submit/route.ts",
      "lib/adobe-sign.ts",
      "lib/signoff-agreements.ts",
    ]);
  });

  it("nothing writes HR_REVIEW to an appraisal directly; it goes through transitionStatus", () => {
    const offenders = files
      .filter((f) => /\.from\("appraisals"\)[\s\S]{0,80}\.update\(\{\s*status:\s*"HR_REVIEW"/.test(f.text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("agreement signature times are never stamped with the current time", () => {
    for (const path of ["lib/signoff-agreements.ts", "app/api/appraisals/[id]/check-adobe-status/route.ts"]) {
      const text = files.find((f) => f.path === path)?.text ?? "";
      expect(text, path).not.toMatch(/_signed_at[^\n]*(new Date\(\)|\bnow\b)/);
    }
  });
});
