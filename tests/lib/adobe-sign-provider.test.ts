import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdobeSignConfigError,
  buildAgreementState,
  cancelAgreement,
  createAgreement,
  getAgreementState,
  lifecycleFromStatus,
} from "@/lib/adobe-sign";

const members = (sets: { email: string; status?: string }[]) => ({
  participantSets: sets.map((s, i) => ({ order: i + 1, status: s.status, memberInfos: [{ email: s.email }] })),
});

describe("lifecycleFromStatus", () => {
  it.each([
    ["SIGNED", "SIGNED"],
    ["OUT_FOR_SIGNATURE", "OUT_FOR_SIGNATURE"],
    ["WAITING_FOR_COUNTER_SIGNATURE", "OUT_FOR_SIGNATURE"],
    ["CANCELLED", "CANCELLED"],
    ["RECALLED", "CANCELLED"],
    ["EXPIRED", "EXPIRED"],
    ["REJECTED", "DECLINED"],
  ])("%s → %s", (raw, expected) => {
    expect(lifecycleFromStatus(raw)).toBe(expected);
  });

  it.each(["NOT_SIGNED", "UNSIGNED_DRAFT", "", "AUTHORING", "ARCHIVED"])(
    "never treats an unfamiliar status (%s) as signed",
    (raw) => {
      expect(lifecycleFromStatus(raw)).not.toBe("SIGNED");
    }
  );
});

describe("buildAgreementState", () => {
  it("takes signature times from Adobe's own events, earliest first, and never invents them", () => {
    const state = buildAgreementState(
      { status: "OUT_FOR_SIGNATURE" },
      members([{ email: "Emp@Example.test" }, { email: "mgr@example.test" }, { email: "hod@example.test" }]),
      {
        events: [
          { type: "EMAIL_VIEWED", date: "2026-03-01T09:00:00Z", participantEmail: "emp@example.test" },
          { type: "ESIGNED", date: "2026-03-02T10:00:00Z", participantEmail: "emp@example.test" },
          { type: "ESIGNED", date: "2026-03-01T10:00:00Z", participantEmail: "EMP@example.test" },
        ],
      }
    );
    expect(state.lifecycle).toBe("OUT_FOR_SIGNATURE");
    expect(state.participants).toEqual([
      { order: 1, email: "emp@example.test", completed: true, completedAt: "2026-03-01T10:00:00Z" },
      { order: 2, email: "mgr@example.test", completed: false, completedAt: null },
      { order: 3, email: "hod@example.test", completed: false, completedAt: null },
    ]);
  });

  it("marks a participant complete from Adobe's participant status even when no event time is available", () => {
    const state = buildAgreementState({ status: "SIGNED" }, members([{ email: "emp@example.test", status: "COMPLETED" }]), { events: [] });
    expect(state.participants[0]).toMatchObject({ completed: true, completedAt: null });
  });

  it("reports a cancelled agreement with a REJECTED event as declined, with the provider's decline details", () => {
    const state = buildAgreementState(
      { status: "CANCELLED" },
      members([{ email: "emp@example.test" }]),
      { events: [{ type: "REJECTED", date: "2026-03-03T08:00:00Z", participantEmail: "emp@example.test", comment: "Scores wrong" }] }
    );
    expect(state.lifecycle).toBe("DECLINED");
    expect(state.decline).toEqual({ email: "emp@example.test", reason: "Scores wrong", at: "2026-03-03T08:00:00Z" });
  });
});

describe("Adobe Sign operations", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("fails closed without an integration key: no request is sent with an empty Bearer token", async () => {
    vi.stubEnv("ADOBE_SIGN_INTEGRATION_KEY", "");
    await expect(getAgreementState("adobe-1")).rejects.toBeInstanceOf(AdobeSignConfigError);
    await expect(cancelAgreement("adobe-1", "x")).rejects.toBeInstanceOf(AdobeSignConfigError);
    await expect(
      createAgreement({ transientDocumentId: "t", agreementName: "n", signers: [{ email: "e@x.test", name: "E" }] })
    ).rejects.toBeInstanceOf(AdobeSignConfigError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads agreement, members and events with the configured key and shard", async () => {
    vi.stubEnv("ADOBE_SIGN_INTEGRATION_KEY", "test-key");
    vi.stubEnv("ADOBE_SIGN_API_BASE", "https://api.test.adobesign.com/api/rest/v6/");
    fetchMock.mockImplementation(async (url: string) => {
      const body = url.endsWith("/members")
        ? members([{ email: "emp@example.test", status: "COMPLETED" }])
        : url.endsWith("/events")
          ? { events: [{ type: "ESIGNED", date: "2026-03-01T10:00:00Z", participantEmail: "emp@example.test" }] }
          : { status: "SIGNED" };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const state = await getAgreementState("adobe-1");
    expect(state.lifecycle).toBe("SIGNED");
    expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual([
      "https://api.test.adobesign.com/api/rest/v6/agreements/adobe-1",
      "https://api.test.adobesign.com/api/rest/v6/agreements/adobe-1/events",
      "https://api.test.adobesign.com/api/rest/v6/agreements/adobe-1/members",
    ]);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer test-key");
  });

  it("keeps only Adobe's error code in error messages, never the response body", async () => {
    vi.stubEnv("ADOBE_SIGN_INTEGRATION_KEY", "test-key");
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ code: "INVALID_AGREEMENT_ID", message: "participant someone@example.test" }), { status: 404 })
    );
    const err = await getAgreementState("adobe-1").catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("INVALID_AGREEMENT_ID");
    expect((err as Error).message).not.toContain("someone@example.test");
  });
});
