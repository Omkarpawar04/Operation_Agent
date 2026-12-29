import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCircle2,
  Edit2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
} from "lucide-react";
import { crmApi } from "../services/api.js";

const STRATEGIES = [
  { value: "MANUAL", label: "Manual Assignment" },
  { value: "ROUND_ROBIN", label: "Round Robin" },
  { value: "LEAST_ASSIGNED", label: "Least Assigned Leads" },
  { value: "TEAM_BASED", label: "Team-Based Distribution" },
];

const TRIGGERS = [
  "LEAD_CREATED",
  "LEAD_ASSIGNED",
  "LEAD_STATUS_CHANGED",
  "FOLLOW_UP_DUE",
  "FOLLOW_UP_OVERDUE",
  "CALL_OUTCOME_RECORDED",
];

const ACTION_TYPES = [
  { value: "SEND_NOTIFICATION", label: "Send In-App Notification" },
  { value: "CREATE_FOLLOWUP", label: "Create Follow-up" },
  { value: "ASSIGN_EMPLOYEE", label: "Assign Lead to Employee" },
  { value: "ASSIGN_TEAM", label: "Assign Lead to Team" },
  { value: "UPDATE_LEAD_STATUS", label: "Update Lead Status" },
];

const INITIAL_RULE_FORM = {
  name: "",
  description: "",
  trigger: "LEAD_CREATED",
  conditionSource: "",
  conditionStatus: "",
  conditionCallOutcome: "",
  actionType: "SEND_NOTIFICATION",
  actionEmployeeId: "",
  actionTeamId: "",
  actionFollowUpTitle: "Automated Follow-up",
  actionDelayHours: 24,
  actionNotificationTitle: "",
  actionNotificationMessage: "",
  actionStatus: "CONTACTED",
  allowStatusUpdate: false,
  isActive: true,
};

export default function AutomationPage({ user }) {
  const canManage = ["ADMIN", "MANAGER"].includes(user?.role);

  const [employees, setEmployees] = useState([]);
  const [teams, setTeams] = useState([]);
  const [dist, setDist] = useState({
    autoAssignEnabled: false,
    strategy: "MANUAL",
    destinationTeamId: "",
    eligibleEmployeeIds: [],
    fallbackEmployeeId: "",
    noEmployeeBehavior: "LEAVE_UNASSIGNED",
  });
  const [rules, setRules] = useState([]);
  const [executions, setExecutions] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [showRuleForm, setShowRuleForm] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [ruleForm, setRuleForm] = useState(INITIAL_RULE_FORM);

  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const [usersRes, teamsRes, execRes, notifRes] = await Promise.all([
        crmApi.fetchUsers().catch(() => ({ data: [] })),
        crmApi.fetchTeams().catch(() => ({ data: [] })),
        crmApi.fetchAutomationExecutions({ limit: 20 }).catch(() => ({ data: { executions: [] } })),
        crmApi.fetchNotifications({ limit: 15 }).catch(() => ({ data: { notifications: [], unreadCount: 0 } })),
      ]);
      setEmployees(usersRes.data?.users || usersRes.data || []);
      setTeams(teamsRes.data?.teams || teamsRes.data || []);
      setExecutions(execRes.data?.executions || []);
      setNotifications(notifRes.data?.notifications || []);
      setUnreadCount(notifRes.data?.unreadCount || 0);

      if (canManage) {
        const [distRes, rulesRes] = await Promise.all([
          crmApi.fetchDistributionSettings(),
          crmApi.fetchAutomationRules(),
        ]);
        if (distRes.data) {
          setDist({
            autoAssignEnabled: Boolean(distRes.data.autoAssignEnabled),
            strategy: distRes.data.strategy || "MANUAL",
            destinationTeamId: distRes.data.destinationTeamId || "",
            eligibleEmployeeIds: Array.isArray(distRes.data.eligibleEmployeeIds)
              ? distRes.data.eligibleEmployeeIds
              : [],
            fallbackEmployeeId: distRes.data.fallbackEmployeeId || "",
            noEmployeeBehavior:
              distRes.data.noEmployeeBehavior || "LEAVE_UNASSIGNED",
          });
        }
        setRules(rulesRes.data || []);
      }
    } catch (err) {
      setErrorMsg(err.message || "Unable to load automation data.");
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveDistribution = async (e) => {
    e.preventDefault();
    setStatusMsg("");
    setErrorMsg("");
    try {
      await crmApi.updateDistributionSettings({
        autoAssignEnabled: dist.autoAssignEnabled,
        strategy: dist.strategy,
        destinationTeamId: dist.destinationTeamId || null,
        eligibleEmployeeIds: dist.eligibleEmployeeIds,
        fallbackEmployeeId: dist.fallbackEmployeeId || null,
        noEmployeeBehavior: dist.noEmployeeBehavior,
      });
      setStatusMsg("Lead distribution settings saved.");
      loadAll();
    } catch (err) {
      setErrorMsg(err.message || "Failed to save distribution settings.");
    }
  };

  const toggleEligibleEmployee = (empId) => {
    setDist((prev) => {
      const exists = prev.eligibleEmployeeIds.includes(empId);
      return {
        ...prev,
        eligibleEmployeeIds: exists
          ? prev.eligibleEmployeeIds.filter((id) => id !== empId)
          : [...prev.eligibleEmployeeIds, empId],
      };
    });
  };

  const openCreateRule = () => {
    setEditingRuleId(null);
    setRuleForm(INITIAL_RULE_FORM);
    setShowRuleForm(true);
  };

  const openEditRule = (rule) => {
    const firstAction = Array.isArray(rule.actions) ? rule.actions[0] || {} : {};
    const cond = rule.conditions || {};
    setEditingRuleId(rule.id);
    setRuleForm({
      name: rule.name || "",
      description: rule.description || "",
      trigger: rule.trigger || "LEAD_CREATED",
      conditionSource: cond.source || "",
      conditionStatus: cond.status || "",
      conditionCallOutcome: cond.callOutcome || "",
      actionType: firstAction.type || "SEND_NOTIFICATION",
      actionEmployeeId: firstAction.employeeId || "",
      actionTeamId: firstAction.teamId || "",
      actionFollowUpTitle: firstAction.title || "Automated Follow-up",
      actionDelayHours: firstAction.delayHours ?? 24,
      actionNotificationTitle: firstAction.title || "",
      actionNotificationMessage: firstAction.message || "",
      actionStatus: firstAction.status || "CONTACTED",
      allowStatusUpdate: Boolean(firstAction.allowStatusUpdate),
      isActive: Boolean(rule.isActive),
    });
    setShowRuleForm(true);
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    setStatusMsg("");
    setErrorMsg("");

    const conditions = {};
    if (ruleForm.conditionSource) conditions.source = ruleForm.conditionSource;
    if (ruleForm.conditionStatus) conditions.status = ruleForm.conditionStatus;
    if (ruleForm.conditionCallOutcome) {
      conditions.callOutcome = ruleForm.conditionCallOutcome;
    }

    let action = { type: ruleForm.actionType };
    if (ruleForm.actionType === "ASSIGN_EMPLOYEE") {
      action.employeeId = ruleForm.actionEmployeeId;
    } else if (ruleForm.actionType === "ASSIGN_TEAM") {
      action.teamId = ruleForm.actionTeamId;
    } else if (ruleForm.actionType === "CREATE_FOLLOWUP") {
      action.title = ruleForm.actionFollowUpTitle;
      action.delayHours = Number(ruleForm.actionDelayHours || 24);
    } else if (ruleForm.actionType === "SEND_NOTIFICATION") {
      if (ruleForm.actionEmployeeId) action.userId = ruleForm.actionEmployeeId;
      if (ruleForm.actionNotificationTitle) {
        action.title = ruleForm.actionNotificationTitle;
      }
      if (ruleForm.actionNotificationMessage) {
        action.message = ruleForm.actionNotificationMessage;
      }
    } else if (ruleForm.actionType === "UPDATE_LEAD_STATUS") {
      action.status = ruleForm.actionStatus;
      action.allowStatusUpdate = ruleForm.allowStatusUpdate;
    }

    const payload = {
      name: ruleForm.name.trim(),
      description: ruleForm.description.trim() || undefined,
      trigger: ruleForm.trigger,
      conditions,
      actions: [action],
      isActive: ruleForm.isActive,
    };

    try {
      if (editingRuleId) {
        await crmApi.updateAutomationRule(editingRuleId, payload);
        setStatusMsg("Automation rule updated.");
      } else {
        await crmApi.createAutomationRule(payload);
        setStatusMsg("Automation rule created.");
      }
      setShowRuleForm(false);
      loadAll();
    } catch (err) {
      setErrorMsg(err.message || "Unable to save automation rule.");
    }
  };

  const handleToggleRule = async (rule) => {
    try {
      await crmApi.toggleAutomationRule(rule.id, !rule.isActive);
      loadAll();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleDeleteRule = async (ruleId) => {
    try {
      await crmApi.deleteAutomationRule(ruleId);
      setStatusMsg("Automation rule deleted.");
      loadAll();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRunReminders = async () => {
    try {
      const res = await crmApi.processFollowUpReminders();
      setStatusMsg(
        `Processed ${res.data?.processedCount || 0} follow-ups; created ${res.data?.notificationsCreated || 0} notifications.`
      );
      loadAll();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleMarkRead = async (id) => {
    try {
      await crmApi.markNotificationRead(id);
      loadAll();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  return (
    <div style={{ padding: 20, maxWidth: 1200, margin: "0 auto", width: "100%", overflowY: "auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Zap size={20} color="var(--primary)" />
          <h2 style={{ margin: 0, fontSize: 18 }}>CRM Automation &amp; Lead Distribution</h2>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn" onClick={handleRunReminders}>
            <Play size={14} />
            <span>Process Follow-up Reminders</span>
          </button>
          <button type="button" className="btn" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div style={{ padding: "8px 12px", borderRadius: 8, background: "var(--primary-soft)", color: "var(--primary)", marginBottom: 12, fontSize: 13 }}>
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div style={{ padding: "8px 12px", borderRadius: 8, background: "#fef2f2", color: "var(--danger)", marginBottom: 12, fontSize: 13 }}>
          {errorMsg}
        </div>
      )}

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))" }}>
        {canManage && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Automatic Lead Distribution</h3>
            <form onSubmit={handleSaveDistribution} style={{ display: "grid", gap: 10 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={dist.autoAssignEnabled}
                  onChange={(e) => setDist({ ...dist, autoAssignEnabled: e.target.checked })}
                />
                <span>Enable automatic lead assignment</span>
              </label>

              <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
                <span>Assignment Strategy</span>
                <select
                  className="input"
                  value={dist.strategy}
                  onChange={(e) => setDist({ ...dist, strategy: e.target.value })}
                >
                  {STRATEGIES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </label>

              {dist.strategy === "TEAM_BASED" && (
                <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
                  <span>Destination Team</span>
                  <select
                    className="input"
                    value={dist.destinationTeamId}
                    onChange={(e) => setDist({ ...dist, destinationTeamId: e.target.value })}
                  >
                    <option value="">Select team...</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </label>
              )}

              <div style={{ fontSize: 12 }}>
                <div style={{ marginBottom: 4 }}>Eligible Employees</div>
                <div style={{ maxHeight: 110, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 8, padding: 8, display: "grid", gap: 4 }}>
                  {employees.map((emp) => (
                    <label key={emp.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={dist.eligibleEmployeeIds.includes(emp.id)}
                        onChange={() => toggleEligibleEmployee(emp.id)}
                      />
                      <span>{emp.fullName}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
                <span>When No Employee Is Available</span>
                <select
                  className="input"
                  value={dist.noEmployeeBehavior}
                  onChange={(e) => setDist({ ...dist, noEmployeeBehavior: e.target.value })}
                >
                  <option value="LEAVE_UNASSIGNED">Leave Unassigned</option>
                  <option value="ASSIGN_FALLBACK">Assign Fallback Employee</option>
                </select>
              </label>

              {dist.noEmployeeBehavior === "ASSIGN_FALLBACK" && (
                <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
                  <span>Fallback Employee</span>
                  <select
                    className="input"
                    value={dist.fallbackEmployeeId}
                    onChange={(e) => setDist({ ...dist, fallbackEmployeeId: e.target.value })}
                  >
                    <option value="">Select fallback employee...</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.fullName}</option>
                    ))}
                  </select>
                </label>
              )}

              <button type="submit" className="btn btn-primary">Save Distribution Settings</button>
            </form>
          </div>
        )}

        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Bell size={16} color="var(--primary)" />
              <h3 style={{ margin: 0, fontSize: 15 }}>In-App Notifications ({unreadCount} unread)</h3>
            </div>
          </div>
          <div style={{ display: "grid", gap: 8, maxHeight: 320, overflowY: "auto" }}>
            {notifications.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--muted)" }}>No notifications yet.</div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    border: "1px solid var(--border)",
                    background: n.isRead ? "var(--surface)" : "var(--primary-soft)",
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong>{n.title}</strong>
                    {!n.isRead && (
                      <button
                        type="button"
                        className="btn"
                        style={{ fontSize: 11, padding: "2px 8px" }}
                        onClick={() => handleMarkRead(n.id)}
                      >
                        <CheckCircle2 size={12} />
                        <span>Mark read</span>
                      </button>
                    )}
                  </div>
                  <div style={{ marginTop: 4 }}>{n.message}</div>
                  <div style={{ color: "var(--muted)", marginTop: 4, fontSize: 11 }}>
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {canManage && (
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginTop: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Automation Rules</h3>
            <button type="button" className="btn btn-primary" onClick={openCreateRule}>
              <Plus size={14} />
              <span>Create Rule</span>
            </button>
          </div>

          {showRuleForm && (
            <form onSubmit={handleSaveRule} style={{ padding: 12, borderRadius: 8, background: "var(--primary-soft)", border: "1px solid var(--border)", marginBottom: 14, display: "grid", gap: 8 }}>
              <strong style={{ fontSize: 13 }}>{editingRuleId ? "Edit Automation Rule" : "New Automation Rule"}</strong>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input
                  className="input"
                  placeholder="Rule name"
                  value={ruleForm.name}
                  onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                  required
                />
                <select
                  className="input"
                  value={ruleForm.trigger}
                  onChange={(e) => setRuleForm({ ...ruleForm, trigger: e.target.value })}
                >
                  {TRIGGERS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <input
                  className="input"
                  placeholder="Condition: source (e.g. WEBSITE)"
                  value={ruleForm.conditionSource}
                  onChange={(e) => setRuleForm({ ...ruleForm, conditionSource: e.target.value })}
                />
                <input
                  className="input"
                  placeholder="Condition: status (e.g. NEW)"
                  value={ruleForm.conditionStatus}
                  onChange={(e) => setRuleForm({ ...ruleForm, conditionStatus: e.target.value })}
                />
                <input
                  className="input"
                  placeholder="Condition: callOutcome"
                  value={ruleForm.conditionCallOutcome}
                  onChange={(e) => setRuleForm({ ...ruleForm, conditionCallOutcome: e.target.value })}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <select
                  className="input"
                  value={ruleForm.actionType}
                  onChange={(e) => setRuleForm({ ...ruleForm, actionType: e.target.value })}
                >
                  {ACTION_TYPES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
                {(ruleForm.actionType === "ASSIGN_EMPLOYEE" || ruleForm.actionType === "SEND_NOTIFICATION") && (
                  <select
                    className="input"
                    value={ruleForm.actionEmployeeId}
                    onChange={(e) => setRuleForm({ ...ruleForm, actionEmployeeId: e.target.value })}
                  >
                    <option value="">Target employee (optional for notify)...</option>
                    {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.fullName}</option>)}
                  </select>
                )}
                {ruleForm.actionType === "ASSIGN_TEAM" && (
                  <select
                    className="input"
                    value={ruleForm.actionTeamId}
                    onChange={(e) => setRuleForm({ ...ruleForm, actionTeamId: e.target.value })}
                  >
                    <option value="">Select team...</option>
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                )}
                {ruleForm.actionType === "CREATE_FOLLOWUP" && (
                  <input
                    className="input"
                    placeholder="Follow-up title"
                    value={ruleForm.actionFollowUpTitle}
                    onChange={(e) => setRuleForm({ ...ruleForm, actionFollowUpTitle: e.target.value })}
                  />
                )}
                {ruleForm.actionType === "UPDATE_LEAD_STATUS" && (
                  <input
                    className="input"
                    placeholder="Target status (e.g. CONTACTED)"
                    value={ruleForm.actionStatus}
                    onChange={(e) => setRuleForm({ ...ruleForm, actionStatus: e.target.value })}
                  />
                )}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" className="btn" onClick={() => setShowRuleForm(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Rule</button>
              </div>
            </form>
          )}

          <div style={{ display: "grid", gap: 8 }}>
            {rules.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--muted)" }}>No automation rules configured.</div>
            ) : (
              rules.map((r) => (
                <div key={r.id} style={{ padding: 10, border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>
                      {r.name} · <span style={{ color: "var(--primary)" }}>{r.trigger}</span> ·{" "}
                      <span>{r.isActive ? "Active" : "Disabled"}</span>
                    </div>
                    <div style={{ color: "var(--muted)", marginTop: 2 }}>
                      Conditions: {JSON.stringify(r.conditions)} · Actions: {JSON.stringify(r.actions)}
                    </div>
                    <div style={{ color: "var(--muted)", marginTop: 2 }}>
                      Executions: {r.executionCount}
                      {r.lastExecutedAt ? ` · Last run: ${new Date(r.lastExecutedAt).toLocaleString()}` : ""}
                      {r.lastError ? ` · Error: ${r.lastError}` : ""}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" className="btn" onClick={() => handleToggleRule(r)}>
                      {r.isActive ? "Disable" : "Enable"}
                    </button>
                    <button type="button" className="btn" onClick={() => openEditRule(r)}>
                      <Edit2 size={12} />
                    </button>
                    <button type="button" className="btn" onClick={() => handleDeleteRule(r.id)}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginTop: 16 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Automation Execution History</h3>
        {executions.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--muted)" }}>No rule executions recorded yet.</div>
        ) : (
          <div style={{ display: "grid", gap: 6 }}>
            {executions.map((ex) => (
              <div key={ex.id} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <strong>{ex.rule?.name || "Rule"} ({ex.trigger}) — {ex.status}</strong>
                  <span style={{ color: "var(--muted)" }}>{new Date(ex.executedAt).toLocaleString()}</span>
                </div>
                <div style={{ color: "var(--muted)", marginTop: 2 }}>
                  {ex.lead?.fullName ? `Lead: ${ex.lead.fullName} · ` : ""}
                  {ex.errorMessage || ex.summary || "—"}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
