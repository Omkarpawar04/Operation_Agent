import React from "react";

const VARIANT_STYLES = {
  primary: {
    background: "var(--ds-primary)",
    color: "#ffffff",
    border: "1px solid var(--ds-primary)",
  },
  secondary: {
    background: "var(--ds-surface)",
    color: "var(--ds-text)",
    border: "1px solid var(--ds-border)",
  },
  ghost: {
    background: "transparent",
    color: "var(--ds-text-secondary)",
    border: "1px solid transparent",
  },
  danger: {
    background: "var(--ds-danger)",
    color: "#ffffff",
    border: "1px solid var(--ds-danger)",
  },
};

const SIZE_STYLES = {
  sm: { padding: "5px 10px", fontSize: 12 },
  md: { padding: "7px 14px", fontSize: 13 },
  lg: { padding: "10px 18px", fontSize: 14 },
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled = false,
  children,
  style,
  className = "",
  ...rest
}) {
  const v = VARIANT_STYLES[variant] || VARIANT_STYLES.secondary;
  const s = SIZE_STYLES[size] || SIZE_STYLES.md;
  return (
    <button
      className={`ds-focus-ring ${className}`}
      disabled={disabled || loading}
      style={{
        ...v,
        ...s,
        borderRadius: "var(--ds-radius-md)",
        fontWeight: 500,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        cursor: disabled || loading ? "not-allowed" : "pointer",
        opacity: disabled || loading ? 0.6 : 1,
        transition: "var(--ds-transition)",
        whiteSpace: "nowrap",
        ...style,
      }}
      {...rest}
    >
      {loading ? "Loading..." : children}
    </button>
  );
}

export function IconButton({
  title,
  variant = "secondary",
  size = "md",
  children,
  style,
  ...rest
}) {
  const pad = size === "sm" ? 6 : size === "lg" ? 10 : 8;
  return (
    <Button
      variant={variant}
      title={title}
      aria-label={title}
      style={{ padding: pad, ...style }}
      {...rest}
    >
      {children}
    </Button>
  );
}
