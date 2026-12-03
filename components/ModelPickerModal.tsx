"use client";

import type { ModelOption } from "./types";

type ModelPickerModalProps = {
  models: ModelOption[];
  selectedModel: string;
  onSelect: (modelId: string) => void;
  onClose: () => void;
};

export default function ModelPickerModal({ models, selectedModel, onSelect, onClose }: ModelPickerModalProps) {
  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)",
      display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100
    }} onClick={onClose}>
      <div style={{
        background: "#fff", borderRadius: 8, padding: 24, width: 420,
        boxShadow: "0 8px 32px rgba(0,0,0,0.18)",
        maxHeight: "80vh",
        display: "flex",
        flexDirection: "column"
      }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Select Model</h3>
          <button type="button" onClick={onClose}
            style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#6b7280", lineHeight: 1 }}>×</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", minHeight: 0, paddingRight: 4 }}>
          {models.length === 0 && (
            <div style={{ fontSize: 12, color: "#6b7280", padding: "8px 2px" }}>
              No models available. Configure OPENAI_MODELS or OPENAI_MODEL and refresh.
            </div>
          )}
          {models.map(model => {
            const isActive = model.id === selectedModel;
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => onSelect(model.id)}
                style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "12px 14px", borderRadius: 6, cursor: "pointer", textAlign: "left",
                  border: isActive ? "2px solid var(--ap-black)" : "1px solid #e5e7eb",
                  background: isActive ? "#f8f8f8" : "#fff",
                  transition: "border-color 0.15s, background 0.15s",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13, color: "var(--ap-black)" }}>{model.label}</div>
                  <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>{model.description}</div>
                </div>
                {isActive && (
                  <span style={{
                    width: 20, height: 20, borderRadius: "50%",
                    background: "var(--ap-black)", color: "#fff",
                    fontSize: 11, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
                  }}>✓</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
