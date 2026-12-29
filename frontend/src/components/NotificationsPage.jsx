import React, { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, CheckCircle2, RefreshCw, Trash2 } from "lucide-react";
import { crmApi } from "../services/api.js";

const TYPES = [
  "",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "FOLLOW_UP_UPCOMING",
  "FOLLOW_UP_DUE",
  "FOLLOW_UP_OVERDUE",
  "FOLLOW_UP_COMPLETED",
  "FOLLOW_UP_CANCELLED",
  "CALL_MISSED",
  "CALL_FOLLOW_UP_REQUIRED",
  "MANAGER_OVERDUE_ALERT",
  "AUTOMATION",
  "AUTOMATION_FAILED",
];

const REMINDER_OPTIONS = [
  { value: 15, label: "15 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

export default function NotificationsPage({ onNavigateToLead, onUnreadChange }) {
  const [typeFilter, setTypeFilter] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, totalRecords: 0 });
  const [unreadCount, setUnreadCount] = useState(0);

  const [prefs, setPrefs] = useState({
    leadAssignments: true,
    followUpReminders: true,
    overdueFollowUps: true,
    teamUpdates: true,
    automationAlerts: true,
    reminderLeadMinutes: 15,
  });

  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async (targetPage = 1) => {
    setLoading(true);
    setError("");
    try {
      const res = await crmApi.fetchNotifications({
        page: targetPage,
        limit: 15,
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(unreadOnly ? { unreadOnly: "true" } : {}),
      });
      setNotifications(res.data?.notifications || []);
      setPagination(res.data?.pagination || { page: targetPage, totalPages: 1, totalRecords: 0 });
      const count = res.data?.unreadCount ?? 0;
      setUnreadCount(count);
      onUnreadChange?.(count);
      setPage(targetPage);
    } catch (err) {
      setError(err.message || "Unable to load notifications.");
    } finally {
      setLoading(false);
    }
  }, [typeFilter, unreadOnly, onUnreadChange]);

  useEffect(() => {
    loadNotifications(1);
  }, [loadNotifications]);

  useEffect(() => {
    crmApi
      .fetchNotificationPreferences()
      .then((res) => {
        if (res.data) setPrefs(res.data);
      })
      .catch(() => {});
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await crmApi.markNotificationRead(id);
      loadNotifications(page);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await crmApi.markAllNotificationsRead();
      setMsg("All notifications marked as read.");
      loadNotifications(page);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDismiss = async (id) => {
    try {
      await crmApi.dismissNotification(id);
      loadNotifications(page);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSavePrefs = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      const res = await crmApi.updateNotificationPreferences({
        leadAssignments: prefs.leadAssignments,
        followUpReminders: prefs.followUpReminders,
        overdueFollowUps: prefs.overdueFollowUps,
        teamUpdates: prefs.teamUpdates,
        automationAlerts: prefs.automationAlerts,
        reminderLeadMinutes: Number(prefs.reminderLeadMinutes),
      });
      setPrefs(res.data);
      setMsg("Notification preferences saved.");
    } catch (err) {
      setError(err.message || "Failed to update preferences.");
    }
  };

  return (
    <div style={{ padding: 20, maxWidth: 1200, margin: "0 auto", width: "100%", overflowY: "auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Bell size={20} color="var(--primary)" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Notification Center ({unreadCount} unread)</h2>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn" onClick={handleMarkAllRead} disabled={unreadCount === 0}>
            <CheckCheck size={14} />
            <span>Mark all as read</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={() => loadNotifications(page)} disabled={loading}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {msg && (
        <div style={{ padding: "8px 12px", borderRadius: 8, background: "var(--primary-soft)", color: "var(--primary)", marginBottom: 12, fontSize: 13 }}>
          {msg}
        </div>
      )}
      {error && (
        <div style={{ padding: "8px 12px", borderRadius: 8, background: "#fef2f2", color: "var(--danger)", marginBottom: 12, fontSize: 13 }}>
          {error}
        </div>
      )}

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "2fr 1fr", alignItems: "start" }}>
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
            <select className="input" style={{ width: "auto" }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">All Types</option>
              {TYPES.filter(Boolean).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
              <span>Unread only</span>
            </label>
          </div>

          {loading ? (
            <div style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}>Loading notifications...</div>
          ) : notifications.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>No notifications found.</div>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    background: n.isRead ? "var(--surface)" : "var(--primary-soft)",
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div>
                      <span style={{ fontSize: 11, fontWeight: 600, color: "var(--primary)" }}>{n.type}</span>
                      <div style={{ fontWeight: 600, marginTop: 2 }}>{n.title}</div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      {!n.isRead && (
                        <button type="button" className="btn" style={{ fontSize: 11, padding: "2px 8px" }} onClick={() => handleMarkRead(n.id)}>
                          <CheckCircle2 size={12} />
                          <span>Read</span>
                        </button>
                      )}
                      <button type="button" className="btn" style={{ fontSize: 11, padding: "2px 8px" }} onClick={() => handleDismiss(n.id)} title="Dismiss">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <div style={{ marginTop: 4 }}>{n.message}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 6, fontSize: 11, color: "var(--muted)" }}>
                    <span>{new Date(n.createdAt).toLocaleString()}</span>
                    {n.lead?.fullName && (
                      <button
                        type="button"
                        onClick={() => onNavigateToLead?.(n.lead)}
                        style={{ background: "none", border: "none", padding: 0, color: "var(--primary)", cursor: "pointer", fontWeight: 600 }}
                      >
                        Lead: {n.lead.fullName}
                      </button>
                    )}
                    {n.relatedEmployee?.fullName && <span>Employee: {n.relatedEmployee.fullName}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {pagination.totalPages > 1 && (
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, fontSize: 12 }}>
              <button type="button" className="btn" disabled={page <= 1} onClick={() => loadNotifications(page - 1)}>
                Previous
              </button>
              <span>Page {page} of {pagination.totalPages}</span>
              <button type="button" className="btn" disabled={page >= pagination.totalPages} onClick={() => loadNotifications(page + 1)}>
                Next
              </button>
            </div>
          )}
        </div>

        {/* Notification Preferences */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Notification Preferences</h3>
          <form onSubmit={handleSavePrefs} style={{ display: "grid", gap: 10, fontSize: 13 }}>
            {[
              { key: "leadAssignments", label: "Lead assignments & reassignments" },
              { key: "followUpReminders", label: "Follow-up & call reminders" },
              { key: "overdueFollowUps", label: "Overdue follow-up alerts" },
              { key: "teamUpdates", label: "Team updates" },
              { key: "automationAlerts", label: "Automation execution alerts" },
            ].map((item) => (
              <label key={item.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={Boolean(prefs[item.key])}
                  onChange={(e) => setPrefs({ ...prefs, [item.key]: e.target.checked })}
                />
                <span>{item.label}</span>
              </label>
            ))}

            <label style={{ display: "grid", gap: 4, fontSize: 12, marginTop: 4 }}>
              <span>Upcoming Follow-up Reminder Lead Time</span>
              <select
                className="input"
                value={prefs.reminderLeadMinutes}
                onChange={(e) => setPrefs({ ...prefs, reminderLeadMinutes: Number(e.target.value) })}
              >
                {REMINDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>

            <button type="submit" className="btn btn-primary" style={{ marginTop: 4 }}>
              Save Preferences
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
