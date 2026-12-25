import { redirect } from "next/navigation";

type PageParams = { id: string } | Promise<{ id: string }>;

/**
 * Retired (Batch 5). This page showed scores from the retired second engine (appraisal_section_scores), which could
 * differ from the official result. The appraisal's Summary tab shows the single authoritative score.
 */
export default async function LegacyAppraisalSummaryPage({ params }: { params: PageParams }) {
  const { id } = await Promise.resolve(params);
  redirect(`/appraisals/${encodeURIComponent(id)}`);
}
