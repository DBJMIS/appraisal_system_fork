import { redirect } from "next/navigation";

/** Retired standalone check-ins page; check-ins are a tab on the appraisal page. */
export default async function LegacyCheckInsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/appraisals/${encodeURIComponent(id)}`);
}
