import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertCircle, Inbox, X } from "lucide-react";
import { Button } from "./Button.jsx";

const ToastContext = createContext({ addToast: () => {} });

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, tone = "info") => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div
        style={{
          position: "fixed",
          bottom: 18,
          right: 18,
          display: "grid",
          gap: 8,
          zIndex: 80,
          maxWidth: 340,
        }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            style={{
              background: "var(--ds-surface)",
              border: `1px solid ${t.tone === "error" ? "var(--ds-danger)" : "var(--ds-primary-border)"}`,
              borderRadius: "var(--ds-radius-md)",
              boxShadow: "var(--ds-shadow-md)",
              padding: "10px 12px",
              fontSize: 13,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <span>{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

export function EmptyState({ title = "Nothing here yet", description, action }) {
  return (
    <div
      style={{
        padding: 32,
        textAlign: "center",
        background: "var(--ds-surface)",
        border: "1px dashed var(--ds-border-strong)",
        borderRadius: "var(--ds-radius-lg)",
        display: "grid",
        gap: 8,
        justifyItems: "center",
      }}
    >
      <Inbox size={24} color="var(--ds-muted)" />
      <strong style={{ fontSize: 14 }}>{title}</strong>
      {description && <div style={{ fontSize: 13, color: "var(--ds-muted)", maxWidth: 380 }}>{description}</div>}
      {action}
    </div>
  );
}

export function LoadingSkeleton({ rows = 4, height = 18 }) {
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="ds-skeleton" style={{ height, width: i === rows - 1 ? "72%" : "100%" }} />
      ))}
    </div>
  );
}

export function ErrorState({ message = "Something went wrong.", onRetry }) {
  return (
    <div
      style={{
        padding: 16,
        background: "var(--ds-danger-soft)",
        border: "1px solid #fecaca",
        borderRadius: "var(--ds-radius-md)",
        color: "var(--ds-danger)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        fontSize: 13,
      }}
    >
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <AlertCircle size={16} />
        {message}
      </span>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        flexWrap: "wrap",
        gap: 12,
        marginBottom: 16,
      }}
    >
      <div>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "var(--ds-text)" }}>{title}</h2>
        {subtitle && <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--ds-muted)" }}>{subtitle}</p>}
      </div>
      {actions && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}

export function Breadcrumbs({ items = [] }) {
  return (
    <nav aria-label="Breadcrumb" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--ds-muted)", marginBottom: 8 }}>
      {items.map((item, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <span>/</span>}
          {item.onClick ? (
            <button
              type="button"
              onClick={item.onClick}
              style={{ background: "none", border: "none", padding: 0, color: "var(--ds-primary)", cursor: "pointer", fontSize: 12 }}
            >
              {item.label}
            </button>
          ) : (
            <span style={{ color: idx === items.length - 1 ? "var(--ds-text)" : "var(--ds-muted)", fontWeight: idx === items.length - 1 ? 600 : 400 }}>
              {item.label}
            </span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}

export function FilterBar({ children }) {
  return (
    <div
      style={{
        background: "var(--ds-surface)",
        border: "1px solid var(--ds-border)",
        borderRadius: "var(--ds-radius-lg)",
        padding: 12,
        marginBottom: 16,
        display: "grid",
        gap: 8,
        gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
      }}
    >
      {children}
    </div>
  );
}
