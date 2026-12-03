import { NextRequest, NextResponse } from "next/server";
import { createMCPClient } from "@ai-sdk/mcp";
import { loadServerRegistry } from "../../../../src/lib/server-registry";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  if (!/^[a-f0-9]{32}$/.test(id)) {
    return NextResponse.json({ error: "Invalid catalog item ID." }, { status: 400 });
  }

  let client: Awaited<ReturnType<typeof createMCPClient>> | null = null;

  try {
    const registry = await loadServerRegistry();

    // Use the default server (default-mcp-server) — catalog items live there
    const serverNames = Object.keys(registry.servers);
    const serverName = registry.defaultServer && registry.servers[registry.defaultServer]
      ? registry.defaultServer
      : serverNames[0];
    const config = registry.servers[serverName];

    if (!config) {
      return NextResponse.json({ error: "No MCP server configured." }, { status: 500 });
    }

    client = await createMCPClient({
      transport: {
        type: config.transport,
        url: config.url,
        headers: config.headers,
      },
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tools = await client.tools() as Record<string, any>;
    const tool = tools.GetCatalogItem ?? tools.getCatalogItem ?? tools.get_catalog_item;

    if (!tool?.execute) {
      return NextResponse.json({ error: "GetCatalogItem tool not available on this server." }, { status: 404 });
    }

    const result = await tool.execute({ item_id: id }) as unknown;
    const item = extractItem(result, id);

    // MCP tool returns { status: "error", message: "..." } on failure — surface as HTTP error
    if (typeof item.status === "string" && item.status === "error") {
      const msg = typeof item.message === "string" ? item.message : "Item not found.";
      const status = msg.includes("404") ? 404 : 500;
      return NextResponse.json({ error: msg }, { status });
    }

    return NextResponse.json({ item });
  } catch (err) {
    console.error("[catalog] GET /api/catalog/[id] failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch catalog item." },
      { status: 500 },
    );
  } finally {
    await client?.close();
  }
}

/** Extract leaf element values from AP XML into a flat key→value map.
 *  Duplicate tag names are collected as arrays then joined with " | ". */
function parseApXml(xml: string): Record<string, unknown> {
  const multi: Record<string, string[]> = {};

  // Leaf text nodes: <Tag>text</Tag> OR <Tag attrs>text</Tag>
  // The (?:\s[^>]*)? handles optional attributes like <ByLine Parametric="PHOTOGRAPHER">
  const leafRe = /<([A-Za-z][A-Za-z0-9_]*)(?:\s[^>]*)?>([^<]+)<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = leafRe.exec(xml)) !== null) {
    const [fullMatch, tag, raw] = m;
    const val = raw.trim();
    if (!val) continue;
    // For ByLine, only keep the one explicitly tagged as PHOTOGRAPHER; skip workflow audit entries
    if (tag === "ByLine") {
      if (fullMatch.includes('Parametric="PHOTOGRAPHER"')) {
        multi["ByLine"] = [val]; // overwrite with the authoritative one
      } else if (!multi["ByLine"]) {
        (multi[tag] ??= []).push(val);
      }
    } else {
      (multi[tag] ??= []).push(val);
    }
  }

  // Extract caption <p> text from NITF body.content (full description)
  const captionRe = /<body\.content>\s*<block>\s*<p>([^<]+)<\/p>/;
  const cap = captionRe.exec(xml);
  if (cap) multi["Caption"] = [cap[1].trim()];

  // Attribute URIs: <Tag ... Uri="https://..." .../>
  const attrRe = /<([A-Za-z][A-Za-z0-9_]*)\s[^>]*(?:Uri|Url|uri|url)="(https?:\/\/[^"]+)"/g;
  while ((m = attrRe.exec(xml)) !== null) {
    const [, tag, url] = m;
    const key = tag + "Uri";
    (multi[key] ??= []).push(url);
  }

  const decodeEntities = (s: string) =>
    s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

  const out: Record<string, unknown> = {};
  for (const [tag, vals] of Object.entries(multi)) {
    const unique = [...new Set(vals)].map(decodeEntities);
    out[tag] = unique.length === 1 ? unique[0] : unique.join(" | ");
  }
  return out;
}

/** Keys from the outer wrapper that should be preserved alongside parsed XML fields. */
const KEEP_TOP_KEYS = ["thumbnail_url", "preview_url", "image_url_policy"];

const MAPI_BASE = "https://mapi.aptechlab.com";

function unwrapWrapper(wrapper: Record<string, unknown>, itemId: string): Record<string, unknown> {
  // Pull preserved URL fields from the outer object
  const kept: Record<string, unknown> = {};
  for (const k of KEEP_TOP_KEYS) {
    if (wrapper[k] !== undefined) kept[k] = wrapper[k];
  }

  if (typeof wrapper.result === "string") {
    const raw = wrapper.result.trim();
    const inner = raw.startsWith("<") ? parseApXml(raw) : (() => {
      try { return JSON.parse(raw) as Record<string, unknown>; } catch { return { text: raw }; }
    })();

    // Always ensure thumbnail_url is present
    if (!kept.thumbnail_url) {
      kept.thumbnail_url = `${MAPI_BASE}/v2/items/${itemId}/thumbnail/thumbnail.jpg`;
    }
    // Build preview_url from FriendlyKey extracted from XML if not already set
    if (!kept.preview_url && typeof inner.FriendlyKey === "string" && inner.FriendlyKey) {
      kept.preview_url = `${MAPI_BASE}/v2/items/${itemId}/preview/${inner.FriendlyKey}.jpg`;
    }

    return { ...inner, ...kept };
  }

  return { ...wrapper, ...kept };
}

function extractItem(result: unknown, itemId: string): Record<string, unknown> {
  if (!result || typeof result !== "object") return {};
  const r = result as Record<string, unknown>;

  // Vercel AI SDK wraps MCP tool results in structuredContent or content[]
  if (r.structuredContent && typeof r.structuredContent === "object") {
    return unwrapWrapper(r.structuredContent as Record<string, unknown>, itemId);
  }

  const content = r.content as Array<{ type?: string; text?: string }> | undefined;
  const textPart = content?.find(c => c?.type === "text" && typeof c.text === "string")?.text;
  if (textPart) {
    const t = textPart.trim();
    if (t.startsWith("<")) return parseApXml(t);
    try {
      return unwrapWrapper(JSON.parse(t) as Record<string, unknown>, itemId);
    } catch {
      return { text: t };
    }
  }

  return r;
}
