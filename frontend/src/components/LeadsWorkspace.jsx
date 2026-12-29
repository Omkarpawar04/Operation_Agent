import React, { useCallback, useEffect, useState } from "react";
import { Columns, LayoutGrid, List, Plus, RefreshCw, Table as TableIcon } from "lucide-react";
import { leadsApi, usersApi } from "../api/index.js";
import {
  Button,
  EmptyState,
  ErrorState,
  FilterBar,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  SearchField,
  Select,
  StatusBadge,
  Table,
  useToast,
} from "../design-system/index.js";
import LeadQuickViewDrawer from "./LeadQuickViewDrawer.jsx";

const STATUSES = ["NEW", "CONTACTED", "INTERESTED", "QUALIFIED", "CONVERTED", "LOST"];
const SOURCES = ["WEBSITE", "FACEBOOK", "INSTAGRAM", "GOOGLE", "WHATSAPP", "PHONE_CALL", "REFERRAL", "WALK_IN", "OTHER"];
const SAVED_FILTERS_KEY = "crm_saved_lead_filters";
const COLUMNS_KEY = "crm_lead_columns";

export default function LeadsWorkspace({ onOpenWhatsApp }) {
  const { addToast } = useToast();
  const [viewMode, setViewMode] = useState("table"); // table | kanban | list
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filters, setFilters] = useState({
    status: "",
    source: "",
    assignedToId: "",
    sort: "newest",
  });
  const [page, setPage] = useState(1);
  const [leads, setLeads] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedLeadId, setSelectedLeadId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ fullName: "", phone: "", email: "", company: "", source: "OTHER" });

  const [savedFilters, setSavedFilters] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(SAVED_FILTERS_KEY) || "[]");
    } catch {
      return [];
    }
  });
  const [visibleCols, setVisibleCols] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(COLUMNS_KEY) || '{"company":true,"source":true,"assigned":true,"updated":true}');
    } catch {
      return { company: true, source: true, assigned: true, updated: true };
    }
  });
  const [showColsMenu, setShowColsMenu] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    usersApi.list({ limit: 100 }).then((r) => setEmployees(r.data?.employees || [])).catch(() => {});
  }, []);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await leadsApi.list({
        page,
        limit: viewMode === "kanban" ? 50 : 15,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.source ? { source: filters.source } : {}),
        ...(filters.assignedToId ? { assignedToId: filters.assignedToId } : {}),
        sort: filters.sort,
      });
      setLeads(res.data?.leads || []);
      setPagination(res.data?.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || "Unable to load leads.");
    } finally {
      setLoading(false);
    }
  }, [page, viewMode, debouncedSearch, filters]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const handleSaveFilterPreset = () => {
    const name = window.prompt("Name this filter preset:");
    if (!name || !name.trim()) return;
    const next = [...savedFilters, { id: Date.now(), name: name.trim(), filters, search: searchInput }];
    setSavedFilters(next);
    localStorage.setItem(SAVED_FILTERS_KEY, JSON.stringify(next));
    addToast("Filter preset saved.");
  };

  const toggleCol = (key) => {
    const next = { ...visibleCols, [key]: !visibleCols[key] };
    setVisibleCols(next);
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
  };

  const handleOptimisticStatusMove = async (leadId, nextStatus) => {
    const prevLeads = leads;
    setLeads((curr) => curr.map((l) => (l.id === leadId ? { ...l, status: nextStatus } : l)));
    try {
      await leadsApi.update(leadId, { status: nextStatus });
      addToast(`Moved lead to ${nextStatus}`);
    } catch (err) {
      setLeads(prevLeads); // rollback
      addToast(err.message || "Status update failed.", "error");
    }
  };

  const handleCreateLead = async (e) => {
    e.preventDefault();
    try {
      await leadsApi.create(createForm);
      setShowCreate(false);
      setCreateForm({ fullName: "", phone: "", email: "", company: "", source: "OTHER" });
      addToast("Lead created.");
      loadLeads();
    } catch (err) {
      addToast(err.message || "Unable to create lead.", "error");
    }
  };

  const tableColumns = [
    { key: "fullName", label: "Name", render: (r) => <strong>{r.fullName}</strong> },
    { key: "phone", label: "Phone" },
    ...(visibleCols.company ? [{ key: "company", label: "Company" }] : []),
    { key: "status", label: "Status", render: (r) => <StatusBadge label={r.status} tone={r.status === "CONVERTED" ? "success" : r.status === "LOST" ? "danger" : "info"} /> },
    ...(visibleCols.source ? [{ key: "source", label: "Source" }] : []),
    ...(visibleCols.assigned ? [{ key: "assigned", label: "Assigned To", render: (r) => r.assignedTo?.fullName || "Unassigned" }] : []),
    ...(visibleCols.updated ? [{ key: "updatedAt", label: "Updated", render: (r) => new Date(r.updatedAt).toLocaleDateString() }] : []),
  ];

  return (
    <div style={{ padding: 20, maxWidth: 1280, width: "100%", margin: "0 auto" }}>
      <PageHeader
        title="Leads"
        subtitle={`${pagination.total} lead(s) matching current filters`}
        actions={
          <>
            <Button size="sm" variant={viewMode === "table" ? "primary" : "secondary"} onClick={() => setViewMode("table")}>
              <TableIcon size={13} /> Table
            </Button>
            <Button size="sm" variant={viewMode === "kanban" ? "primary" : "secondary"} onClick={() => setViewMode("kanban")}>
              <LayoutGrid size={13} /> Kanban
            </Button>
            <Button size="sm" variant={viewMode === "list" ? "primary" : "secondary"} onClick={() => setViewMode("list")}>
              <List size={13} /> Compact
            </Button>
            <Button size="sm" onClick={() => setShowColsMenu((v) => !v)}>
              <Columns size={13} /> Columns
            </Button>
            <Button size="sm" onClick={handleSaveFilterPreset}>Save Filter</Button>
            <Button size="sm" variant="primary" onClick={() => setShowCreate(true)}>
              <Plus size={13} /> New Lead
            </Button>
            <Button size="sm" onClick={loadLeads} disabled={loading}>
              <RefreshCw size={13} />
            </Button>
          </>
        }
      />

      {showColsMenu && (
        <div style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 8, padding: 10, marginBottom: 12, display: "flex", gap: 14, fontSize: 12, flexWrap: "wrap" }}>
          {[["company", "Company"], ["source", "Source"], ["assigned", "Assigned Employee"], ["updated", "Updated Date"]].map(([k, label]) => (
            <label key={k} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={Boolean(visibleCols[k])} onChange={() => toggleCol(k)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}

      {savedFilters.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
          {savedFilters.map((preset) => (
            <Button
              key={preset.id}
              size="sm"
              onClick={() => {
                setFilters(preset.filters);
                setSearchInput(preset.search || "");
                setPage(1);
              }}
            >
              {preset.name}
            </Button>
          ))}
        </div>
      )}

      <FilterBar>
        <SearchField
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search name, phone, email, company..."
        />
        <Select
          value={filters.status}
          onChange={(e) => { setFilters({ ...filters, status: e.target.value }); setPage(1); }}
          options={[{ value: "", label: "All Statuses" }, ...STATUSES.map((s) => ({ value: s, label: s }))]}
        />
        <Select
          value={filters.source}
          onChange={(e) => { setFilters({ ...filters, source: e.target.value }); setPage(1); }}
          options={[{ value: "", label: "All Sources" }, ...SOURCES.map((s) => ({ value: s, label: s }))]}
        />
        <Select
          value={filters.assignedToId}
          onChange={(e) => { setFilters({ ...filters, assignedToId: e.target.value }); setPage(1); }}
          options={[{ value: "", label: "All Employees" }, ...employees.map((e) => ({ value: e.id, label: e.fullName }))]}
        />
        <Select
          value={filters.sort}
          onChange={(e) => { setFilters({ ...filters, sort: e.target.value }); setPage(1); }}
          options={[
            { value: "newest", label: "Newest First" },
            { value: "oldest", label: "Oldest First" },
            { value: "recently_updated", label: "Recently Updated" },
            { value: "name_asc", label: "Name A-Z" },
            { value: "name_desc", label: "Name Z-A" },
          ]}
        />
      </FilterBar>

      {error && <ErrorState message={error} onRetry={loadLeads} />}

      {loading ? (
        <LoadingSkeleton rows={6} height={24} />
      ) : leads.length === 0 ? (
        <EmptyState title="No leads found" description="Try adjusting your filters or create a new lead." />
      ) : viewMode === "table" ? (
        <div style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 12, padding: 12 }}>
          <Table columns={tableColumns} data={leads} onRowClick={(row) => setSelectedLeadId(row.id)} />
          <Pagination page={pagination.page} totalPages={pagination.totalPages} totalRecords={pagination.total} onPageChange={setPage} />
        </div>
      ) : viewMode === "list" ? (
        <div style={{ display: "grid", gap: 6 }}>
          {leads.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setSelectedLeadId(l.id)}
              className="ds-focus-ring"
              style={{
                textAlign: "left",
                background: "var(--ds-surface)",
                border: "1px solid var(--ds-border)",
                borderRadius: 8,
                padding: "10px 14px",
                cursor: "pointer",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div>
                <strong style={{ fontSize: 13 }}>{l.fullName}</strong>
                <span style={{ fontSize: 12, color: "var(--ds-muted)", marginLeft: 8 }}>
                  {l.phone} {l.company ? `· ${l.company}` : ""}
                </span>
              </div>
              <StatusBadge label={l.status} tone="info" />
            </button>
          ))}
          <Pagination page={pagination.page} totalPages={pagination.totalPages} totalRecords={pagination.total} onPageChange={setPage} />
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, alignItems: "start" }}>
          {STATUSES.map((st) => {
            const colLeads = leads.filter((l) => l.status === st);
            return (
              <div key={st} style={{ background: "var(--ds-surface-muted)", borderRadius: 10, padding: 10, display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700 }}>
                  <span>{st}</span>
                  <span>{colLeads.length}</span>
                </div>
                {colLeads.map((l) => (
                  <div
                    key={l.id}
                    style={{ background: "var(--ds-surface)", border: "1px solid var(--ds-border)", borderRadius: 8, padding: 10, fontSize: 12, display: "grid", gap: 6 }}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedLeadId(l.id)}
                      style={{ background: "none", border: "none", padding: 0, textAlign: "left", fontWeight: 600, cursor: "pointer", color: "var(--ds-text)" }}
                    >
                      {l.fullName}
                    </button>
                    <div style={{ color: "var(--ds-muted)" }}>{l.phone}</div>
                    <select
                      className="input"
                      style={{ fontSize: 11, padding: "4px 6px" }}
                      value={l.status}
                      onChange={(e) => handleOptimisticStatusMove(l.id, e.target.value)}
                    >
                      {STATUSES.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      <LeadQuickViewDrawer
        leadId={selectedLeadId}
        open={Boolean(selectedLeadId)}
        onClose={() => setSelectedLeadId(null)}
        onLeadUpdated={loadLeads}
        onOpenWhatsApp={onOpenWhatsApp}
      />

      <Modal open={showCreate} title="Create New Lead" onClose={() => setShowCreate(false)}>
        <form onSubmit={handleCreateLead} style={{ display: "grid", gap: 10 }}>
          <Input label="Full Name" value={createForm.fullName} onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })} required />
          <Input label="Phone" value={createForm.phone} onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })} required />
          <Input label="Email" type="email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
          <Input label="Company" value={createForm.company} onChange={(e) => setCreateForm({ ...createForm, company: e.target.value })} />
          <Select label="Source" value={createForm.source} onChange={(e) => setCreateForm({ ...createForm, source: e.target.value })} options={SOURCES.map((s) => ({ value: s, label: s }))} />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button type="button" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Lead</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
