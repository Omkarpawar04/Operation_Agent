import React from "react";

const PALETTE = ["#1d4ed8", "#2563eb", "#0ea5e9", "#16a34a", "#d97706", "#dc2626", "#64748b"];

export function ChartContainer({ title, children }) {
  return (
    <div
      style={{
        background: "var(--ds-surface)",
        border: "1px solid var(--ds-border)",
        borderRadius: "var(--ds-radius-lg)",
        padding: 16,
        boxShadow: "var(--ds-shadow-xs)",
      }}
    >
      {title && <h4 style={{ margin: "0 0 12px", fontSize: 14, fontWeight: 600 }}>{title}</h4>}
      {children}
    </div>
  );
}

export function DsBarChart({ title, entries = [] }) {
  const maxVal = Math.max(0, ...entries.map((e) => e.value));
  return (
    <ChartContainer title={title}>
      {entries.length === 0 || maxVal === 0 ? (
        <div style={{ padding: 20, textAlign: "center", fontSize: 12, color: "var(--ds-muted)" }}>No data</div>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {entries.map((e, idx) => (
            <div key={e.label} style={{ display: "grid", gridTemplateColumns: "110px 1fr 40px", alignItems: "center", gap: 8, fontSize: 12 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.label}</span>
              <div style={{ height: 12, background: "var(--ds-primary-soft)", borderRadius: 999, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.max(4, (e.value / maxVal) * 100)}%`, background: e.color || PALETTE[idx % PALETTE.length], borderRadius: 999 }} />
              </div>
              <strong style={{ textAlign: "right" }}>{e.value}</strong>
            </div>
          ))}
        </div>
      )}
    </ChartContainer>
  );
}
