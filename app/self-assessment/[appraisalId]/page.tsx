import { redirect } from "next/navigation";

/** Retired legacy self-assessment form; the self-assessment lives on the appraisal page. */
export default async function LegacySelfAssessmentPage({ params }: { params: Promise<{ appraisalId: string }> }) {
  const { appraisalId } = await params;
  redirect(`/appraisals/${encodeURIComponent(appraisalId)}`);
}
