import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { dashboardApi, reportsApi, teamsApi, usersApi } from "../api/index.js";
import {
  Button,
  DatePicker,
  DsBarChart,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  PageHeader,
  Select,
  StatCard,
  StatusBadge,
} from "../design-system/index.js";

const WIDGETS_KEY = "crm_dashboard_widgets";

export default function DashboardWorkspace({ user }) {
  const canFilter = ["ADMIN", "MANAGER", "TEAM_LEADER"].includes(user?.role);

  const [widgets, setWidgets] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(WIDGETS_KEY) || '{"kpis":true,"status":true,"calling":true,"recent":true}');
    } catch {
      return { kpis: true, status: true, calling: true, recent: true };
    }
  });
  const [showCustomize, setShowCustomize] = useState(false);

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [teamId, setTeamId] = useState("");
  const [employeeId, setEmployeeId] = useState("");

  const [teams, setTeams] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [dash, setDash] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!canFilter) return;
    teamsApi.list().then((r) => setTeams(r.data?.teams || r.data || [])).catch(() => {});
    usersApi.list({ limit: 100 }).then((r) => setEmployees(r.data?.employees || [])).catch(() => {});
  }, [canFilter]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [dRes, rRes] = await Promise.all([
        dashboardApi.getStats(),
        reportsApi
          .getOverview({
            ...(startDate ? { startDate } : {}),
            ...(endDate ? { endDate } : {}),
            ...(teamId ? { teamId } : {}),
            ...(employeeId ? { employeeId } : {}),
          })
          .catch(() => ({ data: null })),
      ]);
      setDash(dRes.data);
      setReport(rRes.data);
    } catch (err) {
      setError(err.message || "Unable to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, teamId, employeeId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleWidget = (key) => {
    const next = { ...widgets, [key]: !widgets[key] };
    setWidgets(next);
    localStorage.setItem(WIDGETS_KEY, JSON.stringify(next));
  };

  const leadStats = report?.leadAnalytics || dash?.overview;
  const statusMap = report?.leadAnalytics?.byStatus || dash?.leadsByStatus || {};
  const callStats = report?.callingAnalytics || dash?.calling || {};
  const fuStats = report?.followUpAnalytics || dash?.followUps || {};

  return (
    <div style={{ padding: 20, maxWidth: 1240, width: "100%", margin: "0 auto" }}>
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome back, ${user?.fullName}`}
        actions={
          <>
            <Button size="sm" onClick={() => setShowCustomize((v) => !v)}>
              <SlidersHorizontal size={13} /> Customize Widgets
            </Button>
            <Button size="sm" onClick={loadData} disabled={loading}>
              <RefreshCw size={13} />
            </Button>
          </>
        }
      />

      {showCustomize && (
        <div style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 10, padding: 12, marginBottom: 14, display: "flex", gap: 16, fontSize: 13, flexWrap: "wrap" }}>
          {[["kpis", "KPI Cards"], ["status", "Pipeline Status Chart"], ["calling", "Calling Outcome Chart"], ["recent", "Recent Leads"]].map(([k, label]) => (
            <label key={k} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={Boolean(widgets[k])} onChange={() => toggleWidget(k)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}

      <FilterBar>
        <DatePicker value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        <DatePicker value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        {canFilter && (
          <>
            <Select value={teamId} onChange={(e) => setTeamId(e.target.value)} options={[{ value: "", label: "All Teams" }, ...teams.map((t) => ({ value: t.id, label: t.name }))]} />
            <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} options={[{ value: "", label: "All Employees" }, ...employees.map((e) => ({ value: e.id, label: e.fullName }))]} />
          </>
        )}
      </FilterBar>

      {error && <ErrorState message={error} onRetry={loadData} />}

      {loading && !dash ? (
        <LoadingSkeleton rows={6} height={24} />
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          {widgets.kpis && (
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
              <StatCard label="Total Leads" value={leadStats?.totalLeads ?? 0} />
              <StatCard label="Converted Leads" value={leadStats?.convertedLeads ?? 0} />
              <StatCard label="Calls Initiated" value={callStats.totalCallsInitiated ?? callStats.callsInitiated ?? 0} />
              <StatCard label="Pending Follow-ups" value={fuStats.pending ?? 0} />
              <StatCard label="Completed Follow-ups" value={fuStats.completed ?? 0} />
            </div>
          )}

          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
            {widgets.status && (
              <DsBarChart
                title="Leads by Status"
                entries={Object.entries(statusMap).map(([label, value]) => ({ label, value }))}
              />
            )}
            {widgets.calling && (
              <DsBarChart
                title="Calls by Outcome"
                entries={Object.entries(callStats.byOutcome || {}).map(([label, value]) => ({ label, value }))}
              />
            )}
          </div>

          {widgets.recent && dash?.recentLeads && (
            <div style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 12, padding: 16 }}>
              <h4 style={{ margin: "0 0 10px", fontSize: 14 }}>Recent Leads</h4>
              <div style={{ display: "grid", gap: 6 }}>
                {dash.recentLeads.map((l) => (
                  <div key={l.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: "1px solid var(--ds-border)", fontSize: 13 }}>
                    <span><strong>{l.fullName}</strong> · {l.phone}</span>
                    <StatusBadge label={l.status} tone="info" />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
