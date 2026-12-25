import { isValidTransition } from "@/lib/appraisal-workflow";

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };
type Filter = (row: Row) => boolean;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FINAL_HOLDING_STATUSES = new Set(["PENDING_SIGNOFF", "HOD_REVIEW", "HR_REVIEW", "COMPLETE"]);

/** Same behaviour as trigger supersede_final_score_on_reopen (migration 0083). */
function supersedeFinalOnReopen(db: FakeSupabase, appraisalId: string, from: string, to: string, now: string): void {
  if (from === to || FINAL_HOLDING_STATUSES.has(to)) return;
  for (const s of db.tables.appraisal_score_snapshots ?? []) {
    if (s.appraisal_id === appraisalId && s.score_type === "FINAL" && s.superseded_at == null) {
      Object.assign(s, {
        superseded_at: now,
        superseded_by: "system:workflow",
        superseded_reason: from === "PENDING_SIGNOFF" ? "SIGNOFF_WITHDRAWN" : "APPRAISAL_REOPENED",
      });
    }
  }
}

/** Same behaviour as public.transition_appraisal_status (migration 0082), on the in-memory tables. */
function fakeTransition(args: Record<string, unknown>, db: FakeSupabase): Result {
  const actor = String(args.p_actor ?? "").trim();
  if (!actor) return { data: null, error: { code: "P0001", message: "TRANSITION_ACTOR_REQUIRED" } };
  const row = (db.tables.appraisals ?? []).find((r) => r.id === args.p_appraisal_id);
  if (!row) return { data: { ok: false, code: "NOT_FOUND" }, error: null };
  const from = row.status as string;
  const to = String(args.p_to_status);
  if (from !== args.p_expected_from) return { data: { ok: false, code: "STATUS_MISMATCH", current: from }, error: null };
  if (!isValidTransition(from, to)) return { data: { ok: false, code: "INVALID_TRANSITION", current: from }, error: null };
  // trigger guard_complete_with_open_correction (migration 0084)
  if (to === "COMPLETE" && (db.tables.appraisal_corrections ?? []).some((c) => c.appraisal_id === row.id && c.status === "OPEN")) {
    return { data: null, error: { code: "P0001", message: "CORRECTION_OPEN" } };
  }
  const now = new Date().toISOString();
  const update: Row = { status: to, updated_at: now };
  if (to === "SUBMITTED" || to === "MANAGER_REVIEW") update.submitted_at = now;
  if (to === "PENDING_SIGNOFF") update.manager_completed_at = now;
  if (to === "COMPLETE") update.hr_closed_at = now;
  if (to === "IN_PROGRESS" && args.p_management_track != null) {
    update.management_track = args.p_management_track;
    update.management_track_frozen_at = now;
  }
  if (to === "DRAFT") {
    update.management_track = null;
    update.management_track_frozen_at = null;
    db.tables.appraisal_approvals = (db.tables.appraisal_approvals ?? []).filter((a) => a.appraisal_id !== row.id);
  }
  Object.assign(row, update);
  db.writes.push({ table: "appraisals", op: "update", payload: update });
  supersedeFinalOnReopen(db, row.id as string, from, to, now);
  const note = typeof args.p_note === "string" && args.p_note.trim() ? args.p_note.trim() : null;
  (db.tables.appraisal_timeline ??= []).push({
    id: db.newId(), appraisal_id: row.id, from_status: from, to_status: to, changed_by: actor, changed_at: now, note,
  });
  (db.tables.appraisal_audit ??= []).push({
    id: db.newId(),
    appraisal_id: row.id,
    action_type: "status_change",
    actor_id: UUID.test(actor) ? actor : null,
    acted_at: now,
    summary: note ?? `${from} → ${to}`,
    detail: { actor, from_status: from, to_status: to, ...((args.p_detail as Row | null) ?? {}) },
  });
  return { data: { ok: true, from, to }, error: null };
}

/** Same behaviour as public.reassign_appraisal_supervisor (migration 0082). */
function fakeReassign(args: Record<string, unknown>, db: FakeSupabase): Result {
  const actor = String(args.p_actor ?? "").trim();
  const reason = String(args.p_reason ?? "").trim();
  if (!actor) return { data: null, error: { code: "P0001", message: "REASSIGN_ACTOR_REQUIRED" } };
  if (!reason) return { data: null, error: { code: "P0001", message: "REASSIGN_REASON_REQUIRED" } };
  const row = (db.tables.appraisals ?? []).find((r) => r.id === args.p_appraisal_id);
  if (!row) return { data: { ok: false, code: "NOT_FOUND" }, error: null };
  const current = (row.manager_employee_id as string | null) ?? null;
  if (current !== ((args.p_expected_manager as string | null) ?? null)) {
    return { data: { ok: false, code: "STATUS_MISMATCH", current_manager: current }, error: null };
  }
  if (["PENDING_SIGNOFF", "COMPLETE", "CANCELLED"].includes(row.status as string)) {
    return { data: { ok: false, code: "INVALID_STAGE", status: row.status }, error: null };
  }
  if ((db.tables.appraisal_agreements ?? []).some((a) => a.appraisal_id === row.id && a.status === "OUT_FOR_SIGNATURE")) {
    return { data: { ok: false, code: "AGREEMENT_OPEN" }, error: null };
  }
  const next = (args.p_new_manager as string | null) ?? null;
  if (!next || next === row.employee_id || next === current) return { data: { ok: false, code: "INVALID_SUPERVISOR" }, error: null };
  if (!(db.tables.employees ?? []).some((e) => e.employee_id === next)) return { data: { ok: false, code: "UNKNOWN_EMPLOYEE" }, error: null };
  const now = new Date().toISOString();
  row.manager_employee_id = next;
  db.writes.push({ table: "appraisals", op: "update", payload: { manager_employee_id: next } });
  let revoked = 0;
  for (const d of db.tables.appraisal_delegations ?? []) {
    if (d.appraisal_id === row.id && d.revoked_at == null) {
      Object.assign(d, { revoked_at: now, revoked_by: actor, revoke_reason: "Supervisor reassigned" });
      revoked++;
    }
  }
  (db.tables.appraisal_audit ??= []).push({
    id: db.newId(),
    appraisal_id: row.id,
    action_type: "supervisor_reassigned",
    actor_id: UUID.test(actor) ? actor : null,
    acted_at: now,
    summary: `Supervisor reassigned by HR: ${reason}`,
    detail: { actor, from_manager: current, to_manager: next, reason, status: row.status, revoked_delegations: revoked },
  });
  return { data: { ok: true, from_manager: current, to_manager: next, revoked_delegations: revoked }, error: null };
}

/** Same behaviour as public.open_appraisal_correction (migration 0084). */
function fakeOpenCorrection(args: Record<string, unknown>, db: FakeSupabase): Result {
  const actor = String(args.p_actor ?? "").trim();
  if (!actor) return { data: null, error: { code: "P0001", message: "CORRECTION_ACTOR_REQUIRED" } };
  const row = (db.tables.appraisals ?? []).find((r) => r.id === args.p_appraisal_id);
  if (!row) return { data: { ok: false, code: "NOT_FOUND" }, error: null };
  if (row.status !== "HR_REVIEW") return { data: { ok: false, code: "STATUS_MISMATCH", current: row.status }, error: null };
  const issueType = String(args.p_issue_type);
  const reason = String(args.p_reason ?? "").trim();
  if (!["ADMINISTRATIVE", "ASSESSMENT", "SIGNATURE_AGREEMENT", "DATA_INTEGRITY"].includes(issueType) || reason.length < 10) {
    return { data: null, error: { code: "23514", message: "violates check constraint" } };
  }
  const returning = args.p_return_to_supervisor === true;
  if (returning && !["ASSESSMENT", "SIGNATURE_AGREEMENT"].includes(issueType)) {
    return { data: { ok: false, code: "RETURN_NOT_ALLOWED" }, error: null };
  }
  const corrections = (db.tables.appraisal_corrections ??= []);
  if (corrections.some((c) => c.appraisal_id === row.id && c.status === "OPEN")) {
    return { data: { ok: false, code: "CORRECTION_ALREADY_OPEN" }, error: null };
  }
  const agreement = [...(db.tables.appraisal_agreements ?? [])]
    .filter((a) => a.appraisal_id === row.id)
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0];
  const snapshot = (db.tables.appraisal_score_snapshots ?? []).find(
    (s) => s.appraisal_id === row.id && s.score_type === "FINAL" && s.superseded_at == null
  );
  const now = new Date().toISOString();
  const id = db.newId();
  corrections.push({
    id,
    appraisal_id: row.id,
    issue_type: issueType,
    reason,
    finalisation_blocker: typeof args.p_blocker === "string" && args.p_blocker.trim() ? args.p_blocker.trim() : null,
    original_status: row.status,
    returned_to_status: returning ? "MANAGER_REVIEW" : null,
    next_responsible_role: args.p_next_role,
    next_responsible_employee_id: args.p_next_employee ?? null,
    agreement_id: agreement?.id ?? null,
    score_snapshot_id: snapshot?.id ?? null,
    status: "OPEN",
    raised_by: actor,
    raised_at: now,
    resolved_by: null,
    resolved_at: null,
    resolution_note: null,
  });
  (db.tables.appraisal_audit ??= []).push({
    id: db.newId(),
    appraisal_id: row.id,
    action_type: "correction_opened",
    actor_id: UUID.test(actor) ? actor : null,
    acted_at: now,
    summary: `HR raised a correction: ${reason}`,
    detail: { actor, correction_id: id, issue_type: issueType, original_status: row.status, returned_to_supervisor: returning },
  });
  if (returning) {
    const t = fakeTransition(
      {
        p_appraisal_id: row.id,
        p_expected_from: "HR_REVIEW",
        p_to_status: "MANAGER_REVIEW",
        p_actor: actor,
        p_note: `Returned by HR for correction: ${reason}`,
        p_detail: { correction_id: id, issue_type: issueType },
      },
      db
    );
    if (!(t.data as { ok?: boolean } | null)?.ok) return { data: null, error: { code: "P0001", message: "CORRECTION_RETURN_FAILED" } };
  }
  return { data: { ok: true, id, returned: returning }, error: null };
}

/** Same behaviour as public.resolve_appraisal_correction (migration 0084). */
function fakeResolveCorrection(args: Record<string, unknown>, db: FakeSupabase): Result {
  const actor = String(args.p_actor ?? "").trim();
  if (!actor) return { data: null, error: { code: "P0001", message: "CORRECTION_ACTOR_REQUIRED" } };
  const note = String(args.p_note ?? "").trim();
  if (note.length < 10) return { data: { ok: false, code: "NOTE_REQUIRED" }, error: null };
  const row = (db.tables.appraisal_corrections ?? []).find((c) => c.id === args.p_correction_id);
  if (!row) return { data: { ok: false, code: "NOT_FOUND" }, error: null };
  if (row.status !== "OPEN") return { data: { ok: false, code: "ALREADY_RESOLVED" }, error: null };
  const appraisal = (db.tables.appraisals ?? []).find((r) => r.id === row.appraisal_id);
  if (appraisal?.status !== "HR_REVIEW") return { data: { ok: false, code: "NOT_BACK_IN_HR_REVIEW", current: appraisal?.status }, error: null };
  const now = new Date().toISOString();
  Object.assign(row, { status: "RESOLVED", resolved_by: actor, resolved_at: now, resolution_note: note });
  (db.tables.appraisal_audit ??= []).push({
    id: db.newId(),
    appraisal_id: row.appraisal_id,
    action_type: "correction_resolved",
    actor_id: UUID.test(actor) ? actor : null,
    acted_at: now,
    summary: `HR resolved the correction: ${note}`,
    detail: { actor, correction_id: row.id, issue_type: row.issue_type },
  });
  return { data: { ok: true, id: row.id }, error: null };
}

/**
 * Minimal in-memory stand-in for the supabase-js query builder, covering the calls
 * used by the routes under test. Unique constraints are enforced on insert and update.
 */
export class FakeSupabase {
  tables: Record<string, Row[]>;
  /** Every insert/update/upsert/delete issued, in order. */
  writes: { table: string; op: "insert" | "update" | "upsert" | "delete"; payload: unknown }[] = [];
  /** Stand-ins for database functions called through supabase.rpc(). */
  rpcHandlers: Record<string, (args: Record<string, unknown>, db: FakeSupabase) => Result> = {
    transition_appraisal_status: fakeTransition,
    reassign_appraisal_supervisor: fakeReassign,
    open_appraisal_correction: fakeOpenCorrection,
    resolve_appraisal_correction: fakeResolveCorrection,
  };
  rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  private uniques: Record<string, string[][]>;
  private nextId = 1;

  constructor(tables: Record<string, Row[]>, uniques: Record<string, string[][]> = {}) {
    this.tables = tables;
    this.uniques = uniques;
  }

  from(table: string) {
    this.tables[table] ??= [];
    return new FakeQuery(this, table);
  }

  rpc(name: string, args: Record<string, unknown> = {}): Promise<Result> {
    this.rpcCalls.push({ name, args });
    const handler = this.rpcHandlers[name];
    return Promise.resolve(
      handler
        ? handler(args, this)
        : { data: null, error: { code: "PGRST202", message: `Could not find the function public.${name} in the schema cache` } }
    );
  }

  newId() {
    return `row-${this.nextId++}`;
  }

  violatesUnique(table: string, candidate: Row, ignore?: Row): string | null {
    for (const cols of this.uniques[table] ?? []) {
      const clash = this.tables[table].some(
        (r) => r !== ignore && cols.every((c) => r[c] === candidate[c])
      );
      if (clash) return `duplicate key value violates unique constraint (${cols.join(", ")})`;
    }
    return null;
  }
}

class FakeQuery implements PromiseLike<Result> {
  private filters: Filter[] = [];
  private columns: string[] | null = null;
  private orderings: { col: string; ascending: boolean }[] = [];
  private limitN: number | null = null;
  private rangeFrom = 0;
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private conflictCols: string[] = [];
  private inserted: Row[] = [];
  private countRows = false;
  private headOnly = false;
  /** `update(...).select()` returns the updated rows, as PostgREST does. */
  private returning = false;

  constructor(private db: FakeSupabase, private table: string) {}

  /** `{ count: "exact" }` adds the unpaged match count; `head: true` returns the count without rows. */
  select(cols = "*", opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }) {
    if (this.op === "update") {
      this.returning = true;
      if (cols.trim() !== "*") this.columns = cols.split(",").map((c) => c.trim());
      return this;
    }
    if (this.op === "select" && cols.trim() !== "*") this.columns = cols.split(",").map((c) => c.trim());
    if (opts?.count) this.countRows = true;
    if (opts?.head) this.headOnly = true;
    return this;
  }
  /** SQL ILIKE: % and _ wildcards (backslash escapes them), case-insensitive. */
  ilike(col: string, pattern: string) {
    let re = "";
    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === "\\" && i + 1 < pattern.length) re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      else if (ch === "%") re += ".*";
      else if (ch === "_") re += ".";
      else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    const regex = new RegExp(`^${re}$`, "is");
    this.filters.push((r) => typeof r[col] === "string" && regex.test(r[col] as string));
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push((r) => r[col] === value);
    return this;
  }
  in(col: string, values: unknown[]) {
    this.filters.push((r) => values.includes(r[col]));
    return this;
  }
  neq(col: string, value: unknown) {
    this.filters.push((r) => r[col] !== value);
    return this;
  }
  /** Comparisons never match a missing or null column, as in SQL. */
  private compare(col: string, value: unknown, test: (x: never, y: never) => boolean) {
    this.filters.push((r) => r[col] != null && value != null && test(r[col] as never, value as never));
    return this;
  }
  gt(col: string, value: unknown) {
    return this.compare(col, value, (x, y) => x > y);
  }
  gte(col: string, value: unknown) {
    return this.compare(col, value, (x, y) => x >= y);
  }
  lt(col: string, value: unknown) {
    return this.compare(col, value, (x, y) => x < y);
  }
  lte(col: string, value: unknown) {
    return this.compare(col, value, (x, y) => x <= y);
  }
  range(from: number, to: number) {
    this.rangeFrom = from;
    this.limitN = to - from + 1;
    return this;
  }
  /** `is(col, null)` also matches rows that do not have the column at all. */
  is(col: string, value: null | boolean) {
    this.filters.push((r) => (value === null ? r[col] == null : r[col] === value));
    return this;
  }
  /** Only `not(col, "is", value)` is supported. */
  not(col: string, op: string, value: null | boolean) {
    if (op !== "is") throw new Error(`FakeSupabase: not(${op}) is not supported`);
    this.filters.push((r) => (value === null ? r[col] != null : r[col] !== value));
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderings.push({ col, ascending: opts?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  insert(payload: Row | Row[]) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  update(payload: Row) {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  upsert(payload: Row | Row[], opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = payload;
    this.conflictCols = (opts?.onConflict ?? "id").split(",").map((c) => c.trim());
    return this;
  }

  private rows(): Row[] {
    let rows = this.db.tables[this.table].filter((r) => this.filters.every((f) => f(r)));
    for (const { col, ascending } of [...this.orderings].reverse()) {
      rows = [...rows].sort((a, b) => {
        const x = a[col] as number, y = b[col] as number;
        return (x < y ? -1 : x > y ? 1 : 0) * (ascending ? 1 : -1);
      });
    }
    if (this.limitN != null) rows = rows.slice(this.rangeFrom, this.rangeFrom + this.limitN);
    return rows;
  }

  private project(row: Row): Row {
    if (!this.columns) return { ...row };
    return Object.fromEntries(this.columns.map((c) => [c, row[c] ?? null]));
  }

  private execute(): Result {
    if (this.op !== "select") this.db.writes.push({ table: this.table, op: this.op, payload: this.payload });
    if (this.op === "delete") {
      const doomed = new Set(this.rows());
      this.db.tables[this.table] = this.db.tables[this.table].filter((r) => !doomed.has(r));
      return { data: null, error: null };
    }
    if (this.op === "insert") {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
      for (const p of list) {
        const row = { id: this.db.newId(), ...p };
        const clash = this.db.violatesUnique(this.table, row);
        if (clash) return { data: null, error: { code: "23505", message: clash } };
        this.db.tables[this.table].push(row);
        this.inserted.push(row);
      }
      return { data: null, error: null };
    }
    if (this.op === "upsert") {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
      for (const p of list) {
        const existing = this.db.tables[this.table].find((r) => this.conflictCols.every((c) => r[c] === p[c]));
        if (existing) {
          Object.assign(existing, p);
          continue;
        }
        const row = { id: this.db.newId(), ...p };
        const clash = this.db.violatesUnique(this.table, row);
        if (clash) return { data: null, error: { code: "23505", message: clash } };
        this.db.tables[this.table].push(row);
      }
      return { data: null, error: null };
    }
    if (this.op === "update") {
      const matched = this.rows();
      for (const row of matched) {
        const next = { ...row, ...(this.payload as Row) };
        const clash = this.db.violatesUnique(this.table, next, row);
        if (clash) return { data: null, error: { code: "23505", message: clash } };
        Object.assign(row, this.payload);
      }
      return { data: this.returning ? matched.map((r) => this.project(r)) : null, error: null };
    }
    if (this.countRows) {
      const count = this.db.tables[this.table].filter((r) => this.filters.every((f) => f(r))).length;
      return { data: this.headOnly ? null : this.rows().map((r) => this.project(r)), error: null, count };
    }
    return { data: this.rows().map((r) => this.project(r)), error: null };
  }

  /** `update(...).select().single()` applies the update and returns the updated row. */
  private updatedRows(): Result & { rows?: Row[] } {
    this.returning = true;
    const result = this.execute();
    return { ...result, rows: (result.data as Row[] | null) ?? [] };
  }

  single(): Promise<Result> {
    if (this.op === "insert") {
      const result = this.execute();
      if (result.error) return Promise.resolve(result);
      if (this.inserted.length !== 1) return Promise.resolve({ data: null, error: { message: `expected 1 row, got ${this.inserted.length}` } });
      return Promise.resolve({ data: { ...this.inserted[0] }, error: null });
    }
    if (this.op === "update") {
      const result = this.updatedRows();
      if (result.error) return Promise.resolve({ data: null, error: result.error });
      const updated = result.rows ?? [];
      if (updated.length !== 1) return Promise.resolve({ data: null, error: { message: `expected 1 row, got ${updated.length}` } });
      return Promise.resolve({ data: updated[0], error: null });
    }
    const rows = this.rows();
    if (rows.length !== 1) return Promise.resolve({ data: null, error: { message: `expected 1 row, got ${rows.length}` } });
    return Promise.resolve({ data: this.project(rows[0]), error: null });
  }

  maybeSingle(): Promise<Result> {
    if (this.op === "update") {
      const result = this.updatedRows();
      if (result.error) return Promise.resolve({ data: null, error: result.error });
      const updated = result.rows ?? [];
      if (updated.length > 1) return Promise.resolve({ data: null, error: { message: "multiple rows" } });
      return Promise.resolve({ data: updated[0] ?? null, error: null });
    }
    const rows = this.rows();
    if (rows.length > 1) return Promise.resolve({ data: null, error: { message: "multiple rows" } });
    return Promise.resolve({ data: rows[0] ? this.project(rows[0]) : null, error: null });
  }

  then<T1 = Result, T2 = never>(
    onfulfilled?: ((value: Result) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null
  ): PromiseLike<T1 | T2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}
