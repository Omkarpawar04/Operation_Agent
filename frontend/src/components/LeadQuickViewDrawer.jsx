import React, { useCallback, useEffect, useState } from "react";
import { CalendarPlus, MessageSquare, Phone } from "lucide-react";
import { callingApi, followupsApi, leadsApi, usersApi } from "../api/index.js";
import {
  Button,
  Drawer,
  Input,
  LoadingSkeleton,
  Select,
  StatusBadge,
  Tabs,
  useToast,
} from "../design-system/index.js";
import LeadActivityTimeline from "./LeadActivityTimeline.jsx";
import PostCallOutcomeModal from "./PostCallOutcomeModal.jsx";

const LEAD_STATUSES = ["NEW", "CONTACTED", "INTERESTED", "QUALIFIED", "CONVERTED", "LOST"];

export default function LeadQuickViewDrawer({
  leadId,
  open,
  onClose,
  onLeadUpdated,
  onOpenWhatsApp,
}) {
  const { addToast } = useToast();
  const [tab, setTab] = useState("overview");
  const [lead, setLead] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [calls, setCalls] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState({});
  const [assigneeId, setAssigneeId] = useState("");
  const [fuTitle, setFuTitle] = useState("");
  const [fuDueAt, setFuDueAt] = useState("");
  const [activeCall, setActiveCall] = useState(null);

  const loadWorkspace = useCallback(async () => {
    if (!leadId || !open) return;
    setLoading(true);
    try {
      const [leadRes, usersRes, callsRes, fuRes] = await Promise.all([
        leadsApi.getById(leadId),
        usersApi.list({ limit: 100 }).catch(() => ({ data: { employees: [] } })),
        callingApi.list({ leadId, limit: 15 }).catch(() => ({ data: { calls: [] } })),
        followupsApi.list({ leadId, limit: 15 }).catch(() => ({ data: { followUps: [] } })),
      ]);
      const l = leadRes.data;
      setLead(l);
      setForm({
        fullName: l.fullName || "",
        email: l.email || "",
        company: l.company || "",
        designation: l.designation || "",
        status: l.status || "NEW",
        notes: l.notes || "",
      });
      setAssigneeId(l.assignedToId || "");
      setEmployees(usersRes.data?.employees || usersRes.data?.users || []);
      setCalls(callsRes.data?.calls || []);
      setFollowUps(fuRes.data?.followUps || []);
    } catch (err) {
      addToast(err.message || "Unable to load lead details.", "error");
    } finally {
      setLoading(false);
    }
  }, [leadId, open, addToast]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleSaveLead = async (e) => {
    e.preventDefault();
    try {
      const res = await leadsApi.update(lead.id, form);
      setLead((prev) => ({ ...prev, ...res.data }));
      onLeadUpdated?.(res.data);
      addToast("Lead updated.", "info");
    } catch (err) {
      addToast(err.message || "Update failed.", "error");
    }
  };

  const handleAssign = async (nextEmpId) => {
    setAssigneeId(nextEmpId);
    if (!nextEmpId) return;
    try {
      const res = await leadsApi.assign(lead.id, nextEmpId);
      setLead(res.data);
      onLeadUpdated?.(res.data);
      addToast("Lead assigned.", "info");
    } catch (err) {
      addToast(err.message || "Assignment failed.", "error");
    }
  };

  const handleCallLead = async () => {
    if (!lead?.phone) return;
    try {
      navigator.clipboard?.writeText(lead.phone).catch(() => {});
      const res = await callingApi.initiate({
        leadId: lead.id,
        phoneNumber: lead.phone,
        direction: "OUTGOING",
      });
      setActiveCall(res.data);
      setCalls((prev) => [res.data, ...prev]);
      addToast(`Call attempt logged for ${lead.phone}. Record outcome after call.`);
      window.location.href = `tel:${lead.phone}`;
    } catch (err) {
      addToast(err.message || "Unable to initiate call.", "error");
    }
  };

  const handleCreateFollowUp = async (e) => {
    e.preventDefault();
    if (!fuTitle.trim() || !fuDueAt) return;
    try {
      await followupsApi.create({
        leadId: lead.id,
        assignedToId: lead.assignedToId || employees[0]?.id,
        type: "CALL",
        title: fuTitle.trim(),
        dueAt: new Date(fuDueAt).toISOString(),
      });
      setFuTitle("");
      setFuDueAt("");
      addToast("Follow-up scheduled.");
      loadWorkspace();
    } catch (err) {
      addToast(err.message || "Unable to schedule follow-up.", "error");
    }
  };

  return (
    <Drawer open={open} title={lead?.fullName || "Lead Workspace"} onClose={onClose} width={480}>
      {loading && !lead ? (
        <LoadingSkeleton rows={6} height={22} />
      ) : !lead ? null : (
        <div style={{ display: "grid", gap: 14 }}>
          {/* Quick Actions Header */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ fontSize: 13, color: "var(--ds-muted)" }}>{lead.phone} · {lead.company || "No company"}</div>
              <div style={{ marginTop: 4, display: "flex", gap: 6 }}>
                <StatusBadge label={lead.status} tone="info" />
                <StatusBadge label={lead.source} />
              </div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <Button size="sm" variant="primary" onClick={handleCallLead}>
                <Phone size={13} />
                <span>Call</span>
              </Button>
              {onOpenWhatsApp && (
                <Button size="sm" onClick={() => onOpenWhatsApp(lead)}>
                  <MessageSquare size={13} />
                  <span>WhatsApp</span>
                </Button>
              )}
            </div>
          </div>

          <Tabs
            activeKey={tab}
            onChange={setTab}
            tabs={[
              { key: "overview", label: "Overview & Edit" },
              { key: "timeline", label: "Activity Timeline" },
              { key: "comms", label: `Calls (${calls.length}) & Follow-ups (${followUps.length})` },
            ]}
          />

          {tab === "overview" && (
            <div style={{ display: "grid", gap: 14 }}>
              <Select
                label="Assigned Employee"
                value={assigneeId}
                onChange={(e) => handleAssign(e.target.value)}
                options={[
                  { value: "", label: "Unassigned" },
                  ...employees.map((e) => ({ value: e.id, label: e.fullName })),
                ]}
              />

              <form onSubmit={handleSaveLead} style={{ display: "grid", gap: 10 }}>
                <Input label="Full Name" value={form.fullName || ""} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
                <Input label="Email" type="email" value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <Input label="Company" value={form.company || ""} onChange={(e) => setForm({ ...form, company: e.target.value })} />
                <Select
                  label="Status"
                  value={form.status || "NEW"}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  options={LEAD_STATUSES.map((s) => ({ value: s, label: s }))}
                />
                <Input label="Notes" value={form.notes || ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                <Button type="submit" variant="primary">Save Lead Details</Button>
              </form>

              <form onSubmit={handleCreateFollowUp} style={{ borderTop: "1px solid var(--ds-border)", paddingTop: 12, display: "grid", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Quick Schedule Follow-up</strong>
                <Input placeholder="Follow-up title" value={fuTitle} onChange={(e) => setFuTitle(e.target.value)} required />
                <Input type="datetime-local" value={fuDueAt} onChange={(e) => setFuDueAt(e.target.value)} required />
                <Button type="submit" size="sm">
                  <CalendarPlus size={13} />
                  <span>Schedule Follow-up</span>
                </Button>
              </form>
            </div>
          )}

          {tab === "timeline" && <LeadActivityTimeline leadId={lead.id} />}

          {tab === "comms" && (
            <div style={{ display: "grid", gap: 12, fontSize: 12 }}>
              <strong>Calls ({calls.length})</strong>
              {calls.map((c) => (
                <div key={c.id} style={{ padding: 8, border: "1px solid var(--ds-border)", borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <strong>{c.direction} · {c.status}{c.outcome ? ` (${c.outcome})` : ""}</strong>
                    <div style={{ color: "var(--ds-muted)" }}>{new Date(c.startedAt || c.createdAt).toLocaleString()}</div>
                  </div>
                  <Button size="sm" onClick={() => setActiveCall(c)}>
                    {c.outcome ? "Edit Outcome" : "Record Outcome"}
                  </Button>
                </div>
              ))}

              <strong>Follow-ups ({followUps.length})</strong>
              {followUps.map((f) => (
                <div key={f.id} style={{ padding: 8, border: "1px solid var(--ds-border)", borderRadius: 8 }}>
                  <strong>{f.title}</strong>
                  <div style={{ color: "var(--ds-muted)" }}>{f.status} · {new Date(f.dueAt).toLocaleString()}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeCall && (
        <PostCallOutcomeModal
          call={activeCall}
          leadName={lead?.fullName}
          phoneNumber={lead?.phone}
          onClose={() => setActiveCall(null)}
          onSaved={() => {
            loadWorkspace();
            onLeadUpdated?.();
          }}
        />
      )}
    </Drawer>
  );
}
