import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { decideAppraisalAction, loadAppraisalForAction } from "@/lib/appraisal-access";
import { notifyAppraisalParties } from "@/lib/appraisal-notify";
import { finalisationBlockers } from "@/lib/appraisal-finalisation";
import {
  CORRECTION_ISSUE_INFO,
  CORRECTION_REASON_MIN,
  isCorrectionIssueType,
  isHrReturnForCorrectionEnabled,
  loadCorrections,
  openCorrection,
} from "@/lib/appraisal-corrections";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

/**
 * GET /api/appraisals/[id]/corrections — HR and the supervisor: corrections on this appraisal, newest first, with the
 * names of who raised and resolved them. HR in HR Review also gets what currently blocks completion.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view_corrections");
    if (!loaded.ok) return loaded.response;

    const corrections = await loadCorrections(supabase, appraisalId);
    const userIds = [...new Set(corrections.flatMap((c) => [c.raised_by, c.resolved_by]).filter(Boolean))] as string[];
    const names: Record<string, string> = {};
    if (userIds.length > 0) {
      const { data } = await supabase.from("app_users").select("id, display_name, email").in("id", userIds);
      for (const u of (data ?? []) as { id: string; display_name?: string | null; email?: string | null }[]) {
        names[u.id] = u.display_name || u.email || "HR";
      }
    }

    let blockers: { code: string; message: string }[] = [];
    const canRaise = decideAppraisalAction("raise_correction", loaded.relation, loaded.appraisal.status as string).allowed;
    if (canRaise) {
      blockers = await finalisationBlockers(supabase, { id: appraisalId, employee_id: String(loaded.appraisal.employee_id) });
    }

    return NextResponse.json({
      corrections: corrections.map((c) => ({
        ...c,
        raisedByName: names[c.raised_by] ?? null,
        resolvedByName: c.resolved_by ? names[c.resolved_by] ?? null : null,
      })),
      blockers,
      returnEnabled: isHrReturnForCorrectionEnabled(),
    });
  } catch (err) {
    console.error("[corrections GET]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not load the corrections." }, { status: 500 });
  }
}

/**
 * POST /api/appraisals/[id]/corrections — HR only, HR Review only, never on one's own appraisal.
 * Body: { issueType, reason, blocker?, returnToSupervisor? }. Records the correction, which holds the appraisal in HR
 * Review until HR resolves it. returnToSupervisor (assessment or signature issues only) also moves the appraisal back
 * to Manager Review, and is refused unless HR_RETURN_FOR_CORRECTION_ENABLED is on.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "raise_correction");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const body = await req.json().catch(() => ({}));
    const issueType = body?.issueType;
    if (!isCorrectionIssueType(issueType)) {
      return NextResponse.json({ error: "Choose the type of issue.", code: "VALIDATION_FAILED" }, { status: 422 });
    }
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
    if (reason.length < CORRECTION_REASON_MIN) {
      return NextResponse.json(
        { error: `Describe what needs correcting (at least ${CORRECTION_REASON_MIN} characters).`, code: "VALIDATION_FAILED" },
        { status: 422 }
      );
    }
    const blocker = typeof body?.blocker === "string" && body.blocker.trim() ? body.blocker.trim().slice(0, 1000) : null;
    const returnToSupervisor = body?.returnToSupervisor === true;
    if (returnToSupervisor) {
      if (!isHrReturnForCorrectionEnabled()) {
        return NextResponse.json(
          {
            error: "Returning a signed appraisal to the supervisor is not switched on. Record the correction and agree the next step with HR management.",
            code: "RETURN_DISABLED",
          },
          { status: 403 }
        );
      }
      if (!CORRECTION_ISSUE_INFO[issueType].mayReturn) {
        return NextResponse.json(
          { error: "Only assessment or signature issues can be returned to the supervisor.", code: "RETURN_NOT_ALLOWED" },
          { status: 400 }
        );
      }
    }

    const result = await openCorrection(supabase, {
      appraisalId,
      issueType,
      reason,
      blocker,
      nextEmployeeId: (appraisal.manager_employee_id as string | null) ?? null,
      returnToSupervisor,
      actor: user!.id,
    });
    if (!result.ok) return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });

    if (result.returned) {
      await notifyAppraisalParties(
        appraisal,
        {
          event: "RETURNED_FOR_CORRECTION",
          title: "Appraisal returned for correction",
          body: `HR returned this appraisal to Manager Review for correction. It will need to be signed again. Reason: ${reason}`,
          emailTo: ["manager"],
          ref: `C:${result.id}`,
        },
        supabase
      );
    }

    return NextResponse.json({ success: true, id: result.id, returned: result.returned === true });
  } catch (err) {
    console.error("[corrections POST]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The correction could not be recorded. Nothing was changed." }, { status: 500 });
  }
}
