import { getHRReviewList, getHRReviewFilterOptions } from "@/lib/hr-review-data";
import { HRReviewPanel } from "@/components/hr-review-panel";
import { requireAppraisalReportViewer } from "@/lib/reporting/access";

interface PageProps {
  searchParams: Promise<{ cycle?: string; division?: string; department?: string }>;
}

export default async function HRReviewPage({ searchParams }: PageProps) {
  await requireAppraisalReportViewer();
  const params = await searchParams;
  const filters = {
    cycleId: params.cycle ?? null,
    divisionId: params.division ?? null,
    departmentId: params.department ?? null,
  };

  const [rows, filterOptions] = await Promise.all([
    getHRReviewList(filters),
    getHRReviewFilterOptions(),
  ]);

  return <HRReviewPanel rows={rows} filterOptions={filterOptions} />;
}
