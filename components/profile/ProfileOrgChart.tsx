"use client";

import { OrgChart } from "@/components/org/OrgChart";
import type { OrgChartPerson } from "@/lib/org-chart";

export function ProfileOrgChart({ reports, pageCycleName }: { reports: OrgChartPerson[]; pageCycleName?: string | null }) {
  return (
    <div>
      <h2 className="mb-3 text-[15px] font-semibold text-ds-text-primary">People reporting to you</h2>
      <OrgChart
        reports={reports}
        pageCycleName={pageCycleName}
        loadChildren={async (person) => {
          const res = await fetch(
            `/api/reporting/direct-reports?employeeId=${encodeURIComponent(person.hrEmployeeId)}&chart=1`
          );
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error ?? "Failed to load");
          return Array.isArray(data) ? data : [];
        }}
      />
    </div>
  );
}
