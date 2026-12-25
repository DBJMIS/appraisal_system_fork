import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { AdobeSignConfigError, AdobeSignRequestError } from "@/lib/adobe-sign";
import { getCurrentAgreement, syncAgreementWithProvider } from "@/lib/signoff-agreements";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

function canSyncAdobe(
  user: { roles?: string[]; employee_id?: string | null; division_id?: string | null },
  appraisal: { employee_id: string; manager_employee_id: string | null; division_id?: string | null }
): boolean {
  const roles = user.roles ?? [];
  const empId = user.employee_id ?? null;
  return Boolean(
    roles.includes("hr") ||
      roles.includes("admin") ||
      (empId && appraisal.employee_id === empId) ||
      (empId && appraisal.manager_employee_id === empId) ||
      (roles.includes("gm") && user.division_id && appraisal.division_id === user.division_id)
  );
}

/**
 * Manual reconcile with Adobe Sign (backup when webhooks lag or miss events).
 * Uses the same lifecycle service as the webhook, so it applies the same rules.
 */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const { data: appraisal, error: appErr } = await supabase
      .from("appraisals")
      .select("id, employee_id, manager_employee_id, division_id, status")
      .eq("id", appraisalId)
      .single();

    if (appErr || !appraisal) {
      return NextResponse.json({ error: "Appraisal not found" }, { status: 404 });
    }

    if (!canSyncAdobe(user, appraisal)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const current = await getCurrentAgreement(supabase, appraisalId);
    if (!current?.adobe_agreement_id) {
      return NextResponse.json(
        { error: "No Adobe agreement found for this appraisal", adobeStatus: null, adobeRawStatus: null },
        { status: 404 }
      );
    }

    const result = await syncAgreementWithProvider(supabase, current.adobe_agreement_id, {
      source: "reconcile",
      actorId: user.id,
    });

    const { data: updated, error: readErr } = await supabase
      .from("appraisal_agreements")
      .select("*")
      .eq("id", current.id)
      .single();
    if (readErr || !updated) {
      return NextResponse.json({ error: "Failed to read agreement" }, { status: 500 });
    }

    return NextResponse.json({
      agreement: updated,
      outcome: result.outcome,
      adobeStatus: result.providerStatus ?? "",
      adobeRawStatus: result.providerStatus ?? "",
    });
  } catch (err) {
    if (err instanceof AdobeSignConfigError) {
      return NextResponse.json({ error: "Adobe Sign is not configured", adobeStatus: null, adobeRawStatus: null }, { status: 503 });
    }
    if (err instanceof AdobeSignRequestError) {
      return NextResponse.json({ error: "Adobe Sign could not be reached", adobeStatus: null, adobeRawStatus: null }, { status: 502 });
    }
    console.error("[check-adobe-status] failed", { error: err instanceof Error ? err.name : "unknown" });
    return NextResponse.json({ error: "Sync failed", adobeStatus: null, adobeRawStatus: null }, { status: 500 });
  }
}
