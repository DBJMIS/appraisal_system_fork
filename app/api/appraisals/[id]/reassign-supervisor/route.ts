import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

const MIN_REASON = 10;

const REFUSALS: Record<string, { status: number; error: string }> = {
  NOT_FOUND: { status: 404, error: "Appraisal not found" },
  STATUS_MISMATCH: {
    status: 409,
    error: "The supervisor of record changed since this page was loaded. Refresh the page and try again.",
  },
  INVALID_STAGE: {
    status: 409,
    error: "The supervisor cannot be changed once the appraisal has been sent for signature, completed or cancelled.",
  },
  AGREEMENT_OPEN: {
    status: 409,
    error: "An e-signature request is still open. Cancel it before changing the supervisor.",
  },
  INVALID_SUPERVISOR: {
    status: 422,
    error: "Choose a different person: the new supervisor cannot be the employee or the current supervisor.",
  },
  UNKNOWN_EMPLOYEE: { status: 422, error: "The new supervisor is not a known employee." },
};

/**
 * POST /api/appraisals/[id]/reassign-supervisor — HR only.
 * Body: { newManagerEmployeeId, expectedManagerEmployeeId, reason }.
 * Changes the supervisor of record through public.reassign_appraisal_supervisor (migration 0082), which also
 * revokes open delegations and writes the audit entry in the same transaction. HRMIS is never written.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "reassign_supervisor");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const body = await req.json().catch(() => ({}));
    const newManager = typeof body?.newManagerEmployeeId === "string" ? body.newManagerEmployeeId.trim() : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    const expected =
      body?.expectedManagerEmployeeId === null
        ? null
        : typeof body?.expectedManagerEmployeeId === "string"
          ? body.expectedManagerEmployeeId.trim()
          : undefined;

    if (!newManager) {
      return NextResponse.json({ error: "Choose the new supervisor.", code: "VALIDATION_FAILED" }, { status: 422 });
    }
    if (reason.length < MIN_REASON) {
      return NextResponse.json(
        { error: `Give a reason for the change (at least ${MIN_REASON} characters).`, code: "VALIDATION_FAILED" },
        { status: 422 }
      );
    }
    if (expected === undefined) {
      return NextResponse.json(
        { error: "expectedManagerEmployeeId is required (null when the appraisal has no supervisor).", code: "VALIDATION_FAILED" },
        { status: 422 }
      );
    }

    const { data: candidate, error: candErr } = await supabase
      .from("employees")
      .select("employee_id, full_name, is_active")
      .eq("employee_id", newManager)
      .maybeSingle();
    if (candErr) return NextResponse.json({ error: "Could not check the new supervisor" }, { status: 500 });
    if (!candidate) return NextResponse.json({ error: REFUSALS.UNKNOWN_EMPLOYEE.error, code: "UNKNOWN_EMPLOYEE" }, { status: 422 });
    if ((candidate as { is_active?: boolean | null }).is_active === false) {
      return NextResponse.json({ error: "The new supervisor is not an active employee.", code: "INACTIVE_EMPLOYEE" }, { status: 422 });
    }

    const { data, error } = await supabase.rpc("reassign_appraisal_supervisor", {
      p_appraisal_id: appraisalId,
      p_expected_manager: expected,
      p_new_manager: newManager,
      p_actor: user!.id,
      p_reason: reason,
    });
    if (error) {
      if (["PGRST202", "42883"].includes(String(error.code ?? ""))) {
        return NextResponse.json(
          {
            error: "Supervisor changes are unavailable until the database update (migration 0082) is applied.",
            code: "WORKFLOW_UNAVAILABLE",
          },
          { status: 503 }
        );
      }
      console.error("[reassign-supervisor] failed", { appraisalId, code: error.code });
      return NextResponse.json({ error: "Could not change the supervisor. Please try again." }, { status: 500 });
    }
    const result = (data ?? {}) as { ok?: boolean; code?: string; revoked_delegations?: number };
    if (!result.ok) {
      const refusal = REFUSALS[result.code ?? ""] ?? { status: 409, error: "The supervisor could not be changed." };
      return NextResponse.json({ error: refusal.error, code: result.code ?? "CONFLICT" }, { status: refusal.status });
    }

    await notifyAppraisalParties(
      appraisal,
      {
        event: "SUPERVISOR_REASSIGNED",
        title: "Supervisor changed",
        body: `HR changed the supervisor for this appraisal to ${candidate.full_name ?? "a new supervisor"}.`,
        to: ["employee"],
        extraEmployeeIds: [newManager, ...(appraisal.manager_employee_id ? [appraisal.manager_employee_id] : [])],
        metadata: { from_manager: appraisal.manager_employee_id, to_manager: newManager },
        ref: `R:${appraisal.manager_employee_id ?? "none"}>${newManager}:${new Date().toISOString().slice(0, 16)}`,
      },
      supabase
    );

    return NextResponse.json({
      success: true,
      managerEmployeeId: newManager,
      revokedDelegations: result.revoked_delegations ?? 0,
    });
  } catch (err) {
    console.error("[reassign-supervisor]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not change the supervisor." }, { status: 500 });
  }
}
