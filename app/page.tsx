"use client";

import { UserBadge } from "../components/AuthGate";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import MessageChart from "../components/MessageChart";
import RenderedMessage from "../components/RenderedMessage";
import ToolCallTimeline from "../components/ToolCallTimeline";
import CatalogDrawer, { type CatalogDrawerState } from "../components/CatalogDrawer";
import ModelPickerModal from "../components/ModelPickerModal";
import SaveSessionModal from "../components/SaveSessionModal";
import SavedSessionsSidebar from "../components/SavedSessionsSidebar";
import { renderContentAsHtml, escapeHtml, formatMcpOutput, SHARED_PRINT_STYLES } from "../lib/chat-utils";
import type {
  ServerSummary,
  ApiServersResponse,
  ModelOption,
  ApiModelsResponse,
  McpResult,
  UIMessage,
  NamedSessionSummary,
} from "../components/types";
import { TOOL_COLORS } from "../components/types";

interface ISpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((event: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
}
interface ISpeechRecognitionConstructor {
  new(): ISpeechRecognition;
}

const sessionStorageKey = "mcp-web-session-id";

export default function Page() {
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [availableModels, setAvailableModels] = useState<ModelOption[]>([]);
  const [selectedServer, setSelectedServer] = useState<string>("");
  const [sessionId, setSessionId] = useState<string>("");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [savedSessions, setSavedSessions] = useState<NamedSessionSummary[]>([]);
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [saveSessionName, setSaveSessionName] = useState("");
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [currentSavedSessionId, setCurrentSavedSessionId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [currentSavedSessionName, setCurrentSavedSessionName] = useState<string>("");
  const [catalogDrawer, setCatalogDrawer] = useState<CatalogDrawerState | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(
    () => (typeof window === "undefined" ? "" : (window.localStorage.getItem("preferred-model") ?? ""))
  );
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [inputExpanded, setInputExpanded] = useState(false);
  const [streamingContent, setStreamingContent] = useState<string>("");
  const [toolbarOpen, setToolbarOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<ISpeechRecognition | null>(null);

  function toggleVoiceInput() {
    if (isListening) {
      recognitionRef.current?.stop();
      return;
    }

    if (!window.isSecureContext) {
      showToast("Microphone requires HTTPS. Use localhost or enable HTTPS to use voice input.");
      return;
    }

    const SpeechRecognitionAPI: ISpeechRecognitionConstructor | undefined =
      (window as unknown as { SpeechRecognition?: ISpeechRecognitionConstructor }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: ISpeechRecognitionConstructor }).webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      showToast("Voice input is not supported in this browser.");
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setInput(prev => prev ? `${prev} ${transcript}` : transcript);
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  }

  function showToast(message: string) {
    setToast(message);
    setTimeout(() => setToast(null), 2500);
  }

  async function openCatalogDrawer(id: string) {
    setCatalogDrawer({ id, loading: true, item: null, error: null });
    try {
      const res = await fetch(`/api/catalog/${encodeURIComponent(id)}`);
      const data = await res.json() as { item?: Record<string, unknown>; error?: string };
      if (!res.ok) {
        const msg = res.status === 404
          ? "This item could not be found in the catalog. It may have been removed or the ID is no longer available."
          : (data.error ?? "Something went wrong loading this item.");
        setCatalogDrawer({ id, loading: false, item: null, error: msg });
      } else {
        const item = data.item ?? null;
        if (item && item.status === "error") {
          const code = typeof item.message === "string" && item.message.includes("404") ? 404 : 0;
          const msg = code === 404
            ? "This item could not be found in the catalog. It may have been removed or the ID is no longer available."
            : (typeof item.message === "string" ? item.message : "Something went wrong loading this item.");
          setCatalogDrawer({ id, loading: false, item: null, error: msg });
        } else {
          setCatalogDrawer({ id, loading: false, item, error: null });
        }
      }
    } catch (err) {
      setCatalogDrawer({ id, loading: false, item: null, error: err instanceof Error ? err.message : "Failed to load item." });
    }
  }

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  function scrollToBottom() {
    const el = bodyRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }

  useEffect(() => {
    (window as unknown as { __sendPrompt?: (text: string) => void }).__sendPrompt = (text: string) => {
      setInput(text);
      setTimeout(() => {
        document.querySelector<HTMLFormElement>("form")?.requestSubmit();
      }, 50);
    };
    (window as unknown as { __openCatalogDrawer?: (id: string) => void }).__openCatalogDrawer = (id: string) => {
      void openCatalogDrawer(id);
    };
  }, []);

  useEffect(() => {
    const existingSessionId = window.localStorage.getItem(sessionStorageKey) ?? "";
    setSessionId(existingSessionId);
    void Promise.all([loadServers(), loadModels()]);
  }, []);

  const selectedServerInfo = useMemo(
    () => servers.find(server => server.name === selectedServer),
    [servers, selectedServer],
  );

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading, streamingContent]);

  async function loadServers() {
    try {
      const response = await fetch("/api/servers", { cache: "no-store" });
      const data = (await response.json()) as ApiServersResponse;
      if (!response.ok) throw new Error("Could not load server list.");
      setServers(data.servers ?? []);
      const defaultName = data.defaultServer ?? data.servers?.[0]?.name ?? "";
      setSelectedServer(defaultName);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load servers.");
    }
  }

  async function loadModels() {
    try {
      const response = await fetch("/api/models", { cache: "no-store" });
      const data = (await response.json()) as ApiModelsResponse;
      if (!response.ok) throw new Error("Could not load model list.");
      const models = data.models ?? [];
      setAvailableModels(models);
      const preferred = window.localStorage.getItem("preferred-model") ?? "";
      const modelIds = new Set(models.map(model => model.id));
      const fallback = data.defaultModel ?? models[0]?.id ?? "";
      const nextSelected = modelIds.has(preferred) ? preferred : fallback;
      if (nextSelected) {
        setSelectedModel(nextSelected);
        window.localStorage.setItem("preferred-model", nextSelected);
      }
    } catch (loadError) {
      console.warn("Failed to load models:", loadError);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const prompt = input.trim();
    if (!prompt || loading) return;

    setLoading(true);
    setError("");
    setInput("");
    setLiveTools([]);
    setStreamingContent("");
    setMessages(current => [...current, { role: "user", content: prompt }]);
    setStatusMessage("Connecting...");

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: prompt,
          sessionId: sessionId || undefined,
          serverName: selectedServer || undefined,
          model: selectedModel || undefined,
        }),
        signal: abortController.signal,
      });

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(errData.error ?? "Chat request failed.");
      }

      const reader = response.body.getReader();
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
            const event = JSON.parse(line) as {
              type: string;
              message?: string;
              error?: string;
              sessionId?: string;
              text?: string;
              toolsUsed?: string[];
              mcpResults?: McpResult[];
            };

            if (event.type === "token") {
              setStreamingContent(prev => prev + (event.text ?? ""));
            } else if (event.type === "status") {
              setStatusMessage(event.message ?? "");
              const toolMatch = (event.message ?? "").match(/^Calling (.+)\.\.\./);
              if (toolMatch) {
                setLiveTools(prev => [...prev, toolMatch[1]]);
              }
            } else if (event.type === "error") {
              throw new Error(event.error ?? "Unknown error");
            } else if (event.type === "result") {
              setStreamingContent("");
              if (event.sessionId) {
                setSessionId(event.sessionId);
                window.localStorage.setItem(sessionStorageKey, event.sessionId);
              }
              setMessages(current => [
                ...current,
                {
                  role: "assistant",
                  content: event.text ?? "",
                  toolsUsed: Array.isArray(event.toolsUsed) ? event.toolsUsed : [],
                  mcpResults: Array.isArray(event.mcpResults) ? event.mcpResults : [],
                },
              ]);
            }
          } catch {
            // skip malformed events
          }
        }
      }
    } catch (requestError) {
      if (requestError instanceof Error && requestError.name === "AbortError") {
        setMessages(current => {
          const last = current[current.length - 1];
          if (last?.role === "assistant") return current;
          const partial = streamingContent.trim();
          return partial
            ? [...current, { role: "assistant" as const, content: partial + "\n\n*(stopped)*", toolsUsed: [] }]
            : current;
        });
      } else {
        const message = requestError instanceof Error ? requestError.message : "Unknown chat error.";
        setError(message);
        setMessages(current => [
          ...current,
          { role: "assistant", content: `Error: ${message}`, toolsUsed: [] },
        ]);
      }
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
      setStatusMessage("");
      setLiveTools([]);
      setStreamingContent("");
    }
  }

  function stopStream() {
    abortControllerRef.current?.abort();
  }

  // ─── Print / Export helpers ──────────────────────────────────────────────────

  function openPrintWindow(html: string) {
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, "_blank");
    if (!win) {
      URL.revokeObjectURL(url);
      setError("Could not open print window. Please allow popups for this page.");
      return;
    }
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function getInlinedStyles(): Promise<string> {
    const origin = window.location.origin;
    function makeAbsolute(css: string): string {
      return css.replace(/url\(\s*(['"]?)(\/_next\/[^'")]+)\1\s*\)/g, `url($1${origin}$2$1)`);
    }
    const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
    const cssTexts = await Promise.all(links.map(async (link) => {
      try { const res = await fetch(link.href); return makeAbsolute(await res.text()); }
      catch { return ""; }
    }));
    const styleTags = Array.from(document.querySelectorAll("style")).map(s => makeAbsolute(s.textContent || "")).join("\n");
    return cssTexts.join("\n") + "\n" + styleTags;
  }

  async function openDomPrintWindow(title: string, metaLine: string, bodyHtml: string) {
    const inlinedCss = await getInlinedStyles();
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <style>${inlinedCss}</style>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Newsreader:ital,wght@0,400;0,600;0,700;1,400&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap');
    body { background: #f4f4f4; padding: 32px; font-family: 'IBM Plex Sans', system-ui, sans-serif; font-size: 14px; color: #111; }
    .export-print-header { background: #111; border-bottom: 3px solid #d0021b; padding: 14px 24px; margin: -32px -32px 24px; display: flex; align-items: center; gap: 12px; }
    .export-print-header h1 { font-family: 'Barlow Condensed', 'Arial Narrow', sans-serif; font-size: 20px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: #fff; margin: 0; }
    .export-print-meta { font-size: 11px; color: #767676; margin-bottom: 20px; letter-spacing: 0.02em; }
    .ap-message { margin-bottom: 16px; page-break-inside: avoid; }
    .ap-action-btn { display: none !important; }
    .ap-message-actions { display: none !important; }
    @media print { body { background: #fff; padding: 16px; } .export-print-header { margin: -16px -16px 16px; } }
  </style>
</head>
<body>
  <div class="export-print-header"><h1>Commerce AI Agent</h1></div>
  <div class="export-print-meta">${metaLine}</div>
  ${bodyHtml}
</body>
</html>`;
    openPrintWindow(html);
  }

  async function captureChartAsPng(messageIndex: number): Promise<string | null> {
    const container = document.querySelector(`[data-chart-index="${messageIndex}"]`);
    if (!container) return null;
    const svg = container.querySelector("svg");
    if (!svg) return null;
    try {
      const allSvgs = Array.from(container.querySelectorAll("svg"));
      const bestSvg = allSvgs.reduce((best, s) => {
        const r = s.getBoundingClientRect();
        const br = best.getBoundingClientRect();
        return (r.width * r.height) > (br.width * br.height) ? s : best;
      }, allSvgs[0]);
      const rect = bestSvg.getBoundingClientRect();
      const width = rect.width || bestSvg.clientWidth || 500;
      const height = rect.height || bestSvg.clientHeight || 320;

      const cloned = bestSvg.cloneNode(true) as SVGElement;
      cloned.setAttribute("width", String(width));
      cloned.setAttribute("height", String(height));
      cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");

      const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      bg.setAttribute("width", "100%");
      bg.setAttribute("height", "100%");
      bg.setAttribute("fill", "#ffffff");
      cloned.insertBefore(bg, cloned.firstChild);

      const originalTexts = bestSvg.querySelectorAll("text");
      const clonedTexts = cloned.querySelectorAll("text");
      originalTexts.forEach((orig, i) => {
        const computed = window.getComputedStyle(orig);
        const cl = clonedTexts[i];
        if (cl) {
          cl.setAttribute("font-size", computed.fontSize || "12px");
          cl.setAttribute("font-family", computed.fontFamily || "sans-serif");
          cl.setAttribute("fill", orig.getAttribute("fill") || computed.color || "#111");
        }
      });

      const svgData = new XMLSerializer().serializeToString(cloned);
      const svgBlob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);

      return await new Promise<string>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const scale = 2;
          const canvas = document.createElement("canvas");
          canvas.width = width * scale;
          canvas.height = height * scale;
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.scale(scale, scale);
          ctx.drawImage(img, 0, 0, width, height);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL("image/png"));
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("SVG load failed")); };
        img.src = url;
      });
    } catch {
      return null;
    }
  }

  function copyMessage(message: UIMessage, messageIndex: number, buttonEl: HTMLButtonElement) {
    const text = message.content;
    const contentHtml = renderContentAsHtml(message.content);

    const confirm = () => {
      const original = buttonEl.textContent;
      buttonEl.textContent = "Copied!";
      buttonEl.style.color = "#16a34a";
      setTimeout(() => { buttonEl.textContent = original; buttonEl.style.color = ""; }, 1500);
    };

    function doCopy(chartImgTag: string) {
      const fullHtml = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:13px;line-height:1.6;color:#111">
        <style>
          table{border-collapse:collapse;width:100%;font-size:12px;margin:8px 0}
          th{background:#111111;color:#fff;text-align:left;padding:7px 10px;border:1px solid #111;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em}
          td{padding:6px 10px;border:1px solid #e0e0e0;vertical-align:top}
          tr:nth-child(even) td{background:#f8f8f8}
        </style>
        <div style="white-space:pre-wrap">${contentHtml}</div>
        ${chartImgTag ? `<div style="margin-top:12px">${chartImgTag}</div>` : ""}
      </div>`;

      if (navigator?.clipboard?.write) {
        const htmlBlob = new Blob([fullHtml], { type: "text/html" });
        const textBlob = new Blob([text], { type: "text/plain" });
        navigator.clipboard.write([
          new ClipboardItem({ "text/html": htmlBlob, "text/plain": textBlob })
        ]).then(confirm).catch(() => fallbackCopy(fullHtml));
        return;
      }
      fallbackCopy(fullHtml);
    }

    function fallbackCopy(fullHtml: string) {
      try {
        const div = document.createElement("div");
        div.innerHTML = fullHtml;
        div.style.cssText = "position:fixed;top:0;left:-9999px;width:800px;height:auto;overflow:hidden;color:#111;background:#fff;font-size:13px";
        document.body.appendChild(div);
        const range = document.createRange();
        range.selectNodeContents(div);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        document.execCommand("copy");
        document.body.removeChild(div);
        confirm();
      } catch {
        try {
          const textarea = document.createElement("textarea");
          textarea.value = text;
          textarea.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0";
          document.body.appendChild(textarea);
          textarea.focus();
          textarea.select();
          document.execCommand("copy");
          document.body.removeChild(textarea);
          confirm();
        } catch {
          setError("Could not copy to clipboard.");
        }
      }
    }

    captureChartAsPng(messageIndex).then(png => {
      const chartImgTag = png ? `<img src="${png}" style="max-width:100%;height:auto" alt="Chart" />` : "";
      doCopy(chartImgTag);
    }).catch(() => doCopy(""));
  }

  function copyJson(message: UIMessage, buttonEl: HTMLButtonElement) {
    const stripped = message.mcpResults?.map(r => ({
      toolName: r.toolName,
      input: r.input,
      output: formatMcpOutput(r.output),
    }));
    const text = JSON.stringify(stripped, null, 2);

    const confirm = () => {
      const original = buttonEl.textContent;
      buttonEl.textContent = "Copied!";
      buttonEl.style.color = "#16a34a";
      setTimeout(() => { buttonEl.textContent = original; buttonEl.style.color = "#7c3aed"; }, 1500);
    };

    function fallbackCopy() {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
        confirm();
      } catch {
        setError("Could not copy JSON to clipboard.");
      }
    }

    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(confirm).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  // ─── Session management ────────────────────────────────────────────────────

  async function loadSavedSessions() {
    try {
      const res = await fetch("/api/sessions");
      const data = await res.json() as { sessions: NamedSessionSummary[] };
      setSavedSessions(data.sessions ?? []);
    } catch { /* silently fail */ }
  }

  function openSidebar() {
    void loadSavedSessions();
    setSidebarOpen(true);
  }

  async function saveNamedSession(name: string) {
    if (!messages.length) return;
    try {
      const payload = {
        name,
        serverName: selectedServer,
        messages: messages.map(m => ({
          role: m.role,
          content: m.content,
          toolsUsed: m.toolsUsed,
          mcpResults: m.mcpResults,
        })),
      };

      if (currentSavedSessionId) {
        const putRes = await fetch(`/api/sessions?id=${encodeURIComponent(currentSavedSessionId)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!putRes.ok) {
          const putData = await putRes.json() as { error?: string };
          setError(`Failed to update session: ${putData.error ?? putRes.statusText}`);
          return;
        }
        showToast(`Session "${name || currentSavedSessionName}" updated`);
      } else {
        const res = await fetch("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json() as { session?: { id: string }; error?: string };
        if (!res.ok) {
          setError(`Failed to save session: ${data.error ?? res.statusText}`);
          return;
        }
        if (data.session?.id) {
          setCurrentSavedSessionId(data.session.id);
          setCurrentSavedSessionName(name);
          showToast(`Session saved as "${name}"`);
        }
      }
      void loadSavedSessions();
    } catch (err) {
      setError(`Failed to save session: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function loadNamedSession(id: string) {
    try {
      const res = await fetch(`/api/sessions?id=${encodeURIComponent(id)}`, { method: "PATCH" });
      const data = await res.json() as { session: { messages: UIMessage[]; serverName: string; name: string } };
      const loadedMessages = data.session.messages ?? [];

      setMessages(loadedMessages);
      if (data.session.serverName) setSelectedServer(data.session.serverName);
      setCurrentSavedSessionId(id);
      setCurrentSavedSessionName(data.session.name ?? "");
      setSidebarOpen(false);

      const restoreRes = await fetch("/api/chat/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: loadedMessages, serverName: data.session.serverName }),
      });

      if (restoreRes.ok) {
        const { sessionId: restoredId } = await restoreRes.json() as { sessionId: string };
        setSessionId(restoredId);
        window.localStorage.setItem(sessionStorageKey, restoredId);
      }
    } catch {
      setError("Failed to load session.");
    }
  }

  async function deleteNamedSession(id: string) {
    try {
      await fetch(`/api/sessions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      void loadSavedSessions();
    } catch {
      setError("Failed to delete session.");
    }
  }

  function promptSaveAndThen(action: () => void) {
    if (messages.length === 0) { action(); return; }
    setPendingAction(() => action);
    setSavePromptOpen(true);
  }

  function resetSession() {
    setCurrentSavedSessionId(null);
    setCurrentSavedSessionName("");
    setSessionId("");
    setMessages([]);
    window.localStorage.removeItem(sessionStorageKey);
  }

  async function printMessage(message: UIMessage, messageIndex: number) {
    const exportedAt = new Date().toLocaleString();
    const msgEl = document.querySelector(`[data-message-index="${messageIndex}"]`);
    if (!msgEl) { setError("Could not find rendered message element."); return; }
    const cloned = msgEl.cloneNode(true) as HTMLElement;
    const chartPng = await captureChartAsPng(messageIndex).catch(() => null);
    const chartContainer = cloned.querySelector("[data-chart-index]");
    if (chartContainer) {
      if (chartPng) { chartContainer.innerHTML = `<img src="${chartPng}" style="max-width:100%;height:auto" alt="Chart" />`; }
      else { chartContainer.remove(); }
    }
    const metaLine = `Server: ${selectedServer || "n/a"} &nbsp;|&nbsp; Exported: ${exportedAt}`;
    await openDomPrintWindow("Agent Response Export", metaLine, cloned.outerHTML);
  }

  async function printSession() {
    if (messages.length === 0) { setError("No messages in this session to export."); return; }
    const exportedAt = new Date().toLocaleString();
    const chartPngs: Record<number, string> = {};
    await Promise.all(messages.map(async (message, index) => {
      if (message.role === "assistant") {
        const png = await captureChartAsPng(index).catch(() => null);
        if (png) chartPngs[index] = png;
      }
    }));
    const bodyParts: string[] = [];
    messages.forEach((_, index) => {
      const el = document.querySelector(`[data-message-index="${index}"]`);
      if (!el) return;
      const cloned = el.cloneNode(true) as HTMLElement;
      const chartContainer = cloned.querySelector("[data-chart-index]");
      if (chartContainer) {
        if (chartPngs[index]) { chartContainer.innerHTML = `<img src="${chartPngs[index]}" style="max-width:100%;height:auto" alt="Chart" />`; }
        else { chartContainer.remove(); }
      }
      bodyParts.push(cloned.outerHTML);
    });
    const metaLine = `Server: ${selectedServer || "n/a"} &nbsp;|&nbsp; Session: ${sessionId || "(unsaved)"} &nbsp;|&nbsp; Exported: ${exportedAt}`;
    await openDomPrintWindow("Session Export", metaLine, bodyParts.join("\n"));
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <main className="ap-app">
      {/* AP Header */}
      <header className="ap-header">
        <div className="ap-header-inner">
          <img src="/aplogo.jpg" alt="AP" className="ap-logo" />
          <div className="ap-header-divider" />
          <span className="ap-header-title">Commerce AI Agent</span>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            onClick={() => setToolbarOpen(o => !o)}
            title={toolbarOpen ? "Hide toolbar" : "Show toolbar"}
            style={{
              background: "none", border: "1px solid rgba(255,255,255,0.25)",
              borderRadius: 6, cursor: "pointer", padding: "5px 10px",
              color: "#fff", fontSize: 11, fontFamily: "inherit",
              fontWeight: 600, letterSpacing: "0.05em", textTransform: "uppercase",
              display: "flex", alignItems: "center", gap: 5,
              transition: "background 0.15s",
            }}
            onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.1)")}
            onMouseLeave={e => (e.currentTarget.style.background = "none")}
          >
            <span style={{ fontSize: 14, lineHeight: 1 }}>{toolbarOpen ? "✕" : "☰"}</span>
            {toolbarOpen ? "Hide" : "Menu"}
          </button>
          <UserBadge />
        </div>
      </header>

      {/* Toolbar */}
      {toolbarOpen && (
      <div className="ap-toolbar">
        <div className="ap-toolbar-inner">
          <span className="ap-toolbar-label">Server</span>
          <select
            id="server"
            className="ap-select"
            value={selectedServer}
            onChange={event => {
              const newServer = event.target.value;
              promptSaveAndThen(() => { setSelectedServer(newServer); resetSession(); });
            }}
            disabled={loading || servers.length === 0}
          >
            {servers.map(server => (
              <option key={server.name} value={server.name}>
                {server.name === "__all__" ? "All Servers" : server.name}
              </option>
            ))}
          </select>

          <div style={{ width: 1, height: 24, background: "#e0e0e0", margin: "0 4px" }} />

          <button type="button" className="ap-btn" onClick={() => promptSaveAndThen(resetSession)} disabled={loading}>
            New Session
          </button>

          <button type="button" className="ap-btn ap-btn-primary"
            disabled={loading || messages.length === 0}
            onClick={() => {
              if (currentSavedSessionId) {
                void saveNamedSession(currentSavedSessionName);
              } else {
                setSaveSessionName("");
                setSavePromptOpen(true);
                setPendingAction(null);
              }
            }}
          >
            Save Session
          </button>

          <button type="button" className="ap-btn" onClick={openSidebar} disabled={loading}>
            Saved Sessions
          </button>

          <button type="button" className="ap-btn" onClick={printSession} disabled={loading || messages.length === 0}>
            Export
          </button>

          <div style={{ width: 1, height: 24, background: "#e0e0e0", margin: "0 4px" }} />

          <span className="ap-meta-item">
            <strong>Session:</strong> {sessionId || "New session"}
            <span style={{ margin: "0 8px", color: "#ccc" }}>|</span>
            <strong>Endpoint:</strong> {selectedServerInfo ? `${selectedServerInfo.url}` : "No server selected"}
          </span>
        </div>
      </div>
      )}

      {/* Messages */}
      <div className="ap-body" ref={bodyRef}>
        <div className="ap-messages">
          {messages.length === 0 ? (
            <div className="ap-empty-state">Send a prompt to start a new session.</div>
          ) : (
            messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={`ap-message ${message.role === "user" ? "user" : "assistant"}`} style={{ minWidth: 0 }} data-message-index={index}>
                <div className="ap-message-header">
                  <span className={`ap-message-role ${message.role === "user" ? "user" : "agent"}`}>
                    {message.role === "user" ? "You" : "Agent"}
                  </span>
                </div>
                <div className="ap-message-content">
                  <RenderedMessage content={message.content} />
                </div>
                {message.role === "assistant" && (
                  <>
                    <div style={{ padding: "8px 16px", background: "var(--ap-white)", borderTop: "1px solid var(--ap-border)" }}>
                      <ToolCallTimeline mcpResults={message.mcpResults ?? []} />
                    </div>
                    <div data-chart-index={index}>
                      <MessageChart content={message.content} />
                    </div>
                    <div style={{ display: "flex", gap: 6, padding: "8px 16px", borderTop: "1px solid var(--ap-border)", background: "var(--ap-white)" }}>
                      <button type="button" className="ap-action-btn ap-action-btn-default"
                        onClick={e => copyMessage(message, index, e.currentTarget)}>Copy</button>
                      <button type="button" className="ap-action-btn ap-action-btn-default"
                        onClick={() => printMessage(message, index)}>Print</button>
                      {message.mcpResults && message.mcpResults.length > 0 && (
                        <button type="button" className="ap-action-btn ap-action-btn-json"
                        onClick={e => copyJson(message, e.currentTarget)}>JSON</button>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))
          )}
          {loading && streamingContent && (
            <div className="ap-message assistant" style={{ minWidth: 0 }}>
              <div className="ap-message-header">
                <span className="ap-message-role agent">Agent</span>
              </div>
              <div className="ap-message-content">
                <RenderedMessage content={streamingContent} />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      <div style={{ height: 120, flexShrink: 0 }} />

      {/* Fixed input bar */}
      <div className="ap-input-bar">
        <div className="ap-input-bar-inner">
          <form onSubmit={onSubmit} style={{ flex: 1 }}>
            <div className="ap-input-box">
              <textarea
                className="ap-textarea"
                rows={inputExpanded ? 10 : 1}
                value={input}
                onChange={event => setInput(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Enter your prompt..."
                disabled={loading}
              />
              <div className="ap-input-toolbar">
                <button
                  type="button"
                  className="ap-model-chip"
                  onClick={() => setModelPickerOpen(true)}
                >
                  {availableModels.find(m => m.id === selectedModel)?.label ?? (selectedModel ? selectedModel : "Select model")}
                  <span style={{ fontSize: 9, color: "var(--ap-gray-500)" }}>▾</span>
                </button>
                <div style={{ flex: 1 }} />
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title={isListening ? "Stop recording" : "Voice input"}
                  style={{
                    background: "none", border: "none", cursor: "pointer",
                    padding: "4px 6px", display: "flex", alignItems: "center",
                    color: isListening ? "#e53935" : "var(--ap-gray-500)",
                    transition: "color 0.15s",
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"
                    style={isListening ? { animation: "pulse 1s ease-in-out infinite" } : undefined}>
                    <path d="M12 1a4 4 0 0 1 4 4v7a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4zm-6.5 9.5A.75.75 0 0 1 6.25 12a5.75 5.75 0 0 0 11.5 0 .75.75 0 0 1 1.5 0 7.25 7.25 0 0 1-6.5 7.21V21h2.5a.75.75 0 0 1 0 1.5h-6.5a.75.75 0 0 1 0-1.5h2.5v-1.79A7.25 7.25 0 0 1 4.75 12a.75.75 0 0 1 .75-.5z"/>
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setInputExpanded(e => !e)}
                  style={{
                    background: "none", border: "none", cursor: "pointer",
                    fontSize: 10, color: "var(--ap-gray-500)", padding: "0 2px",
                    letterSpacing: "0.04em", textTransform: "uppercase", fontFamily: "inherit",
                  }}
                >
                  {inputExpanded ? "▼ Collapse" : "▲ Expand"}
                </button>
                {loading ? (
                  <button type="button" onClick={stopStream}
                    className="ap-btn ap-btn-red"
                    style={{ padding: "6px 14px", fontSize: 13, background: "#d0021b", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                      <rect x="2" y="2" width="10" height="10" rx="2"/>
                    </svg>
                  </button>
                ) : (
                  <button type="submit" className="ap-btn"
                    disabled={!input.trim()}
                    style={{ padding: "6px 20px", fontSize: 13, background: "#1e7e34", color: "#fff", border: "none", borderRadius: 4, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", cursor: "pointer" }}>
                    SEND
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
        <div className="ap-input-bar-inner" style={{ paddingTop: 4 }}>
          {loading && statusMessage && (
            <div className="ap-status">
              <span className="ap-pulse-dot" />
              {statusMessage}
              {liveTools.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, marginLeft: 8 }}>
                  {liveTools.map((tool, i) => {
                    const color = TOOL_COLORS[i % TOOL_COLORS.length];
                    return (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        {i > 0 && <span style={{ color: "#ccc", fontSize: 11 }}>→</span>}
                        <span style={{
                          display: "inline-flex", alignItems: "center", gap: 4,
                          background: color.bg, border: `1px solid ${color.border}`,
                          borderRadius: 2, padding: "1px 7px",
                          fontSize: 11, fontWeight: 600, color: color.text,
                        }}>
                          <span style={{
                            width: 14, height: 14, borderRadius: "50%",
                            background: color.dot, color: "#fff",
                            fontSize: 9, fontWeight: 700,
                            display: "inline-flex", alignItems: "center", justifyContent: "center",
                          }}>{i + 1}</span>
                          {tool}
                        </span>
                      </div>
                    );
                  })}
                  <span style={{ fontSize: 11, color: "#999", animation: "pulse 1.2s ease-in-out infinite" }}>⟳</span>
                </div>
              )}
            </div>
          )}
          {error ? <span style={{ fontSize: 12, color: "#d0021b" }}>{error}</span> : null}
        </div>
      </div>

      {/* Model Picker Modal */}
      {modelPickerOpen && (
        <ModelPickerModal
          models={availableModels}
          selectedModel={selectedModel}
          onSelect={(modelId) => {
            setSelectedModel(modelId);
            window.localStorage.setItem("preferred-model", modelId);
            setModelPickerOpen(false);
            showToast(`Model changed to ${availableModels.find(m => m.id === modelId)?.label ?? modelId}`);
          }}
          onClose={() => setModelPickerOpen(false)}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div style={{
          position: "fixed", bottom: 32, left: "50%", transform: "translateX(-50%)",
          background: "#111111", color: "#fff", padding: "10px 22px",
          borderRadius: 2, fontSize: 13, fontWeight: 600, letterSpacing: "0.03em",
          boxShadow: "0 4px 16px rgba(0,0,0,0.25)",
          zIndex: 2000, pointerEvents: "none",
          animation: "fadeInUp 0.2s ease"
        }}>
          {toast}
        </div>
      )}

      {/* Catalog Item Drawer */}
      {catalogDrawer && (
        <CatalogDrawer
          state={catalogDrawer}
          onClose={() => setCatalogDrawer(null)}
          onAskMore={(id) => {
            setCatalogDrawer(null);
            (window as unknown as { __sendPrompt?: (p: string) => void }).__sendPrompt?.(
              `Give me more details about catalog item ${id}`
            );
          }}
        />
      )}

      {/* Save Session Modal */}
      {savePromptOpen && (
        <SaveSessionModal
          name={saveSessionName}
          onNameChange={setSaveSessionName}
          onSave={(name) => {
            void saveNamedSession(name);
            setSavePromptOpen(false);
            if (pendingAction) { pendingAction(); setPendingAction(null); }
          }}
          onDiscard={() => {
            setSavePromptOpen(false);
            if (pendingAction) { pendingAction(); setPendingAction(null); }
          }}
          onCancel={() => { setSavePromptOpen(false); setPendingAction(null); }}
          hasPendingAction={!!pendingAction}
        />
      )}

      {/* Saved Sessions Sidebar */}
      {sidebarOpen && (
        <SavedSessionsSidebar
          sessions={savedSessions}
          currentSessionId={currentSavedSessionId}
          onLoad={(id) => void loadNamedSession(id)}
          onDelete={(id) => void deleteNamedSession(id)}
          onClose={() => setSidebarOpen(false)}
        />
      )}
    </main>
  );
}
