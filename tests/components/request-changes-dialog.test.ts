import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const source = fs.readFileSync(path.join(process.cwd(), "components/appraisal/AppraisalTabs.tsx"), "utf8");

describe("Request Changes dialog", () => {
  it("labels the confirm button Request changes", () => {
    expect(source).toContain('requestChangesSubmitting ? "Submitting…" : "Request changes"');
    expect(source).not.toContain('requestChangesSubmitting ? "Submitting…" : "OK"');
  });
});
