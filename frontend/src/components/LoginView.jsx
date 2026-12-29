import React, { useState } from "react";
import { MessageSquare } from "lucide-react";
import { crmApi } from "../services/api.js";

export default function LoginView({ onSuccess }) {
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await crmApi.login({ organizationSlug, email, password });
      onSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          width: "100%",
          maxWidth: 400,
          background: "#fff",
          padding: 28,
          borderRadius: 12,
          border: "1px solid var(--border)",
        }}
      >
        <div className="crm-brand" style={{ marginBottom: 8 }}>
          <MessageSquare size={22} />
          <span>Lead Management CRM</span>
        </div>
        <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 0 }}>
          Sign in to open your organization&apos;s WhatsApp Shared Inbox.
        </p>
        <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
          <input
            className="input"
            placeholder="Organization Slug"
            value={organizationSlug}
            onChange={(e) => setOrganizationSlug(e.target.value)}
            required
          />
          <input
            className="input"
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            className="input"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && (
            <div style={{ color: "var(--danger)", fontSize: 13 }}>{error}</div>
          )}
          <button className="btn btn-primary" disabled={loading} type="submit">
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </div>
      </form>
    </div>
  );
}
