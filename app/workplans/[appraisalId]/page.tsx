import { redirect } from "next/navigation";

/** Retired legacy workplan editor; the workplan lives on the appraisal page. */
export default async function LegacyWorkplanPage({ params }: { params: Promise<{ appraisalId: string }> }) {
  const { appraisalId } = await params;
  redirect(`/appraisals/${encodeURIComponent(appraisalId)}`);
}
