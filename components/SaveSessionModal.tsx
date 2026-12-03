"use client";

type SaveSessionModalProps = {
  name: string;
  onNameChange: (name: string) => void;
  onSave: (name: string) => void;
  onDiscard: () => void;
  onCancel: () => void;
  /** Whether there is a pending action that requires save-or-discard */
  hasPendingAction: boolean;
};

export default function SaveSessionModal({
  name,
  onNameChange,
  onSave,
  onDiscard,
  onCancel,
  hasPendingAction,
}: SaveSessionModalProps) {
  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)",
      display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000
    }}>
      <div style={{
        background: "#fff", borderRadius: 10, padding: 28, width: 380,
        boxShadow: "0 8px 32px rgba(0,0,0,0.18)"
      }}>
        <h3 style={{ margin: "0 0 8px", fontSize: 16 }}>Save Session</h3>
        {hasPendingAction && (
          <p style={{ margin: "0 0 14px", fontSize: 13, color: "#6b7280" }}>
            You have unsaved changes. Do you want to save before continuing?
          </p>
        )}
        <input
          autoFocus
          type="text"
          placeholder="Enter a name for this session..."
          value={name}
          onChange={e => onNameChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && name.trim()) {
              onSave(name.trim());
            }
            if (e.key === "Escape") {
              onCancel();
            }
          }}
          style={{
            width: "100%", boxSizing: "border-box", padding: "8px 12px",
            border: "1px solid #d1d5db", borderRadius: 6, fontSize: 14, marginBottom: 16
          }}
        />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "nowrap" }}>
          <button type="button" onClick={onCancel}
            style={{ padding: "7px 14px", borderRadius: 6, border: "1px solid #6b7280", background: "#f9fafb", cursor: "pointer", fontSize: 13, whiteSpace: "nowrap", color: "#374151" }}>
            Cancel
          </button>
          {hasPendingAction && (
            <button type="button" onClick={onDiscard}
              style={{ padding: "7px 14px", borderRadius: 6, border: "1px solid #6b7280", background: "#fff", cursor: "pointer", fontSize: 13, color: "#dc2626", whiteSpace: "nowrap" }}>
              Don&apos;t Save
            </button>
          )}
          <button type="button"
            disabled={!name.trim()}
            onClick={() => onSave(name.trim())}
            style={{ padding: "7px 14px", borderRadius: 6, border: "1px solid #6b7280", background: name.trim() ? "#2563eb" : "#f1f5f9", color: name.trim() ? "#fff" : "#6b7280", cursor: name.trim() ? "pointer" : "default", fontSize: 13, whiteSpace: "nowrap" }}>
            {hasPendingAction ? "Save & Continue" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
