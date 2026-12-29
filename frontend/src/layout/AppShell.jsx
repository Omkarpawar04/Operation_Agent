import React, { useMemo, useState } from "react";
import {
  BarChart3,
  Bell,
  Briefcase,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Phone,
  Search,
  Settings,
  ShieldAlert,
  Users,
  UsersRound,
  X,
  Zap,
} from "lucide-react";
import { Avatar, Button, DropdownMenu } from "../design-system/index.js";

export const NAV_GROUPS = [
  {
    group: "WORKSPACE",
    items: [
      { key: "dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard.view" },
      { key: "leads", label: "Leads", icon: Briefcase, permission: "leads.view" },
      { key: "followups", label: "Follow-ups", icon: CalendarCheck2, permission: "followups.manage" },
      { key: "calling", label: "Calling", icon: Phone, permission: "calls.view" },
      { key: "whatsapp", label: "WhatsApp", icon: MessageSquare, permission: "whatsapp.view" },
    ],
  },
  {
    group: "MANAGEMENT",
    items: [
      { key: "employees", label: "Employees", icon: Users, permission: "users.view" },
      { key: "teams", label: "Teams", icon: UsersRound, permission: "teams.manage" },
      { key: "lead-import", label: "Lead Import", icon: FileSpreadsheet, permission: "leads.create" },
    ],
  },
  {
    group: "INSIGHTS",
    items: [
      { key: "reports", label: "Reports", icon: BarChart3, permission: "reports.view" },
      { key: "automation", label: "Automation", icon: Zap, permission: "settings.manage" },
    ],
  },
  {
    group: "ADMINISTRATION",
    items: [
      { key: "notifications", label: "Notifications", icon: Bell, permission: null },
      { key: "audit-logs", label: "Audit Logs", icon: ShieldAlert, permission: "settings.manage" },
      { key: "settings", label: "Settings", icon: Settings, permission: "settings.manage" },
    ],
  },
];

const hasUserPermission = (user, permission) => {
  if (!permission) return true;
  if (user?.role === "ADMIN") return true;
  if (!Array.isArray(user?.permissions)) return false;
  return user.permissions.includes(permission);
};

export default function AppShell({
  user,
  activeNav,
  onSelectNav,
  onOpenSearch,
  unreadCount = 0,
  recentUnread = [],
  onLogout,
  children,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.map((grp) => ({
      ...grp,
      items: grp.items.filter((item) => hasUserPermission(user, item.permission)),
    })).filter((grp) => grp.items.length > 0);
  }, [user]);

  const handleNavClick = (key) => {
    onSelectNav(key);
    setMobileOpen(false);
  };

  const renderNavContent = (isCompact = false) => (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div
        style={{
          height: 56,
          padding: isCompact ? "0 12px" : "0 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: isCompact ? "center" : "space-between",
          borderBottom: "1px solid rgba(255,255,255,0.12)",
        }}
      >
        {!isCompact && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 15, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            <span style={{ width: 26, height: 26, borderRadius: 7, background: "rgba(255,255,255,0.18)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
              C
            </span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {user?.organizationName || "CRM"}
            </span>
          </div>
        )}
        <button
          type="button"
          className="ds-focus-ring shell-collapse-btn"
          onClick={() => setCollapsed((v) => !v)}
          title={isCompact ? "Expand sidebar" : "Collapse sidebar"}
          style={{
            background: "rgba(255,255,255,0.1)",
            border: "none",
            color: "#ffffff",
            borderRadius: 6,
            padding: 5,
            cursor: "pointer",
            display: "inline-flex",
          }}
        >
          {isCompact ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
        </button>
      </div>

      <nav aria-label="Primary CRM Navigation" style={{ flex: 1, overflowY: "auto", padding: "12px 10px", display: "grid", gap: 14, alignContent: "start" }}>
        {visibleGroups.map((grp) => (
          <div key={grp.group} style={{ display: "grid", gap: 2 }}>
            {!isCompact && (
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", color: "rgba(255,255,255,0.58)", padding: "4px 10px" }}>
                {grp.group}
              </div>
            )}
            {grp.items.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleNavClick(item.key)}
                  title={item.label}
                  className="ds-focus-ring"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: isCompact ? "center" : "flex-start",
                    gap: 10,
                    padding: isCompact ? "9px" : "8px 10px",
                    borderRadius: 8,
                    border: "none",
                    background: active ? "rgba(255,255,255,0.18)" : "transparent",
                    color: active ? "#ffffff" : "rgba(255,255,255,0.82)",
                    fontWeight: active ? 600 : 500,
                    fontSize: 13,
                    cursor: "pointer",
                    transition: "var(--ds-transition)",
                  }}
                >
                  <Icon size={16} />
                  {!isCompact && <span>{item.label}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <div className="shell-root">
      {/* Desktop Sidebar */}
      <aside className={`shell-sidebar ${collapsed ? "is-collapsed" : ""}`}>
        {renderNavContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="shell-mobile-backdrop" onClick={() => setMobileOpen(false)}>
          <aside className="shell-mobile-drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "flex-end", padding: "8px 10px 0" }}>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                style={{ background: "none", border: "none", color: "#fff", cursor: "pointer" }}
              >
                <X size={18} />
              </button>
            </div>
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="shell-main">
        <header className="shell-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              type="button"
              className="shell-mobile-menu-btn ds-focus-ring"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>
            <Button
              size="sm"
              variant="secondary"
              onClick={onOpenSearch}
              title="Global Search (Ctrl+K)"
            >
              <Search size={14} />
              <span>Search CRM...</span>
              <span style={{ fontSize: 10, color: "var(--ds-muted)", marginLeft: 4 }}>Ctrl+K</span>
            </Button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, position: "relative" }}>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setBellOpen((v) => !v)}
              title="Notifications"
            >
              <Bell size={14} />
              {unreadCount > 0 && (
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--ds-primary)" }}>
                  {unreadCount}
                </span>
              )}
            </Button>

            {bellOpen && (
              <div
                style={{
                  position: "absolute",
                  top: 42,
                  right: 50,
                  width: 300,
                  background: "var(--ds-surface)",
                  border: "1px solid var(--ds-border)",
                  borderRadius: "var(--ds-radius-md)",
                  boxShadow: "var(--ds-shadow-md)",
                  padding: 10,
                  zIndex: 55,
                  display: "grid",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                  <strong>Notifications ({unreadCount} unread)</strong>
                  <button
                    type="button"
                    onClick={() => {
                      setBellOpen(false);
                      onSelectNav("notifications");
                    }}
                    style={{ background: "none", border: "none", color: "var(--ds-primary)", cursor: "pointer", fontWeight: 600 }}
                  >
                    View all
                  </button>
                </div>
                {recentUnread.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--ds-muted)" }}>All caught up!</div>
                ) : (
                  recentUnread.map((n) => (
                    <div key={n.id} style={{ padding: 6, borderRadius: 6, background: "var(--ds-primary-soft)", fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>{n.title}</div>
                      <div style={{ color: "var(--ds-muted)" }}>{n.message}</div>
                    </div>
                  ))
                )}
              </div>
            )}

            <DropdownMenu
              trigger={
                <button
                  type="button"
                  className="ds-focus-ring"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    background: "transparent",
                    border: "1px solid var(--ds-border)",
                    borderRadius: 999,
                    padding: "3px 10px 3px 4px",
                    cursor: "pointer",
                  }}
                >
                  <Avatar name={user?.fullName} size={26} />
                  <span className="shell-user-name" style={{ fontSize: 12, fontWeight: 600 }}>
                    {user?.fullName}
                  </span>
                </button>
              }
              items={[
                { label: `${user?.email || ""} (${user?.role || ""})`, onClick: () => {} },
                { label: "Notifications", onClick: () => onSelectNav("notifications") },
                { label: "Sign Out", danger: true, onClick: onLogout },
              ]}
            />
          </div>
        </header>

        <div className="shell-content">{children}</div>
      </div>
    </div>
  );
}
