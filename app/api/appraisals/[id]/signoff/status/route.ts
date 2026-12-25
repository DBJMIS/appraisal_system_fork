import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { buildSummaryInput } from "@/lib/appraisal-summary-input";
import { calcSummary, GRADE_BANDS } from "@/lib/summary-calc";
import { allowAppraisalTestBypass } from "@/lib/appraisal-test-bypass";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { resolveSignoffRouting, storedSignerChain, type RoutedSigner } from "@/lib/signoff-routing";
import { resolveAppraisalManagementTrack } from "@/lib/management-track";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view_signoff");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const { data: agreement } = await supabase
      .from("appraisal_agreements")
      .select("*")
      .eq("appraisal_id", appraisalId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // The agreement's own signers when it has them; otherwise who would sign if it were sent now
    let chain: RoutedSigner[] | null = storedSignerChain(agreement?.signer_chain);
    let routingError: string | null = null;
    if (!chain) {
      const routing = await resolveSignoffRouting(supabase, appraisal, { employeeOnly: allowAppraisalTestBypass() });
      if (routing.ok) chain = routing.signers;
      else routingError = routing.error;
    }

    const byRole = (role: RoutedSigner["role"]) => chain?.find((s) => s.role === role);
    const final = chain && chain.length > 1 ? chain[chain.length - 1] : null;
    const signers = {
      employee: { full_name: byRole("EMPLOYEE")?.name ?? "—", email: byRole("EMPLOYEE")?.email ?? null },
      manager: { full_name: byRole("MANAGER")?.name ?? "—", email: byRole("MANAGER")?.email ?? null },
      hrOfficer: { full_name: final?.name ?? "—", email: final?.email ?? null },
    };
    const signerChain = (chain ?? []).map((s) => ({
      role: s.role,
      name: s.name,
      email: s.email,
      signedAt: (agreement?.[s.column] as string | null | undefined) ?? null,
    }));

    let scores: { workplan: number; competency: number; overall: number; ratingLabel: string } = {
      workplan: 0,
      competency: 0,
      overall: 0,
      ratingLabel: "—",
    };
    try {
      const showLeadership = await resolveAppraisalManagementTrack(
        appraisal as { employee_id: string; is_management?: boolean | null; management_track?: boolean | null }
      );
      const input = await buildSummaryInput(appraisalId, supabase, { showLeadership });
      const result = calcSummary(input);
      const points = (key: string) => result.components.find((c) => c.key === key)?.points ?? 0;
      scores = {
        workplan: points("workplan"),
        competency: points("cc") + points("prod") + points("technical") + points("leadership"),
        overall: result.totalPoints,
        ratingLabel: GRADE_BANDS[result.overallGrade]?.label ?? result.overallGrade,
      };
    } catch {
      // leave scores as default
    }

    return NextResponse.json({
      agreement: agreement ?? null,
      signers,
      signerChain,
      routingError,
      scores,
    });
  } catch (err) {
    console.error("[signoff/status]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not load the sign-off status." }, { status: 500 });
  }
}
