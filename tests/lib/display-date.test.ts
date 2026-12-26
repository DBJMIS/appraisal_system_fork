import { describe, expect, it } from "vitest";
import { formatDisplayDate } from "@/lib/display-date";

describe("formatDisplayDate", () => {
  it("formats a calendar date as day, short month and year", () => {
    expect(formatDisplayDate("2026-12-25")).toBe("25 Dec 2026");
    expect(formatDisplayDate("2026-01-01")).toBe("1 Jan 2026");
  });

  it("does not shift a date-only value across midnight in any time zone", () => {
    expect(formatDisplayDate("2026-12-31")).toBe("31 Dec 2026");
    expect(formatDisplayDate("2026-01-01")).toBe("1 Jan 2026");
  });

  it("keeps a local timestamp near midnight on the viewer's calendar day", () => {
    const late = new Date(2026, 11, 25, 23, 30, 0);
    const early = new Date(2026, 11, 26, 0, 30, 0);
    expect(formatDisplayDate(late.toISOString())).toBe("25 Dec 2026");
    expect(formatDisplayDate(early.toISOString())).toBe("26 Dec 2026");
  });

  it("returns an em dash when the value is missing", () => {
    expect(formatDisplayDate(null)).toBe("—");
    expect(formatDisplayDate("")).toBe("—");
  });
});
