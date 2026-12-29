import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, Settings as SettingsIcon, Shield, UserCheck, UserX } from "lucide-react";
import { crmApi } from "../services/api.js";

const SECTIONS = [
  { key: "general", label: "General" },
  { key: "organization", label: "Organization" },
  { key: "employees", label: "Employees" },
  { key: "roles", label: "Roles & Permissions" },
  { key: "leads", label: "Lead Settings" },
  { key: "calling", label: "Calling Settings" },
  { key: "followups", label: "Follow-up Settings" },
  { key: "notifications", label: "Notifications" },
  { key: "automation", label: "Automation" },
  { key: "audit", label: "Audit Logs" },
];

export default function SettingsPage({ user }) {
  const isAdminOrManager = ["ADMIN", "MANAGER"].includes(user?.role);
  const [section, setSection] = useState("general");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const [org, setOrg] = useState(null);
  const [orgForm, setOrgForm] = useState({});
  const [opForm, setOpForm] = useState({});
  const [callingSettings, setCallingSettings] = useState(null);

  const [employees, setEmployees] = useState([]);
  const [rolesData, setRolesData] = useState({ roles: [], groupedPermissions: {} });
  const [auditLogs, setAuditLogs] = useState([]);

  const [showAddEmp, setShowAddEmp] = useState(false);
  const [empForm, setEmpForm] = useState({ fullName: "", email: "", phone: "", password: "", roleId: "" });
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmDeactivate, setConfirmDeactivate] = useState(null);

  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");

  // Audit Logs state
  const [crmAuditLogs, setCrmAuditLogs] = useState([]);
  const [auditFilters, setAuditFilters] = useState({
    actorUserId: "",
    module: "",
    action: "",
    startDate: "",
    endDate: "",
  });
  const [auditPage, setAuditPage] = useState(1);
  const [auditPagination, setAuditPagination] = useState({ page: 1, totalPages: 1, totalRecords: 0 });
  const [expandedAuditId, setExpandedAuditId] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const orgRes = await crmApi.fetchOrganizationSettings();
      const o = orgRes.data;
      setOrg(o);
      setOrgForm({
        name: o.name || "",
        email: o.email || "",
        phone: o.phone || "",
        logoUrl: o.logoUrl || "",
        address: o.address || "",
        timezone: o.timezone || "UTC",
        dateFormat: o.dateFormat || "YYYY-MM-DD",
        timeFormat: o.timeFormat || "24h",
        defaultLanguage: o.defaultLanguage || "en",
      });
      setOpForm(o.crmSettings || {});

      const [callRes, usersRes] = await Promise.all([
        crmApi.fetchCallingSettings().catch(() => ({ data: null })),
        crmApi.fetchUsers().catch(() => ({ data: { employees: [] } })),
      ]);
      setCallingSettings(callRes.data?.organizationSettings || null);
      const empList = usersRes.data?.employees || usersRes.data?.users || usersRes.data || [];
      setEmployees(Array.isArray(empList) ? empList : []);

      if (isAdminOrManager) {
        const [rolesRes, logsRes] = await Promise.all([
          crmApi.fetchRolesAndPermissions().catch(() => ({ data: { roles: [], groupedPermissions: {} } })),
          crmApi.fetchSettingsAuditLogs().catch(() => ({ data: [] })),
        ]);
        const rData = rolesRes.data || { roles: [], groupedPermissions: {} };
        setRolesData(rData);
        if (!selectedRoleId && rData.roles?.length > 0) {
          setSelectedRoleId(rData.roles[0].id);
        }
        setAuditLogs(logsRes.data || []);
      }
    } catch (err) {
      setError(err.message || "Unable to load settings.");
    } finally {
      setLoading(false);
    }
  }, [isAdminOrManager, selectedRoleId]);

  const loadAuditLogs = useCallback(async (targetPage = 1) => {
    if (!isAdminOrManager) return;
    try {
      const q = { page: targetPage, limit: 15 };
      if (auditFilters.actorUserId) q.actorUserId = auditFilters.actorUserId;
      if (auditFilters.module) q.module = auditFilters.module;
      if (auditFilters.action) q.action = auditFilters.action;
      if (auditFilters.startDate) q.startDate = auditFilters.startDate;
      if (auditFilters.endDate) q.endDate = auditFilters.endDate;
      const res = await crmApi.fetchAuditLogs(q);
      setCrmAuditLogs(res.data?.logs || []);
      setAuditPagination(res.data?.pagination || { page: targetPage, totalPages: 1, totalRecords: 0 });
      setAuditPage(targetPage);
    } catch {
      // ignore if user lacks permission
    }
  }, [isAdminOrManager, auditFilters]);

  useEffect(() => {
    if (section === "audit") {
      loadAuditLogs(1);
    }
  }, [section, loadAuditLogs]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveOrgProfile = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      await crmApi.updateOrganizationProfile(orgForm);
      setMsg("Organization details saved.");
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveOperational = async (partial) => {
    setMsg("");
    setError("");
    try {
      await crmApi.updateOperationalSettings(partial);
      setMsg("Operational settings saved.");
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveCalling = async (e) => {
    e.preventDefault();
    if (!callingSettings) return;
    setMsg("");
    setError("");
    try {
      await crmApi.updateCallingSettings({
        simCallingEnabled: callingSettings.simCallingEnabled,
        requireOutcomeAfterCall: callingSettings.requireOutcomeAfterCall,
        allowRecordingUploads: callingSettings.allowRecordingUploads,
        allowRecordingDeletion: callingSettings.allowRecordingDeletion,
      });
      setMsg("Calling settings saved.");
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      await crmApi.createEmployee(empForm);
      setShowAddEmp(false);
      setEmpForm({ fullName: "", email: "", phone: "", password: "", roleId: "" });
      setMsg("Employee created.");
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleEmployeeStatus = async (emp) => {
    setMsg("");
    setError("");
    const nextStatus = emp.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await crmApi.updateEmployee(emp.id, { status: nextStatus });
      setConfirmDeactivate(null);
      setMsg(`Employee ${nextStatus === "ACTIVE" ? "activated" : "deactivated"}.`);
      loadAll();
    } catch (err) {
      setConfirmDeactivate(null);
      setError(err.message);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setMsg("");
    setError("");
    try {
      await crmApi.resetEmployeePassword(resetTarget.id, newPassword);
      setResetTarget(null);
      setNewPassword("");
      setMsg("Employee password reset.");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateRole = async (e) => {
    e.preventDefault();
    setMsg("");
    setError("");
    try {
      await crmApi.createCustomRole({ name: newRoleName, description: newRoleDesc, permissionKeys: ["leads.view"] });
      setNewRoleName("");
      setNewRoleDesc("");
      setMsg("Custom role created.");
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const selectedRole = rolesData.roles?.find((r) => r.id === selectedRoleId);

  const toggleRolePermission = async (permKey) => {
    if (!selectedRole) return;
    const current = selectedRole.permissionKeys || [];
    const next = current.includes(permKey)
      ? current.filter((k) => k !== permKey)
      : [...current, permKey];
    setMsg("");
    setError("");
    try {
      await crmApi.updateRolePermissions(selectedRole.id, next);
      setMsg(`Updated permissions for ${selectedRole.name}.`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", flex: 1, minHeight: 0 }}>
      {/* Left Navigation */}
      <aside style={{ background: "var(--surface)", borderRight: "1px solid var(--border)", padding: 14, display: "grid", gap: 4, alignContent: "start" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", marginBottom: 6, color: "var(--primary)", fontWeight: 700, fontSize: 14 }}>
          <SettingsIcon size={16} />
          <span>Settings</span>
        </div>
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`btn ${section === s.key ? "btn-primary" : ""}`}
            style={{ justifyContent: "flex-start" }}
            onClick={() => setSection(s.key)}
          >
            {s.label}
          </button>
        ))}
      </aside>

      {/* Main Content */}
      <main style={{ padding: 20, overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>
            {SECTIONS.find((s) => s.key === section)?.label}
          </h2>
          <button type="button" className="btn" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
        </div>

        {msg && <div style={{ padding: "8px 12px", borderRadius: 8, background: "var(--primary-soft)", color: "var(--primary)", marginBottom: 12, fontSize: 13 }}>{msg}</div>}
        {error && <div style={{ padding: "8px 12px", borderRadius: 8, background: "#fef2f2", color: "var(--danger)", marginBottom: 12, fontSize: 13 }}>{error}</div>}

        {section === "general" && (
          <div style={{ display: "grid", gap: 16 }}>
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, fontSize: 13 }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>Workspace Overview</h3>
              <div><strong>Organization:</strong> {org?.name}</div>
              <div><strong>Timezone:</strong> {org?.timezone} · <strong>Date:</strong> {org?.dateFormat} · <strong>Time:</strong> {org?.timeFormat}</div>
              <div><strong>Signed in as:</strong> {user?.fullName} ({user?.role})</div>
            </div>
            {isAdminOrManager && (
              <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
                <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Recent Settings Audit Log</h3>
                {auditLogs.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>No administrative changes recorded yet.</div>
                ) : (
                  <div style={{ display: "grid", gap: 6 }}>
                    {auditLogs.map((log) => (
                      <div key={log.id} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}>
                        <strong>{log.section} · {log.action}</strong> — By {log.actor?.fullName || "System"} · {new Date(log.createdAt).toLocaleString()}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {section === "organization" && (
          <form onSubmit={handleSaveOrgProfile} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", gap: 10, maxWidth: 640 }}>
            <input className="input" placeholder="Organization Name" value={orgForm.name || ""} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} required />
            <input className="input" placeholder="Logo URL" value={orgForm.logoUrl || ""} onChange={(e) => setOrgForm({ ...orgForm, logoUrl: e.target.value })} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <input className="input" type="email" placeholder="Business Email" value={orgForm.email || ""} onChange={(e) => setOrgForm({ ...orgForm, email: e.target.value })} />
              <input className="input" placeholder="Business Phone" value={orgForm.phone || ""} onChange={(e) => setOrgForm({ ...orgForm, phone: e.target.value })} />
            </div>
            <input className="input" placeholder="Address" value={orgForm.address || ""} onChange={(e) => setOrgForm({ ...orgForm, address: e.target.value })} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              <input className="input" placeholder="Timezone (e.g. Asia/Kolkata)" value={orgForm.timezone || "UTC"} onChange={(e) => setOrgForm({ ...orgForm, timezone: e.target.value })} />
              <select className="input" value={orgForm.dateFormat || "YYYY-MM-DD"} onChange={(e) => setOrgForm({ ...orgForm, dateFormat: e.target.value })}>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="DD-MMM-YYYY">DD-MMM-YYYY</option>
              </select>
              <select className="input" value={orgForm.timeFormat || "24h"} onChange={(e) => setOrgForm({ ...orgForm, timeFormat: e.target.value })}>
                <option value="24h">24-hour</option>
                <option value="12h">12-hour</option>
              </select>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="btn btn-primary" disabled={!isAdminOrManager}>Save Organization</button>
              <button type="button" className="btn" onClick={loadAll}>Cancel</button>
            </div>
          </form>
        )}

        {section === "employees" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
              <strong>Employees ({employees.length})</strong>
              {isAdminOrManager && (
                <button type="button" className="btn btn-primary" onClick={() => setShowAddEmp((v) => !v)}>
                  <Plus size={14} />
                  <span>Add Employee</span>
                </button>
              )}
            </div>

            {showAddEmp && (
              <form onSubmit={handleCreateEmployee} style={{ padding: 12, borderRadius: 8, background: "var(--primary-soft)", border: "1px solid var(--border)", marginBottom: 12, display: "grid", gap: 8 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <input className="input" placeholder="Full Name" value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} required />
                  <input className="input" type="email" placeholder="Email" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} required />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                  <input className="input" placeholder="Phone" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} />
                  <input className="input" type="password" placeholder="Initial Password (min 8)" value={empForm.password} onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })} required />
                  <select className="input" value={empForm.roleId} onChange={(e) => setEmpForm({ ...empForm, roleId: e.target.value })} required>
                    <option value="">Select Role...</option>
                    {rolesData.roles?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="submit" className="btn btn-primary">Create Employee</button>
                  <button type="button" className="btn" onClick={() => setShowAddEmp(false)}>Cancel</button>
                </div>
              </form>
            )}

            <div style={{ display: "grid", gap: 8 }}>
              {employees.map((emp) => (
                <div key={emp.id} style={{ padding: 10, border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <div>
                    <strong>{emp.fullName}</strong> · {emp.email} · <span style={{ color: "var(--primary)" }}>{emp.role?.name}</span> · {emp.status}
                    {emp.teamMemberships?.length > 0 && (
                      <div style={{ color: "var(--muted)" }}>
                        Teams: {emp.teamMemberships.map((m) => m.team?.name).filter(Boolean).join(", ")}
                      </div>
                    )}
                  </div>
                  {isAdminOrManager && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button type="button" className="btn" onClick={() => setResetTarget(emp)} title="Reset password">
                        <KeyRound size={12} />
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => emp.status === "ACTIVE" ? setConfirmDeactivate(emp) : handleToggleEmployeeStatus(emp)}
                      >
                        {emp.status === "ACTIVE" ? <UserX size={12} /> : <UserCheck size={12} />}
                        <span>{emp.status === "ACTIVE" ? "Deactivate" : "Activate"}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {section === "roles" && isAdminOrManager && (
          <div style={{ display: "grid", gap: 14 }}>
            <form onSubmit={handleCreateRole} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input className="input" style={{ width: 200 }} placeholder="New custom role name" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} required />
              <input className="input" style={{ flex: 1 }} placeholder="Description" value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} />
              <button type="submit" className="btn btn-primary">Create Role</button>
            </form>

            <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: 14 }}>
              <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 12, display: "grid", gap: 6, alignContent: "start" }}>
                {rolesData.roles?.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`btn ${selectedRoleId === r.id ? "btn-primary" : ""}`}
                    style={{ justifyContent: "space-between" }}
                    onClick={() => setSelectedRoleId(r.id)}
                  >
                    <span><Shield size={12} /> {r.name}</span>
                    <span>{r.userCount}</span>
                  </button>
                ))}
              </div>
              <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 14 }}>
                {selectedRole ? (
                  <div style={{ display: "grid", gap: 12 }}>
                    <strong>{selectedRole.name} Permissions ({selectedRole.userCount} users)</strong>
                    {Object.entries(rolesData.groupedPermissions || {}).map(([cat, perms]) => (
                      <div key={cat} style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)", marginBottom: 4 }}>{cat}</div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 4, fontSize: 12 }}>
                          {perms.map((p) => (
                            <label key={p.key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <input
                                type="checkbox"
                                checked={selectedRole.permissionKeys?.includes(p.key)}
                                onChange={() => toggleRolePermission(p.key)}
                              />
                              <span>{p.key}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>Select a role.</div>
                )}
              </div>
            </div>
          </div>
        )}

        {section === "leads" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", gap: 10, maxWidth: 520, fontSize: 13 }}>
            <label style={{ display: "grid", gap: 4 }}>
              <span>Default Lead Status</span>
              <select className="input" value={opForm.leadManagement?.defaultStatus || "NEW"} onChange={(e) => setOpForm({ ...opForm, leadManagement: { ...opForm.leadManagement, defaultStatus: e.target.value } })}>
                {["NEW", "CONTACTED", "INTERESTED", "QUALIFIED"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              <span>Duplicate Lead Handling</span>
              <select className="input" value={opForm.leadManagement?.duplicateHandling || "ALLOW"} onChange={(e) => setOpForm({ ...opForm, leadManagement: { ...opForm.leadManagement, duplicateHandling: e.target.value } })}>
                <option value="ALLOW">Allow</option>
                <option value="FLAG">Flag Duplicate</option>
                <option value="REJECT">Reject Duplicate</option>
              </select>
            </label>
            <button type="button" className="btn btn-primary" onClick={() => handleSaveOperational({ leadManagement: opForm.leadManagement })}>Save Lead Settings</button>
          </div>
        )}

        {section === "calling" && callingSettings && (
          <form onSubmit={handleSaveCalling} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", gap: 10, maxWidth: 520, fontSize: 13 }}>
            <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={callingSettings.simCallingEnabled} onChange={(e) => setCallingSettings({ ...callingSettings, simCallingEnabled: e.target.checked })} /> Enable SIM-based calling</label>
            <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={callingSettings.requireOutcomeAfterCall} onChange={(e) => setCallingSettings({ ...callingSettings, requireOutcomeAfterCall: e.target.checked })} /> Require post-call outcome</label>
            <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={callingSettings.allowRecordingUploads} onChange={(e) => setCallingSettings({ ...callingSettings, allowRecordingUploads: e.target.checked })} /> Allow recording uploads</label>
            <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={callingSettings.allowRecordingDeletion} onChange={(e) => setCallingSettings({ ...callingSettings, allowRecordingDeletion: e.target.checked })} /> Allow recording deletion</label>
            <button type="submit" className="btn btn-primary">Save Calling Settings</button>
          </form>
        )}

        {section === "followups" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", gap: 10, maxWidth: 520, fontSize: 13 }}>
            <label style={{ display: "grid", gap: 4 }}>
              <span>Default Reminder Interval</span>
              <select className="input" value={opForm.followUps?.defaultReminderMinutes || 15} onChange={(e) => setOpForm({ ...opForm, followUps: { ...opForm.followUps, defaultReminderMinutes: Number(e.target.value) } })}>
                <option value={15}>15 minutes before</option>
                <option value={30}>30 minutes before</option>
                <option value={60}>1 hour before</option>
                <option value={1440}>1 day before</option>
              </select>
            </label>
            <label style={{ display: "grid", gap: 4 }}>
              <span>Overdue Behavior</span>
              <select className="input" value={opForm.followUps?.overdueBehavior || "NOTIFY_EMPLOYEE_AND_MANAGER"} onChange={(e) => setOpForm({ ...opForm, followUps: { ...opForm.followUps, overdueBehavior: e.target.value } })}>
                <option value="NOTIFY_EMPLOYEE">Notify Employee Only</option>
                <option value="NOTIFY_EMPLOYEE_AND_MANAGER">Notify Employee &amp; Manager</option>
              </select>
            </label>
            <button type="button" className="btn btn-primary" onClick={() => handleSaveOperational({ followUps: opForm.followUps })}>Save Follow-up Settings</button>
          </div>
        )}

        {section === "notifications" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", gap: 10, maxWidth: 520, fontSize: 13 }}>
            <strong>Organization Notification Defaults</strong>
            {[
              ["leadAssignments", "Lead assignments"],
              ["followUpReminders", "Follow-up reminders"],
              ["overdueFollowUps", "Overdue follow-ups"],
              ["teamUpdates", "Team updates"],
              ["automationAlerts", "Automation alerts"],
            ].map(([k, label]) => (
              <label key={k} style={{ display: "flex", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={Boolean(opForm.notifications?.[k] ?? true)}
                  onChange={(e) => setOpForm({ ...opForm, notifications: { ...opForm.notifications, [k]: e.target.checked } })}
                />
                <span>{label}</span>
              </label>
            ))}
            <button type="button" className="btn btn-primary" onClick={() => handleSaveOperational({ notifications: opForm.notifications })}>Save Notification Defaults</button>
          </div>
        )}

        {section === "automation" && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", gap: 10, maxWidth: 520, fontSize: 13 }}>
            <label style={{ display: "flex", gap: 8 }}>
              <input
                type="checkbox"
                checked={Boolean(opForm.automation?.automationEnabled ?? true)}
                onChange={(e) => setOpForm({ ...opForm, automation: { ...opForm.automation, automationEnabled: e.target.checked } })}
              />
              <span>Enable organization automation rules</span>
            </label>
            <button type="button" className="btn btn-primary" onClick={() => handleSaveOperational({ automation: opForm.automation })}>Save Automation Settings</button>
          </div>
        )}

        {section === "audit" && isAdminOrManager && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", gap: 12 }}>
            <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
              <select className="input" value={auditFilters.actorUserId} onChange={(e) => setAuditFilters({ ...auditFilters, actorUserId: e.target.value })}>
                <option value="">All Employees</option>
                {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.fullName}</option>)}
              </select>
              <select className="input" value={auditFilters.module} onChange={(e) => setAuditFilters({ ...auditFilters, module: e.target.value })}>
                <option value="">All Modules</option>
                {["LEAD", "EMPLOYEE", "TEAM", "AUTH", "SETTINGS", "ROLE", "CALLING", "FOLLOW_UP", "AUTOMATION"].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <input className="input" placeholder="Action (e.g. LEAD_CREATED)" value={auditFilters.action} onChange={(e) => setAuditFilters({ ...auditFilters, action: e.target.value })} />
              <input className="input" type="date" value={auditFilters.startDate} onChange={(e) => setAuditFilters({ ...auditFilters, startDate: e.target.value })} />
              <input className="input" type="date" value={auditFilters.endDate} onChange={(e) => setAuditFilters({ ...auditFilters, endDate: e.target.value })} />
            </div>

            {crmAuditLogs.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--muted)" }}>No audit logs match the selected filters.</div>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {crmAuditLogs.map((log) => (
                  <div key={log.id} style={{ padding: 10, border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <div>
                        <strong style={{ color: "var(--primary)" }}>{log.module}</strong> · <strong>{log.action}</strong> ({log.entityType})
                      </div>
                      <button type="button" className="btn" style={{ fontSize: 11, padding: "2px 8px" }} onClick={() => setExpandedAuditId(expandedAuditId === log.id ? null : log.id)}>
                        {expandedAuditId === log.id ? "Hide Details" : "Inspect"}
                      </button>
                    </div>
                    <div style={{ color: "var(--muted)", marginTop: 2 }}>
                      Actor: {log.actor?.fullName || "System"} · {new Date(log.createdAt).toLocaleString()}
                      {log.ipAddress ? ` · IP: ${log.ipAddress}` : ""}
                    </div>
                    {expandedAuditId === log.id && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px dashed var(--border)", display: "grid", gap: 4 }}>
                        {log.previousValues && <div><strong>Previous:</strong> <code>{JSON.stringify(log.previousValues)}</code></div>}
                        {log.newValues && <div><strong>New:</strong> <code>{JSON.stringify(log.newValues)}</code></div>}
                        {log.metadata && <div><strong>Metadata:</strong> <code>{JSON.stringify(log.metadata)}</code></div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {auditPagination.totalPages > 1 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <button type="button" className="btn" disabled={auditPage <= 1} onClick={() => loadAuditLogs(auditPage - 1)}>Previous</button>
                <span>Page {auditPage} of {auditPagination.totalPages} ({auditPagination.totalRecords} records)</span>
                <button type="button" className="btn" disabled={auditPage >= auditPagination.totalPages} onClick={() => loadAuditLogs(auditPage + 1)}>Next</button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Confirmation dialog for deactivation */}
      {confirmDeactivate && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}>
          <div style={{ background: "var(--surface)", padding: 18, borderRadius: 12, maxWidth: 380, width: "100%", display: "grid", gap: 12 }}>
            <strong>Deactivate {confirmDeactivate.fullName}?</strong>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>They will no longer be able to sign in or receive new lead assignments.</div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn" onClick={() => setConfirmDeactivate(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={() => handleToggleEmployeeStatus(confirmDeactivate)}>Confirm Deactivate</button>
            </div>
          </div>
        </div>
      )}

      {/* Password reset dialog */}
      {resetTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}>
          <form onSubmit={handleResetPassword} style={{ background: "var(--surface)", padding: 18, borderRadius: 12, maxWidth: 380, width: "100%", display: "grid", gap: 12 }}>
            <strong>Reset Password for {resetTarget.fullName}</strong>
            <input className="input" type="password" placeholder="New password (min 8 chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn" onClick={() => setResetTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Reset Password</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
