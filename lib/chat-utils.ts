import { parseChartBlock } from "../components/MessageChart";
import { normalizeNumberedPipeRows } from "../components/RenderedMessage";

// ─── HTML rendering helpers (used for copy/print export) ─────────────────────

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function isMarkdownTableLine(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}

function hasMarkdownTable(content: string): boolean {
  const lines = content.split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    if (/^\s*\|.*\|\s*$/.test(lines[i]) && /^\s*\|[\s:-]+\|\s*$/.test(lines[i + 1])) {
      return true;
    }
  }
  return false;
}

function hasPipeStructuredRows(content: string): boolean {
  return content.split("\n").some(line => {
    const candidate = line.replace(/^\s*\d+\.\s*/, "");
    return (candidate.match(/\|/g) ?? []).length >= 2;
  });
}

function hasTableLikeContent(content: string): boolean {
  return hasMarkdownTable(content) || hasPipeStructuredRows(content);
}

export function isNoisyChartLine(line: string): boolean {
  return /^\s*\[CHART:/i.test(line) || /^\s*\[\/CHART\]/i.test(line);
}

export function renderContentAsHtml(content: string): string {
  let stripped = content.replace(/\[CHART:[^\]]+\][\s\S]*?\[\/CHART\]/gi, "").trim();
  stripped = normalizeNumberedPipeRows(stripped);

  if (!hasTableLikeContent(stripped) && /\b1\.\s+.+\s+2\.\s+/.test(stripped)) {
    stripped = stripped.replace(/\s+(\d+\.\s+)/g, "\n$1");
  }

  const escape = escapeHtml;
  const contentLines = stripped.split("\n");
  const output: string[] = [];
  let i = 0;
  while (i < contentLines.length) {
    const line = contentLines[i];
    const next = contentLines[i + 1] ?? "";

    if (line.includes("|") && /^[|\s\-:]+$/.test(next)) {
      const headers = line.split("|").map(c => c.trim()).filter(Boolean);
      output.push("<table><thead><tr>" + headers.map(h => `<th>${escape(h)}</th>`).join("") + "</tr></thead><tbody>");
      i += 2;
      while (i < contentLines.length && contentLines[i].includes("|")) {
        const cells = contentLines[i].split("|").map(c => c.trim()).filter(Boolean);
        output.push("<tr>" + cells.map(c => `<td>${escape(c)}</td>`).join("") + "</tr>");
        i++;
      }
      output.push("</tbody></table>");
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      output.push("<ol>");
      while (i < contentLines.length && /^\d+\.\s+/.test(contentLines[i])) {
        const itemText = contentLines[i].replace(/^\d+\.\s+/, "");
        const itemHtml = escape(itemText).replace(/`([^`]+)`/g, "<code>$1</code>");
        output.push(`<li>${itemHtml}</li>`);
        i++;
      }
      output.push("</ol>");
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      output.push("<ul>");
      while (i < contentLines.length && /^[-*]\s+/.test(contentLines[i])) {
        const itemText = contentLines[i].replace(/^[-*]\s+/, "");
        const itemHtml = escape(itemText).replace(/`([^`]+)`/g, "<code>$1</code>");
        output.push(`<li>${itemHtml}</li>`);
        i++;
      }
      output.push("</ul>");
      continue;
    }

    if (/<[a-z/][\s\S]*?>/i.test(line)) {
      output.push(line);
      i++;
      continue;
    }

    if (line.trim()) {
      const lineHtml = escape(line).replace(/`([^`]+)`/g, "<code>$1</code>");
      output.push(`<p>${lineHtml}</p>`);
    }
    i++;
  }
  return output.join("\n");
}

export function renderChartAsHtml(content: string): string {
  const chart = parseChartBlock(content);
  if (!chart || chart.data.length < 1) return "";
  const rows = chart.data.map(d =>
    `<tr><td>${escapeHtml(d.label)}</td><td style="text-align:right">${d.value.toLocaleString()}</td></tr>`
  ).join("\n");
  return `<div class="chart-data"><strong>Chart Data (${chart.type})</strong><table><thead><tr><th>Label</th><th style="text-align:right">Value</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ─── Catalog ID linkification ────────────────────────────────────────────────

export function linkifyCatalogIds(content: string): string {
  return content.replace(/(<[^>]*>)|(?<![/\w\-])(\b[a-f0-9]{32}\b|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?![/\w\-])/gi, (match, tag, id) => {
    if (tag) return tag;
    const normalizedId = id.replace(/-/g, "");
    return `<a href="#" onclick="window.__openCatalogDrawer('${normalizedId}'); return false;" style="color:#60a5fa;text-decoration:underline dotted;cursor:pointer;font-family:monospace;font-size:0.95em;" title="Look up catalog item ${normalizedId}">${id}</a>`;
  });
}

// ─── JSON helpers ────────────────────────────────────────────────────────────

export function stripMcpContent(output: unknown): unknown {
  if (output === null || typeof output !== "object" || Array.isArray(output)) return output;
  const o = output as Record<string, unknown>;
  // `content` duplicates `structuredContent` for servers that return both.
  // Servers that only return `content` (e.g. Snowflake) would lose their
  // entire payload, so only strip it when structuredContent is present.
  if (o.structuredContent === undefined || o.structuredContent === null) return output;
  const { content: _omit, ...rest } = o;
  return rest;
}

/**
 * Prepares an MCP tool result for display or copying. Strips duplicate
 * content (see stripMcpContent), then expands any text part that holds
 * JSON so it renders as nested JSON instead of one escaped string.
 * Display only: the model and saved sessions keep the original output.
 */
export function formatMcpOutput(output: unknown): unknown {
  const stripped = stripMcpContent(output);
  if (stripped === null || typeof stripped !== "object" || Array.isArray(stripped)) return stripped;

  const o = stripped as Record<string, unknown>;
  if (!Array.isArray(o.content)) return stripped;

  const content = o.content.map(part => {
    if (!part || typeof part !== "object") return part;
    const p = part as Record<string, unknown>;
    if (p.type !== "text" || typeof p.text !== "string") return part;

    const trimmed = p.text.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return part;
    try {
      return { ...p, text: JSON.parse(trimmed) as unknown };
    } catch {
      return part; // not valid JSON, leave as the original string
    }
  });

  return { ...o, content };
}

// ─── Print styles ────────────────────────────────────────────────────────────

export const SHARED_PRINT_STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=IBM+Plex+Sans:wght@400;500;600&display=swap');
  body { font-family: 'IBM Plex Sans', sans-serif; font-size: 13px; color: #111111; margin: 0; padding: 32px; background: #f4f4f4; }
  .export-header { background: #111111; border-bottom: 3px solid #d0021b; padding: 16px 32px; margin: -32px -32px 24px; display: flex; align-items: center; gap: 16px; }
  .export-header h1 { font-family: 'Barlow Condensed', 'Arial Narrow', sans-serif; font-size: 22px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #ffffff; margin: 0; }
  .meta { color: #767676; font-size: 11px; margin-bottom: 20px; letter-spacing: 0.02em; }
  .message { margin-bottom: 12px; border-radius: 2px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.08); page-break-inside: avoid; }
  .message.user .author { background: transparent; border-left: 3px solid #111111; padding: 7px 14px; font-size: 10px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #111111; }
  .message.assistant .author { background: transparent; border-left: 3px solid #d0021b; padding: 7px 14px; font-size: 10px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #d0021b; }
  .message.user .content { background: #f8f8f8; }
  .message.assistant .content { background: #ffffff; }
  .content { padding: 14px 16px; white-space: normal; line-height: 1.7; font-size: 13px; }
  .tools { margin-top: 8px; font-size: 11px; color: #767676; letter-spacing: 0.02em; }
  .mcp { margin-top: 10px; background: #1e1e1e; color: #d1d5db; padding: 10px; border-radius: 2px; font-size: 11px; white-space: pre-wrap; word-break: break-all; font-family: monospace; }
  .chart-data { margin-top: 12px; }
  .chart-data strong { font-size: 11px; color: #767676; display: block; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.05em; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 12px; }
  th { background: #111111; color: #ffffff; text-align: left; padding: 7px 10px; border: 1px solid #111111; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; }
  td { padding: 6px 10px; border: 1px solid #e0e0e0; vertical-align: top; }
  tr:nth-child(even) td { background: #f8f8f8; }
  @media print { body { padding: 16px; background: #fff; } .message { page-break-inside: auto; } .author { page-break-after: avoid; } }
  ol, ul { margin: 8px 0 8px 20px; padding: 0; line-height: 1.8; }
  li { margin-bottom: 2px; }
  p { margin: 6px 0; }
  code { background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 3px; padding: 1px 5px; font-family: monospace; font-size: 11px; color: #c0392b; }
`;
