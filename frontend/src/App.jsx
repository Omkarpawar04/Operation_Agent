import React, { Suspense, lazy, useEffect, useState } from "react";
import {
  authApi,
  clearStoredAuth,
  dashboardApi,
  getStoredAuth,
  notificationsApi,
  setStoredAuth,
  setUnauthorizedListener,
} from "./api/index.js";
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatCard,
  ToastProvider,
} from "./design-system/index.js";
import AppShell from "./layout/AppShell.jsx";
import LoginView from "./components/LoginView.jsx";
import WhatsAppInbox from "./components/WhatsAppInbox.jsx";
import GlobalSearchModal from "./components/GlobalSearchModal.jsx";
import LeadQuickViewDrawer from "./components/LeadQuickViewDrawer.jsx";

const DashboardWorkspace = lazy(() => import("./components/DashboardWorkspace.jsx"));
const LeadsWorkspace = lazy(() => import("./components/LeadsWorkspace.jsx"));
const FollowUpsWorkspace = lazy(() => import("./components/FollowUpsWorkspace.jsx"));
const CallingWorkspace = lazy(() => import("./components/CallingWorkspace.jsx"));
const ReportsPage = lazy(() => import("./components/ReportsPage.jsx"));
const AutomationPage = lazy(() => import("./components/AutomationPage.jsx"));
const NotificationsPage = lazy(() => import("./components/NotificationsPage.jsx"));
const SettingsPage = lazy(() => import("./components/SettingsPage.jsx"));

function ModuleSummaryView({ title, subtitle }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    dashboardApi
      .getStats()
      .then((res) => setStats(res.data))
      .catch((err) => setError(err.message || "Unable to load workspace summary."))
      .finally(() => setLoading(false));
  }, [title]);

  return (
    <div style={{ padding: 20, maxWidth: 1200, width: "100%", margin: "0 auto" }}>
      <PageHeader title={title} subtitle={subtitle} />
      {loading ? (
        <LoadingSkeleton rows={4} height={24} />
      ) : error ? (
        <ErrorState message={error} />
      ) : stats ? (
        <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
          <StatCard label="Total Leads" value={stats.overview?.totalLeads ?? 0} />
          <StatCard label="Calls Initiated" value={stats.calling?.callsInitiated ?? 0} />
          <StatCard label="Pending Follow-ups" value={stats.followUps?.pending ?? 0} />
          <StatCard label="Completed Follow-ups" value={stats.followUps?.completed ?? 0} />
        </div>
      ) : (
        <EmptyState title="No summary data" />
      )}
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState(() => getStoredAuth());
  const [activeNav, setActiveNav] = useState("dashboard");
  const [unreadCount, setUnreadCount] = useState(0);
  const [recentUnread, setRecentUnread] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickViewLeadId, setQuickViewLeadId] = useState(null);

  useEffect(() => {
    setUnauthorizedListener(() => {
      setAuth(null);
    });
    return () => setUnauthorizedListener(null);
  }, []);

  useEffect(() => {
    if (!auth?.token) return;
    authApi
      .me()
      .then((res) => {
        if (res.data?.user) {
          setStoredAuth(auth.token, res.data.user);
          setAuth({ token: auth.token, user: res.data.user });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!auth?.user) return;
    const loadBell = () => {
      notificationsApi
        .list({ unreadOnly: "true", limit: 5 })
        .then((res) => {
          setUnreadCount(res.data?.unreadCount ?? 0);
          setRecentUnread(res.data?.notifications || []);
        })
        .catch(() => {});
    };
    loadBell();
    const timer = setInterval(loadBell, 60000);
    return () => clearInterval(timer);
  }, [auth?.user]);

  if (!auth?.user) {
    return (
      <ToastProvider>
        <LoginView onSuccess={() => setAuth(getStoredAuth())} />
      </ToastProvider>
    );
  }

  const renderWorkspace = () => {
    switch (activeNav) {
      case "dashboard":
        return <DashboardWorkspace user={auth.user} />;
      case "leads":
        return (
          <LeadsWorkspace
            onOpenWhatsApp={() => setActiveNav("whatsapp")}
          />
        );
      case "followups":
        return <FollowUpsWorkspace />;
      case "calling":
        return <CallingWorkspace />;
      case "whatsapp":
        return <WhatsAppInbox user={auth.user} />;
      case "reports":
        return <ReportsPage user={auth.user} />;
      case "automation":
        return <AutomationPage user={auth.user} />;
      case "notifications":
        return (
          <NotificationsPage
            onUnreadChange={setUnreadCount}
            onNavigateToLead={(lead) => {
              if (lead?.id) setQuickViewLeadId(lead.id);
              else setActiveNav("leads");
            }}
          />
        );
      case "settings":
      case "employees":
      case "audit-logs":
        return <SettingsPage user={auth.user} />;
      case "teams":
        return <ModuleSummaryView title="Teams" subtitle="Team overview from /api/v1/dashboard" />;
      case "lead-import":
        return <ModuleSummaryView title="Lead Import" subtitle="Import overview from /api/v1/dashboard" />;
      default:
        return <DashboardWorkspace user={auth.user} />;
    }
  };

  return (
    <ToastProvider>
      <AppShell
        user={auth.user}
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        onOpenSearch={() => setSearchOpen(true)}
        unreadCount={unreadCount}
        recentUnread={recentUnread}
        onLogout={() => {
          clearStoredAuth();
          setAuth(null);
        }}
      >
        <Suspense
          fallback={
            <div style={{ padding: 24 }}>
              <LoadingSkeleton rows={6} height={22} />
            </div>
          }
        >
          {renderWorkspace()}
        </Suspense>
      </AppShell>

      <GlobalSearchModal
        open={searchOpen}
        user={auth.user}
        onClose={() => setSearchOpen(false)}
        onNavigate={(navKey) => setActiveNav(navKey)}
        onSelectResult={({ category, item }) => {
          if (category === "leads") {
            setQuickViewLeadId(item.id);
          } else if (item?.lead?.id) {
            setQuickViewLeadId(item.lead.id);
          } else if (category === "employees" || category === "teams") {
            setActiveNav("settings");
          } else if (category === "followups") {
            setActiveNav("followups");
          } else if (category === "calls") {
            setActiveNav("calling");
          } else {
            setActiveNav("leads");
          }
        }}
      />

      <LeadQuickViewDrawer
        leadId={quickViewLeadId}
        open={Boolean(quickViewLeadId)}
        onClose={() => setQuickViewLeadId(null)}
        onOpenWhatsApp={() => {
          setQuickViewLeadId(null);
          setActiveNav("whatsapp");
        }}
      />
    </ToastProvider>
  );
}
