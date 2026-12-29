import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Building2,
  CalendarCheck2,
  Phone,
  Search,
  User,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { searchApi } from "../api/index.js";
import { NAV_GROUPS } from "../layout/AppShell.jsx";

const CATEGORY_META = [
  { key: "leads", label: "Leads", icon: User },
  { key: "employees", label: "Employees", icon: Users },
  { key: "companies", label: "Companies", icon: Building2 },
  { key: "followups", label: "Follow-ups", icon: CalendarCheck2 },
  { key: "calls", label: "Calls", icon: Phone },
  { key: "teams", label: "Teams", icon: UsersRound },
];

function HighlightText({ text, query }) {
  const str = String(text || "");
  const q = String(query || "").trim();
  if (!q) return str;
  const idx = str.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return str;
  return (
    <>
      {str.slice(0, idx)}
      <mark style={{ background: "#dbeafe", color: "#1e40af", padding: "0 2px", borderRadius: 2 }}>
        {str.slice(idx, idx + q.length)}
      </mark>
      {str.slice(idx + q.length)}
    </>
  );
}

const canSeeNav = (user, permission) => {
  if (!permission) return true;
  if (user?.role === "ADMIN") return true;
  if (!Array.isArray(user?.permissions)) return false;
  return user.permissions.includes(permission);
};

export default function GlobalSearchModal({ open, user, onClose, onSelectResult, onNavigate }) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery("");
      setData(null);
      setError("");
      setActiveIndex(0);
    }
  }, [open]);

  const quickNavMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allNav = NAV_GROUPS.flatMap((g) => g.items).filter((item) =>
      canSeeNav(user, item.permission)
    );
    if (!q) return allNav.slice(0, 6);
    return allNav.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q)
    );
  }, [query, user]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setData(null);
      setLoading(false);
      setError("");
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const res = await searchApi.global(trimmed, {
          page: 1,
          limit: 6,
          signal: controller.signal,
        });
        setData(res.data);
        setActiveIndex(0);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message || "Search failed.");
        }
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  const flatItems = useMemo(() => {
    const list = quickNavMatches.map((nav) => ({
      kind: "nav",
      id: `nav-${nav.key}`,
      nav,
    }));
    if (data?.results) {
      for (const cat of CATEGORY_META) {
        const items = data.results[cat.key] || [];
        for (const item of items) {
          list.push({ kind: "record", id: `${cat.key}-${item.id}`, category: cat.key, item });
        }
      }
    }
    return list;
  }, [data, quickNavMatches]);

  const activateItem = (entry) => {
    if (!entry) return;
    if (entry.kind === "nav") {
      onNavigate?.(entry.nav.key);
    } else {
      onSelectResult?.({ category: entry.category, item: entry.item });
    }
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (flatItems.length > 0 ? (i + 1) % flatItems.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) =>
        flatItems.length > 0 ? (i - 1 + flatItems.length) % flatItems.length : 0
      );
    } else if (e.key === "Enter" && flatItems[activeIndex]) {
      e.preventDefault();
      activateItem(flatItems[activeIndex]);
    }
  };

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.5)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "72px 16px 16px",
        zIndex: 75,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-modal="true"
        aria-label="CRM Command Palette"
        style={{
          width: "100%",
          maxWidth: 640,
          background: "var(--ds-surface)",
          borderRadius: "var(--ds-radius-lg)",
          border: "1px solid var(--ds-border)",
          boxShadow: "var(--ds-shadow-lg)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "12px 14px",
            borderBottom: "1px solid var(--ds-border)",
          }}
        >
          <Search size={18} color="var(--ds-primary)" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search CRM records or jump to a page"
            placeholder="Jump to a section or search leads, phones, emails, calls..."
            style={{
              flex: 1,
              border: "none",
              outline: "none",
              fontSize: 14,
              background: "transparent",
              color: "var(--ds-text)",
            }}
          />
          {loading && <span style={{ fontSize: 12, color: "var(--ds-muted)" }}>Searching...</span>}
          <button type="button" className="btn ds-focus-ring" style={{ padding: "4px 8px" }} onClick={onClose} aria-label="Close search">
            <X size={14} />
          </button>
        </div>

        <div style={{ maxHeight: 440, overflowY: "auto", padding: 10 }}>
          {error && <div style={{ padding: 10, color: "var(--ds-danger)", fontSize: 13 }}>{error}</div>}

          {quickNavMatches.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--ds-muted)", padding: "4px 8px", textTransform: "uppercase" }}>
                Quick Navigation
              </div>
              {quickNavMatches.map((nav) => {
                const Icon = nav.icon;
                const flatIdx = flatItems.findIndex((f) => f.id === `nav-${nav.key}`);
                const isActive = flatIdx === activeIndex;
                return (
                  <button
                    key={nav.key}
                    type="button"
                    onClick={() => activateItem({ kind: "nav", nav })}
                    className="ds-focus-ring"
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "none",
                      background: isActive ? "var(--ds-primary-soft)" : "transparent",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 13,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
                      <Icon size={15} color="var(--ds-primary)" />
                      Go to <HighlightText text={nav.label} query={query} />
                    </span>
                    <ArrowRight size={13} color="var(--ds-muted)" />
                  </button>
                );
              })}
            </div>
          )}

          {query.trim() && !loading && data && flatItems.filter((f) => f.kind === "record").length === 0 && (
            <div style={{ padding: 18, textAlign: "center", fontSize: 13, color: "var(--ds-muted)" }}>
              No CRM records matched "{query.trim()}".
            </div>
          )}

          {data?.results &&
            CATEGORY_META.map((cat) => {
              const items = data.results[cat.key] || [];
              if (items.length === 0) return null;
              const Icon = cat.icon;
              return (
                <div key={cat.key} style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--ds-primary)", padding: "4px 8px", textTransform: "uppercase" }}>
                    {cat.label} ({data.counts?.[cat.key] ?? items.length})
                  </div>
                  {items.map((item) => {
                    const flatIdx = flatItems.findIndex(
                      (f) => f.id === `${cat.key}-${item.id}`
                    );
                    const isActive = flatIdx === activeIndex;
                    return (
                      <button
                        key={`${cat.key}-${item.id}`}
                        type="button"
                        onClick={() => activateItem({ kind: "record", category: cat.key, item })}
                        className="ds-focus-ring"
                        style={{
                          width: "100%",
                          textAlign: "left",
                          padding: "8px 10px",
                          borderRadius: 8,
                          border: "none",
                          background: isActive ? "var(--ds-primary-soft)" : "transparent",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          fontSize: 13,
                        }}
                      >
                        <Icon size={15} color="var(--ds-primary)" />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 600 }}>
                            <HighlightText text={item.displayName || item.name} query={query} />
                          </div>
                          <div style={{ fontSize: 11, color: "var(--ds-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <HighlightText
                              text={item.subtitle || (item.leadCount !== undefined ? `${item.leadCount} lead(s)` : "")}
                              query={query}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
