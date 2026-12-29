import React from "react";
import { Button } from "./Button.jsx";

export function Table({ columns = [], data = [], emptyMessage = "No records found.", onRowClick }) {
  if (!data || data.length === 0) {
    return (
      <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: "var(--ds-muted)" }}>
        {emptyMessage}
      </div>
    );
  }
  return (
    <div style={{ overflowX: "auto", width: "100%" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ borderBottom: "1px solid var(--ds-border)", textAlign: "left", color: "var(--ds-muted)" }}>
            {columns.map((col) => (
              <th key={col.key} style={{ padding: "10px 8px", fontWeight: 600, fontSize: 12 }}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, idx) => (
            <tr
              key={row.id || idx}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              style={{
                borderBottom: "1px solid var(--ds-border)",
                cursor: onRowClick ? "pointer" : "default",
              }}
            >
              {columns.map((col) => (
                <td key={col.key} style={{ padding: "10px 8px" }}>
                  {col.render ? col.render(row) : row[col.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page = 1, totalPages = 1, totalRecords, onPageChange }) {
  if (totalPages <= 1) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 12, color: "var(--ds-muted)" }}>
      <Button size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </Button>
      <span>
        Page {page} of {totalPages}
        {totalRecords !== undefined ? ` (${totalRecords} records)` : ""}
      </span>
      <Button size="sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
        Next
      </Button>
    </div>
  );
}

export function Tabs({ tabs = [], activeKey, onChange }) {
  return (
    <div style={{ display: "flex", gap: 6, borderBottom: "1px solid var(--ds-border)", paddingBottom: 8, flexWrap: "wrap" }}>
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        return (
          <Button
            key={tab.key}
            size="sm"
            variant={active ? "primary" : "ghost"}
            onClick={() => onChange(tab.key)}
          >
            {tab.label}
          </Button>
        );
      })}
    </div>
  );
}

const BADGE_TONES = {
  success: { bg: "var(--ds-success-soft)", color: "var(--ds-success)" },
  warning: { bg: "var(--ds-warning-soft)", color: "var(--ds-warning)" },
  danger: { bg: "var(--ds-danger-soft)", color: "var(--ds-danger)" },
  info: { bg: "var(--ds-primary-soft)", color: "var(--ds-primary)" },
  neutral: { bg: "var(--ds-surface-muted)", color: "var(--ds-text-secondary)" },
};

export function StatusBadge({ label, tone = "neutral" }) {
  const t = BADGE_TONES[tone] || BADGE_TONES.neutral;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 8px",
        borderRadius: "var(--ds-radius-full)",
        background: t.bg,
        color: t.color,
        fontSize: 11,
        fontWeight: 600,
      }}
    >
      {label}
    </span>
  );
}

export function Avatar({ name = "?", size = 32 }) {
  const initials = String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "var(--ds-radius-full)",
        background: "var(--ds-primary-soft)",
        color: "var(--ds-primary)",
        border: "1px solid var(--ds-primary-border)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: Math.max(11, Math.round(size * 0.38)),
        flexShrink: 0,
      }}
    >
      {initials || "?"}
    </div>
  );
}

export function Tooltip({ text, children }) {
  return (
    <span title={text} style={{ display: "inline-flex" }}>
      {children}
    </span>
  );
}

export function StatCard({ label, value, hint }) {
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
      <div style={{ fontSize: 12, color: "var(--ds-muted)", fontWeight: 500 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: "var(--ds-primary)", marginTop: 6 }}>{value}</div>
      {hint && <div style={{ fontSize: 11, color: "var(--ds-muted)", marginTop: 4 }}>{hint}</div>}
    </div>
  );
}
