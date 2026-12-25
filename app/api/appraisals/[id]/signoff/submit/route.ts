import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { generateAppraisalPDFWithScore } from "@/lib/appraisal-pdf";
import { persistScoreSnapshot } from "@/lib/appraisal-score-snapshot";
import { uploadTransientDocument, createAgreement, cancelAgreement } from "@/lib/adobe-sign";
import { transitionStatus } from "@/lib/appraisal-workflow";
import { ESIGN_SYSTEM_ACTOR, recordAgreementAudit } from "@/lib/signoff-agreements";
import { resolveDepartmentHeadSystemUserId } from "@/lib/hrmis-approval-auth";
import { resolveManagerAccessForAppraisal } from "@/lib/appraisal-manager-access";
import { allowAppraisalTestBypass } from "@/lib/appraisal-test-bypass";
import { fetchCompletionReport } from "@/lib/appraisal-completion-report";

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

    const { data: appraisal, error: appErr } = await supabase
      .from("appraisals")
      .select("id, employee_id, manager_employee_id, status, manager_comments")
      .eq("id", appraisalId)
      .single();

    if (appErr || !appraisal) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const managerAccess = await resolveManagerAccessForAppraisal({
      supabase,
      appraisalId,
      appraisalEmployeeId: appraisal.employee_id,
      appraisalManagerEmployeeId: appraisal.manager_employee_id,
      currentEmployeeId: currentUser.employee_id ?? null,
    });
    const isManager = managerAccess.hasManagerAccess;
    const isHR = currentUser.roles?.some((r) => r === "hr" || r === "admin");
    if (!isManager && !isHR) {
      return NextResponse.json({ error: "Only the manager or HR may submit for sign-off" }, { status: 403 });
    }
    if (appraisal.status !== "MANAGER_REVIEW") {
      return NextResponse.json({ error: "Appraisal must be in MANAGER_REVIEW status" }, { status: 400 });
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
        { error: "An active sign-off agreement already exists. Cancel it before sending a new one." },
        { status: 409 }
      );
    }

    const report = await fetchCompletionReport(supabase, appraisalId);
    if (!report?.canSubmit) {
      const message = report?.blockers?.length
        ? `Complete all required fields before sign-off: ${report.blockers.join("; ")}`
        : "Complete all required fields before sign-off.";
      return NextResponse.json({ error: message, blockers: report?.blockers }, { status: 400 });
    }

    const { data: emp } = await supabase
      .from("employees")
      .select("full_name, email")
      .eq("employee_id", appraisal.employee_id)
      .single();
    const { data: mgr } = await supabase
      .from("employees")
      .select("full_name, email")
      .eq("employee_id", appraisal.manager_employee_id)
      .single();

    if (!emp?.email) return NextResponse.json({ error: "Employee email not found" }, { status: 400 });
    if (!mgr?.email) return NextResponse.json({ error: "Manager email not found" }, { status: 400 });

    const { data: managerUser } = await supabase
      .from("app_users")
      .select("role")
      .eq("employee_id", appraisal.manager_employee_id)
      .in("role", ["gm", "admin"])
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

    const hodEmployeeId = await resolveDepartmentHeadSystemUserId(appraisal.employee_id);
    let hod = null as { full_name: string | null; email: string | null } | null;
    if (hodEmployeeId) {
      const { data: hodEmp } = await supabase
        .from("employees")
        .select("full_name, email")
        .eq("employee_id", hodEmployeeId)
        .single();
      hod = hodEmp ?? null;
    }

    const managerActsAsFinalApprover =
      appraisal.manager_employee_id === hodEmployeeId || !!managerUser;

    const testOnlyEmployeeSigner = allowAppraisalTestBypass();

    const signers: { email: string; name: string }[] = [
      { email: emp.email, name: emp.full_name ?? "Employee" },
    ];

    if (!testOnlyEmployeeSigner) {
      if (!managerActsAsFinalApprover) {
        signers.push({ email: mgr.email, name: mgr.full_name ?? "Manager" });
      }

      if (managerActsAsFinalApprover) {
        signers.push({ email: mgr.email, name: mgr.full_name ?? "Manager" });
      } else {
        if (!hod?.email) return NextResponse.json({ error: "No HOD configured" }, { status: 500 });
        signers.push({ email: hod.email, name: hod.full_name ?? "Head of Department" });
      }
    }

    const body = await req.json().catch(() => ({}));

    // Claim the appraisal first: only one concurrent request can move it out of MANAGER_REVIEW,
    // so only one agreement can be created.
    const claim = await transitionStatus(
      supabase,
      appraisalId,
      "PENDING_SIGNOFF",
      currentUser.id,
      "Submitted for e-signature",
      { expectedFrom: "MANAGER_REVIEW" }
    );
    if (claim.error) {
      const status = claim.code === "DB_ERROR" ? 500 : 409;
      return NextResponse.json({ error: claim.error }, { status });
    }
    const releaseClaim = (note: string) =>
      transitionStatus(supabase, appraisalId, "MANAGER_REVIEW", ESIGN_SYSTEM_ACTOR, note, {
        expectedFrom: "PENDING_SIGNOFF",
      });

    if (body.managerComments != null) {
      await supabase
        .from("appraisals")
        .update({ manager_comments: body.managerComments })
        .eq("id", appraisalId);
    }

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

      const filename = `Appraisal_${(emp.full_name ?? "Employee").replace(/\s/g, "_")}_FY2026.pdf`;
      const transientId = await uploadTransientDocument(generated.pdf, filename);
      agreementId = await createAgreement({
        transientDocumentId: transientId,
        agreementName: `FY 2026 Annual Appraisal — ${emp.full_name ?? "Employee"}`,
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
      detail: { provider_agreement_id: agreementId, signer_count: signers.length },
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
        console.error("[signoff/submit] FINAL score snapshot not stored:", snapshotErr);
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
