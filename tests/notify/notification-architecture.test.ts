import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { FakeSupabase } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getCurrentUser: vi.fn(),
  sendEmailViaGraph: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isPlaceholderUser: (u: { id?: string } | null) => u?.id === "placeholder-user-id",
}));
vi.mock("@/lib/email", () => ({ sendEmailViaGraph: mocks.sendEmailViaGraph }));

import { createNotificationForEmployeeId } from "@/lib/notifications/create";
import { dispatchWorkflowEvent } from "@/lib/notify/dispatch";
import { NOTIFICATION_MATRIX, TRANSITION_EVENTS, WORKFLOW_EVENTS, EVENT_TO_STATUS } from "@/lib/notify/matrix";
import { sweepMissedNotifications, SWEEP_GRACE_MINUTES } from "@/lib/notify/sweep";
import { deliverReminder, type DeliveryRow } from "@/lib/appraisal-reminder-delivery";
import { EVENT_EMAIL_KINDS, EVENT_EMAIL_TEMPLATES } from "@/lib/email-templates";
import { GET as LIST } from "@/app/api/notifications/route";
import { GET as COUNT } from "@/app/api/notifications/count/route";
import { POST as READ_ONE } from "@/app/api/notifications/[id]/read/route";
import { POST as READ_ALL } from "@/app/api/notifications/read-all/route";
import { POST as WINDOW_NOTICES } from "@/app/api/admin/midyear/window-notices/route";

/** Unique indexes as PostgreSQL applies them: rows with a NULL in the key never clash (partial unique indexes). */
class SqlFake extends FakeSupabase {
  constructor(tables: Record<string, Record<string, unknown>[]>, private keys: Record<string, string[][]>) {
    super(tables, keys);
  }
  override violatesUnique(table: string, candidate: Record<string, unknown>, ignore?: Record<string, unknown>): string | null {
    for (const cols of this.keys[table] ?? []) {
      if (cols.some((c) => candidate[c] == null)) continue;
      if (this.tables[table].some((r) => r !== ignore && cols.every((c) => r[c] === candidate[c]))) {
        return `duplicate key value violates unique constraint (${cols.join(", ")})`;
      }
    }
    return null;
  }
}

const NOW = new Date("2026-09-15T15:00:00Z");
const HR_USER = "11111111-1111-4111-8111-111111111111";
const APPRAISAL = { id: "a-1", employee_id: "emp-1", manager_employee_id: "mgr-1", cycle_id: "c-1" };

let db: SqlFake;

function seed(overrides: { status?: string; employees?: Record<string, unknown>[] } = {}) {
  db = new SqlFake(
    {
      appraisals: [{ ...APPRAISAL, status: overrides.status ?? "PENDING_APPROVAL", review_type: "ANNUAL" }],
      appraisal_cycles: [{ id: "c-1", name: "FY 2026/27", fiscal_year: "2026", end_date: "2027-03-31", status: "open" }],
      employees: overrides.employees ?? [
        { employee_id: "emp-1", full_name: "Jane Employee", email: "jane@example.test", is_active: true },
        { employee_id: "mgr-1", full_name: "Mark Manager", email: "mark@example.test", is_active: true },
        { employee_id: "emp-2", full_name: "Other Person", email: "other@example.test", is_active: true },
      ],
      // Ordinary employees have no app_users row; only HR does.
      app_users: [{ id: HR_USER, email: "hr@example.test", role: "hr", roles: ["hr"], is_active: true, employee_id: "hr-1" }],
      app_notifications: [],
      appraisal_notification_deliveries: [],
      appraisal_timeline: [],
      notification_outbox_state: [{ id: true, sweep_from: "2026-09-01T00:00:00Z", last_swept_at: null }],
      check_ins: [],
    },
    {
      app_notifications: [
        ["recipient_employee_id", "dedupe_key"],
        ["user_id", "dedupe_key"],
      ],
      appraisal_notification_deliveries: [["appraisal_id", "recipient_employee_id", "reminder_key"]],
    }
  );
  mocks.createClient.mockReturnValue(db);
}

const dispatchReturn = (reason = "Targets are too vague") =>
  dispatchWorkflowEvent(
    db as never,
    "WORKPLAN_RETURNED",
    {
      appraisal: APPRAISAL,
      inApp: ["emp-1"],
      email: [{ employeeId: "emp-1", role: "employee" }],
      title: "Work plan returned for changes",
      body: `The work plan was returned for changes: ${reason}`,
    },
    NOW
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://appraisals.example.test");
  mocks.sendEmailViaGraph.mockResolvedValue({ success: true });
  seed();
});
afterEach(() => vi.unstubAllEnvs());

describe("in-app notifications for employees without app accounts (F-15 / R-23)", () => {
  it("are stored against the employee id; no app_users row is needed or created", async () => {
    expect(await createNotificationForEmployeeId("emp-1", { type: "appraisal.reminder", title: "T", body: "B" })).toBe("created");
    expect(db.tables.app_notifications).toEqual([expect.objectContaining({ recipient_employee_id: "emp-1", title: "T" })]);
    expect(db.tables.app_notifications[0].user_id).toBeUndefined();
    expect(db.tables.app_users).toHaveLength(1);
  });

  it("before migration 0085 they fall back to the employee's app account, or are skipped without one", async () => {
    const realFrom = db.from.bind(db);
    vi.spyOn(db, "from").mockImplementation((table: string) => {
      const q = realFrom(table);
      if (table !== "app_notifications") return q;
      const insert = q.insert.bind(q);
      q.insert = (payload: Record<string, unknown> | Record<string, unknown>[]) => {
        if (!Array.isArray(payload) && "recipient_employee_id" in payload) {
          return { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "42703", message: 'column "recipient_employee_id" does not exist' } }).then(ok) } as never;
        }
        return insert(payload);
      };
      return q;
    });
    expect(await createNotificationForEmployeeId("emp-1", { type: "appraisal.reminder", title: "T", body: "B" })).toBe("skipped");
    expect(await createNotificationForEmployeeId("hr-1", { type: "appraisal.reminder", title: "T", body: "B" })).toBe("created");
    expect(db.tables.app_notifications).toEqual([expect.objectContaining({ user_id: HR_USER })]);
  });
});

describe("notification routes are scoped to the signed-in person", () => {
  beforeEach(() => {
    db.tables.app_notifications.push(
      { id: "n-own", recipient_employee_id: "emp-1", title: "Mine", read_at: null, created_at: "2026-09-02T10:00:00Z" },
      { id: "n-other", recipient_employee_id: "emp-2", title: "Not mine", read_at: null, created_at: "2026-09-03T10:00:00Z" },
      { id: "n-hr", user_id: HR_USER, title: "HR queue", read_at: null, created_at: "2026-09-04T10:00:00Z" },
      { id: "n-hr-own", recipient_employee_id: "hr-1", title: "HR as employee", read_at: null, created_at: "2026-09-01T10:00:00Z" }
    );
  });
  const req = (url = "http://localhost/api/notifications") => new Request(url);

  it("an employee without an app account lists and counts only their own notifications", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "emp-1", employee_id: "emp-1", roles: ["employee"] });
    const list = await (await LIST(req())).json();
    expect(list.notifications.map((n: { id: string }) => n.id)).toEqual(["n-own"]);
    expect(await (await COUNT()).json()).toEqual({ count: 1 });
  });

  it("HR sees account notifications and their own employee notifications, newest first, without double counting", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: HR_USER, employee_id: "hr-1", roles: ["hr"] });
    const list = await (await LIST(req())).json();
    expect(list.notifications.map((n: { id: string }) => n.id)).toEqual(["n-hr", "n-hr-own"]);
    expect(await (await COUNT()).json()).toEqual({ count: 2 });
  });

  it("marking read never touches another employee's notification", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "emp-1", employee_id: "emp-1", roles: ["employee"] });
    expect((await READ_ONE(req(), { params: Promise.resolve({ id: "n-other" }) })).status).toBe(200);
    expect(db.tables.app_notifications.find((n) => n.id === "n-other")!.read_at).toBeNull();
    await READ_ONE(req(), { params: Promise.resolve({ id: "n-own" }) });
    expect(db.tables.app_notifications.find((n) => n.id === "n-own")!.read_at).not.toBeNull();
    await READ_ALL();
    expect(db.tables.app_notifications.filter((n) => n.read_at).map((n) => n.id)).toEqual(["n-own"]);
  });

  it("a session with no identity is refused", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await LIST(req())).status).toBe(401);
    expect(await (await COUNT()).json()).toEqual({ count: 0 });
  });
});

describe("dispatcher", () => {
  it("delivers once per recipient per event, however often it is called", async () => {
    db.tables.appraisal_timeline.push({ id: "t-1", appraisal_id: "a-1", from_status: "PENDING_APPROVAL", to_status: "DRAFT", changed_at: "2026-09-15T14:59:00Z" });
    db.tables.appraisals[0].status = "DRAFT";
    const first = await dispatchReturn();
    const second = await dispatchReturn();
    expect(first.dedupeKey).toBe("WORKPLAN_RETURNED:T:t-1");
    expect(first.email).toEqual({ "emp-1": "SENT" });
    expect(second.inApp).toEqual({ "emp-1": "duplicate" });
    expect(second.email).toEqual({ "emp-1": "QUEUED_ALREADY" });
    expect(db.tables.app_notifications).toHaveLength(1);
    expect(db.tables.appraisal_notification_deliveries).toHaveLength(1);
    expect(mocks.sendEmailViaGraph).toHaveBeenCalledTimes(1);
  });

  it("a new transition of the same kind is a new event", async () => {
    db.tables.appraisals[0].status = "DRAFT";
    db.tables.appraisal_timeline.push({ id: "t-1", appraisal_id: "a-1", from_status: "PENDING_APPROVAL", to_status: "DRAFT", changed_at: "2026-09-10T10:00:00Z" });
    await dispatchReturn();
    db.tables.appraisal_timeline.push({ id: "t-2", appraisal_id: "a-1", from_status: "PENDING_APPROVAL", to_status: "DRAFT", changed_at: "2026-09-15T14:00:00Z" });
    await dispatchReturn();
    expect(db.tables.app_notifications.map((n) => n.dedupe_key)).toEqual(["WORKPLAN_RETURNED:T:t-1", "WORKPLAN_RETURNED:T:t-2"]);
    expect(mocks.sendEmailViaGraph).toHaveBeenCalledTimes(2);
  });

  it("emails link to the app and never carry the reason, which stays in-app", async () => {
    db.tables.appraisals[0].status = "DRAFT";
    await dispatchWorkflowEvent(
      db as never,
      "WORKPLAN_RETURNED",
      { appraisal: APPRAISAL, inApp: ["emp-1"], email: [{ employeeId: "emp-1", role: "employee" }], ref: "x", title: "Returned", body: "Returned: salary concerns" },
      NOW
    );
    const mail = mocks.sendEmailViaGraph.mock.calls[0][0] as { to: string; subject: string; textContent: string; htmlContent: string };
    expect(mail.to).toBe("jane@example.test");
    expect(mail.textContent).toContain("https://appraisals.example.test/appraisals/a-1");
    expect(`${mail.subject} ${mail.textContent} ${mail.htmlContent}`).not.toMatch(/salary/);
    expect(db.tables.app_notifications[0].body).toBe("Returned: salary concerns");
  });

  it("a failed send never throws, is recorded with a code and retried later", async () => {
    db.tables.appraisals[0].status = "DRAFT";
    mocks.sendEmailViaGraph.mockResolvedValueOnce({ success: false, error: "Graph sendMail failed (503): unavailable" });
    const result = await dispatchWorkflowEvent(
      db as never,
      "WORKPLAN_RETURNED",
      { appraisal: APPRAISAL, inApp: ["emp-1"], email: [{ employeeId: "emp-1", role: "employee" }], ref: "x", title: "Returned", body: "b" },
      NOW
    );
    expect(result.email).toEqual({ "emp-1": "RETRY" });
    const row = db.tables.appraisal_notification_deliveries[0];
    expect(row).toMatchObject({ status: "FAILED", attempt_count: 1 });
    expect(row.error_code).toMatch(/^[A-Z0-9_]+$/);
    expect(row.next_retry_at).toBeTruthy();

    const later = new Date(new Date(String(row.next_retry_at)).getTime() + 1000);
    expect(await deliverReminder(db as never, { ...row } as unknown as DeliveryRow, later)).toBe("SENT");
    expect(db.tables.appraisal_notification_deliveries[0]).toMatchObject({ status: "SENT", attempt_count: 2 });
    expect(db.tables.app_notifications).toHaveLength(1);
  });

  it("an in-app or database failure never throws to the caller", async () => {
    vi.spyOn(db, "from").mockImplementation(() => {
      throw new Error("database down");
    });
    await expect(dispatchReturn()).resolves.toMatchObject({ event: "WORKPLAN_RETURNED" });
  });

  it("HR events reach active HR accounts in-app", async () => {
    db.tables.app_users.push({ id: "22222222-2222-4222-8222-222222222222", role: "hr", roles: ["hr"], is_active: false });
    await dispatchWorkflowEvent(db as never, "READY_FOR_HR", { appraisal: APPRAISAL, inApp: [], hr: true, ref: "T:x", title: "Ready", body: "b" }, NOW);
    expect(db.tables.app_notifications).toEqual([expect.objectContaining({ user_id: HR_USER, dedupe_key: "READY_FOR_HR:T:x" })]);
    expect(mocks.sendEmailViaGraph).not.toHaveBeenCalled();
  });

  it("in-app-only events never queue email, even if a caller asks", async () => {
    db.tables.appraisals[0].status = "COMPLETE";
    await dispatchWorkflowEvent(
      db as never,
      "COMPLETED",
      { appraisal: APPRAISAL, inApp: ["emp-1"], email: [{ employeeId: "emp-1", role: "employee" }], ref: "x", title: "Done", body: "b" },
      NOW
    );
    expect(db.tables.appraisal_notification_deliveries).toHaveLength(0);
    expect(mocks.sendEmailViaGraph).not.toHaveBeenCalled();
  });
});

describe("delivery re-checks the recipient and the appraisal before each attempt", () => {
  const queue = async (status: string, role: "employee" | "manager", employeeId: string) => {
    db.tables.appraisals[0].status = status;
    mocks.sendEmailViaGraph.mockResolvedValueOnce({ success: false, error: "Graph sendMail failed (503): x" });
    await dispatchWorkflowEvent(
      db as never,
      role === "manager" ? "SELF_ASSESSMENT_SUBMITTED" : "WORKPLAN_RETURNED",
      { appraisal: APPRAISAL, inApp: [employeeId], email: [{ employeeId, role }], ref: "x", title: "t", body: "b" },
      NOW
    );
    return db.tables.appraisal_notification_deliveries[0];
  };
  const retry = (row: Record<string, unknown>) =>
    deliverReminder(db as never, { ...row } as unknown as DeliveryRow, new Date(NOW.getTime() + 3_600_000));

  it("skips a deactivated (departed) employee", async () => {
    const row = await queue("DRAFT", "employee", "emp-1");
    db.tables.employees[0].is_active = false;
    expect(await retry(row)).toBe("SKIPPED");
    expect(db.tables.appraisal_notification_deliveries[0]).toMatchObject({ status: "SKIPPED", error_code: "RECIPIENT_INACTIVE" });
  });

  it("follows reassignment: the previous supervisor is not emailed", async () => {
    const row = await queue("MANAGER_REVIEW", "manager", "mgr-1");
    db.tables.appraisals[0].manager_employee_id = "mgr-2";
    expect(await retry(row)).toBe("SKIPPED");
    expect(db.tables.appraisal_notification_deliveries[0].error_code).toBe("RECIPIENT_CHANGED");
  });

  it("does not ask for an action that is no longer needed", async () => {
    const row = await queue("DRAFT", "employee", "emp-1");
    db.tables.appraisals[0].status = "PENDING_APPROVAL";
    expect(await retry(row)).toBe("SKIPPED");
    expect(db.tables.appraisal_notification_deliveries[0].error_code).toBe("NO_LONGER_REQUIRED");
  });

  it("never emails about a cancelled appraisal", async () => {
    const row = await queue("DRAFT", "employee", "emp-1");
    db.tables.appraisals[0].status = "CANCELLED";
    expect(await retry(row)).toBe("SKIPPED");
  });
});

describe("timeline sweep rebuilds missed notifications", () => {
  const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

  it("dispatches a transition the request did not notify, once", async () => {
    db.tables.appraisals[0].status = "MANAGER_REVIEW";
    db.tables.appraisal_timeline.push({ id: "t-9", appraisal_id: "a-1", from_status: "SELF_ASSESSMENT", to_status: "MANAGER_REVIEW", changed_at: minutesAgo(30) });
    expect(await sweepMissedNotifications(db as never, NOW)).toMatchObject({ checked: 1, dispatched: 1 });
    await sweepMissedNotifications(db as never, NOW);
    expect(db.tables.app_notifications).toEqual([expect.objectContaining({ recipient_employee_id: "mgr-1", dedupe_key: "SELF_ASSESSMENT_SUBMITTED:T:t-9" })]);
    expect(db.tables.appraisal_notification_deliveries).toHaveLength(1);
    expect(mocks.sendEmailViaGraph).toHaveBeenCalledTimes(1);
    expect(db.tables.notification_outbox_state[0].last_swept_at).toBe(NOW.toISOString());
  });

  it("does not duplicate a notification the route already sent", async () => {
    db.tables.appraisals[0].status = "MANAGER_REVIEW";
    db.tables.appraisal_timeline.push({ id: "t-9", appraisal_id: "a-1", from_status: "SELF_ASSESSMENT", to_status: "MANAGER_REVIEW", changed_at: minutesAgo(30) });
    await dispatchWorkflowEvent(
      db as never,
      "SELF_ASSESSMENT_SUBMITTED",
      { appraisal: APPRAISAL, inApp: ["mgr-1"], email: [{ employeeId: "mgr-1", role: "manager" }], title: "Appraisal submitted", body: "Jane submitted" },
      NOW
    );
    await sweepMissedNotifications(db as never, NOW);
    expect(db.tables.app_notifications).toHaveLength(1);
    expect(mocks.sendEmailViaGraph).toHaveBeenCalledTimes(1);
  });

  it("leaves recent transitions to their request, ignores old ones and those before the deployment marker", async () => {
    db.tables.appraisal_timeline.push(
      { id: "t-new", appraisal_id: "a-1", from_status: "HR_REVIEW", to_status: "COMPLETE", changed_at: minutesAgo(SWEEP_GRACE_MINUTES - 1) },
      { id: "t-old", appraisal_id: "a-1", from_status: "HR_REVIEW", to_status: "COMPLETE", changed_at: minutesAgo(60 * 49) }
    );
    db.tables.notification_outbox_state[0].sweep_from = minutesAgo(120);
    db.tables.appraisal_timeline.push({ id: "t-pre", appraisal_id: "a-1", from_status: "HR_REVIEW", to_status: "COMPLETE", changed_at: minutesAgo(180) });
    expect(await sweepMissedNotifications(db as never, NOW)).toMatchObject({ checked: 0, dispatched: 0 });
    expect(db.tables.app_notifications).toHaveLength(0);
  });

  it("does nothing before migration 0085", async () => {
    delete (db.tables as Record<string, unknown>).notification_outbox_state;
    const realFrom = db.from.bind(db);
    vi.spyOn(db, "from").mockImplementation((table: string) => {
      if (table === "notification_outbox_state") {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: "42P01", message: "relation does not exist" } }) }) }) } as never;
      }
      return realFrom(table);
    });
    expect(await sweepMissedNotifications(db as never, NOW)).toEqual({ checked: 0, dispatched: 0, skipped: "not_installed" });
  });
});

describe("matrix", () => {
  it("documents every event fully and maps each email to a template", () => {
    for (const event of WORKFLOW_EVENTS) {
      const e = NOTIFICATION_MATRIX[event];
      for (const field of ["label", "trigger", "inAppRecipients", "dedupe", "confidentiality"] as const) expect(e[field], `${event}.${field}`).toBeTruthy();
      expect(Boolean(e.email), `${event} email recipients`).toBe(Boolean(e.emailRecipients));
      if (e.email) expect(EVENT_EMAIL_TEMPLATES[e.email], event).toBeDefined();
    }
    const used = new Set(WORKFLOW_EVENTS.map((e) => NOTIFICATION_MATRIX[e].email).filter(Boolean));
    expect([...EVENT_EMAIL_KINDS].filter((k) => !used.has(k))).toEqual([]);
    expect(WORKFLOW_EVENTS.length).toBeGreaterThanOrEqual(19);
  });

  it("the sweep and the routes agree on each transition's event", () => {
    for (const [transition, event] of Object.entries(TRANSITION_EVENTS)) {
      expect(EVENT_TO_STATUS[event], event).toBe(transition.split(">")[1]);
    }
  });

  it("no event email template contains a placeholder for reasons, comments or scores", () => {
    const ctx = {
      appraisalId: "a-1",
      employeeName: "Jane",
      managerName: "Mark",
      cycleName: "FY",
      fiscalYear: "FY 2026/27",
      reviewType: "Annual",
      status: "Draft",
      dueDate: "31 Mar 2027",
      appUrl: "https://appraisals.example.test",
      recipientName: "Jane",
    };
    for (const kind of EVENT_EMAIL_KINDS) {
      const c = EVENT_EMAIL_TEMPLATES[kind].content(ctx);
      expect(c.body.join(" "), kind).not.toMatch(/reason|comment|score|rating|grade/i);
    }
  });
});

describe("scheduled job authentication", () => {
  const post = (headers: Record<string, string>) =>
    WINDOW_NOTICES(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" }) as never);

  it("window notices accept the secret by either header and refuse a wrong one even with an HR session", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    db.tables.midyear_window_notices = [];
    mocks.getCurrentUser.mockResolvedValue({ id: HR_USER, roles: ["hr"] });
    expect((await post({ "x-cron-secret": "wrong" })).status).toBe(401);
    expect((await post({ authorization: "Bearer s3cret" })).status).toBe(200);
    expect((await post({ "x-cron-secret": "s3cret" })).status).toBe(200);
  });

  it("an unset secret never authenticates a scheduler call", async () => {
    vi.stubEnv("CRON_SECRET", "");
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await post({ "x-cron-secret": "" })).status).toBe(401);
    expect((await post({ authorization: "Bearer anything" })).status).toBe(401);
  });
});

describe("one delivery path", () => {
  const ROOT = join(__dirname, "..", "..");
  const files = (dir: string): string[] =>
    readdirSync(join(ROOT, dir)).flatMap((name) => {
      const rel = `${dir}/${name}`;
      return statSync(join(ROOT, rel)).isDirectory() ? files(rel) : /\.(ts|tsx)$/.test(name) ? [rel] : [];
    });

  it("only the ledger and the listed non-workflow senders call Microsoft Graph", () => {
    const callers = [...files("app"), ...files("lib")].filter((f) => /sendEmailViaGraph\(/.test(readFileSync(join(ROOT, f), "utf8")));
    expect(callers.sort()).toEqual(
      [
        "lib/appraisal-reminder-delivery.ts", // the delivery ledger: every workflow email and reminder
        "lib/email.ts", // the Graph client itself
        "lib/notifications.ts", // sendEmail: informal check-in emails only (docs/notification-matrix.md)
        "app/api/admin/test-email/route.ts", // admin connectivity test to a typed address
        "lib/feedback-email.ts", // 360 feedback invitations: separate module, not part of the appraisal workflow
      ].sort()
    );
  });

  it("workflow events no longer email directly", () => {
    const direct = [...files("app"), ...files("lib")].filter((f) => /\bnotify(Manager|Employee|HR)\(/.test(readFileSync(join(ROOT, f), "utf8")));
    expect(direct).toEqual([]);
  });
});
