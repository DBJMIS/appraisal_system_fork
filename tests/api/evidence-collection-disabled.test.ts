import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));

import { POST as GENERATE } from "@/app/api/evidence/generate-suggestions/route";
import { POST as EMAIL } from "@/app/api/evidence/collect/email/route";
import { POST as CALENDAR } from "@/app/api/evidence/collect/calendar/route";
import { POST as SHAREPOINT } from "@/app/api/evidence/collect/sharepoint/route";

afterEach(() => vi.unstubAllEnvs());

const post = (path: string) =>
  new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ employeeId: "emp-1", appraisalId: "a-1", reviewStart: "2026-04-01", reviewEnd: "2027-03-31" }),
  });

describe("evidence collection is off until it is approved", () => {
  it.each([
    ["/api/evidence/generate-suggestions", GENERATE],
    ["/api/evidence/collect/email", EMAIL],
    ["/api/evidence/collect/calendar", CALENDAR],
    ["/api/evidence/collect/sharepoint", SHAREPOINT],
  ] as const)("refuses %s without calling Microsoft Graph", async (path, handler) => {
    vi.stubEnv("EVIDENCE_COLLECTION_ENABLED", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await handler(post(path));
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "EVIDENCE_COLLECTION_DISABLED" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
