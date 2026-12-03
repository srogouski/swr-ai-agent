"use client";

import type { NamedSessionSummary } from "./types";

type SavedSessionsSidebarProps = {
  sessions: NamedSessionSummary[];
  currentSessionId: string | null;
  onLoad: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
};

export default function SavedSessionsSidebar({
  sessions,
  currentSessionId,
  onLoad,
  onDelete,
  onClose,
}: SavedSessionsSidebarProps) {
  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 900,
      display: "flex"
    }}>
      <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.3)" }}
        onClick={onClose} />
      <div style={{
        position: "relative", width: 360, background: "#fff",
        boxShadow: "4px 0 24px rgba(0,0,0,0.15)",
        display: "flex", flexDirection: "column", zIndex: 1,
        height: "100%"
      }}>
        <div style={{ padding: "20px 20px 12px", borderBottom: "1px solid #e5e7eb", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Saved Sessions</h2>
          <button type="button" onClick={onClose}
            style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#6b7280", lineHeight: 1 }}>
            ×
          </button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
          {sessions.length === 0 ? (
            <div style={{ color: "#9ca3af", fontSize: 13, textAlign: "center", marginTop: 40 }}>
              No saved sessions yet.<br />Use &quot;Save Session&quot; to save your current conversation.
            </div>
          ) : (
            sessions.map(session => (
              <div key={session.id} style={{
                border: "1px solid #e5e7eb", borderRadius: 8, padding: 14,
                marginBottom: 10, background: "#f9fafb"
              }}>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, color: "#111" }}>
                  {session.name}
                </div>
                <div style={{ fontSize: 11, color: "#6b7280", marginBottom: 10 }}>
                  {new Date(session.savedAt).toLocaleString()} &nbsp;·&nbsp;
                  {session.serverName} &nbsp;·&nbsp;
                  {session.messageCount} messages
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  {session.id === currentSessionId ? (
                    <span style={{ flex: 1, padding: "6px 12px", borderRadius: 5, background: "#dcfce7", color: "#16a34a", fontSize: 12, textAlign: "center", fontWeight: 600 }}>
                      ✓ Active
                    </span>
                  ) : (
                    <button type="button"
                      onClick={() => onLoad(session.id)}
                      style={{ flex: 1, padding: "6px 12px", borderRadius: 5, border: "none", background: "#2563eb", color: "#fff", cursor: "pointer", fontSize: 12 }}>
                      Load
                    </button>
                  )}
                  <button type="button"
                    onClick={() => { if (confirm(`Delete "${session.name}"?`)) onDelete(session.id); }}
                    style={{ padding: "6px 12px", borderRadius: 5, border: "1px solid #fca5a5", background: "#fff", color: "#dc2626", cursor: "pointer", fontSize: 12 }}>
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
