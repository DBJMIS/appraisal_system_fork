import { redirect } from "next/navigation";

/** Retired legacy manager review form; manager review lives on the appraisal page. */
export default async function LegacyManagerReviewPage({ params }: { params: Promise<{ appraisalId: string }> }) {
  const { appraisalId } = await params;
  redirect(`/appraisals/${encodeURIComponent(appraisalId)}`);
}
