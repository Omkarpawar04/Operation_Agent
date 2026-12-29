import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CalendarPlus,
  CheckCheck,
  Check,
  Clock,
  FileText,
  Info,
  Paperclip,
  Phone,
  RefreshCw,
  Send,
  AlertCircle,
} from "lucide-react";
import { crmApi } from "../services/api.js";
import LeadActivityTimeline from "./LeadActivityTimeline.jsx";
import PostCallOutcomeModal from "./PostCallOutcomeModal.jsx";

const CONVERSATION_STATUSES = ["OPEN", "PENDING", "RESOLVED", "CLOSED"];
const LEAD_STATUSES = [
  "NEW",
  "CONTACTED",
  "INTERESTED",
  "QUALIFIED",
  "CONVERTED",
  "LOST",
];

const getDisplayName = (conv) =>
  conv?.lead?.fullName || conv?.contactName || conv?.contactPhone || "Unknown";

const getDisplayPhone = (conv) =>
  conv?.lead?.phone || conv?.contactPhone || "";

const getInitials = (name) =>
  String(name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "?";

const formatTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

const isWindowOpen = (conv) => {
  if (!conv?.lastInboundMessageAt) return false;
  return Date.now() - new Date(conv.lastInboundMessageAt).getTime() <= 24 * 60 * 60 * 1000;
};

export default function WhatsAppInbox({ user }) {
  const [conversations, setConversations] = useState([]);
  const [convPage, setConvPage] = useState(1);
  const [convTotalPages, setConvTotalPages] = useState(1);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [convError, setConvError] = useState("");

  // Filters
  const [scope, setScope] = useState(
    ["ADMIN", "MANAGER"].includes(user?.role)
      ? "all"
      : user?.role === "TEAM_LEADER"
      ? "team"
      : "mine"
  );
  const [search, setSearch] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [agentFilter, setAgentFilter] = useState("");
  const [assignmentHistory, setAssignmentHistory] = useState([]);

  // Selected conversation & messages
  const [selectedConv, setSelectedConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [msgError, setMsgError] = useState("");

  // Composer
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [templateParams, setTemplateParams] = useState([]);

  // Right panel data
  const [employees, setEmployees] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [leadCalls, setLeadCalls] = useState([]);
  const [activeCallForOutcome, setActiveCallForOutcome] = useState(null);
  const [showDetailsDrawer, setShowDetailsDrawer] = useState(false);
  const [editingLead, setEditingLead] = useState(false);
  const [leadForm, setLeadForm] = useState({});
  const [followUpTitle, setFollowUpTitle] = useState("");
  const [followUpDueAt, setFollowUpDueAt] = useState("");
  const [actionMsg, setActionMsg] = useState("");

  const loadConversations = useCallback(
    async (page = 1, append = false) => {
      if (!append) setLoadingConvs(true);
      setConvError("");
      try {
        const res = await crmApi.fetchConversations({
          page,
          limit: 20,
          scope,
          search: search.trim() || undefined,
          unreadOnly: unreadOnly ? "true" : undefined,
          status: statusFilter || undefined,
          assignedToId: agentFilter || undefined,
        });
        const list = res.data?.conversations || [];
        setConversations((prev) => {
          if (!append) return list;
          const seen = new Set(prev.map((c) => c.id));
          return [...prev, ...list.filter((c) => !seen.has(c.id))];
        });
        setConvPage(res.data?.pagination?.page || page);
        setConvTotalPages(res.data?.pagination?.totalPages || 1);
      } catch (err) {
        setConvError(err.message);
      } finally {
        setLoadingConvs(false);
      }
    },
    [scope, search, unreadOnly, statusFilter, agentFilter]
  );

  const loadMessages = useCallback(async (conversationId) => {
    if (!conversationId) return;
    setLoadingMsgs(true);
    setMsgError("");
    try {
      const res = await crmApi.fetchMessages(conversationId, { limit: 100 });
      const fetched = res.data?.messages || [];
      setMessages((prev) => {
        const map = new Map(fetched.map((m) => [m.id, m]));
        return Array.from(map.values());
      });
    } catch (err) {
      setMsgError(err.message);
    } finally {
      setLoadingMsgs(false);
    }
  }, []);

  const loadRightPanelExtras = useCallback(async (conv) => {
    if (!conv?.id) return;
    try {
      const assignRes = await crmApi.fetchAssignmentHistory(conv.id);
      setAssignmentHistory(assignRes.data || []);
    } catch {
      setAssignmentHistory([]);
    }
    if (!conv?.lead?.id) {
      setFollowUps([]);
      setLeadCalls([]);
      return;
    }
    try {
      const [fuRes, callRes] = await Promise.all([
        crmApi.fetchLeadFollowUps(conv.lead.id),
        crmApi.fetchLeadCalls(conv.lead.id, 10),
      ]);
      setFollowUps(fuRes.data?.followUps || []);
      setLeadCalls(callRes.data?.calls || []);
    } catch {
      setFollowUps([]);
      setLeadCalls([]);
    }
  }, []);

  useEffect(() => {
    crmApi
      .fetchUsers()
      .then((res) => setEmployees(res.data?.users || res.data || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadConversations(1, false);
  }, [loadConversations]);

  // Polling every 8 seconds since Socket.IO is not configured yet
  useEffect(() => {
    const timer = setInterval(() => {
      loadConversations(1, false);
      if (selectedConv?.id) {
        loadMessages(selectedConv.id);
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [loadConversations, loadMessages, selectedConv?.id]);

  const selectConversation = async (conv) => {
    setSelectedConv(conv);
    setEditingLead(false);
    setActionMsg("");
    setLeadForm({
      fullName: conv.lead?.fullName || "",
      email: conv.lead?.email || "",
      company: conv.lead?.company || "",
      designation: conv.lead?.designation || "",
      status: conv.lead?.status || "NEW",
      notes: conv.lead?.notes || "",
    });
    await Promise.all([
      loadMessages(conv.id),
      loadRightPanelExtras(conv),
      conv.unreadCount > 0
        ? crmApi
            .markConversationRead(conv.id)
            .then((res) => {
              const updated = res.data;
              setSelectedConv(updated);
              setConversations((prev) =>
                prev.map((c) => (c.id === updated.id ? updated : c))
              );
            })
            .catch(() => {})
        : Promise.resolve(),
    ]);
  };

  const handleSendText = async (retryContent = null, retryClientId = null) => {
    if (!selectedConv || sending) return;
    const text = (retryContent ?? draftText).trim();
    if (!text) return;

    const clientMessageId =
      retryClientId || `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setSending(true);
    setMsgError("");
    if (retryContent === null) setDraftText("");

    try {
      await crmApi.sendTextMessage(selectedConv.id, {
        content: text,
        clientMessageId,
      });
      await Promise.all([loadMessages(selectedConv.id), loadConversations(1, false)]);
    } catch (err) {
      setMsgError(err.message);
      await loadMessages(selectedConv.id);
    } finally {
      setSending(false);
    }
  };

  const openTemplatePicker = async () => {
    if (!selectedConv) return;
    try {
      const res = await crmApi.fetchApprovedTemplates(selectedConv.whatsappAccountId);
      setTemplates(res.data?.templates || []);
      setShowTemplates(true);
    } catch (err) {
      setMsgError(err.message);
    }
  };

  const countBodyParams = (tpl) => {
    const body = (tpl?.components || []).find(
      (c) => String(c?.type || "").toUpperCase() === "BODY"
    );
    const matches = String(body?.text || "").matchAll(/\{\{(\d+)\}\}/g);
    let max = 0;
    for (const m of matches) {
      const n = Number.parseInt(m[1], 10);
      if (n > max) max = n;
    }
    return max;
  };

  const handleSendTemplate = async (e) => {
    e.preventDefault();
    if (!selectedConv || !selectedTemplate || sending) return;
    setSending(true);
    setMsgError("");
    try {
      await crmApi.sendTemplateMessage(selectedConv.id, {
        templateId: selectedTemplate.id,
        parameters: templateParams,
        clientMessageId: `web-tpl-${Date.now()}`,
      });
      setShowTemplates(false);
      setSelectedTemplate(null);
      setTemplateParams([]);
      await Promise.all([loadMessages(selectedConv.id), loadConversations(1, false)]);
    } catch (err) {
      setMsgError(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleAssign = async (assignedToId) => {
    if (!selectedConv) return;
    try {
      const res = await crmApi.assignConversation(
        selectedConv.id,
        assignedToId || null
      );
      setSelectedConv(res.data);
      setConversations((prev) =>
        prev.map((c) => (c.id === res.data.id ? res.data : c))
      );
      setActionMsg("Assignment updated.");
      await loadRightPanelExtras(res.data);
    } catch (err) {
      setActionMsg(err.message);
    }
  };

  const handleLinkLead = async () => {
    if (!selectedConv) return;
    try {
      const res = await crmApi.linkLeadToConversation(selectedConv.id);
      setSelectedConv(res.data);
      setConversations((prev) =>
        prev.map((c) => (c.id === res.data.id ? res.data : c))
      );
      setActionMsg("Linked to matching CRM lead.");
      await loadRightPanelExtras(res.data);
    } catch (err) {
      setActionMsg(err.message);
    }
  };

  const handleStatusChange = async (status) => {
    if (!selectedConv) return;
    try {
      const res = await crmApi.updateConversationStatus(selectedConv.id, status);
      setSelectedConv(res.data);
      setConversations((prev) =>
        prev.map((c) => (c.id === res.data.id ? res.data : c))
      );
      setActionMsg(`Conversation marked ${status}.`);
    } catch (err) {
      setActionMsg(err.message);
    }
  };

  const handleSaveLead = async (e) => {
    e.preventDefault();
    if (!selectedConv?.lead?.id) return;
    try {
      const res = await crmApi.updateLead(selectedConv.lead.id, leadForm);
      const updatedLead = { ...selectedConv.lead, ...res.data };
      const updatedConv = { ...selectedConv, lead: updatedLead };
      setSelectedConv(updatedConv);
      setConversations((prev) =>
        prev.map((c) => (c.id === updatedConv.id ? updatedConv : c))
      );
      setEditingLead(false);
      setActionMsg("Lead updated.");
    } catch (err) {
      setActionMsg(err.message);
    }
  };

  const handleCallLead = async () => {
    if (!selectedConv?.lead?.id) {
      setActionMsg("Link this conversation to a CRM lead before logging calls.");
      return;
    }
    const phone = getDisplayPhone(selectedConv);
    if (!phone) {
      setActionMsg("Lead phone number is missing.");
      return;
    }
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(phone).catch(() => {});
      }
      const res = await crmApi.initiateCall({
        leadId: selectedConv.lead.id,
        phoneNumber: phone,
        direction: "OUTGOING",
      });
      const callRecord = res.data;
      setActiveCallForOutcome(callRecord);
      setLeadCalls((prev) => [callRecord, ...prev]);
      setActionMsg(`Dialer action opened for ${phone}. Record outcome after call.`);
      window.location.href = `tel:${phone}`;
    } catch (err) {
      setActionMsg(err.message || "Unable to initiate call.");
    }
  };

  const handleCompleteFollowUp = async (followUpId) => {
    try {
      await crmApi.completeFollowUp(followUpId, "Completed from CRM");
      setActionMsg("Follow-up completed.");
      loadRightPanelExtras(selectedConv);
    } catch (err) {
      setActionMsg(err.message);
    }
  };

  const handleCancelFollowUp = async (followUpId) => {
    try {
      await crmApi.cancelFollowUp(followUpId);
      setActionMsg("Follow-up cancelled.");
      loadRightPanelExtras(selectedConv);
    } catch (err) {
      setActionMsg(err.message);
    }
  };

  const handleCreateFollowUp = async (e) => {
    e.preventDefault();
    if (!selectedConv?.lead?.id || !followUpTitle.trim() || !followUpDueAt) return;
    try {
      await crmApi.createFollowUp({
        leadId: selectedConv.lead.id,
        assignedToId: selectedConv.assignedToId || user.id,
        type: "WHATSAPP",
        title: followUpTitle.trim(),
        dueAt: new Date(followUpDueAt).toISOString(),
      });
      setFollowUpTitle("");
      setFollowUpDueAt("");
      setActionMsg("Follow-up scheduled.");
      await loadRightPanelExtras(selectedConv);
    } catch (err) {
      setActionMsg(err.message);
    }
  };

  const windowActive = useMemo(() => isWindowOpen(selectedConv), [selectedConv]);

  return (
    <div className="inbox-grid">
      {/* LEFT PANEL: Conversation List */}
      <aside className={`panel ${selectedConv ? "mobile-hidden" : ""}`}>
        <div className="panel-header" style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong style={{ fontSize: 15 }}>Inbox</strong>
            <button
              className="btn"
              onClick={() => loadConversations(1, false)}
              title="Refresh"
            >
              <RefreshCw size={14} />
            </button>
          </div>
          <input
            className="input"
            placeholder="Search name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {[
              ["mine", "My"],
              ...(user?.role !== "AGENT"
                ? [
                    ["unassigned", "Unassigned"],
                    ["team", "Team"],
                  ]
                : []),
              ...(["ADMIN", "MANAGER"].includes(user?.role)
                ? [["all", "All"]]
                : []),
            ].map(([val, label]) => (
              <button
                key={val}
                className={`btn ${scope === val ? "btn-primary" : ""}`}
                onClick={() => setScope(val)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              className={`btn ${unreadOnly ? "btn-primary" : ""}`}
              onClick={() => setUnreadOnly((v) => !v)}
              type="button"
            >
              Unread
            </button>
            <select
              className="input"
              style={{ width: "auto", flex: 1 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              {CONVERSATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {employees.length > 0 && (
              <select
                className="input"
                style={{ width: "100%" }}
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
              >
                <option value="">All Agents</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="scroll-area">
          {loadingConvs && conversations.length === 0 ? (
            <div style={{ padding: 20, color: "var(--muted)", fontSize: 13 }}>
              Loading conversations...
            </div>
          ) : convError ? (
            <div style={{ padding: 20, color: "var(--danger)", fontSize: 13 }}>
              {convError}
            </div>
          ) : conversations.length === 0 ? (
            <div style={{ padding: 20, color: "var(--muted)", fontSize: 13 }}>
              No WhatsApp conversations match your filters.
            </div>
          ) : (
            <>
              {conversations.map((conv) => {
                const name = getDisplayName(conv);
                return (
                  <div
                    key={conv.id}
                    className={`conv-card ${selectedConv?.id === conv.id ? "active" : ""}`}
                    onClick={() => selectConversation(conv)}
                  >
                    <div className="avatar">{getInitials(name)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                        <strong style={{ fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {name}
                        </strong>
                        <span style={{ fontSize: 11, color: "var(--muted)" }}>
                          {formatTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 2 }}>
                        {conv.lastMessagePreview || getDisplayPhone(conv)}
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                        <span className="chip">
                          {conv.status}
                          {conv.assignedTo?.fullName ? ` · ${conv.assignedTo.fullName}` : ""}
                        </span>
                        {conv.unreadCount > 0 && (
                          <span className="badge">{conv.unreadCount}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {convPage < convTotalPages && (
                <div style={{ padding: 12, textAlign: "center" }}>
                  <button
                    className="btn"
                    onClick={() => loadConversations(convPage + 1, true)}
                  >
                    Load More
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* CENTER PANEL: Chat Window */}
      <main className={`panel chat-panel ${!selectedConv ? "mobile-hidden" : ""}`}>
        {!selectedConv ? (
          <div style={{ margin: "auto", color: "var(--muted)", fontSize: 14 }}>
            Select a WhatsApp conversation to view messages.
          </div>
        ) : (
          <>
            <div className="panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <button
                  className="btn mobile-only"
                  onClick={() => setSelectedConv(null)}
                  title="Back"
                >
                  <ArrowLeft size={16} />
                </button>
                <div className="avatar">{getInitials(getDisplayName(selectedConv))}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>
                    {getDisplayName(selectedConv)}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                    {getDisplayPhone(selectedConv)}
                    {selectedConv.lead?.status ? ` · ${selectedConv.lead.status}` : ""}
                    {selectedConv.assignedTo?.fullName ? ` · ${selectedConv.assignedTo.fullName}` : ""}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {getDisplayPhone(selectedConv) && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleCallLead}
                    title="Call lead & record outcome"
                  >
                    <Phone size={14} />
                    <span>Call</span>
                  </button>
                )}
                <select
                  className="input"
                  style={{ width: "auto" }}
                  value={selectedConv.status}
                  onChange={(e) => handleStatusChange(e.target.value)}
                >
                  {CONVERSATION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button
                  className="btn"
                  onClick={() => setShowDetailsDrawer((v) => !v)}
                  title="Customer details"
                >
                  <Info size={14} />
                </button>
              </div>
            </div>

            {!windowActive && (
              <div style={{ background: "#fef3c7", color: "#92400e", padding: "8px 14px", fontSize: 12, borderBottom: "1px solid #fde68a" }}>
                24-hour customer-service window is closed. Send an approved template message to initiate contact.
              </div>
            )}

            <div className="scroll-area" style={{ padding: 16, display: "flex", flexDirection: "column" }}>
              {loadingMsgs && messages.length === 0 ? (
                <div style={{ color: "var(--muted)", fontSize: 13 }}>Loading messages...</div>
              ) : messages.length === 0 ? (
                <div style={{ color: "var(--muted)", fontSize: 13 }}>
                  No messages yet.
                </div>
              ) : (
                messages.map((msg) => {
                  const outbound = msg.direction === "OUTBOUND";
                  return (
                    <div
                      key={msg.id}
                      className={`bubble ${outbound ? "outbound" : "inbound"} ${msg.status === "FAILED" ? "failed" : ""}`}
                    >
                      {msg.messageType !== "TEXT" && (
                        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--primary)", marginBottom: 4 }}>
                          {msg.messageType}
                          {msg.media?.originalFileName ? ` · ${msg.media.originalFileName}` : ""}
                        </div>
                      )}
                      <div style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>
                        {msg.content || `[${msg.messageType}]`}
                      </div>
                      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 6, marginTop: 4, fontSize: 11, color: "var(--muted)" }}>
                        <span>{formatTime(msg.sentAt || msg.createdAt)}</span>
                        {outbound && (
                          <>
                            {msg.status === "PENDING" && <Clock size={12} />}
                            {msg.status === "SENT" && <Check size={12} />}
                            {msg.status === "DELIVERED" && <CheckCheck size={12} />}
                            {msg.status === "READ" && <CheckCheck size={12} color="#1d4ed8" />}
                            {msg.status === "FAILED" && <AlertCircle size={12} color="#dc2626" />}
                            <span>{msg.status}</span>
                          </>
                        )}
                      </div>
                      {msg.status === "FAILED" && (
                        <div style={{ marginTop: 4, fontSize: 12, color: "var(--danger)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <span>{msg.errorMessage || "Send failed."}</span>
                          {msg.messageType === "TEXT" && msg.content && (
                            <button
                              className="btn"
                              onClick={() => handleSendText(msg.content, msg.clientMessageId)}
                              disabled={sending}
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {msgError && (
              <div style={{ padding: "6px 14px", background: "#fee2e2", color: "var(--danger)", fontSize: 12 }}>
                {msgError}
              </div>
            )}

            <div className="panel-header" style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button
                className="btn"
                disabled
                title="Media attachments will be enabled in the next step"
              >
                <Paperclip size={15} />
              </button>
              <button
                className="btn"
                onClick={openTemplatePicker}
                disabled={sending}
                title="Send approved template"
              >
                <FileText size={15} />
              </button>
              <input
                className="input"
                placeholder="Type a WhatsApp message..."
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendText();
                  }
                }}
              />
              <button
                className="btn btn-primary"
                disabled={sending || !draftText.trim()}
                onClick={() => handleSendText()}
              >
                <Send size={15} />
                <span>{sending ? "Sending" : "Send"}</span>
              </button>
            </div>
          </>
        )}
      </main>

      {/* RIGHT PANEL: Customer Details */}
      <aside className={`panel details-panel ${!showDetailsDrawer ? "collapsed" : ""} ${!selectedConv ? "mobile-hidden" : ""}`}>
        <div className="panel-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 14 }}>Customer Details</strong>
          <button
            className="btn"
            onClick={() => setShowDetailsDrawer(false)}
          >
            Close
          </button>
        </div>

        <div className="scroll-area" style={{ padding: 14, display: "grid", gap: 14, alignContent: "start" }}>
          {!selectedConv ? (
            <div style={{ color: "var(--muted)", fontSize: 13 }}>
              Select a conversation to view customer details.
            </div>
          ) : (
            <>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>
                  {getDisplayName(selectedConv)}
                </div>
                <div style={{ fontSize: 13, color: "var(--muted)" }}>
                  {getDisplayPhone(selectedConv)}
                </div>
                {selectedConv.lead ? (
                  <div style={{ fontSize: 13, marginTop: 8, display: "grid", gap: 4 }}>
                    <div>Email: {selectedConv.lead.email || "—"}</div>
                    <div>Company: {selectedConv.lead.company || "—"}</div>
                    <div>Designation: {selectedConv.lead.designation || "—"}</div>
                    <div>Source: {selectedConv.lead.source}</div>
                    <div>Status: {selectedConv.lead.status}</div>
                    <div>Notes: {selectedConv.lead.notes || "—"}</div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8, display: "grid", gap: 6 }}>
                    <span>Unlinked WhatsApp contact (not yet matched to a CRM Lead).</span>
                    <button className="btn" onClick={handleLinkLead} type="button">
                      Match &amp; Link Lead
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label style={{ fontSize: 12, color: "var(--muted)" }}>
                  Assigned Employee
                </label>
                <select
                  className="input"
                  style={{ marginTop: 4 }}
                  value={selectedConv.assignedToId || ""}
                  onChange={(e) => handleAssign(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName}
                    </option>
                  ))}
                </select>
              </div>

              {selectedConv.lead && (
                <>
                  <div>
                    <button
                      className="btn"
                      onClick={() => setEditingLead((v) => !v)}
                    >
                      {editingLead ? "Cancel Edit" : "Edit Lead Info"}
                    </button>
                    {editingLead && (
                      <form onSubmit={handleSaveLead} style={{ display: "grid", gap: 8, marginTop: 10 }}>
                        <input
                          className="input"
                          placeholder="Full Name"
                          value={leadForm.fullName}
                          onChange={(e) =>
                            setLeadForm({ ...leadForm, fullName: e.target.value })
                          }
                        />
                        <input
                          className="input"
                          placeholder="Company"
                          value={leadForm.company}
                          onChange={(e) =>
                            setLeadForm({ ...leadForm, company: e.target.value })
                          }
                        />
                        <select
                          className="input"
                          value={leadForm.status}
                          onChange={(e) =>
                            setLeadForm({ ...leadForm, status: e.target.value })
                          }
                        >
                          {LEAD_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        <textarea
                          className="input"
                          rows={2}
                          placeholder="Notes"
                          value={leadForm.notes}
                          onChange={(e) =>
                            setLeadForm({ ...leadForm, notes: e.target.value })
                          }
                        />
                        <button className="btn btn-primary" type="submit">
                          Save Lead
                        </button>
                      </form>
                    )}
                  </div>

                  <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                    <strong style={{ fontSize: 13 }}>Follow-ups</strong>
                    <form onSubmit={handleCreateFollowUp} style={{ display: "grid", gap: 6, marginTop: 8 }}>
                      <input
                        className="input"
                        placeholder="Follow-up title"
                        value={followUpTitle}
                        onChange={(e) => setFollowUpTitle(e.target.value)}
                      />
                      <input
                        className="input"
                        type="datetime-local"
                        value={followUpDueAt}
                        onChange={(e) => setFollowUpDueAt(e.target.value)}
                      />
                      <button className="btn" type="submit">
                        <CalendarPlus size={14} />
                        <span>Schedule Follow-up</span>
                      </button>
                    </form>
                    <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
                      {followUps.map((f) => (
                        <div key={f.id} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}>
                          <div style={{ fontWeight: 600 }}>{f.title}</div>
                          <div style={{ color: "var(--muted)" }}>
                            {f.status} · {new Date(f.dueAt).toLocaleString()}
                          </div>
                          {f.status === "PENDING" && (
                            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                              <button
                                type="button"
                                className="btn"
                                style={{ fontSize: 11, padding: "2px 8px" }}
                                onClick={() => handleCompleteFollowUp(f.id)}
                              >
                                Complete
                              </button>
                              <button
                                type="button"
                                className="btn"
                                style={{ fontSize: 11, padding: "2px 8px" }}
                                onClick={() => handleCancelFollowUp(f.id)}
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                    <strong style={{ fontSize: 13 }}>Call History</strong>
                    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                      {leadCalls.length === 0 ? (
                        <div style={{ fontSize: 12, color: "var(--muted)" }}>
                          No calls logged yet.
                        </div>
                      ) : (
                        leadCalls.map((c) => (
                          <div key={c.id} style={{ padding: 8, border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                              <strong>
                                {c.direction} · {c.status}
                                {c.outcome ? ` (${c.outcome})` : ""}
                              </strong>
                              <button
                                type="button"
                                className="btn"
                                style={{ fontSize: 11, padding: "2px 8px" }}
                                onClick={() => setActiveCallForOutcome(c)}
                              >
                                {c.outcome ? "Edit Outcome" : "Record Outcome"}
                              </button>
                            </div>
                            <div style={{ color: "var(--muted)", marginTop: 2 }}>
                              {new Date(c.startedAt || c.createdAt).toLocaleString()}
                              {c.notes ? ` · ${c.notes}` : ""}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}

              {selectedConv.lead && (
                <LeadActivityTimeline
                  leadId={selectedConv.lead.id}
                  refreshKey={messages.length + followUps.length + leadCalls.length}
                />
              )}

              {assignmentHistory.length > 0 && (
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                  <strong style={{ fontSize: 13 }}>Assignment History</strong>
                  <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                    {assignmentHistory.map((item) => (
                      <div key={item.id} style={{ fontSize: 12, padding: 6, border: "1px solid var(--border)", borderRadius: 6 }}>
                        <div>
                          {item.previousAssignee?.fullName || "Unassigned"} &rarr;{" "}
                          <strong>{item.newAssignee?.fullName || "Unassigned"}</strong>
                        </div>
                        <div style={{ color: "var(--muted)" }}>
                          By {item.assignedBy?.fullName} &middot;{" "}
                          {new Date(item.createdAt).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {actionMsg && (
                <div style={{ fontSize: 12, color: "var(--primary)" }}>
                  {actionMsg}
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* Template Selector Modal */}
      {showTemplates && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 40,
          }}
        >
          <div style={{ background: "#fff", borderRadius: 12, maxWidth: 460, width: "100%", padding: 20, display: "grid", gap: 12 }}>
            <strong>Send Approved Template</strong>
            {!selectedTemplate ? (
              templates.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--muted)" }}>
                  No approved templates found for this WhatsApp account.
                </div>
              ) : (
                <div style={{ maxHeight: 260, overflowY: "auto", display: "grid", gap: 8 }}>
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      className="btn"
                      style={{ justifyContent: "space-between", textAlign: "left" }}
                      onClick={() => {
                        setSelectedTemplate(tpl);
                        setTemplateParams(
                          Array(countBodyParams(tpl)).fill("")
                        );
                      }}
                    >
                      <span>{tpl.templateName} ({tpl.language})</span>
                      <span className="chip">{tpl.category}</span>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <form onSubmit={handleSendTemplate} style={{ display: "grid", gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {selectedTemplate.templateName}
                </div>
                {templateParams.map((val, idx) => (
                  <input
                    key={idx}
                    className="input"
                    placeholder={`Parameter {{${idx + 1}}}`}
                    value={val}
                    onChange={(e) => {
                      const next = [...templateParams];
                      next[idx] = e.target.value;
                      setTemplateParams(next);
                    }}
                    required
                  />
                ))}
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button
                    className="btn"
                    type="button"
                    onClick={() => setSelectedTemplate(null)}
                  >
                    Back
                  </button>
                  <button className="btn btn-primary" disabled={sending} type="submit">
                    {sending ? "Sending..." : "Send Template"}
                  </button>
                </div>
              </form>
            )}
            <button
              className="btn"
              onClick={() => {
                setShowTemplates(false);
                setSelectedTemplate(null);
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {activeCallForOutcome && (
        <PostCallOutcomeModal
          call={activeCallForOutcome}
          leadName={getDisplayName(selectedConv)}
          phoneNumber={getDisplayPhone(selectedConv)}
          onClose={() => setActiveCallForOutcome(null)}
          onSaved={() => {
            setActionMsg("Call outcome saved.");
            loadRightPanelExtras(selectedConv);
            loadConversations();
          }}
        />
      )}
    </div>
  );
}
