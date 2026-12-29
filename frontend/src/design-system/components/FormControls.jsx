import React from "react";
import { Search } from "lucide-react";

const baseFieldStyle = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: "var(--ds-radius-md)",
  border: "1px solid var(--ds-border)",
  background: "var(--ds-surface)",
  color: "var(--ds-text)",
  fontSize: 13,
  transition: "var(--ds-transition)",
};

export function Input({ label, error, style, className = "", ...rest }) {
  return (
    <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
      {label && <span style={{ fontWeight: 500, color: "var(--ds-text-secondary)" }}>{label}</span>}
      <input
        className={`ds-focus-ring ${className}`}
        style={{
          ...baseFieldStyle,
          borderColor: error ? "var(--ds-danger)" : "var(--ds-border)",
          ...style,
        }}
        {...rest}
      />
      {error && <span style={{ color: "var(--ds-danger)", fontSize: 11 }}>{error}</span>}
    </label>
  );
}

export function SearchField({ value, onChange, placeholder = "Search...", style, ...rest }) {
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", ...style }}>
      <Search
        size={14}
        style={{ position: "absolute", left: 10, color: "var(--ds-muted)", pointerEvents: "none" }}
      />
      <input
        className="ds-focus-ring"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        style={{ ...baseFieldStyle, paddingLeft: 30 }}
        {...rest}
      />
    </div>
  );
}

export function Select({ label, options = [], children, error, style, className = "", ...rest }) {
  return (
    <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
      {label && <span style={{ fontWeight: 500, color: "var(--ds-text-secondary)" }}>{label}</span>}
      <select
        className={`ds-focus-ring ${className}`}
        style={{
          ...baseFieldStyle,
          borderColor: error ? "var(--ds-danger)" : "var(--ds-border)",
          ...style,
        }}
        {...rest}
      >
        {children ||
          options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
      </select>
      {error && <span style={{ color: "var(--ds-danger)", fontSize: 11 }}>{error}</span>}
    </label>
  );
}

export function DatePicker({ label, error, style, ...rest }) {
  return <Input type="date" label={label} error={error} style={style} {...rest} />;
}
