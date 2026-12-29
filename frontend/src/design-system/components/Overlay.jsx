import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "./Button.jsx";

export function Modal({ open, title, onClose, children, maxWidth = 520 }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.48)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 60,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{
          width: "100%",
          maxWidth,
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--ds-surface)",
          borderRadius: "var(--ds-radius-lg)",
          border: "1px solid var(--ds-border)",
          boxShadow: "var(--ds-shadow-lg)",
          padding: 20,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <strong style={{ fontSize: 16 }}>{title}</strong>
          <IconButton title="Close" size="sm" onClick={onClose}>
            <X size={14} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger = false,
  onConfirm,
  onCancel,
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth={400}>
      <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--ds-muted)" }}>{message}</p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Drawer({ open, title, onClose, children, width = 380 }) {
  if (!open) return null;
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.4)",
        display: "flex",
        justifyContent: "flex-end",
        zIndex: 60,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: width,
          height: "100%",
          background: "var(--ds-surface)",
          borderLeft: "1px solid var(--ds-border)",
          boxShadow: "var(--ds-shadow-lg)",
          padding: 18,
          overflowY: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <strong style={{ fontSize: 15 }}>{title}</strong>
          <IconButton title="Close" size="sm" onClick={onClose}>
            <X size={14} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}

export function DropdownMenu({ trigger, items = [], align = "right" }) {
  const [open, setOpen] = useState(false);

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <div onClick={() => setOpen((v) => !v)}>{trigger}</div>
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            [align]: 0,
            minWidth: 200,
            background: "var(--ds-surface)",
            border: "1px solid var(--ds-border)",
            borderRadius: "var(--ds-radius-md)",
            boxShadow: "var(--ds-shadow-md)",
            padding: 6,
            zIndex: 50,
            display: "grid",
            gap: 2,
          }}
        >
          {items.map((item, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setOpen(false);
                item.onClick?.();
              }}
              style={{
                textAlign: "left",
                padding: "7px 10px",
                borderRadius: "var(--ds-radius-sm)",
                border: "none",
                background: "transparent",
                color: item.danger ? "var(--ds-danger)" : "var(--ds-text)",
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
