import React, { useState } from "react";
import { Phone, X } from "lucide-react";
import { crmApi } from "../services/api.js";

const CALL_OUTCOMES = [
  { value: "INTERESTED", label: "Interested" },
  { value: "NOT_INTERESTED", label: "Not Interested" },
  { value: "FOLLOW_UP_REQUIRED", label: "Follow-up Required" },
  { value: "NO_ANSWER", label: "No Answer" },
  { value: "BUSY", label: "Busy" },
  { value: "WRONG_NUMBER", label: "Wrong Number" },
  { value: "CONVERTED", label: "Converted" },
  { value: "OTHER", label: "Other" },
];

export default function PostCallOutcomeModal({
  call,
  leadName,
  phoneNumber,
  onClose,
  onSaved,
}) {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const defaultDate = tomorrow.toISOString().slice(0, 10);

  const [outcome, setOutcome] = useState(call?.outcome || "INTERESTED");
  const [notes, setNotes] = useState(call?.notes || "");
  const [confirmLost, setConfirmLost] = useState(false);
  const [scheduleFollowUp, setScheduleFollowUp] = useState(
    call?.outcome === "FOLLOW_UP_REQUIRED"
  );
  const [followUpDate, setFollowUpDate] = useState(defaultDate);
  const [followUpTime, setFollowUpTime] = useState("10:00");
  const [followUpTitle, setFollowUpTitle] = useState(
    `Follow up with ${leadName || "lead"}`
  );
  const [followUpRemarks, setFollowUpRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!call) return null;

  const handleOutcomeChange = (nextOutcome) => {
    setOutcome(nextOutcome);
    if (nextOutcome === "FOLLOW_UP_REQUIRED") {
      setScheduleFollowUp(true);
    }
    if (nextOutcome !== "NOT_INTERESTED") {
      setConfirmLost(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const payload = {
      outcome,
      notes: notes.trim() || undefined,
      confirmLost: outcome === "NOT_INTERESTED" ? confirmLost : undefined,
    };

    if (scheduleFollowUp) {
      if (!followUpDate || !followUpTime || !followUpTitle.trim()) {
        setError("Follow-up title, date, and time are required.");
        return;
      }
      const dueAt = new Date(`${followUpDate}T${followUpTime}:00`);
      if (Number.isNaN(dueAt.getTime())) {
        setError("Invalid follow-up date or time.");
        return;
      }
      payload.followUp = {
        type: "CALL",
        title: followUpTitle.trim(),
        description: followUpRemarks.trim() || undefined,
        dueAt: dueAt.toISOString(),
      };
    }

    setSubmitting(true);
    try {
      const res = await crmApi.updateCallOutcome(call.id, payload);
      onSaved?.(res.data);
      onClose?.();
    } catch (err) {
      setError(err.message || "Unable to save call outcome.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 50,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 460,
          background: "var(--surface)",
          borderRadius: 12,
          border: "1px solid var(--border)",
          padding: 18,
          boxShadow: "0 18px 40px rgba(15, 23, 42, 0.18)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Phone size={16} color="var(--primary)" />
            <strong style={{ fontSize: 15 }}>Record Call Outcome</strong>
          </div>
          <button
            type="button"
            className="btn"
            onClick={onClose}
            style={{ padding: "4px 8px" }}
          >
            <X size={14} />
          </button>
        </div>

        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>
          {leadName} ({phoneNumber}) · Call attempt logged as{" "}
          <strong>{call.status}</strong>. Opening the dialer does not mark a
          call completed; record the actual outcome below.
        </div>

        {error && (
          <div
            style={{
              fontSize: 12,
              color: "var(--danger)",
              background: "#fef2f2",
              border: "1px solid #fecaca",
              borderRadius: 6,
              padding: "6px 10px",
              marginBottom: 10,
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            <span>Call Outcome</span>
            <select
              className="input"
              value={outcome}
              onChange={(e) => handleOutcomeChange(e.target.value)}
            >
              {CALL_OUTCOMES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {outcome === "NOT_INTERESTED" && (
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                color: "var(--text)",
              }}
            >
              <input
                type="checkbox"
                checked={confirmLost}
                onChange={(e) => setConfirmLost(e.target.checked)}
              />
              <span>Confirm marking lead status as LOST</span>
            </label>
          )}

          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            <span>Call Notes</span>
            <textarea
              className="input"
              rows={2}
              placeholder="Summarize what was discussed..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
            }}
          >
            <input
              type="checkbox"
              checked={scheduleFollowUp}
              onChange={(e) => setScheduleFollowUp(e.target.checked)}
            />
            <span>Schedule follow-up</span>
          </label>

          {scheduleFollowUp && (
            <div
              style={{
                display: "grid",
                gap: 8,
                padding: 10,
                borderRadius: 8,
                background: "var(--primary-soft)",
                border: "1px solid var(--border)",
              }}
            >
              <input
                className="input"
                placeholder="Follow-up title"
                value={followUpTitle}
                onChange={(e) => setFollowUpTitle(e.target.value)}
                required
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input
                  className="input"
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  required
                />
                <input
                  className="input"
                  type="time"
                  value={followUpTime}
                  onChange={(e) => setFollowUpTime(e.target.value)}
                  required
                />
              </div>
              <input
                className="input"
                placeholder="Follow-up remarks (optional)"
                value={followUpRemarks}
                onChange={(e) => setFollowUpRemarks(e.target.value)}
              />
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 8,
              marginTop: 4,
            }}
          >
            <button type="button" className="btn" onClick={onClose}>
              Dismiss
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? "Saving..." : "Save Outcome"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
