"use client";

import { useState } from "react";
import { TOOL_COLORS, type McpResult } from "./types";
import { formatMcpOutput } from "../lib/chat-utils";

export default function ToolCallTimeline({ mcpResults }: { mcpResults: McpResult[] }) {
  const [expandedTool, setExpandedTool] = useState<number | null>(null);
  const [expandedRequest, setExpandedRequest] = useState<number | null>(null);

  if (mcpResults.length === 0) {
    return <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>No tools used</div>;
  }

  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        {mcpResults.map((r, i) => {
          const color = TOOL_COLORS[i % TOOL_COLORS.length];
          const isExpanded = expandedTool === i;
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              {i > 0 && <span style={{ color: "#d1d5db", fontSize: 14, userSelect: "none" }}>→</span>}
              <button
                type="button"
                onClick={() => { setExpandedTool(isExpanded ? null : i); if (isExpanded) setExpandedRequest(null); }}
                style={{
                  display: "inline-flex", alignItems: "center", gap: 5,
                  background: isExpanded ? color.border : color.bg,
                  border: `1px solid ${color.border}`, borderRadius: 20,
                  padding: "3px 10px", fontSize: 11, fontWeight: 600,
                  color: color.text, cursor: "pointer", transition: "background 0.15s",
                }}
              >
                <span style={{
                  width: 16, height: 16, borderRadius: "50%", background: color.dot,
                  color: "#fff", fontSize: 10, fontWeight: 700,
                  display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                }}>
                  {i + 1}
                </span>
                {r.toolName}
                <span style={{ fontSize: 10, opacity: 0.7 }}>{isExpanded ? "▲" : "▼"}</span>
              </button>
            </div>
          );
        })}
      </div>

      {expandedTool !== null && mcpResults[expandedTool] && (() => {
        const r = mcpResults[expandedTool];
        const color = TOOL_COLORS[expandedTool % TOOL_COLORS.length];
        const activeTab = expandedRequest === expandedTool ? "request" : "response";
        return (
          <div style={{ background: "#1e1e1e", borderRadius: 6, fontSize: 12, fontFamily: "monospace", overflowX: "auto", border: `1px solid ${color.border}` }}>
            <div style={{ display: "flex", alignItems: "center", borderBottom: "1px solid #374151", padding: "8px 12px 0" }}>
              <span style={{ color: color.dot, fontSize: 11, fontWeight: 700, marginRight: 12 }}>⬡ {r.toolName}</span>
              <button type="button" onClick={() => setExpandedRequest(null)}
                style={{ padding: "4px 12px", fontSize: 11, fontWeight: 600, cursor: "pointer", border: "none", borderBottom: activeTab === "response" ? `2px solid ${color.dot}` : "2px solid transparent", background: "transparent", color: activeTab === "response" ? "#fff" : "#6b7280", marginBottom: -1 }}>
                Response
              </button>
              <button type="button" onClick={() => setExpandedRequest(expandedTool)}
                style={{ padding: "4px 12px", fontSize: 11, fontWeight: 600, cursor: "pointer", border: "none", borderBottom: activeTab === "request" ? `2px solid ${color.dot}` : "2px solid transparent", background: "transparent", color: activeTab === "request" ? "#fff" : "#6b7280", marginBottom: -1 }}>
                Request
              </button>
            </div>
            <div style={{ padding: "10px 12px" }}>
              {activeTab === "request" ? (
                <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all", lineHeight: 1.6, color: "#d1d5db" }}>
                  {r.input !== null ? JSON.stringify(r.input, null, 2) : "(no input parameters)"}
                </pre>
              ) : (
                <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all", lineHeight: 1.6, color: "#d1d5db" }}>
                  {JSON.stringify(formatMcpOutput(r.output), null, 2)}
                </pre>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
