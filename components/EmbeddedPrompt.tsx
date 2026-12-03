"use client";

/**
 * components/EmbeddedPrompt.tsx
 *
 * Minimal AI prompt input for embedding in external apps (e.g. Angular admin portal).
 * No auth UI, no message thread, no header — just a text box and submit button.
 *
 * Auth: the host app is responsible for setting the eap_session cookie via
 *   POST /api/auth/login before mounting this component.
 *
 * Events dispatched on the container div (bubbles + composed for shadow DOM):
 *   apc-result        { text, toolsUsed, mcpResults }   — successful response
 *   apc-auth-required { retryPrompt, reason }            — 401; host must re-auth
 *   apc-error         { message }                        — server / network error
 *   apc-status        { message }                        — tool call status updates
 *
 * Props:
 *   apiBase     Base URL of the Next.js MCP server. Default "" (same origin).
 *   serverName  Target a specific MCP server. Default: server-side default.
 *   model       Override the AI model. Default: server-side default.
 *   placeholder Input placeholder text.
 */

import { FormEvent, useRef, useState } from "react";

type McpResult = {
  toolName: string;
  input: unknown;
  output: unknown;
};

type SseEvent = {
  type: string;
  message?: string;
  error?: string;
  text?: string;
  toolsUsed?: string[];
  mcpResults?: McpResult[];
};

export type EmbeddedPromptProps = {
  apiBase?: string;
  serverName?: string;
  model?: string;
  placeholder?: string;
  /** When true, silently calls /api/auth/auto-login on 401 and retries once. */
  autoLogin?: boolean;
};

export default function EmbeddedPrompt({
  apiBase = "",
  serverName,
  model,
  placeholder = "Ask AI...",
  autoLogin = false,
}: EmbeddedPromptProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Dispatch a CustomEvent on the container div.
  // composed:true allows it to cross shadow DOM boundaries when packaged as a web component.
  function dispatch(name: string, detail: unknown) {
    containerRef.current?.dispatchEvent(
      new CustomEvent(name, { bubbles: true, composed: true, detail }),
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || loading) return;

    setLoading(true);
    setStatusMessage("");
    setInput("");

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      const chatPayload = {
        message: prompt,
        serverName: serverName || undefined,
        model: model || undefined,
      };

      let res = await fetch(`${apiBase}/api/chat`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(chatPayload),
        signal: abortController.signal,
      });

      // Session missing or expired
      if (res.status === 401) {
        if (autoLogin) {
          // Silently authenticate with the server-side demo credentials and retry once
          const autoRes = await fetch(`${apiBase}/api/auth/auto-login`, {
            method: "POST",
            credentials: "include",
          });
          if (!autoRes.ok) {
            setInput(prompt);
            dispatch("apc-error", { message: "Auto-login failed. Check server configuration." });
            return;
          }
          // Retry the original chat request now that a session cookie is set
          res = await fetch(`${apiBase}/api/chat`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(chatPayload),
            signal: abortController.signal,
          });
        } else {
          setInput(prompt);
          dispatch("apc-auth-required", { retryPrompt: prompt, reason: "session_expired" });
          return;
        }
      }

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({})) as { error?: string };
        setInput(prompt);
        dispatch("apc-error", { message: errData.error ?? "Request failed. Please try again." });
        return;
      }

      // Read SSE stream — same event protocol as the standalone client
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const line = part.startsWith("data: ") ? part.slice(6) : part;
          if (!line.trim()) continue;

          try {
            const event = JSON.parse(line) as SseEvent;

            if (event.type === "status") {
              setStatusMessage(event.message ?? "");
              dispatch("apc-status", { message: event.message ?? "" });
            } else if (event.type === "error") {
              setInput(prompt);
              dispatch("apc-error", { message: event.error ?? "Unknown error." });
              return;
            } else if (event.type === "result") {
              dispatch("apc-result", {
                text:       event.text ?? "",
                toolsUsed:  event.toolsUsed ?? [],
                mcpResults: event.mcpResults ?? [],
              });
            }
          } catch {
            // skip malformed SSE frames
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setInput(prompt);
      dispatch("apc-error", {
        message: err instanceof Error ? err.message : "Network error. Please try again.",
      });
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
      setStatusMessage("");
    }
  }

  function stop() {
    abortControllerRef.current?.abort();
  }

  // While loading, show the current tool-call status in the placeholder
  // so the user can see progress without needing a separate status area.
  const activePlaceholder = loading
    ? (statusMessage || "Working…")
    : placeholder;

  return (
    <div ref={containerRef} className="apc-embedded">
      <form onSubmit={onSubmit} style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          className="apc-embedded-input"
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={activePlaceholder}
          disabled={loading}
          autoComplete="off"
          style={{ flex: 1, minWidth: 0 }}
        />
        {loading ? (
          <button
            type="button"
            onClick={stop}
            className="apc-embedded-btn apc-embedded-stop"
            aria-label="Stop"
          >
            ■
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="apc-embedded-btn apc-embedded-send"
          >
            Ask
          </button>
        )}
      </form>
    </div>
  );
}
