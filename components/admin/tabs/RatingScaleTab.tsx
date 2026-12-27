"use client";

import { useMemo } from "react";
import { useAdminPanel } from "../AdminPanelContext";
import {
  CardWrapper,
  EmptyTableRow,
  thStyle,
  tdStyle,
} from "../admin-shared";

function factorColor(factor: number): string {
  if (factor <= 0.2) return "var(--ds-error)";
  if (factor <= 0.4) return "var(--ds-warning)";
  if (factor <= 0.6) return "var(--ds-warning)";
  if (factor <= 0.8) return "var(--ds-success)";
  return "var(--ds-success)";
}

export function RatingScaleTab() {
  const { ratingScale, referenceDataLoaded } = useAdminPanel();
  const sorted = useMemo(
    () => [...ratingScale].sort((a, b) => (Number(a.factor) ?? 0) - (Number(b.factor) ?? 0)),
    [ratingScale]
  );

  return (
    <CardWrapper
      title="Rating Scale"
      subtitle="1–10 numeric scale used in self-assessment and supervisor review"
      delay="0.20s"
    >
      <table data-stack-table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={thStyle}>Code</th>
            <th style={thStyle}>Factor</th>
            <th style={thStyle}>Label</th>
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (
            <EmptyTableRow colSpan={3}>
              {referenceDataLoaded ? "No rating scale entries configured." : "Rating scale could not be loaded."}
            </EmptyTableRow>
          )}
          {sorted.map((r) => {
            const f = Number(r.factor) ?? 0;
            const color = factorColor(f);
            return (
              <tr key={r.id} style={{ transition: "background 0.13s" }} onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ds-surface)"; }} onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                <td data-label="Code" style={{ ...tdStyle, fontWeight: 600, color: "var(--ds-text-primary)" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "28px", height: "28px", borderRadius: "6px", background: "var(--ds-surface)", border: "1px solid var(--ds-border)", fontFamily: "ui-monospace, monospace", fontSize: "12px" }}>{r.code}</span>
                </td>
                <td data-label="Factor" style={{ ...tdStyle, fontWeight: 600, color }}>{f}</td>
                <td data-label="Label" style={tdStyle}>{r.label}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p style={{ marginTop: 12, fontSize: "11px", color: "var(--ds-text-secondary)", borderTop: "1px solid var(--ds-border)", paddingTop: 10 }}>
        Ratings 1–10. Score = rating factor × competency weight.
      </p>
    </CardWrapper>
  );
}
