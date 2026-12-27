import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

const RAW_CONTROL = /<(button|input|select|textarea)(\s|\/|>)/;
const HEX = /(?<!&)#[0-9a-fA-F]{3,8}\b/;

const RAW_CONTROL_EXCEPTIONS = new Set([
  "app/admin/360/page.tsx",
  "app/admin/360/questions/page.tsx",
  "app/admin/appraisals/create-missing/create-missing-client.tsx",
  "app/admin/appraisals/exceptions/page.tsx",
  "app/admin/users/user-administration-table.tsx",
  "app/development/eq/take/page.tsx",
  "app/error.tsx",
  "app/feedback/cycles/[id]/review/[reviewerId]/feedback-review-form.tsx",
  "app/hr/midyear/page.tsx",
  "app/hr/operational-plan/page.tsx",
  "components/admin/AdminTabs.tsx",
  "components/admin/DeliveryDetailDrawer.tsx",
  "components/admin/NotificationActivityPanel.tsx",
  "components/admin/OutstandingActionsPanel.tsx",
  "components/admin/SyncDetailDrawer.tsx",
  "components/admin/admin-panel.tsx",
  "components/admin/admin-shared.tsx",
  "components/admin/tabs/EmailPreviewTab.tsx",
  "components/admin/tabs/EmployeeSyncTab.tsx",
  "components/admin/tabs/VisibilityTab.tsx",
  "components/appraisal/AppraisalTabs.tsx",
  "components/appraisal/CompetencyAssessmentGrid.tsx",
  "components/appraisal/CompletionBar.tsx",
  "components/appraisal/DelegationTab.tsx",
  "components/appraisal/EvidenceBuilder.tsx",
  "components/appraisal/EvidenceScanResults.tsx",
  "components/appraisal/HRActionsTab.tsx",
  "components/appraisal/HrReviewPanel.tsx",
  "components/appraisal/HrWorkflowActions.tsx",
  "components/appraisal/MetricTypePicker.tsx",
  "components/appraisal/MyAppraisalsView.tsx",
  "components/appraisal/RatingButtons.tsx",
  "components/appraisal/RatingPillGroup.tsx",
  "components/appraisal/SignoffsTab.tsx",
  "components/appraisal/SubmitForApprovalAction.tsx",
  "components/appraisal/TechnicalCompetenciesSection.tsx",
  "components/appraisal/TeamAppraisalRows.tsx",
  "components/appraisal/WorkplanSection.tsx",
  "components/appraisal/checkins/ActiveCheckInCard.tsx",
  "components/appraisal/checkins/CheckInTab.tsx",
  "components/appraisal/checkins/MidyearAssessmentFields.tsx",
  "components/appraisal/checkins/MidyearReviewBanner.tsx",
  "components/appraisal/checkins/NewCheckInModal.tsx",
  "components/appraisal/checkins/ReopenMidyearDialog.tsx",
  "components/appraisal/workplan/EvidenceBadge.tsx",
  "components/appraisal/workplan/EvidenceModal.tsx",
  "components/appraisal/workplan/MidyearCarryForward.tsx",
  "components/appraisal/workplan/NumericDraftInput.tsx",
  "components/appraisal/workplan/WorkplanLayout.tsx",
  "components/appraisal/workplan/WorkplanUploadModal.tsx",
  "components/appraisals-list-controls.tsx",
  "components/dashboard/dashboard-dbj-client.tsx",
  "components/development-profile-form.tsx",
  "components/development/eq-results-card.tsx",
  "components/feedback/AssignReviewerModal.tsx",
  "components/hr-review-panel.tsx",
  "components/layout/notification-bell.tsx",
  "components/layout/sidebar.tsx",
  "components/layout/top-nav.tsx",
  "components/org/OrgChart.tsx",
  "components/performance-history-view.tsx",
  "components/profile/DirectReports.tsx",
  "components/profile/ReportsToCard.tsx",
  "components/reporting/CyclePicker.tsx",
]);

const HEX_EXCEPTIONS = new Set([
  "app/login/page.tsx",
  "components/appraisal/workplan/evidence-icons.ts",
  "components/dashboard/ScoreDistributionChart.tsx",
]);

function relativePath(filename) {
  const normalized = filename.replaceAll("\\", "/");
  const marker = "/Appraisal Management System/";
  const index = normalized.lastIndexOf(marker);
  return index >= 0 ? normalized.slice(index + marker.length) : normalized;
}

const designSystemPlugin = {
  rules: {
    "no-raw-controls-or-hex": {
      meta: {
        type: "problem",
        docs: { description: "Block raw controls and hardcoded colours outside shared components." },
        schema: [],
      },
      create(context) {
        const file = relativePath(context.filename ?? context.getFilename());
        if (!file.startsWith("app/") && !file.startsWith("components/")) return {};
        if (file.startsWith("components/ui/")) return {};
        return {
          Program(node) {
            const source = context.sourceCode.getText();
            if (!RAW_CONTROL_EXCEPTIONS.has(file) && RAW_CONTROL.test(source)) {
              context.report({ node, message: "Use the shared Button, Input, Select or Textarea instead of a raw control." });
            }
            if (!HEX_EXCEPTIONS.has(file) && HEX.test(source)) {
              context.report({ node, message: "Use a --ds-* token instead of a hardcoded colour." });
            }
          },
        };
      },
    },
  },
};

const config = [
  {
    ignores: [".next/**", "node_modules/**", ".tmp/**", "coverage/**", "next-env.d.ts", "supabase/functions/**"],
  },
  ...nextCoreWebVitals,
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    plugins: { "design-system": designSystemPlugin },
    rules: { "design-system/no-raw-controls-or-hex": "error" },
  },
];

export default config;
