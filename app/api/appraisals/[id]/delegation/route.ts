import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { findActiveDelegation, sameEmployeeId } from "@/lib/appraisal-manager-access";
import { isManagerDelegationEnabled } from "@/lib/manager-delegation";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";

/**
 * Manager delegation (docs/workflow-control-matrix.md section 8). Behind NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED.
 * - GET: the active delegation (supervisor of record, the delegate, HR).
 * - POST: the supervisor of record names one delegate, optionally until a date. Replaces an expired delegation.
 * - DELETE: the supervisor of record or HR revokes; the row is kept with revoked_at/revoked_by.
 * Delegation never makes the delegate a signer.
 */

function delegationWithdrawn() {
  return NextResponse.json(
    { error: "Manager delegation is not available", code: "DELEGATION_DISABLED" },
    { status: 410 }
  );
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

function isUuidLike(value: string | null | undefined): value is string {
  if (!value) return false;
  // Accept GUIDs from Dynamics/Dataverse even if they don't match strict UUIDv1-5 bit patterns.
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

const DELEGATION_COLUMNS = "id, delegated_to, delegated_to_name, created_at, expires_at";

async function audit(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  appraisalId: string,
  actorId: string,
  action: "delegation_granted" | "delegation_revoked",
  summary: string,
  detail: Record<string, unknown>
) {
  const { error } = await supabase.from("appraisal_audit").insert({
    appraisal_id: appraisalId,
    action_type: action,
    actor_id: actorId,
    summary,
    detail,
  });
  if (error) console.error("[delegation] audit insert failed", { appraisalId, code: error.code });
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isManagerDelegationEnabled()) return delegationWithdrawn();
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();
    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    const { relation } = loaded;
    if (!relation.isPrimaryManager && !relation.isDelegate && !relation.isHr) {
      return NextResponse.json({ error: "You are not allowed to view this delegation.", code: "FORBIDDEN" }, { status: 403 });
    }

    const delegation = await findActiveDelegation(supabase, appraisalId);
    return NextResponse.json({
      delegation: delegation
        ? {
            id: delegation.id,
            delegated_to: delegation.delegated_to,
            delegated_to_name: delegation.delegated_to_name,
            created_at: delegation.created_at,
            expires_at: delegation.expires_at ?? null,
          }
        : null,
      isDelegated: relation.isDelegate,
    });
  } catch (err) {
    console.error("[delegation] GET", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isManagerDelegationEnabled()) return delegationWithdrawn();
  try {
    const raw = await req.json().catch(() => ({}));

    const user = await getCurrentUser();
    if (!user?.id || !user.employee_id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const body = raw as { delegated_to?: unknown; delegated_to_name?: unknown; expires_at?: unknown };
    const delegatedTo = typeof body?.delegated_to === "string" ? body.delegated_to.trim() : "";
    const delegatedToName = typeof body?.delegated_to_name === "string" ? body.delegated_to_name.trim() : "";
    if (!delegatedTo || !delegatedToName || !isUuidLike(delegatedTo)) {
      return NextResponse.json({ error: "delegated_to and delegated_to_name are required", code: "VALIDATION_FAILED" }, { status: 400 });
    }
    let expiresAt: string | null = null;
    if (body.expires_at != null && body.expires_at !== "") {
      const d = new Date(String(body.expires_at));
      if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
        return NextResponse.json({ error: "The end date must be in the future.", code: "VALIDATION_FAILED" }, { status: 400 });
      }
      expiresAt = d.toISOString();
    }
    if (sameEmployeeId(delegatedTo, user.employee_id)) {
      return NextResponse.json({ error: "Cannot delegate to yourself", code: "VALIDATION_FAILED" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "grant_delegation");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;
    if (sameEmployeeId(delegatedTo, appraisal.employee_id)) {
      return NextResponse.json({ error: "Cannot delegate to the appraisee", code: "VALIDATION_FAILED" }, { status: 400 });
    }
    const { data: delegateEmployee } = await supabase.from("employees").select("employee_id").eq("employee_id", delegatedTo).maybeSingle();
    if (!delegateEmployee) {
      return NextResponse.json({ error: "The selected delegate is not a known employee.", code: "VALIDATION_FAILED" }, { status: 400 });
    }

    // An expired delegation is closed first so the one-active-delegation rule holds
    const { data: openRows, error: openErr } = await supabase
      .from("appraisal_delegations")
      .select("id, delegated_to, expires_at")
      .eq("appraisal_id", appraisalId)
      .is("revoked_at", null);
    if (openErr) {
      return NextResponse.json(
        { error: "Delegation is unavailable until the database update (migration 0082) is applied.", code: "WORKFLOW_UNAVAILABLE" },
        { status: 503 }
      );
    }
    const now = Date.now();
    for (const row of openRows ?? []) {
      const expired = row.expires_at != null && new Date(row.expires_at as string).getTime() <= now;
      if (!expired) {
        return NextResponse.json(
          { error: "This appraisal already has an active delegate. Remove them first.", code: "DELEGATION_EXISTS" },
          { status: 409 }
        );
      }
      await supabase
        .from("appraisal_delegations")
        .update({ revoked_at: new Date().toISOString(), revoked_by: "system:expiry", revoke_reason: "Expired" })
        .eq("id", row.id)
        .is("revoked_at", null);
    }

    const { data: delegation, error } = await supabase
      .from("appraisal_delegations")
      .insert({
        appraisal_id: appraisalId,
        delegated_by: user.employee_id,
        delegated_to: delegatedTo,
        delegated_to_name: delegatedToName,
        expires_at: expiresAt,
      })
      .select(DELEGATION_COLUMNS)
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json({ error: "This appraisal already has an active delegate.", code: "DELEGATION_EXISTS" }, { status: 409 });
      }
      return NextResponse.json({ error: "The delegate could not be assigned. Please try again." }, { status: 500 });
    }

    await audit(supabase, appraisalId, user.id, "delegation_granted", `Delegated to ${delegatedToName}`, {
      delegation_id: delegation.id,
      delegated_by: user.employee_id,
      delegated_to: delegatedTo,
      expires_at: expiresAt,
    });
    await notifyAppraisalParties(
      appraisal,
      {
        event: "DELEGATION_CHANGED",
        title: "Appraisal delegated to you",
        body: "You can now enter supervisor results and ratings on this appraisal on behalf of the supervisor. You do not sign it.",
        to: [],
        extraEmployeeIds: [delegatedTo],
        ref: `D:${delegation.id}:granted`,
      },
      supabase
    );
    return NextResponse.json({ delegation });
  } catch (err) {
    console.error("[delegation] POST", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isManagerDelegationEnabled()) return delegationWithdrawn();
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 500) : "Revoked";
    const supabase = getSupabaseAdmin();
    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "revoke_delegation");
    if (!loaded.ok) return loaded.response;

    const active = await findActiveDelegation(supabase, appraisalId);
    if (!active) return NextResponse.json({ error: "There is no active delegate.", code: "NOT_FOUND" }, { status: 404 });

    const { data: revoked, error } = await supabase
      .from("appraisal_delegations")
      .update({ revoked_at: new Date().toISOString(), revoked_by: user.employee_id ?? user.id, revoke_reason: reason })
      .eq("id", active.id)
      .is("revoked_at", null)
      .select("id");
    if (error) return NextResponse.json({ error: "The delegate could not be removed. Please try again." }, { status: 500 });
    if (!revoked || revoked.length === 0) {
      return NextResponse.json({ error: "The delegation was already removed. Refresh the page.", code: "CONFLICT" }, { status: 409 });
    }

    await audit(supabase, appraisalId, user.id, "delegation_revoked", `Delegation to ${active.delegated_to_name ?? "delegate"} revoked`, {
      delegation_id: active.id,
      delegated_to: active.delegated_to,
      revoked_by: user.employee_id ?? user.id,
      reason,
    });
    await notifyAppraisalParties(
      loaded.appraisal,
      {
        event: "DELEGATION_CHANGED",
        title: "Appraisal delegation ended",
        body: "Your delegated access to this appraisal has ended.",
        to: [],
        extraEmployeeIds: [active.delegated_to],
        ref: `D:${active.id}:ended`,
      },
      supabase
    );
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[delegation] DELETE", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
