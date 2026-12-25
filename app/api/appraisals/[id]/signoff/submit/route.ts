import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { generateAppraisalPDFWithScore } from "@/lib/appraisal-pdf";
import { persistScoreSnapshot } from "@/lib/appraisal-score-snapshot";
import { uploadTransientDocument, createAgreement, cancelAgreement } from "@/lib/adobe-sign";
import { transitionHttpStatus, transitionStatus } from "@/lib/appraisal-workflow";
import { ESIGN_SYSTEM_ACTOR, recordAgreementAudit } from "@/lib/signoff-agreements";
import { allowAppraisalTestBypass } from "@/lib/appraisal-test-bypass";
import { fetchCompletionReport } from "@/lib/appraisal-completion-report";
import { ManagementTrackError } from "@/lib/management-track";
import { loadAppraisalForAction } from "@/lib/appraisal-access";
import { resolveSignoffRouting } from "@/lib/signoff-routing";
import { appraisalCycleLabel, cycleLabelForFileName } from "@/lib/appraisal-cycle-label";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase config");
  return createClient(url, key);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: appraisalId } = await params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, currentUser, appraisalId, "submit_signoff");
    if (!loaded.ok) return loaded.response;
    const { appraisal } = loaded;

    const body = await req.json().catch(() => ({}));
    if (body.managerComments != null && typeof body.managerComments !== "string") {
      return NextResponse.json({ error: "managerComments must be text", code: "VALIDATION_FAILED" }, { status: 400 });
    }

    const { data: active, error: activeErr } = await supabase
      .from("appraisal_agreements")
      .select("id")
      .eq("appraisal_id", appraisalId)
      .eq("status", "OUT_FOR_SIGNATURE")
      .limit(1);
    if (activeErr) {
      return NextResponse.json({ error: "Could not check for an existing sign-off agreement" }, { status: 500 });
    }
    if (active && active.length > 0) {
      return NextResponse.json(
        { error: "An active sign-off agreement already exists. Cancel it before sending a new one.", code: "AGREEMENT_OPEN" },
        { status: 409 }
      );
    }

    let report;
    try {
      report = await fetchCompletionReport(supabase, appraisalId);
    } catch (err) {
      if (err instanceof ManagementTrackError) {
        return NextResponse.json(
          { error: "The employee's management track could not be confirmed from HR. Try again later.", code: "TRACK_UNAVAILABLE" },
          { status: 503 }
        );
      }
      throw err;
    }
    if (!report?.canSubmit) {
      const message = report?.blockers?.length
        ? `Complete all required fields before sign-off: ${report.blockers.join("; ")}`
        : "Complete all required fields before sign-off.";
      return NextResponse.json({ error: message, code: "VALIDATION_FAILED", blockers: report?.blockers }, { status: 422 });
    }

    const routing = await resolveSignoffRouting(supabase, appraisal, { employeeOnly: allowAppraisalTestBypass() });
    if (!routing.ok) {
      return NextResponse.json({ error: routing.error, code: routing.code }, { status: 422 });
    }
    const signers = routing.signers.map((s) => ({ email: s.email as string, name: s.name }));
    const employeeName = routing.signers[0].name;

    // Claim the appraisal first: only one concurrent request can move it out of MANAGER_REVIEW,
    // so only one agreement can be created.
    const claim = await transitionStatus(
      supabase,
      appraisalId,
      "PENDING_SIGNOFF",
      currentUser.id,
      "Submitted for e-signature",
      { expectedFrom: "MANAGER_REVIEW", detail: { signer_roles: routing.signers.map((s) => s.role) } }
    );
    if (claim.error) {
      return NextResponse.json({ error: claim.error, code: claim.code }, { status: transitionHttpStatus(claim.code) });
    }
    const releaseClaim = (note: string) =>
      transitionStatus(supabase, appraisalId, "MANAGER_REVIEW", ESIGN_SYSTEM_ACTOR, note, {
        expectedFrom: "PENDING_SIGNOFF",
      });

    if (body.managerComments != null) {
      const { error: commentErr } = await supabase
        .from("appraisals")
        .update({ manager_comments: String(body.managerComments).slice(0, 5000) })
        .eq("id", appraisalId);
      if (commentErr) {
        await releaseClaim("Sign-off comments could not be saved; returned to Manager Review");
        return NextResponse.json({ error: "Your comments could not be saved. Please try again." }, { status: 500 });
      }
    }

    const cycleLabel = await appraisalCycleLabel(supabase, appraisal.cycle_id as string | null | undefined);
    let agreementId: string;
    let draftPath: string;
    let scoreSource: Awaited<ReturnType<typeof generateAppraisalPDFWithScore>>["scoreSource"];
    try {
      const generated = await generateAppraisalPDFWithScore(appraisalId);
      scoreSource = generated.scoreSource;

      draftPath = `${appraisalId}/draft-${Date.now()}.pdf`;
      const { error: storageError } = await supabase.storage
        .from("appraisal-pdfs")
        .upload(draftPath, generated.pdf, { contentType: "application/pdf" });
      if (storageError) throw new Error("Draft PDF could not be stored");

      const filename = `Appraisal_${employeeName.replace(/\s/g, "_")}_${cycleLabelForFileName(cycleLabel)}.pdf`;
      const transientId = await uploadTransientDocument(generated.pdf, filename);
      agreementId = await createAgreement({
        transientDocumentId: transientId,
        agreementName: `${cycleLabel === "current" ? "" : `${cycleLabel} `}Annual Appraisal — ${employeeName}`,
        signers,
        externalId: appraisalId,
      });
    } catch (startErr) {
      console.error("[signoff/submit] agreement could not be created", {
        appraisalId,
        error: startErr instanceof Error ? startErr.message : "unknown",
      });
      await releaseClaim("E-signature request could not be created; returned to Manager Review");
      return NextResponse.json(
        { error: "The sign-off request could not be sent to Adobe Sign. The appraisal is back in Manager Review; please try again." },
        { status: 502 }
      );
    }

    const { error: insertErr } = await supabase.from("appraisal_agreements").insert({
      appraisal_id: appraisalId,
      adobe_agreement_id: agreementId,
      status: "OUT_FOR_SIGNATURE",
      draft_pdf_path: draftPath,
      initiated_by: currentUser.employee_id ?? null,
      signer_chain: routing.signers,
    });
    if (insertErr) {
      // The agreement exists in Adobe but not here: withdraw it so it can never be signed unseen.
      let withdrawn = false;
      try {
        await cancelAgreement(agreementId, "Sign-off request could not be recorded by the appraisal system");
        withdrawn = true;
      } catch {
        withdrawn = false;
      }
      await releaseClaim("E-signature request could not be recorded; returned to Manager Review");
      await recordAgreementAudit(supabase, {
        appraisalId,
        actor: currentUser.id,
        summary: withdrawn
          ? "Sign-off request could not be recorded and was withdrawn from Adobe Sign"
          : "Sign-off request could not be recorded and could not be withdrawn from Adobe Sign. HR must cancel it in Adobe Sign.",
        detail: { provider_agreement_id: agreementId, withdrawn },
      });
      console.error("[signoff/submit] agreement row insert failed", { appraisalId, withdrawn });
      return NextResponse.json(
        {
          error: withdrawn
            ? "The sign-off request could not be saved and was withdrawn from Adobe Sign. Please try again."
            : "The sign-off request could not be saved. Contact HR before trying again.",
        },
        { status: 500 }
      );
    }

    await recordAgreementAudit(supabase, {
      appraisalId,
      actor: currentUser.id,
      summary: `Sign-off agreement sent to ${signers.length} signer(s) through Adobe Sign`,
      detail: { provider_agreement_id: agreementId, signer_count: signers.length, signer_roles: routing.signers.map((s) => s.role) },
    });

    if (scoreSource) {
      try {
        await persistScoreSnapshot({
          supabase,
          appraisalId,
          scoreType: "FINAL",
          isManagementTrack: scoreSource.isManagementTrack,
          input: scoreSource.input,
          result: scoreSource.result,
          actor: currentUser.id,
        });
      } catch (snapshotErr) {
        // A FINAL snapshot already exists after a dispute and resubmission; it is kept, never replaced (Batch 5)
        console.error("[signoff/submit] FINAL score snapshot not stored:", snapshotErr instanceof Error ? snapshotErr.message : snapshotErr);
        await supabase.from("appraisal_audit").insert({
          appraisal_id: appraisalId,
          action_type: "score_snapshot_not_stored",
          actor_id: null,
          summary: "FINAL score snapshot was not stored for this sign-off request",
          detail: { actor: currentUser.id, provider_agreement_id: agreementId, reason: snapshotErr instanceof Error ? snapshotErr.message : "unknown" },
        });
      }
    }

    try {
      const { createNotificationForEmployeeId } = await import("@/lib/notifications/create");
      await createNotificationForEmployeeId(appraisal.employee_id, {
        type: "appraisal.sign_off_ready",
        title: "Sign-off started",
        body: "Your appraisal is ready for sign-off. Check your email from Adobe Sign to add your signature.",
        link: `/appraisals/${appraisalId}`,
        metadata: { appraisal_id: appraisalId },
      });
    } catch {
      /* non-blocking */
    }

    return NextResponse.json({ success: true, agreementId });
  } catch (err) {
    console.error("[signoff/submit] failed", { error: err instanceof Error ? err.message : "unknown" });
    return NextResponse.json({ error: "Sign-off could not be submitted. Please try again." }, { status: 500 });
  }
}
