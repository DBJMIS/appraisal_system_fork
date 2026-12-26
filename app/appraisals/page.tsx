import { getCurrentUser } from "@/lib/auth";
import { getAppraisalsListForUser } from "@/lib/appraisals-list-data";
import { loadOrgChartForUser } from "@/lib/org-chart-data";
import { MyAppraisalsView } from "@/components/appraisal/MyAppraisalsView";
import type { TeamAppraisalRow } from "@/components/appraisal/TeamAppraisalRows";
import type { AppraisalListItem } from "@/lib/appraisals-list-data";
import type { OrgChartPerson } from "@/lib/org-chart";
import { withholdUnopenableAppraisals } from "@/lib/org-chart-access";

function orgFromTeam(rows: AppraisalListItem[]): OrgChartPerson[] {
  return rows.map((row) => ({
    hrEmployeeId: row.employeeId,
    systemUserId: row.employeeId,
    name: row.employeeName,
    jobTitle: null,
    inactive: false,
    appraisal: {
      appraisalId: row.appraisalId,
      status: row.status,
      access: row.access ?? "direct",
      cycleName: row.cycleName,
    },
    reports: orgFromTeam(row.team ?? []),
  }));
}

export default async function AppraisalsPage() {
  const user = await getCurrentUser();
  const isHR = user?.roles?.includes("hr") ?? false;
  const { myAppraisals, reportsAppraisals } = await getAppraisalsListForUser(user);
  const org = await loadOrgChartForUser(user);

  return (
    <MyAppraisalsView
      own={myAppraisals.map((row) => ({
        appraisalId: row.appraisalId,
        cycleName: row.cycleName,
        reviewType: row.reviewType,
        status: row.status,
      }))}
      team={reportsAppraisals as TeamAppraisalRow[]}
      orgReports={
        org.reports.length > 0
          ? org.reports
          : user
            ? await withholdUnopenableAppraisals(user, orgFromTeam(reportsAppraisals))
            : []
      }
      viewerName={user?.name ?? null}
      isHR={isHR}
    />
  );
}
