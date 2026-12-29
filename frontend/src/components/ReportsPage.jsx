import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, Download, RefreshCw } from "lucide-react";
import { crmApi } from "../services/api.js";

const DATE_PRESETS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last7", label: "Last 7 days" },
  { key: "last30", label: "Last 30 days" },
  { key: "thisMonth", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "custom", label: "Custom" },
];

const LEAD_SOURCES = [
  "WEBSITE",
  "FACEBOOK",
  "INSTAGRAM",
  "GOOGLE",
  "WHATSAPP",
  "PHONE_CALL",
  "REFERRAL",
  "WALK_IN",
  "OTHER",
];

const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "INTERESTED",
  "QUALIFIED",
  "CONVERTED",
  "LOST",
];

const PALETTE = [
  "#1d4ed8",
  "#2563eb",
  "#0ea5e9",
  "#16a34a",
  "#f59e0b",
  "#dc2626",
  "#64748b",
  "#4f46e5",
];

const toYmd = (date) => date.toISOString().slice(0, 10);

const computePresetRange = (preset) => {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (preset === "today") return { startDate: toYmd(today), endDate: toYmd(today) };
  if (preset === "yesterday") {
    const y = new Date(today);
    y.setUTCDate(y.getUTCDate() - 1);
    return { startDate: toYmd(y), endDate: toYmd(y) };
  }
  if (preset === "last7") {
    const s = new Date(today);
    s.setUTCDate(s.getUTCDate() - 6);
    return { startDate: toYmd(s), endDate: toYmd(today) };
  }
  if (preset === "last30") {
    const s = new Date(today);
    s.setUTCDate(s.getUTCDate() - 29);
    return { startDate: toYmd(s), endDate: toYmd(today) };
  }
  if (preset === "thisMonth") {
    const s = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    return { startDate: toYmd(s), endDate: toYmd(today) };
  }
  if (preset === "lastMonth") {
    const s = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
    const e = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
    return { startDate: toYmd(s), endDate: toYmd(e) };
  }
  return { startDate: "", endDate: "" };
};

function DonutChart({ title, entries }) {
  const total = entries.reduce((acc, e) => acc + e.value, 0);
  if (total === 0) {
    return (
      <ChartCard title={title}>
        <EmptyChart />
      </ChartCard>
    );
  }

  let offset = 0;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;

  return (
    <ChartCard title={title}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <svg width="140" height="140" viewBox="0 0 140 140">
          {entries.map((entry, idx) => {
            const pct = entry.value / total;
            const dash = pct * circumference;
            const seg = (
              <circle
                key={entry.label}
                cx="70"
                cy="70"
                r={radius}
                fill="transparent"
                stroke={PALETTE[idx % PALETTE.length]}
                strokeWidth="20"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 70 70)"
              >
                <title>{`${entry.label}: ${entry.value} (${(pct * 100).toFixed(1)}%)`}</title>
              </circle>
            );
            offset += dash;
            return seg;
          })}
          <text x="70" y="74" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--text)">
            {total}
          </text>
        </svg>
        <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
          {entries.map((e, idx) => (
            <div key={e.label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: PALETTE[idx % PALETTE.length] }} />
              <span>{e.label}: <strong>{e.value}</strong></span>
            </div>
          ))}
        </div>
      </div>
    </ChartCard>
  );
}

function BarChart({ title, entries, color = "#1d4ed8" }) {
  const maxVal = Math.max(0, ...entries.map((e) => e.value));
  if (entries.length === 0 || maxVal === 0) {
    return (
      <ChartCard title={title}>
        <EmptyChart />
      </ChartCard>
    );
  }

  return (
    <ChartCard title={title}>
      <div style={{ display: "grid", gap: 8 }}>
        {entries.map((e, idx) => (
          <div key={e.label} style={{ display: "grid", gridTemplateColumns: "110px 1fr 40px", alignItems: "center", gap: 8, fontSize: 12 }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={e.label}>
              {e.label}
            </span>
            <div style={{ height: 14, background: "var(--primary-soft)", borderRadius: 999, overflow: "hidden" }} title={`${e.label}: ${e.value}`}>
              <div
                style={{
                  height: "100%",
                  width: `${Math.max(4, (e.value / maxVal) * 100)}%`,
                  background: e.color || PALETTE[idx % PALETTE.length] || color,
                  borderRadius: 999,
                }}
              />
            </div>
            <strong style={{ textAlign: "right" }}>{e.value}</strong>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}

function LineChart({ title, points, seriesAKey, seriesALabel, seriesBKey, seriesBLabel }) {
  if (!points || points.length === 0) {
    return (
      <ChartCard title={title}>
        <EmptyChart />
      </ChartCard>
    );
  }

  const width = 360;
  const height = 140;
  const pad = 20;
  const maxY = Math.max(
    1,
    ...points.map((p) => Math.max(p[seriesAKey] || 0, seriesBKey ? p[seriesBKey] || 0 : 0))
  );

  const toCoords = (key) =>
    points
      .map((p, i) => {
        const x =
          points.length === 1
            ? width / 2
            : pad + (i / (points.length - 1)) * (width - pad * 2);
        const y = height - pad - ((p[key] || 0) / maxY) * (height - pad * 2);
        return `${x},${y}`;
      })
      .join(" ");

  return (
    <ChartCard title={title}>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} style={{ overflow: "visible" }}>
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="var(--border)" />
        <polyline fill="none" stroke="#1d4ed8" strokeWidth="2.5" points={toCoords(seriesAKey)} />
        {seriesBKey && (
          <polyline fill="none" stroke="#16a34a" strokeWidth="2.5" points={toCoords(seriesBKey)} />
        )}
        {points.map((p, i) => {
          const x =
            points.length === 1
              ? width / 2
              : pad + (i / (points.length - 1)) * (width - pad * 2);
          const yA = height - pad - ((p[seriesAKey] || 0) / maxY) * (height - pad * 2);
          return (
            <circle key={p.day} cx={x} cy={yA} r="3.5" fill="#1d4ed8">
              <title>{`${p.day} — ${seriesALabel}: ${p[seriesAKey]}${seriesBKey ? `, ${seriesBLabel}: ${p[seriesBKey]}` : ""}`}</title>
            </circle>
          );
        })}
      </svg>
      <div style={{ display: "flex", gap: 12, fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
        <span style={{ color: "#1d4ed8", fontWeight: 600 }}>● {seriesALabel}</span>
        {seriesBKey && <span style={{ color: "#16a34a", fontWeight: 600 }}>● {seriesBLabel}</span>}
      </div>
    </ChartCard>
  );
}

function ChartCard({ title, children }) {
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
      <h4 style={{ margin: "0 0 12px", fontSize: 14 }}>{title}</h4>
      {children}
    </div>
  );
}

function EmptyChart() {
  return (
    <div style={{ padding: "24px 0", textAlign: "center", fontSize: 12, color: "var(--muted)" }}>
      No data available for the selected filters.
    </div>
  );
}

export default function ReportsPage({ user }) {
  const canFilterTeamOrEmp = ["ADMIN", "MANAGER", "TEAM_LEADER"].includes(user?.role);

  const [preset, setPreset] = useState("last30");
  const initialRange = useMemo(() => computePresetRange("last30"), []);
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [teamId, setTeamId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [leadSource, setLeadSource] = useState("");
  const [leadStatus, setLeadStatus] = useState("");

  const [teams, setTeams] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!canFilterTeamOrEmp) return;
    crmApi.fetchTeams().then((r) => setTeams(r.data?.teams || r.data || [])).catch(() => {});
    crmApi.fetchUsers().then((r) => setEmployees(r.data?.users || r.data || [])).catch(() => {});
  }, [canFilterTeamOrEmp]);

  const activeQuery = useMemo(() => {
    const q = {};
    if (startDate) q.startDate = startDate;
    if (endDate) q.endDate = endDate;
    if (teamId) q.teamId = teamId;
    if (employeeId) q.employeeId = employeeId;
    if (leadSource) q.leadSource = leadSource;
    if (leadStatus) q.leadStatus = leadStatus;
    return q;
  }, [startDate, endDate, teamId, employeeId, leadSource, leadStatus]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await crmApi.fetchReportsOverview(activeQuery);
      setReport(res.data);
    } catch (err) {
      setError(err.message || "Unable to load reports.");
    } finally {
      setLoading(false);
    }
  }, [activeQuery]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handlePresetChange = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== "custom") {
      const range = computePresetRange(nextPreset);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  const handleExport = async (type) => {
    try {
      await crmApi.downloadReportCsv(type, activeQuery);
    } catch (err) {
      setError(err.message || "Failed to export CSV.");
    }
  };

  const lead = report?.leadAnalytics;
  const calling = report?.callingAnalytics;
  const followUp = report?.followUpAnalytics;
  const empPerf = report?.employeePerformance || [];

  const statusEntries = lead
    ? Object.entries(lead.byStatus || {}).map(([label, value]) => ({ label, value }))
    : [];
  const sourceEntries = lead
    ? Object.entries(lead.bySource || {}).map(([label, value]) => ({ label, value }))
    : [];
  const followUpEntries = followUp
    ? [
        { label: "Completed", value: followUp.completed, color: "#16a34a" },
        { label: "Pending", value: followUp.pending, color: "#2563eb" },
        { label: "Overdue", value: followUp.overdue, color: "#dc2626" },
      ]
    : [];
  const empCompEntries = empPerf.map((e) => ({
    label: e.fullName,
    value: e.leadsAssigned,
  }));

  return (
    <div style={{ padding: 20, maxWidth: 1240, margin: "0 auto", width: "100%", overflowY: "auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <BarChart3 size={20} color="var(--primary)" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Reports &amp; Employee Performance</h2>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {["leads", "calling", "followups", "employees"].map((type) => (
            <button key={type} type="button" className="btn" onClick={() => handleExport(type)}>
              <Download size={13} />
              <span>Export {type}</span>
            </button>
          ))}
          <button type="button" className="btn btn-primary" onClick={loadReport} disabled={loading}>
            <RefreshCw size={13} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 12, marginBottom: 16, display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        <select className="input" value={preset} onChange={(e) => handlePresetChange(e.target.value)}>
          {DATE_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <input className="input" type="date" value={startDate} onChange={(e) => { setPreset("custom"); setStartDate(e.target.value); }} />
        <input className="input" type="date" value={endDate} onChange={(e) => { setPreset("custom"); setEndDate(e.target.value); }} />
        {canFilterTeamOrEmp && (
          <>
            <select className="input" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">All Teams</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select className="input" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All Employees</option>
              {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.fullName}</option>)}
            </select>
          </>
        )}
        <select className="input" value={leadSource} onChange={(e) => setLeadSource(e.target.value)}>
          <option value="">All Sources</option>
          {LEAD_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="input" value={leadStatus} onChange={(e) => setLeadStatus(e.target.value)}>
          <option value="">All Statuses</option>
          {LEAD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {error && (
        <div style={{ padding: "8px 12px", borderRadius: 8, background: "#fef2f2", color: "var(--danger)", marginBottom: 12, fontSize: 13 }}>
          {error}
        </div>
      )}

      {loading && !report ? (
        <div style={{ padding: 30, textAlign: "center", color: "var(--muted)" }}>Loading analytics...</div>
      ) : (
        <>
          {/* KPI Cards */}
          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", marginBottom: 16 }}>
            {[
              { label: "Total Leads", value: lead?.totalLeads ?? 0 },
              { label: "Converted Leads", value: `${lead?.convertedLeads ?? 0} (${lead?.conversionPercentage ?? 0}%)` },
              { label: "Calls Initiated", value: calling?.totalCallsInitiated ?? 0 },
              { label: "Calls w/ Outcome", value: calling?.callsWithOutcome ?? 0 },
              { label: "Follow-ups Scheduled", value: followUp?.totalScheduled ?? 0 },
              { label: "Follow-up Completion", value: `${followUp?.completionPercentage ?? 0}%` },
            ].map((kpi) => (
              <div key={kpi.label} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 14 }}>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>{kpi.label}</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: "var(--primary)", marginTop: 4 }}>{kpi.value}</div>
              </div>
            ))}
          </div>

          {/* Charts */}
          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", marginBottom: 16 }}>
            <DonutChart title="Leads by Status" entries={statusEntries} />
            <BarChart title="Leads by Source" entries={sourceEntries} />
            <LineChart
              title="Calls Over Time"
              points={calling?.activityTrends || []}
              seriesAKey="totalCalls"
              seriesALabel="Calls Initiated"
              seriesBKey="callsWithOutcome"
              seriesBLabel="With Outcome"
            />
            <BarChart title="Follow-up Completion" entries={followUpEntries} />
            <BarChart title="Employee Performance (Assigned Leads)" entries={empCompEntries} />
            <LineChart
              title="Conversion Trends"
              points={lead?.conversionTrends || []}
              seriesAKey="totalLeads"
              seriesALabel="Total Leads"
              seriesBKey="convertedLeads"
              seriesBLabel="Converted"
            />
          </div>

          {/* Employee Performance Table */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, overflowX: "auto" }}>
            <h4 style={{ margin: "0 0 12px", fontSize: 14 }}>Employee Performance Breakdown</h4>
            {empPerf.length === 0 ? (
              <EmptyChart />
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", color: "var(--muted)" }}>
                    <th style={{ padding: "8px 6px" }}>Employee</th>
                    <th style={{ padding: "8px 6px" }}>Leads Assigned</th>
                    <th style={{ padding: "8px 6px" }}>Leads Contacted</th>
                    <th style={{ padding: "8px 6px" }}>Calls Recorded</th>
                    <th style={{ padding: "8px 6px" }}>Follow-ups Completed</th>
                    <th style={{ padding: "8px 6px" }}>Converted</th>
                    <th style={{ padding: "8px 6px" }}>Conversion %</th>
                  </tr>
                </thead>
                <tbody>
                  {empPerf.map((e) => (
                    <tr key={e.employeeId} style={{ borderBottom: "1px solid var(--border)" }}>
                      <td style={{ padding: "8px 6px", fontWeight: 600 }}>{e.fullName}</td>
                      <td style={{ padding: "8px 6px" }}>{e.leadsAssigned}</td>
                      <td style={{ padding: "8px 6px" }}>{e.leadsContacted}</td>
                      <td style={{ padding: "8px 6px" }}>{e.callsRecorded}</td>
                      <td style={{ padding: "8px 6px" }}>{e.followUpsCompleted}</td>
                      <td style={{ padding: "8px 6px" }}>{e.leadsConverted}</td>
                      <td style={{ padding: "8px 6px", color: "var(--primary)", fontWeight: 600 }}>{e.conversionPercentage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
