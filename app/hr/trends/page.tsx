import { redirect } from "next/navigation";

interface PageProps {
  searchParams: Promise<{ cycle?: string }>;
}

/** The per-cycle trend is part of Performance analytics. */
export default async function HRTrendsPage({ searchParams }: PageProps) {
  const { cycle } = await searchParams;
  redirect(cycle ? `/hr/analytics?cycle=${encodeURIComponent(cycle)}` : "/hr/analytics");
}
