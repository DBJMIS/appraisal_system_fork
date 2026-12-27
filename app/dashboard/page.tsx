import { getCurrentUser } from "@/lib/auth";
import { fetchEmployeeDashboardStrip } from "@/lib/dashboard-employee-strip";
import { fetchHrDashboardStats } from "@/lib/dashboard-hr-stats";
import { canViewAppraisalReports } from "@/lib/reporting/access";
import { fetchManagerDashboardStats } from "@/lib/dashboard-manager-stats";
import { getReportingStructureFromDynamics } from "@/lib/reporting-structure";
import { DashboardDbjClient } from "@/components/dashboard/dashboard-dbj-client";
import { ActionRequiredPanel } from "@/components/dashboard/ActionRequiredPanel";
import { PageHeader } from "@/components/ui/page-header";
import { loadActionItems } from "@/lib/action-items";
import { createClient } from "@supabase/supabase-js";

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL and service role key required");
  return createClient(url, key);
}

export default async function DashboardPage() {
  const user = await getCurrentUser();
  const employeeId = user?.employee_id ?? null;

  // Confidential HR figures are for the HR role. A system administrator role alone does not grant them.
  const isHR = canViewAppraisalReports(user);

  const dynamicsStructure = user
    ? await getReportingStructureFromDynamics(user.employee_id ?? null, user.email ?? null)
    : null;
  const isManager = (dynamicsStructure?.directReports?.length ?? 0) > 0;
  const isBoth = isHR && isManager;

  const strip = user ? await fetchEmployeeDashboardStrip(user, employeeId) : null;

  let hrStats = null;
  if (isHR) {
    try {
      hrStats = await fetchHrDashboardStats();
    } catch {
      hrStats = null;
    }
  }

  let actionItems: Awaited<ReturnType<typeof loadActionItems>> | null = null;
  if (user) {
    try {
      actionItems = await loadActionItems(getServiceClient(), user, { isHR });
    } catch {
      actionItems = null;
    }
  }

  let managerStats = null;
  if (isManager && user) {
    try {
      managerStats = await fetchManagerDashboardStats(user, dynamicsStructure);
      // "Pending reviews" counts what is actually waiting for this supervisor (workplan approvals, assessments, check-ins).
      if (actionItems && !actionItems.unavailable.includes("supervisor")) {
        managerStats = { ...managerStats, pending_reviews: actionItems.supervisor.length };
      }
    } catch {
      managerStats = null;
    }
  }

  const emptyStrip = {
    full_name: user?.name ?? null,
    appraisal_id: null,
    status: "DRAFT",
    stageIndex: 0,
    stageLabel: "—",
    latestScore: null,
    ratingLabel: null,
    recent_scores: [],
    feedback_pending_count: 0,
    development_profile_percent: 0,
  };

  return (
    <div className="space-y-5 px-0 pb-8">
      <PageHeader title="Dashboard" subtitle="What needs your action, then your appraisal." />
      {actionItems && (
        <ActionRequiredPanel
          items={actionItems}
          showEmployee={Boolean(employeeId) && (strip?.appraisal_id != null || actionItems.employee.length > 0)}
          showSupervisor={isManager || actionItems.supervisor.length > 0}
          showHr={isHR}
        />
      )}
      <DashboardDbjClient
        strip={strip ?? emptyStrip}
        isHR={isHR}
        isManager={isManager}
        isBoth={isBoth}
        hrStats={hrStats}
        managerStats={managerStats}
      />

      {!employeeId && user && (
        <div
          className="mx-auto max-w-7xl rounded-ds-panel px-6 py-4"
          style={{
            backgroundColor: "var(--ds-warning-subtle)",
            border: "1px solid var(--ds-warning-border)",
          }}
        >
          <p className="text-sm text-ds-warning">
            Your profile is not linked to an employee record. Connect your account in HR Administration to see
            your full appraisal data here.
          </p>
        </div>
      )}
    </div>
  );
}
