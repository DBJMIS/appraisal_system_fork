import { describe, expect, it } from "vitest";
import { cycleNameFromFiscalYear } from "@/lib/midyear-config";

describe("cycleNameFromFiscalYear", () => {
  it("prefixes a fiscal year that does not already start with FY", () => {
    expect(cycleNameFromFiscalYear("2026")).toBe("FY 2026");
    expect(cycleNameFromFiscalYear("UAT-2041")).toBe("FY UAT-2041");
  });

  it("does not store FY twice when the entry already starts with FY", () => {
    expect(cycleNameFromFiscalYear("FY 2026")).toBe("FY 2026");
    expect(cycleNameFromFiscalYear("FY2026")).toBe("FY2026");
    expect(cycleNameFromFiscalYear("fy 2026")).toBe("fy 2026");
  });
});
