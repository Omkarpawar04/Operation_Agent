import React, { useCallback, useEffect, useState } from "react";
import {
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  MessageSquare,
  PhoneIncoming,
  PhoneOutgoing,
  UserCheck,
} from "lucide-react";
import { crmApi } from "../services/api.js";

const ACTIVITY_FILTERS = [
  { key: "ALL", label: "All" },
  { key: "CALLS", label: "Calls" },
  { key: "WHATSAPP", label: "WhatsApp" },
  { key: "FOLLOW_UPS", label: "Follow-ups" },
  { key: "LEAD_UPDATES", label: "Updates" },
  { key: "ASSIGNMENTS", label: "Assignments" },
];

const renderIcon = (activity) => {
  const size = 14;
  switch (activity.activityType) {
    case "CALL_INCOMING":
      return <PhoneIncoming size={size} />;
    case "CALL_OUTGOING":
      return <PhoneOutgoing size={size} />;
    case "WHATSAPP_SENT":
    case "WHATSAPP_RECEIVED":
      return <MessageSquare size={size} />;
    case "FOLLOW_UP_CREATED":
    case "FOLLOW_UP_COMPLETED":
    case "FOLLOW_UP_CANCELLED":
      return <CalendarCheck2 size={size} />;
    case "LEAD_ASSIGNED":
    case "LEAD_REASSIGNED":
    case "CONVERSATION_ASSIGNED":
      return <UserCheck size={size} />;
    default:
      return <Edit3 size={size} />;
  }
};

export default function LeadActivityTimeline({ leadId, refreshKey = 0 }) {
  const [filterType, setFilterType] = useState("ALL");
  const [page, setPage] = useState(1);
  const [activities, setActivities] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    totalPages: 1,
    totalRecords: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedIds, setExpandedIds] = useState({});

  const loadActivities = useCallback(
    async (targetPage = 1, append = false) => {
      if (!leadId) return;
      setLoading(true);
      setError("");
      try {
        const res = await crmApi.fetchLeadActivities(leadId, {
          type: filterType,
          page: targetPage,
          limit: 15,
          sortOrder: "desc",
        });
        const items = res.data?.activities || [];
        setActivities((prev) => (append ? [...prev, ...items] : items));
        setPagination(
          res.data?.pagination || {
            page: targetPage,
            totalPages: 1,
            totalRecords: items.length,
          }
        );
        setPage(targetPage);
      } catch (err) {
        setError(err.message || "Unable to load activity timeline.");
      } finally {
        setLoading(false);
      }
    },
    [leadId, filterType]
  );

  useEffect(() => {
    loadActivities(1, false);
  }, [loadActivities, refreshKey]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!leadId) return null;

  return (
    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 8,
        }}
      >
        <strong style={{ fontSize: 13 }}>Activity Timeline</strong>
        <span style={{ fontSize: 11, color: "var(--muted)" }}>
          {pagination.totalRecords} events
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 4,
          marginBottom: 10,
        }}
      >
        {ACTIVITY_FILTERS.map((f) => {
          const active = filterType === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilterType(f.key)}
              style={{
                fontSize: 11,
                padding: "3px 8px",
                borderRadius: 999,
                border: `1px solid ${active ? "var(--primary)" : "var(--border)"}`,
                background: active ? "var(--primary-soft)" : "var(--surface)",
                color: active ? "var(--primary)" : "var(--muted)",
                fontWeight: active ? 600 : 500,
                cursor: "pointer",
              }}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div style={{ fontSize: 12, color: "var(--danger)", marginBottom: 8 }}>
          {error}
        </div>
      )}

      {!loading && activities.length === 0 && !error && (
        <div style={{ fontSize: 12, color: "var(--muted)", padding: "8px 0" }}>
          No activities recorded for this filter.
        </div>
      )}

      <div
        style={{
          position: "relative",
          paddingLeft: 18,
          display: "grid",
          gap: 10,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 6,
            top: 6,
            bottom: 6,
            width: 2,
            background: "var(--border)",
          }}
        />
        {activities.map((item) => {
          const expanded = Boolean(expandedIds[item.id]);
          const hasDetails =
            item.details && Object.keys(item.details).length > 0;
          return (
            <div
              key={item.id}
              style={{
                position: "relative",
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: 8,
                fontSize: 12,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  left: -19,
                  top: 10,
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  background: "var(--primary-soft)",
                  color: "var(--primary)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {renderIcon(item)}
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 6,
                }}
              >
                <div style={{ fontWeight: 600 }}>{item.title}</div>
                {hasDetails && (
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                      color: "var(--primary)",
                    }}
                    title={expanded ? "Hide details" : "Show details"}
                  >
                    {expanded ? (
                      <ChevronUp size={14} />
                    ) : (
                      <ChevronDown size={14} />
                    )}
                  </button>
                )}
              </div>

              <div style={{ color: "var(--text)", marginTop: 2 }}>
                {item.description}
              </div>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 8,
                  marginTop: 4,
                  fontSize: 11,
                  color: "var(--muted)",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                  <Clock size={11} />
                  {new Date(item.timestamp).toLocaleString()}
                </span>
                {item.employee?.fullName && (
                  <span>By {item.employee.fullName}</span>
                )}
              </div>

              {expanded && hasDetails && (
                <div
                  style={{
                    marginTop: 6,
                    paddingTop: 6,
                    borderTop: "1px dashed var(--border)",
                    fontSize: 11,
                    color: "var(--muted)",
                    display: "grid",
                    gap: 2,
                  }}
                >
                  {Object.entries(item.details)
                    .filter(([, val]) => val !== null && val !== undefined && val !== "")
                    .map(([k, val]) => (
                      <div key={k}>
                        <strong>{k}:</strong>{" "}
                        {typeof val === "object"
                          ? val.fullName || JSON.stringify(val)
                          : String(val)}
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {loading && (
        <div style={{ fontSize: 12, color: "var(--muted)", padding: "8px 0" }}>
          Loading activities...
        </div>
      )}

      {page < pagination.totalPages && !loading && (
        <button
          type="button"
          className="btn"
          style={{ width: "100%", marginTop: 8, fontSize: 12 }}
          onClick={() => loadActivities(page + 1, true)}
        >
          Load more ({pagination.totalRecords - activities.length} remaining)
        </button>
      )}
    </div>
  );
}
