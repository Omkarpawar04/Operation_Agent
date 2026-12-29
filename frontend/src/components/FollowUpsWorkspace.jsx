import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Calendar, CheckCircle2, Clock, List, RefreshCw, XCircle } from "lucide-react";
import { followupsApi } from "../api/index.js";
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatusBadge,
  useToast,
} from "../design-system/index.js";

export default function FollowUpsWorkspace() {
  const { addToast } = useToast();
  const [viewMode, setViewMode] = useState("list"); // list | calendar
  const [followUps, setFollowUps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [newDueAt, setNewDueAt] = useState("");

  const loadFollowUps = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await followupsApi.list({ limit: 100 });
      setFollowUps(res.data?.followUps || []);
    } catch (err) {
      setError(err.message || "Unable to load follow-ups.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFollowUps();
  }, [loadFollowUps]);

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  const { overdue, today, upcoming } = useMemo(() => {
    const o = [];
    const t = [];
    const u = [];
    for (const f of followUps) {
      if (f.status !== "PENDING") continue;
      const due = new Date(f.dueAt);
      const day = due.toISOString().slice(0, 10);
      if (due < now) o.push(f);
      else if (day === todayStr) t.push(f);
      else u.push(f);
    }
    return { overdue: o, today: t, upcoming: u };
  }, [followUps, todayStr]);

  const calendarGroups = useMemo(() => {
    const map = new Map();
    for (const f of followUps) {
      const day = new Date(f.dueAt).toISOString().slice(0, 10);
      if (!map.has(day)) map.set(day, []);
      map.get(day).push(f);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [followUps]);

  const handleComplete = async (id) => {
    const prev = followUps;
    setFollowUps((curr) => curr.map((f) => (f.id === id ? { ...f, status: "COMPLETED" } : f)));
    try {
      await followupsApi.complete(id, "Completed");
      addToast("Follow-up completed.");
    } catch (err) {
      setFollowUps(prev);
      addToast(err.message || "Failed to complete.", "error");
    }
  };

  const handleCancel = async (id) => {
    const prev = followUps;
    setFollowUps((curr) => curr.map((f) => (f.id === id ? { ...f, status: "CANCELLED" } : f)));
    try {
      await followupsApi.cancel(id);
      addToast("Follow-up cancelled.");
    } catch (err) {
      setFollowUps(prev);
      addToast(err.message || "Failed to cancel.", "error");
    }
  };

  const handleReschedule = async (e) => {
    e.preventDefault();
    if (!rescheduleTarget || !newDueAt) return;
    try {
      await followupsApi.update(rescheduleTarget.id, {
        dueAt: new Date(newDueAt).toISOString(),
      });
      setRescheduleTarget(null);
      setNewDueAt("");
      addToast("Follow-up rescheduled.");
      loadFollowUps();
    } catch (err) {
      addToast(err.message || "Failed to reschedule.", "error");
    }
  };

  const renderSection = (title, items, tone) => (
    <div style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 12, padding: 14, display: "grid", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 14 }}>{title}</strong>
        <StatusBadge label={`${items.length}`} tone={tone} />
      </div>
      {items.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--ds-muted)" }}>None</div>
      ) : (
        items.map((f) => (
          <div key={f.id} style={{ padding: 10, border: "1px solid var(--ds-border)", borderRadius: 8, fontSize: 12, display: "grid", gap: 6 }}>
            <div style={{ fontWeight: 600 }}>{f.title}</div>
            <div style={{ color: "var(--ds-muted)" }}>
              {f.lead?.fullName || "Lead"} · {new Date(f.dueAt).toLocaleString()}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <Button size="sm" onClick={() => handleComplete(f.id)}>
                <CheckCircle2 size={12} /> Complete
              </Button>
              <Button size="sm" onClick={() => { setRescheduleTarget(f); setNewDueAt(new Date(f.dueAt).toISOString().slice(0, 16)); }}>
                <Clock size={12} /> Reschedule
              </Button>
              <Button size="sm" onClick={() => handleCancel(f.id)}>
                <XCircle size={12} /> Cancel
              </Button>
            </div>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div style={{ padding: 20, maxWidth: 1240, width: "100%", margin: "0 auto" }}>
      <PageHeader
        title="Follow-up Command Center"
        subtitle="Track overdue, today's, and upcoming follow-ups"
        actions={
          <>
            <Button size="sm" variant={viewMode === "list" ? "primary" : "secondary"} onClick={() => setViewMode("list")}>
              <List size={13} /> Sections
            </Button>
            <Button size="sm" variant={viewMode === "calendar" ? "primary" : "secondary"} onClick={() => setViewMode("calendar")}>
              <Calendar size={13} /> Calendar
            </Button>
            <Button size="sm" onClick={loadFollowUps} disabled={loading}>
              <RefreshCw size={13} />
            </Button>
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={loadFollowUps} />}

      {loading ? (
        <LoadingSkeleton rows={5} height={24} />
      ) : viewMode === "list" ? (
        <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", alignItems: "start" }}>
          {renderSection("Overdue", overdue, "danger")}
          {renderSection("Today", today, "warning")}
          {renderSection("Upcoming", upcoming, "info")}
        </div>
      ) : calendarGroups.length === 0 ? (
        <EmptyState title="No scheduled follow-ups" />
      ) : (
        <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          {calendarGroups.map(([day, items]) => (
            <div key={day} style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 12, padding: 12, display: "grid", gap: 8 }}>
              <strong style={{ fontSize: 13, color: "var(--ds-primary)" }}>{day}</strong>
              {items.map((f) => (
                <div key={f.id} style={{ padding: 8, border: "1px solid var(--ds-border)", borderRadius: 8, fontSize: 12 }}>
                  <div style={{ fontWeight: 600 }}>{f.title}</div>
                  <div style={{ color: "var(--ds-muted)" }}>{f.lead?.fullName} · {f.status}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <Modal open={Boolean(rescheduleTarget)} title="Reschedule Follow-up" onClose={() => setRescheduleTarget(null)} maxWidth={400}>
        <form onSubmit={handleReschedule} style={{ display: "grid", gap: 12 }}>
          <Input label="New Due Date & Time" type="datetime-local" value={newDueAt} onChange={(e) => setNewDueAt(e.target.value)} required />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button type="button" onClick={() => setRescheduleTarget(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Schedule</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
