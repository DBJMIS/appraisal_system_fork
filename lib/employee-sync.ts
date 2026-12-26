/**
 * The one employee synchronisation from Dynamics 365 (xrm1_employees) into `employees`, used by the manual HR/Admin
 * route and the scheduled route.
 *
 * - One run at a time: claim_employee_sync_run (0085) takes an advisory lock, interrupts runs with no heartbeat
 *   and refuses while another run is active.
 * - Every page is fetched (with retries) before anything is written. A failed or truncated response writes
 *   nothing and deactivates nobody.
 * - Unchanged employees are not rewritten; a failed write fails the run and deactivates nobody.
 * - A deactivation larger than the guard is held for HR to confirm.
 * - Missing supervisor or organisation data is recorded as a warning (an HR exception), never repaired here.
 * - Nothing here reassigns supervisors, cancels appraisals or creates appraisals.
 */
import type { AxiosError } from "axios";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createDataverseApiClient } from "@/lib/dynamics-sync";
import type { EmployeeSyncDetails, SyncDetailPerson } from "@/lib/employee-sync-details";
import { selectAllRows } from "@/lib/reporting/population";

export type SyncTrigger = "cron" | "manual";

export type DynamicsEmployeeRow = {
  xrm1_employeeid?: string | null;
  _xrm1_employee_user_id_value?: string | null;
  xrm1_fullname?: string | null;
  emailaddress?: string | null;
  xrm1_job_title?: string | null;
  _dbjhr_divisions_value?: string | null;
  _xrm1_employee_department_id_value?: string | null;
  _xrm1_manager_employee_id_value?: string | null;
  statecode?: number | null;
};

export type XrmEmployeeODataPage = { value?: DynamicsEmployeeRow[]; "@odata.nextLink"?: string };

export type SyncWarningCode =
  | "MISSING_SUPERVISOR"
  | "SUPERVISOR_NOT_ACTIVE"
  | "MISSING_DIVISION"
  | "MISSING_DEPARTMENT"
  | "DEACTIVATION_HELD";

export interface SyncWarning {
  code: SyncWarningCode;
  employee_id?: string;
  full_name?: string | null;
  count?: number;
}

export const SYNC_PAGE_SIZE = 500;
export const SYNC_MAX_PAGES = 200;
export const SYNC_FETCH_ATTEMPTS = 3;
export const SYNC_STALE_MINUTES = 30;
/** A run may deactivate at most max(floor, ratio × active employees) without HR confirmation. */
export const DEACTIVATION_GUARD_FLOOR = 5;
export const DEACTIVATION_GUARD_RATIO = 0.1;

const DBJ_DOMAIN = "@dbankjm.com";
const SELECT =
  "xrm1_employeeid,_xrm1_employee_user_id_value,xrm1_fullname,emailaddress,xrm1_job_title,_dbjhr_divisions_value," +
  "_xrm1_employee_department_id_value,_xrm1_manager_employee_id_value,statecode";
const FIRST_PAGE = `/xrm1_employees?$select=${SELECT}&$filter=statecode eq 0`;
const PREFER = `odata.include-annotations="OData.Community.Display.V1.FormattedValue",odata.maxpagesize=${SYNC_PAGE_SIZE}`;
const MISSING_COLUMN_CODES = new Set(["PGRST204", "42703"]);
const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);
const OPTIONAL_LOG_COLUMNS = ["details", "warnings", "source_count", "pages_fetched", "heartbeat_at"] as const;

type EmployeeUpsertRow = {
  employee_id: string;
  full_name: string | null;
  email: string | null;
  job_title: string | null;
  division_id: string | null;
  department_id: string | null;
  is_active: boolean;
  last_synced_at: string;
};

type ExistingEmployee = {
  employee_id: string;
  is_active?: unknown;
  full_name?: string | null;
  email?: string | null;
  job_title?: string | null;
  division_id?: string | null;
  department_id?: string | null;
};

export interface EmployeeSyncOptions {
  /** Fetches one OData page by relative URL; defaults to the Dataverse client. */
  fetchPage?: (url: string) => Promise<XrmEmployeeODataPage>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** HR confirmation that a deactivation above the guard is expected. Manual runs only. */
  confirmDeactivations?: boolean;
}

export interface EmployeeSyncSummary {
  ok: true;
  status: "completed" | "completed_with_warnings";
  employees_synced: number;
  employees_added: number;
  employees_deactivated: number;
  new_without_appraisal: number;
  warnings: number;
  duration_ms: number;
}

export type EmployeeSyncOutcome =
  | { kind: "busy"; runningId: string | null }
  | { kind: "completed"; logId: string | null; summary: EmployeeSyncSummary }
  | { kind: "failed"; logId: string | null; error: string };

export class SyncFetchError extends Error {
  constructor(message: string, readonly pagesFetched: number) {
    super(message);
    this.name = "SyncFetchError";
  }
}

function sanitizeEmail(v: string | null | undefined): string | null {
  const out = String(v ?? "").trim().toLowerCase();
  return out || null;
}

/** ilike pattern that matches the value exactly, ignoring case. */
function likeExact(v: string | null): string {
  return (v ?? "").replace(/[\\%_]/g, (c) => `\\${c}`);
}

function text(v: string | null | undefined): string | null {
  const out = String(v ?? "").trim();
  return out || null;
}

function isTruthyActive(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v === 1;
  if (typeof v === "string") {
    const n = v.trim().toLowerCase();
    return n === "true" || n === "1" || n === "active";
  }
  return false;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Sync failed";
}

/** Transient failures worth retrying: no response, throttling and server errors. */
export function retryDelayMs(err: unknown, attempt: number): number | null {
  const e = err as AxiosError | undefined;
  const status = e?.response?.status;
  if (status !== undefined && status !== 429 && status < 500) return null;
  const header = (e?.response?.headers as Record<string, unknown> | undefined)?.["retry-after"];
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds, 30) * 1000;
  return 1000 * 2 ** (attempt - 1);
}

async function defaultFetchPage(): Promise<(url: string) => Promise<XrmEmployeeODataPage>> {
  const client = await createDataverseApiClient();
  return async (url) => {
    const res = await client.get<XrmEmployeeODataPage>(url, { headers: { Prefer: PREFER } });
    return res.data ?? {};
  };
}

/** Relative path of a nextLink, so every page is requested from the configured Dataverse host. */
function nextPath(link: string | undefined): string | null {
  if (!link) return null;
  return link.replace(/^.*\/api\/data\/v[\d.]+/, "");
}

/** Every page, or a SyncFetchError: a truncated result is never returned. */
export async function fetchAllActiveEmployees(
  opts: Pick<EmployeeSyncOptions, "fetchPage" | "sleep">,
  onPage: (pages: number) => Promise<void> = async () => {}
): Promise<{ rows: DynamicsEmployeeRow[]; pages: number }> {
  const fetchPage = opts.fetchPage ?? (await defaultFetchPage());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const rows: DynamicsEmployeeRow[] = [];
  let url: string | null = FIRST_PAGE;
  let pages = 0;
  while (url) {
    if (pages >= SYNC_MAX_PAGES) {
      throw new SyncFetchError(`Dynamics returned more than ${SYNC_MAX_PAGES} pages; the run was stopped.`, pages);
    }
    let page: XrmEmployeeODataPage | null = null;
    for (let attempt = 1; ; attempt++) {
      try {
        page = await fetchPage(url);
        break;
      } catch (err) {
        const delay = retryDelayMs(err, attempt);
        if (delay === null || attempt >= SYNC_FETCH_ATTEMPTS) {
          throw new SyncFetchError(
            `Dynamics page ${pages + 1} could not be read (${errorMessage(err)}). Nothing was written.`,
            pages
          );
        }
        await sleep(delay);
      }
    }
    if (!Array.isArray(page?.value)) {
      throw new SyncFetchError(`Dynamics page ${pages + 1} had no employee list. Nothing was written.`, pages);
    }
    rows.push(...page.value);
    pages++;
    await onPage(pages);
    url = nextPath(page["@odata.nextLink"]);
  }
  return { rows, pages };
}

type Claim = { ok: true; id: string | null; modern: boolean } | { ok: false; runningId: string | null };

async function claimRun(supabase: SupabaseClient, trigger: SyncTrigger, now: Date): Promise<Claim> {
  const rpc = (supabase as { rpc?: SupabaseClient["rpc"] }).rpc;
  if (typeof rpc === "function") {
    const { data, error } = await supabase.rpc("claim_employee_sync_run", {
      p_triggered_by: trigger,
      p_stale_minutes: SYNC_STALE_MINUTES,
    });
    if (!error) {
      const result = (data ?? {}) as { ok?: boolean; id?: string; running_id?: string };
      if (result.ok) return { ok: true, id: result.id ?? null, modern: true };
      return { ok: false, runningId: result.running_id ?? null };
    }
    if (!MISSING_FUNCTION_CODES.has(String(error.code ?? ""))) throw new Error("Could not start the synchronisation run");
  }
  // Before 0085: no lock is available, so refuse while a recent run is still marked running.
  const since = new Date(now.getTime() - SYNC_STALE_MINUTES * 60_000).toISOString();
  try {
    const { data: running } = await supabase
      .from("employee_sync_log")
      .select("id")
      .eq("status", "running")
      .gte("triggered_at", since)
      .limit(1)
      .maybeSingle();
    if ((running as { id?: string } | null)?.id) return { ok: false, runningId: (running as { id: string }).id };
    const inserted = await supabase
      .from("employee_sync_log")
      .insert({ triggered_by: trigger, status: "running" })
      .select("id")
      .single();
    return { ok: true, id: (inserted.data as { id?: string } | null)?.id ?? null, modern: false };
  } catch {
    return { ok: true, id: null, modern: false };
  }
}

/** Writes a log row, dropping columns the database does not have yet (pre-0069/0085 environments). */
async function writeLog(supabase: SupabaseClient, logId: string | null, payload: Record<string, unknown>): Promise<void> {
  if (!logId) return;
  let current = { ...payload };
  for (let i = 0; i <= OPTIONAL_LOG_COLUMNS.length; i++) {
    try {
      const { error } = await supabase.from("employee_sync_log").update(current).eq("id", logId);
      if (!error) return;
      if (!MISSING_COLUMN_CODES.has(String(error.code ?? ""))) {
        console.warn("[employee-sync] could not update the run log:", error.code ?? "");
        return;
      }
      const message = String(error.message ?? "");
      const named = OPTIONAL_LOG_COLUMNS.filter((c) => c in current && message.includes(`'${c}'`));
      const drop = named.length ? named : OPTIONAL_LOG_COLUMNS.filter((c) => c in current);
      if (drop.length === 0) return;
      current = Object.fromEntries(Object.entries(current).filter(([k]) => !(drop as readonly string[]).includes(k)));
    } catch {
      return;
    }
  }
}

function toUpsertRow(e: DynamicsEmployeeRow, syncedAt: string): EmployeeUpsertRow {
  return {
    // Appraisals reference employees.employee_id using the Dynamics systemuser id (lib/appraisal-generator.ts).
    employee_id: String(e._xrm1_employee_user_id_value ?? "").trim(),
    full_name: text(e.xrm1_fullname),
    email: sanitizeEmail(e.emailaddress),
    job_title: text(e.xrm1_job_title),
    // Same division key as appraisals.division_id (lib/appraisal-generator.ts).
    division_id: text(e._dbjhr_divisions_value),
    department_id: text(e._xrm1_employee_department_id_value),
    is_active: true,
    last_synced_at: syncedAt,
  };
}

function unchanged(row: EmployeeUpsertRow, before: ExistingEmployee | undefined): boolean {
  if (!before || !isTruthyActive(before.is_active)) return false;
  return (
    (before.full_name ?? null) === row.full_name &&
    sanitizeEmail(before.email) === row.email &&
    (before.job_title ?? null) === row.job_title &&
    (before.division_id ?? null) === row.division_id &&
    (before.department_id ?? null) === row.department_id
  );
}

/** Data-quality warnings for HR. Names only; no email addresses. */
export function organisationWarnings(source: DynamicsEmployeeRow[], kept: EmployeeUpsertRow[]): SyncWarning[] {
  const keptIds = new Set(kept.map((r) => r.employee_id));
  const activeXrmIds = new Set(source.map((e) => text(e.xrm1_employeeid)).filter((v): v is string => !!v));
  const warnings: SyncWarning[] = [];
  for (const e of source) {
    const employeeId = text(e._xrm1_employee_user_id_value);
    if (!employeeId || !keptIds.has(employeeId)) continue;
    const person = { employee_id: employeeId, full_name: text(e.xrm1_fullname) };
    const manager = text(e._xrm1_manager_employee_id_value);
    if (!manager) warnings.push({ code: "MISSING_SUPERVISOR", ...person });
    else if (!activeXrmIds.has(manager)) warnings.push({ code: "SUPERVISOR_NOT_ACTIVE", ...person });
    if (!text(e._dbjhr_divisions_value)) warnings.push({ code: "MISSING_DIVISION", ...person });
    if (!text(e._xrm1_employee_department_id_value)) warnings.push({ code: "MISSING_DEPARTMENT", ...person });
  }
  return warnings;
}

export function deactivationLimit(activeCount: number): number {
  return Math.max(DEACTIVATION_GUARD_FLOOR, Math.ceil(activeCount * DEACTIVATION_GUARD_RATIO));
}

export async function runEmployeeSync(
  supabase: SupabaseClient,
  trigger: SyncTrigger,
  opts: EmployeeSyncOptions = {}
): Promise<EmployeeSyncOutcome> {
  const now = opts.now ?? (() => new Date());
  const startTime = now().getTime();
  const claim = await claimRun(supabase, trigger, now());
  if (!claim.ok) return { kind: "busy", runningId: claim.runningId };
  const logId = claim.id;

  let heartbeat = claim.modern;
  const beat = async (fields: Record<string, unknown>) => {
    if (!heartbeat || !logId) return;
    const { error } = await supabase
      .from("employee_sync_log")
      .update({ heartbeat_at: now().toISOString(), ...fields })
      .eq("id", logId);
    if (error) heartbeat = false;
  };

  let pagesFetched = 0;
  try {
    const fetched = await fetchAllActiveEmployees(opts, async (pages) => {
      pagesFetched = pages;
      await beat({ pages_fetched: pages });
    });
    const allEmployees = fetched.rows;
    const syncedAt = now().toISOString();

    let existingBefore: ExistingEmployee[];
    try {
      existingBefore = await selectAllRows<ExistingEmployee>((from, to) =>
        supabase
          .from("employees")
          .select("employee_id, is_active, full_name, email, job_title, division_id, department_id")
          .order("employee_id")
          .range(from, to)
      );
    } catch {
      throw new Error("Could not read the current employee list");
    }
    const existing = existingBefore.filter((e) => !!e.employee_id);
    const existingById = new Map(existing.map((e) => [String(e.employee_id), e]));
    const preSyncNames = new Map(existing.map((e) => [String(e.employee_id), e.full_name ?? null]));
    const existingActiveIds = new Set(existing.filter((e) => isTruthyActive(e.is_active)).map((e) => String(e.employee_id)));
    const existingAllIds = new Set(existingById.keys());

    const rows = allEmployees
      .filter((e) => sanitizeEmail(e.emailaddress)?.endsWith(DBJ_DOMAIN))
      .map((e) => toUpsertRow(e, syncedAt))
      .filter((r) => !!r.employee_id);

    const skipped: EmployeeSyncDetails["skipped"] = [];
    const emailSeen = new Map<string, EmployeeUpsertRow>();
    for (const row of rows) {
      const emailKey = row.email!;
      if (!emailSeen.has(emailKey)) {
        emailSeen.set(emailKey, row);
        continue;
      }
      skipped.push({ employee_id: row.employee_id, full_name: row.full_name, reason: "duplicate_email" });
    }
    const deduplicatedRows = Array.from(emailSeen.values());
    if (deduplicatedRows.length === 0 && existingActiveIds.size > 0) {
      throw new Error("Dynamics returned no employees to sync. No employees were deactivated.");
    }

    const syncedEmployeeIds = new Set<string>();
    const syncedNames = new Map<string, string | null>();
    const addedPeople: SyncDetailPerson[] = [];
    const rekeyedFromIds = new Set<string>();
    const untouched: string[] = [];
    let writeFailures = 0;
    let written = 0;

    for (const row of deduplicatedRows) {
      if (unchanged(row, existingById.get(row.employee_id))) {
        syncedEmployeeIds.add(row.employee_id);
        syncedNames.set(row.employee_id, row.full_name);
        untouched.push(row.employee_id);
        continue;
      }
      const { error } = await supabase.from("employees").upsert(row, { onConflict: "employee_id" });
      written++;
      if (written % 25 === 0) await beat({});
      if (!error) {
        syncedEmployeeIds.add(row.employee_id);
        syncedNames.set(row.employee_id, row.full_name);
        if (!existingAllIds.has(row.employee_id)) addedPeople.push({ employee_id: row.employee_id, full_name: row.full_name });
        continue;
      }
      if (!(error.message.includes("employees_email_key") || error.message.toLowerCase().includes("email"))) {
        writeFailures++;
        continue;
      }
      // Email already belongs to another row: update that row; re-key only when no appraisal uses the old id.
      const { data: existingByEmail } = await supabase
        .from("employees")
        .select("employee_id")
        .ilike("email", likeExact(row.email))
        .maybeSingle();
      const existingEmployeeId = String((existingByEmail as { employee_id?: string } | null)?.employee_id ?? "").trim();
      let canRekeyEmployeeId = false;
      if (existingEmployeeId) {
        const { count: appraisalCount } = await supabase
          .from("appraisals")
          .select("id", { count: "exact", head: true })
          .eq("employee_id", existingEmployeeId);
        canRekeyEmployeeId = (appraisalCount ?? 0) === 0;
      }
      const { error: updateErr } = await supabase
        .from("employees")
        .update({
          ...(canRekeyEmployeeId ? { employee_id: row.employee_id } : {}),
          full_name: row.full_name,
          job_title: row.job_title,
          division_id: row.division_id,
          department_id: row.department_id,
          is_active: row.is_active,
          last_synced_at: row.last_synced_at,
        })
        .ilike("email", likeExact(row.email));
      if (updateErr) {
        writeFailures++;
        continue;
      }
      const syncedId = canRekeyEmployeeId ? row.employee_id : existingEmployeeId;
      syncedEmployeeIds.add(syncedId);
      syncedNames.set(syncedId, row.full_name);
      const rekeyed = canRekeyEmployeeId && existingEmployeeId !== row.employee_id;
      if (rekeyed) rekeyedFromIds.add(existingEmployeeId);
      skipped.push({ employee_id: row.employee_id, full_name: row.full_name, reason: rekeyed ? "rekeyed" : "email_conflict" });
    }

    if (writeFailures > 0) {
      throw new Error(`${writeFailures} employee record(s) could not be saved. No employees were deactivated.`);
    }

    for (let i = 0; i < untouched.length; i += 200) {
      await supabase.from("employees").update({ last_synced_at: syncedAt }).in("employee_id", untouched.slice(i, i + 200));
    }

    const warnings: SyncWarning[] = organisationWarnings(allEmployees, deduplicatedRows);
    const missing = Array.from(existingActiveIds).filter((id) => !syncedEmployeeIds.has(id));
    let toDeactivate = missing;
    const genuineLeavers = missing.filter((id) => !rekeyedFromIds.has(id));
    if (genuineLeavers.length > deactivationLimit(existingActiveIds.size) && !opts.confirmDeactivations) {
      warnings.push({ code: "DEACTIVATION_HELD", count: genuineLeavers.length });
      toDeactivate = missing.filter((id) => rekeyedFromIds.has(id));
    }
    if (toDeactivate.length > 0) {
      const { error: deactivateErr } = await supabase.from("employees").update({ is_active: false }).in("employee_id", toDeactivate);
      if (deactivateErr) throw new Error("Employees no longer in Dynamics could not be deactivated");
    }

    const { data: activeCycle } = await supabase
      .from("appraisal_cycles")
      .select("id, created_at")
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    let newEmployeeIds: string[] = [];
    if ((activeCycle as { id?: string } | null)?.id) {
      const { data: existingAppraisals } = await supabase
        .from("appraisals")
        .select("employee_id")
        .eq("cycle_id", (activeCycle as { id: string }).id)
        .neq("status", "CANCELLED");
      const appraisalEmployeeIds = new Set(((existingAppraisals ?? []) as { employee_id: string }[]).map((a) => String(a.employee_id)));
      newEmployeeIds = deduplicatedRows.map((r) => r.employee_id).filter((id) => !appraisalEmployeeIds.has(id));
    }

    const employeesAdded = deduplicatedRows.filter((r) => !existingAllIds.has(r.employee_id)).length;
    const duration = now().getTime() - startTime;
    const dynamicsNames = new Map(deduplicatedRows.map((r) => [r.employee_id, r.full_name]));
    const details: EmployeeSyncDetails = {
      added: addedPeople,
      reactivated: Array.from(syncedEmployeeIds)
        .filter((id) => !!id && existingAllIds.has(id) && !existingActiveIds.has(id))
        .map((id) => ({ employee_id: id, full_name: syncedNames.get(id) ?? preSyncNames.get(id) ?? null })),
      deactivated: toDeactivate
        .filter((id) => !rekeyedFromIds.has(id))
        .map((id) => ({ employee_id: id, full_name: preSyncNames.get(id) ?? null, reason: "not_in_active_dynamics_sync" })),
      no_appraisal: newEmployeeIds.map((id) => ({ employee_id: id, full_name: dynamicsNames.get(id) ?? null })),
      skipped,
    };
    const status = warnings.length > 0 ? "completed_with_warnings" : "completed";

    await writeLog(supabase, logId, {
      status,
      completed_at: now().toISOString(),
      employees_synced: deduplicatedRows.length,
      employees_added: employeesAdded,
      employees_deactivated: toDeactivate.length,
      new_employee_ids: newEmployeeIds,
      duration_ms: duration,
      details,
      warnings,
      source_count: allEmployees.length,
      pages_fetched: fetched.pages,
      heartbeat_at: now().toISOString(),
    });

    return {
      kind: "completed",
      logId,
      summary: {
        ok: true,
        status,
        employees_synced: deduplicatedRows.length,
        employees_added: employeesAdded,
        employees_deactivated: toDeactivate.length,
        new_without_appraisal: newEmployeeIds.length,
        warnings: warnings.length,
        duration_ms: duration,
      },
    };
  } catch (err) {
    const message = errorMessage(err);
    await writeLog(supabase, logId, {
      status: "failed",
      completed_at: now().toISOString(),
      error_message: message,
      duration_ms: now().getTime() - startTime,
      pages_fetched: err instanceof SyncFetchError ? err.pagesFetched : pagesFetched,
    });
    console.error("[employee-sync] run failed:", message);
    return { kind: "failed", logId, error: message };
  }
}
