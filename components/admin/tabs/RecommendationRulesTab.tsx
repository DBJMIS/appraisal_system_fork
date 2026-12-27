"use client";

import { useAdminPanel } from "../AdminPanelContext";
import {
  CardWrapper,
  ActionButton,
  IconButton,
  ActiveBadge,
  EmptyTableRow,
  PlusIcon,
  PencilIcon,
  TrashIcon,
  thStyle,
  tdStyle,
} from "../admin-shared";

export function RecommendationRulesTab() {
  const {
    rules,
    setRuleModal,
    setDeleteConfirm,
    toggleRuleActive,
    emptyRuleForm,
    referenceDataLoaded,
  } = useAdminPanel();

  return (
    <CardWrapper
      title="Recommendation Rules"
      subtitle="Map rating labels to HR actions"
      delay="0.24s"
      rightAction={<ActionButton variant="primary" onClick={() => setRuleModal({ open: true, mode: "create", data: emptyRuleForm })}><PlusIcon /> Create Rule</ActionButton>}
    >
      <table data-stack-table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={thStyle}>Rating Label</th>
            <th style={thStyle}>Recommendation</th>
            <th style={thStyle}>Description</th>
            <th style={thStyle}>Status</th>
            <th style={{ ...thStyle, width: "180px" }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rules.length === 0 && (
            <EmptyTableRow colSpan={5}>
              {referenceDataLoaded ? "No recommendation rules configured." : "Recommendation rules could not be loaded."}
            </EmptyTableRow>
          )}
          {rules.map((r) => (
            <tr key={r.id} style={{ transition: "background 0.13s" }} onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-surface)"; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
              <td data-label="Rating label" style={{ ...tdStyle, fontWeight: 600, color: "var(--ds-text-primary)" }}>{r.rating_label}</td>
              <td data-label="Recommendation" style={tdStyle}>{r.recommendation}</td>
              <td data-label="Description" style={{ ...tdStyle, color: "var(--ds-text-secondary)" }}>{r.description ?? "—"}</td>
              <td data-label="Status" style={tdStyle}><ActiveBadge active={r.active} /></td>
              <td data-label="Actions" style={tdStyle}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <IconButton onClick={() => setRuleModal({ open: true, mode: "edit", id: r.id, data: { rating_label: r.rating_label, recommendation: r.recommendation, description: r.description ?? "" } })}><PencilIcon /></IconButton>
                  <ActionButton onClick={() => toggleRuleActive(r)}>{r.active ? "Deactivate" : "Activate"}</ActionButton>
                  <IconButton variant="danger" onClick={() => setDeleteConfirm({ open: true, type: "rule", id: r.id, name: r.rating_label })}><TrashIcon /></IconButton>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </CardWrapper>
  );
}
