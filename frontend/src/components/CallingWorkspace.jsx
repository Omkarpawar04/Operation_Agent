import React, { useCallback, useEffect, useState } from "react";
import { Phone, RefreshCw } from "lucide-react";
import { callingApi } from "../api/index.js";
import {
  Button,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SearchField,
  Select,
  StatusBadge,
} from "../design-system/index.js";
import PostCallOutcomeModal from "./PostCallOutcomeModal.jsx";

export default function CallingWorkspace() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [calls, setCalls] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, totalRecords: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeCall, setActiveCall] = useState(null);

  const loadCalls = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await callingApi.list({
        page,
        limit: 15,
        filter,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      setCalls(res.data?.calls || []);
      setPagination(res.data?.pagination || { page: 1, totalPages: 1, totalRecords: 0 });
    } catch (err) {
      setError(err.message || "Unable to load call history.");
    } finally {
      setLoading(false);
    }
  }, [page, filter, search]);

  useEffect(() => {
    const t = setTimeout(loadCalls, 250);
    return () => clearTimeout(t);
  }, [loadCalls]);

  return (
    <div style={{ padding: 20, maxWidth: 1240, width: "100%", margin: "0 auto" }}>
      <PageHeader
        title="Calling Productivity"
        subtitle="Review call attempts and record post-call outcomes and follow-ups"
        actions={
          <Button size="sm" onClick={loadCalls} disabled={loading}>
            <RefreshCw size={13} /> Refresh
          </Button>
        }
      />

      <FilterBar>
        <SearchField value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search phone, lead, notes..." />
        <Select
          value={filter}
          onChange={(e) => { setFilter(e.target.value); setPage(1); }}
          options={[
            { value: "ALL", label: "All Calls" },
            { value: "ANSWERED_COMPLETED", label: "Answered / Completed" },
            { value: "MISSED_UNANSWERED", label: "Missed / Unanswered" },
            { value: "FOLLOW_UP_REQUIRED", label: "Follow-up Required" },
          ]}
        />
      </FilterBar>

      {error && <ErrorState message={error} onRetry={loadCalls} />}

      {loading ? (
        <LoadingSkeleton rows={6} height={24} />
      ) : calls.length === 0 ? (
        <EmptyState title="No calls recorded" description="Initiate calls from a lead profile or WhatsApp conversation." />
      ) : (
        <div style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 12, padding: 12, display: "grid", gap: 8 }}>
          {calls.map((c) => (
            <div key={c.id} style={{ padding: 10, border: "1px solid var(--ds-border)", borderRadius: 8, fontSize: 13, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Phone size={14} color="var(--ds-primary)" />
                  <strong>{c.lead?.fullName || c.toNumber}</strong>
                  <StatusBadge label={c.status} tone="info" />
                  {c.outcome && <StatusBadge label={c.outcome} tone="success" />}
                </div>
                <div style={{ fontSize: 12, color: "var(--ds-muted)", marginTop: 2 }}>
                  {c.direction} · {c.toNumber} · {new Date(c.startedAt || c.createdAt).toLocaleString()}
                  {c.notes ? ` · ${c.notes}` : ""}
                </div>
              </div>
              <Button size="sm" onClick={() => setActiveCall(c)}>
                {c.outcome ? "Edit Outcome" : "Record Outcome"}
              </Button>
            </div>
          ))}
          <Pagination page={pagination.page} totalPages={pagination.totalPages} totalRecords={pagination.totalRecords} onPageChange={setPage} />
        </div>
      )}

      {activeCall && (
        <PostCallOutcomeModal
          call={activeCall}
          leadName={activeCall.lead?.fullName || activeCall.toNumber}
          phoneNumber={activeCall.toNumber}
          onClose={() => setActiveCall(null)}
          onSaved={loadCalls}
        />
      )}
    </div>
  );
}
