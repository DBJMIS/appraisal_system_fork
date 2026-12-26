import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { roundHalfUp, type SummaryResult } from "@/lib/summary-calc";
import { allowAppraisalTestBypass } from "@/lib/appraisal-test-bypass";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { resolveSignoffRouting, storedSignerChain, type RoutedSigner } from "@/lib/signoff-routing";
import { loadAppraisalScoreView, type ScoreStanding } from "@/lib/appraisal-score-view";
import { AGREEMENT_VIEW_COLUMNS } from "@/lib/signoff-agreements";

export interface SignoffScores {
  workplan: number | null;
  competency: number | null;
  overall: number | null;
  ratingLabel: string;
  standing: ScoreStanding | null;
}

/** Headline figures from one engine result; competency points are the rounded sum of the rated sections. */
function signoffScores(result: SummaryResult, standing: ScoreStanding): SignoffScores {
  const points = (key: string) => result.components.find((c) => c.key === key)?.points ?? null;
  const rated = result.components.filter((c) => c.key !== "workplan");
  return {
    workplan: points("workplan"),
    competency: rated.every((c) => c.points != null) ? roundHalfUp(rated.reduce((s, c) => s + (c.points as number), 0), 1) : null,
    overall: result.totalPoints,
    ratingLabel: result.gradeBand ?? "—",
    standing,
  };
}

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
      .select(AGREEMENT_VIEW_COLUMNS)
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

    let scores: SignoffScores = { workplan: null, competency: null, overall: null, ratingLabel: "—", standing: null };
    try {
      const view = await loadAppraisalScoreView(
        supabase,
        appraisal as { id: string; status?: string | null; employee_id: string; is_management?: boolean | null; management_track?: boolean | null }
      );
      scores = signoffScores(view.result, view.standing);
    } catch (err) {
      console.error("[signoff/status] score unavailable", err instanceof Error ? err.message : err);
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
