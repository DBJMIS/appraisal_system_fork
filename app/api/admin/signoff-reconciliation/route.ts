import { NextResponse } from "next/server";
import { requireHrOrAdmin } from "@/lib/route-guards";
import { createClient } from "@/lib/supabase/server";
import { findSignoffInterventions } from "@/lib/signoff-reconciliation";

/**
 * GET /api/admin/signoff-reconciliation
 * HR/admin only. Lists sign-off records that need authorized intervention. Read-only: changes nothing
 * locally and makes no Adobe Sign call.
 */
export async function GET() {
  const guard = await requireHrOrAdmin();
  if (!guard.ok) return guard.response;
  try {
    const interventions = await findSignoffInterventions(createClient());
    return NextResponse.json({ interventions });
  } catch (err) {
    console.error("[admin/signoff-reconciliation]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "The sign-off reconciliation could not be completed." }, { status: 500 });
  }
}
