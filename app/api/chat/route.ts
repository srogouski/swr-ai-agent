import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { decryptSession, buildUserSystemContext } from "../../../src/lib/auth-session";

// Handle CORS preflight sent by browsers before cross-origin POST requests
export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

import { createMCPClient } from "@ai-sdk/mcp";
import { openai } from "@ai-sdk/openai";
import { streamText, stepCountIs } from "ai";
import { appendMessage, buildConversationPrompt, getOrCreateSession, saveSession } from "../../../src/lib/session-store";
import { loadServerRegistry, pickServerConfig } from "../../../src/lib/server-registry";
import { getAllowedModelIds } from "../../../src/lib/model-registry";

// Resource cache — persists across requests for the lifetime of the process
const resourceCache = new Map<string, { content: string; fetchedAt: number }>();
const RESOURCE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// Prompt cache — persists across requests for the lifetime of the process
const promptCache = new Map<string, { content: string; fetchedAt: number }>();
const PROMPT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

type ChatRequestBody = {
  message?: string;
  sessionId?: string;
  serverName?: string;
  model?: string;
};

const TOOL_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;
const MCP_ACCEPT_HEADER = "application/json, text/event-stream";
const MCP_REQUEST_TIMEOUT_MS = Number.parseInt(process.env.MCP_REQUEST_TIMEOUT_MS ?? "30000", 10);

export async function POST(request: NextRequest) {
  const body = (await request.json()) as ChatRequestBody;
  const message = body.message?.trim();

  // Read session cookie here — must be outside the ReadableStream callback
  // because Next.js request context is not available inside async stream constructors
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get("eap_session");
  const sessionUser = sessionCookie?.value
    ? await decryptSession(sessionCookie.value)
    : null;
  const userContext = sessionUser ? buildUserSystemContext(sessionUser) : "";

  if (!message) {
    return NextResponse.json({ error: "'message' is required." }, { status: 400 });
  }

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({ error: "OPENAI_API_KEY is not configured." }, { status: 500 });
  }

  const allowedModels = await getAllowedModelIds();
  const configuredDefaultModel = (process.env.OPENAI_MODEL ?? "").trim();
  const fallbackDefaultModel = allowedModels[0] || configuredDefaultModel || "gpt-4.1-mini";

  const encoder = new TextEncoder();

  function sseEvent(type: string, payload: unknown): Uint8Array {
    return encoder.encode(`data: ${JSON.stringify({ type, ...( typeof payload === "object" && payload !== null ? payload : { value: payload }) })}

`);
  }

const ALL_SERVERS_KEY = "__all__";

  const stream = new ReadableStream({
    async start(controller) {
      const clients: Awaited<ReturnType<typeof createMCPClient>>[] = [];

      try {
        controller.enqueue(sseEvent("status", { message: "Starting session..." }));

        let session = await getOrCreateSession(body.sessionId, sessionUser?.userId, sessionUser?.loginName);
        const registry = await loadServerRegistry();
        const requestedServerName = body.serverName ?? session.serverName;
        const useAllServers = !requestedServerName || requestedServerName === ALL_SERVERS_KEY;

        // Determine which servers to connect to
        const serversToConnect = useAllServers
          ? Object.entries(registry.servers).map(([name, config]) => ({ name, config }))
          : [pickServerConfig(registry, requestedServerName)];

        session.serverName = useAllServers ? ALL_SERVERS_KEY : serversToConnect[0].name;
        session = appendMessage(session, "user", message);
        const prompt = buildConversationPrompt(session.messages);

        controller.enqueue(sseEvent("status", {
          message: serversToConnect.length > 1
            ? `Connecting to ${serversToConnect.length} MCP servers...`
            : "Connecting to MCP server...",
        }));

        // Connect to all servers in parallel; skip any that fail
        const connectionResults = await Promise.allSettled(
          serversToConnect.map(server => {
            const connectStart = Date.now();
            return withTimeout(
              createMCPClient({
                transport: {
                  type: server.config.transport,
                  url: server.config.url,
                  headers: {
                    Accept: MCP_ACCEPT_HEADER,
                    ...(server.config.headers ?? {}),
                  },
                },
              }).then(client => {
                console.log(`[mcp] Connected to ${server.name} in ${Date.now() - connectStart}ms`);
                return { client, server };
              }),
              MCP_REQUEST_TIMEOUT_MS,
              `[mcp] Timed out connecting to ${server.name} after ${MCP_REQUEST_TIMEOUT_MS}ms`
            );
          })
        );

        type ConnectedServer = {
          client: Awaited<ReturnType<typeof createMCPClient>>;
          server: { name: string; config: (typeof serversToConnect)[0]["config"] };
        };
        const connectedServers: ConnectedServer[] = [];
        for (const r of connectionResults) {
          if (r.status === "fulfilled") {
            clients.push(r.value.client);
            connectedServers.push(r.value);
          }
        }

        if (connectedServers.length === 0) {
          throw new Error("Could not connect to any MCP server.");
        }

        for (const r of connectionResults) {
          if (r.status === "rejected") {
            console.warn("[mcp] Connection failed:", r.reason);
          }
        }

        controller.enqueue(sseEvent("status", { message: "Loading tools..." }));

        // Load tools from all servers in parallel
        const toolsPerServer = await Promise.allSettled(
          connectedServers.map(async ({ client, server }) => {
            const toolsStart = Date.now();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const tools = await withTimeout(client.tools(), MCP_REQUEST_TIMEOUT_MS, `[mcp] Timed out loading tools from ${server.name} after ${MCP_REQUEST_TIMEOUT_MS}ms`) as Record<string, any>;
            console.log(`[mcp] Loaded ${Object.keys(tools).length} tools from ${server.name} in ${Date.now() - toolsStart}ms`);
            return {
              serverName: server.name,
              tools,
            };
          })
        );

        for (const r of toolsPerServer) {
          if (r.status === "rejected") {
            console.warn("[mcp] Tool loading failed:", r.reason);
          }
        }

        // Count occurrences of each tool name across servers to detect collisions
        const toolNameCounts = new Map<string, number>();
        for (const r of toolsPerServer) {
          if (r.status === "fulfilled") {
            for (const toolName of Object.keys(r.value.tools)) {
              toolNameCounts.set(toolName, (toolNameCounts.get(toolName) ?? 0) + 1);
            }
          }
        }

        // Merge into flat manifest — prefix with serverName__ only on collision.
        // Then normalize names to satisfy OpenAI tool-name constraints.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const mergedTools: Record<string, any> = {};
        const usedToolKeys = new Set<string>();
        const toolNameByServerAndOriginal = new Map<string, string>();
        for (const r of toolsPerServer) {
          if (r.status !== "fulfilled") continue;
          const { serverName: sName, tools: serverTools } = r.value;
          for (const [toolName, toolDef] of Object.entries(serverTools)) {
            const mergedName = (toolNameCounts.get(toolName) ?? 0) > 1
              ? `${sName}__${toolName}`
              : toolName;
            const key = toUniqueValidToolName(mergedName, usedToolKeys);
            mergedTools[key] = toolDef;
            toolNameByServerAndOriginal.set(`${sName}::${toolName}`, key);
          }
        }

        const toolCount = Object.keys(mergedTools).length;
        controller.enqueue(sseEvent("status", { message: `${toolCount} tools available. Checking request...` }));

        const directSalesResult = await tryHandleSalesAssistedDownloads(message, mergedTools);

        if (directSalesResult) {
          const formattedDirectResult = linkifyCatalogIds(prettifyResponseText(directSalesResult));
          session = appendMessage(session, "assistant", formattedDirectResult);
          await saveSession(session);

          const directToolsUsed = /not available/i.test(formattedDirectResult)
            ? []
            : ["SearchSalesAssistedDownloads"];

          controller.enqueue(sseEvent("result", {
            sessionId: session.id,
            serverName: session.serverName,
            text: formattedDirectResult,
            toolsUsed: directToolsUsed,
            toolCount,
            mcpResults: [],
          }));
          controller.close();
          return;
        }

        const allowedModels = await getAllowedModelIds();
        const configuredDefault = (process.env.OPENAI_MODEL ?? "").trim();
        const fallbackDefault = configuredDefault || allowedModels[0] || "gpt-4.1-mini";
        const requestedModel = body.model?.trim();
        const model = requestedModel && allowedModels.includes(requestedModel)
          ? requestedModel
          : fallbackDefault;
        const observedTools = new Set<string>();
        const mcpResults: Array<{ toolName: string; input: unknown; output: unknown }> = [];

        controller.enqueue(sseEvent("status", { message: "Loading resources..." }));

        // Fetch resource and prompt contexts from all servers in parallel
        const [resourceContextResults, promptContextResults] = await Promise.all([
          Promise.allSettled(connectedServers.map(({ client, server }) => fetchResourceContext(client, server.config.url))),
          Promise.allSettled(connectedServers.map(({ client, server }) => fetchPromptContext(client, server.config.url))),
        ]);

        const resourceContext = resourceContextResults
          .filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled" && !!r.value)
          .map(r => r.value)
          .join("\n\n");

        controller.enqueue(sseEvent("status", { message: "Loading prompt context..." }));
        const promptContext = promptContextResults
          .filter((r): r is PromiseFulfilledResult<string> => r.status === "fulfilled" && !!r.value)
          .map(r => r.value)
          .join("\n\n");

        controller.enqueue(sseEvent("status", { message: "Thinking..." }));

        // Build a server→tools attribution map for the system prompt so the AI
        // can answer "list tools for server X" correctly in All Servers mode.
        const serverToolIndex = toolsPerServer
          .filter((r): r is PromiseFulfilledResult<{ serverName: string; tools: Record<string, unknown> }> => r.status === "fulfilled")
          .map(r => {
            const toolNames = Object.keys(r.value.tools).map(name => {
              const normalizedName = toolNameByServerAndOriginal.get(`${r.value.serverName}::${name}`);
              return normalizedName ?? name;
            });
            return `- **${r.value.serverName}**: ${toolNames.join(", ")}`;
          })
          .join("\n");
        const serverToolContext = connectedServers.length > 1 && serverToolIndex
          ? `\n\n## Connected MCP Servers and Their Tools\n${serverToolIndex}`
          : "";

        const result = streamText({
          model: openai(model),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          tools: mergedTools as any,
          prompt,
          system: `${userContext}

Today's date is ${new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}.

${promptContext ? `${promptContext}\n\n` : ""}You are a helpful assistant with MCP tools. When a user asks for data retrieval, use tools as needed and always provide a concise final answer. This chat UI fully renders HTML and inline CSS styles — you may use HTML tags such as <table>, <thead>, <tbody>, <tr>, <th>, <td>, <span>, <div>, <b>, <i>, <ul>, <li>, etc., with inline style attributes (e.g. style="color:red; font-weight:bold") when it would improve clarity or presentation. IMPORTANT: When outputting HTML, always write it as raw HTML inline in your response — never wrap it in markdown code fences (do not use \`\`\`html or \`\`\`). Raw HTML will be rendered live in the UI. Format responses using these rules: (1) When returning 2 or more records that each have multiple fields (e.g. users, accounts, products, events), ALWAYS use a markdown table with pipe-separated columns and a separator row (e.g. | Name | Email |\n|---|---|\n| value | value |) — even if the user did not explicitly ask for a table. Choose the most relevant columns; do not include every field if it would make the table too wide. IMPORTANT: When any column contains catalog item IDs (32-character hex strings), always output the raw ID as plain text — never wrap it in an <a> tag. The UI automatically converts bare IDs into clickable links. (2) For a simple list where records have only a name/title and no meaningful sub-fields, use a numbered list. (3) For a single record's full details, use a two-column markdown table with columns 'Field' and 'Value' (e.g. | Field | Value |\n|---|---|\n| User ID | 123 |) — do not use plain labeled lines. (4) When the user asks for a chart or visual, output a structured chart block using this EXACT format — no other text, no prose, no explanation outside the block:
[CHART:type]
Label: value
Label: value
[/CHART]
Where "type" is one of: bar, pie, line, area. Each line inside must be exactly "Label: number" (e.g. "Active Users: 115391"). Put one data point per line. The UI will render the chart automatically. Never use ASCII charts, code fences, or prose descriptions for chart data.

Tool retry rule: If a tool call returns an error or unexpected result, try a different approach or adjusted parameters exactly ONCE. If the same tool fails twice in a row, stop retrying immediately and explain to the user what went wrong, what was attempted, and what information they could provide to help resolve it. Never call the same tool more than twice consecutively in a single response.

Live Events workflow rule: When calling GetEventBookings for a specific event and you only have a story number (e.g. "L159277"), you MUST call GetLiveEventById first with that story number to retrieve the EventId GUID, then pass that GUID as event_id to GetEventBookings. Never pass a story number directly to GetEventBookings.${resourceContext ? `\n\n${resourceContext}` : ""}${serverToolContext}`,


          stopWhen: stepCountIs(10),
          onStepFinish: step => {
            for (const toolCall of step.toolCalls ?? []) {
              if (toolCall.toolName) {
                observedTools.add(toolCall.toolName);
                controller.enqueue(sseEvent("status", { message: `Calling ${toolCall.toolName}...` }));
              }
            }

            // Build a map of toolName -> args from toolCalls (which carries the input)
            const toolCallArgMap = new Map<string, unknown>();
            for (const toolCall of step.toolCalls ?? []) {
              if (toolCall.toolName) {
                toolCallArgMap.set(toolCall.toolName, (toolCall as { args?: unknown }).args ?? null);
              }
            }

            for (const toolResult of step.toolResults ?? []) {
              if (toolResult.toolName) {
                observedTools.add(toolResult.toolName);
                mcpResults.push({
                  toolName: toolResult.toolName,
                  input: toolCallArgMap.get(toolResult.toolName)
                    ?? (toolResult as { args?: unknown }).args
                    ?? (toolResult as { input?: unknown }).input
                    ?? null,
                  output: (toolResult as { result?: unknown }).result
                    ?? (toolResult as { output?: unknown }).output
                    ?? toolResult,
                });
              }
            }

            if ((step.toolResults ?? []).length > 0) {
              controller.enqueue(sseEvent("status", { message: "Generating response..." }));
            }
          },
        });

        for await (const chunk of result.textStream) {
          controller.enqueue(sseEvent("token", { text: chunk }));
        }

        const finalText = await result.text;
        const finalToolResults = await result.toolResults;
        const assistantText = buildAssistantText(finalText, finalToolResults);
        const formattedAssistantText = linkifyCatalogIds(prettifyResponseText(assistantText));
        const toolsUsed = Array.from(observedTools);
        session = appendMessage(session, "assistant", formattedAssistantText);
        await saveSession(session);

        controller.enqueue(sseEvent("result", {
          sessionId: session.id,
          serverName: session.serverName,
          text: formattedAssistantText,
          toolsUsed,
          toolCount,
          mcpResults,
        }));

        controller.close();
      } catch (error) {
        console.error("Chat route error:", error);
        controller.enqueue(sseEvent("error", {
          error: error instanceof Error ? error.message : "Failed to process chat request.",
        }));
        controller.close();
      } finally {
        await Promise.allSettled(clients.map(c => c.close()));
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;

  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

function buildAssistantText(
  text: string,
  toolResults: Array<{ toolName: string; output: unknown }>,
): string {
  const trimmed = text.trim();
  if (trimmed) {
    return trimmed;
  }

  if (toolResults.length === 0) {
    return "I could not generate a final response. Please try rephrasing your request.";
  }

  const formatted = toolResults
    .slice(0, 3)
    .map(result => {
      const output = safeStringify(result.output);
      return `Tool ${result.toolName} returned:\n${output}`;
    })
    .join("\n\n");

  return `I executed ${toolResults.length} tool call(s), but no final text was generated.\n\n${formatted}`;
}

function safeStringify(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function toUniqueValidToolName(rawName: string, usedToolKeys: Set<string>): string {
  const base = sanitizeToolName(rawName);
  let candidate = base;
  let suffix = 2;

  while (usedToolKeys.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }

  usedToolKeys.add(candidate);
  return candidate;
}

function sanitizeToolName(name: string): string {
  if (TOOL_NAME_PATTERN.test(name)) {
    return name;
  }

  const sanitized = name
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");

  return sanitized || "tool";
}

async function tryHandleSalesAssistedDownloads(
  message: string,
  tools: Record<string, unknown>,
): Promise<string | null> {
  if (!/sales\s+assisted\s+downloads/i.test(message)) {
    return null;
  }

  const tool = tools.SearchSalesAssistedDownloads as {
    execute?: (input: unknown, options?: unknown) => Promise<unknown>;
  };
  if (!tool?.execute) {
    return "Sales-assisted-download tool is not available on the connected MCP server.";
  }

  const orgIdMatch = message.match(/org(?:anization)?\s+id\s+['\"]?(\d+)['\"]?/i)
    ?? message.match(/\bid\s+['\"]?(\d+)['\"]?/i);
  const organizationId = orgIdMatch ? Number.parseInt(orgIdMatch[1], 10) : undefined;

  const dateRangeMatch = message.match(/from\s+(.+?)\s+to\s+(.+?)(?:\s+for\b|\.|$)/i);
  const fromRaw = dateRangeMatch?.[1]?.trim();
  const toRaw = dateRangeMatch?.[2]?.trim();

  const fromDate = normalizeDate(fromRaw);
  const toDate = normalizeDate(toRaw);

  if (!organizationId || !fromDate || !toDate) {
    return null;
  }

  const mediaTypeMask = inferMediaTypeMask(message);

  const result = await tool.execute({
    organization_id: organizationId,
    from_date: fromDate,
    to_date: toDate,
    media_type_mask: mediaTypeMask,
  });

  const payload = extractSalesPayload(result);
  const rows = payload?.dataSet?.table ?? [];

  if (rows.length === 0) {
    return `There are no sales-assisted downloads for organization ID ${organizationId} from ${fromDate} to ${toDate}${mediaTypeMask === 2 ? " for Photo media type" : ""}.`;
  }

  const totalRows = Number(rows[0]?.totalRows ?? rows.length);
  const previewRows = rows.slice(0, 20);
  const preview = previewRows
    .map((row, index) => {
      const downloadDate = asText(row.downloadDate) ?? "n/a";
      const headline = asText(row.headLine) ?? "(no headline)";
      const firstName = asText(row.firstName) ?? "";
      const lastName = asText(row.lastName) ?? "";
      const user = `${firstName} ${lastName}`.trim() || "(unknown user)";
      const price = asNumber(row.price);
      const mediaType = asText(row.mediaTypeName) ?? "n/a";

      return [
        `${index + 1}) Date: ${downloadDate}`,
        `  User: ${user}`,
        `  Media: ${mediaType}`,
        `  Price: $${price.toFixed(2)}`,
        `  Headline: ${headline}`,
      ].join("\n");
    })
    .join("\n\n");

  const suffix = totalRows > previewRows.length
    ? `\n\nShowing first ${previewRows.length} of ${totalRows} rows.`
    : "";

  return `Found ${totalRows} sales-assisted download rows for organization ID ${organizationId} from ${fromDate} to ${toDate}${mediaTypeMask === 2 ? " for Photo media type" : ""}.\n\n${preview}${suffix}`;
}

function extractSalesPayload(result: unknown): { dataSet?: { table?: Array<Record<string, unknown>> } } | null {
  if (result && typeof result === "object") {
    const maybeResult = result as {
      structuredContent?: unknown;
      content?: Array<{ type?: string; text?: string }>;
    };

    if (maybeResult.structuredContent && typeof maybeResult.structuredContent === "object") {
      return maybeResult.structuredContent as { dataSet?: { table?: Array<Record<string, unknown>> } };
    }

    const textPart = maybeResult.content?.find(part => part?.type === "text" && typeof part.text === "string")?.text;
    if (textPart) {
      try {
        return JSON.parse(textPart) as { dataSet?: { table?: Array<Record<string, unknown>> } };
      } catch {
        return null;
      }
    }
  }

  return null;
}

function normalizeDate(value: string | undefined): string | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function inferMediaTypeMask(message: string): number {
  if (/\bphoto\b/i.test(message)) {
    return 2;
  }

  return 31;
}

function asText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isMarkdownTableLine(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}

function isPipeStructuredLine(line: string): boolean {
  return /\|/.test(line);
}

function prettifyResponseText(text: string): string {
  const lines = text
    .split("\n")
    .filter(line => !isNoisyChartLine(line));

  const transformedLines = lines.flatMap(line => {
    if (isMarkdownTableLine(line)) {
      return [line];
    }

    const numberedPipeLine = line.match(/^\s*\d+\.\s*(\|.*)$/);
    if (numberedPipeLine) {
      return [numberedPipeLine[1].trimEnd()];
    }

    const numberedMatch = line.match(/^(\d+)\.\s+(.+)$/);
    if (!numberedMatch) return [line];

    const itemNumber = numberedMatch[1];
    const itemBody = numberedMatch[2];

    // If a numbered item is actually pipe-structured data, keep it as-is.
    if (isPipeStructuredLine(itemBody)) {
      return [line];
    }

    // Only split on explicit separators with surrounding spaces, not on word boundaries
    const parts = itemBody.split(/\s{2,}-\s+|\s+\|\s+/);
    const name = parts[0].trim();
    const fields = parts.slice(1).map((f: string) => f.trim()).filter(Boolean);

    const result = [`${itemNumber}. ${name}`];
    if (fields.length > 0) {
      result.push(...fields.map((field: string) => `   ${field}`));
    }
    result.push("");
    return result;
  });

  return transformedLines
    .join("\n")
    .replace(/(\n\d+\. .+)\n\n(   )/g, "$1\n$2")  // remove blank line between name and first detail
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

function linkifyCatalogIds(content: string): string {
  const urlPattern = /https?:\/\/[^\s<>"]+/gi;
  const segments = content.split(urlPattern);
  const urls = content.match(urlPattern) ?? [];
  const idPattern = /(<[^>]*>)|(?<![/\w\-])(\b[a-f0-9]{32}\b|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?![/\w\-])/gi;

  const linkifiedSegments = segments.map(segment =>
    segment.replace(idPattern, (match, tag, id) => {
      if (tag) return tag;
      const normalizedId = id.replace(/-/g, "");
      return `<a href="#" onclick="window.__sendPrompt('Get catalog item ${normalizedId}'); return false;" style="color:#60a5fa;text-decoration:underline dotted;cursor:pointer;font-family:monospace;font-size:0.95em;" title="Look up catalog item ${normalizedId}">${id}</a>`;
    })
  );

  let rebuilt = "";
  for (let i = 0; i < linkifiedSegments.length; i += 1) {
    rebuilt += linkifiedSegments[i];
    if (i < urls.length) {
      rebuilt += urls[i];
    }
  }

  return rebuilt;
}

function isNoisyChartLine(line: string): boolean {
  const trimmed = line.trim();

  if (!trimmed) {
    return false;
  }

  if (/^\[(pie|bar|line|area)\s+chart\]$/i.test(trimmed)) {
    return true;
  }

  if (/^if you want the actual image file of the .* chart/i.test(trimmed)) {
    return true;
  }

  return false;
}

function extractToolsUsed(result: {
  toolResults?: Array<{ toolName?: string }>;
  steps?: Array<{
    toolCalls?: Array<{ toolName?: string }>;
    toolResults?: Array<{ toolName?: string }>;
  }>;
}): string[] {
  const names = new Set<string>();

  for (const toolResult of result.toolResults ?? []) {
    if (toolResult.toolName) {
      names.add(toolResult.toolName);
    }
  }

  for (const step of result.steps ?? []) {
    for (const toolCall of step.toolCalls ?? []) {
      if (toolCall.toolName) {
        names.add(toolCall.toolName);
      }
    }

    for (const toolResult of step.toolResults ?? []) {
      if (toolResult.toolName) {
        names.add(toolResult.toolName);
      }
    }
  }

  return Array.from(names);
}

async function fetchResourceContext(
  client: Awaited<ReturnType<typeof createMCPClient>>,
  serverUrl: string,
): Promise<string> {
  const now = Date.now();
  const cached = resourceCache.get(serverUrl);
  if (cached && (now - cached.fetchedAt) < RESOURCE_CACHE_TTL_MS) {
    console.log(`[resources] CACHE HIT — skipping 9 network calls`);
    return cached.content;
  }
  console.log(`[resources] CACHE MISS — fetching 8 resources from MCP server...`);

  try {
    const { resources } = await client.listResources();
    if (!resources || resources.length === 0) return "";

    const sections: string[] = [];

    for (const resource of resources) {
      try {
        const result = await client.readResource({ uri: resource.uri });
        for (const content of result.contents) {
          if ("text" in content && typeof content.text === "string") {
            const label = resource.title ?? resource.name ?? resource.uri;
            sections.push(`### ${label}\n${content.text}`);
          }
        }
      } catch {
        // Skip unreadable resources silently
      }
    }

    const result = sections.length === 0 ? "" : `## MCP Resources\n\n${sections.join("\n\n")}`;
    resourceCache.set(serverUrl, { content: result, fetchedAt: Date.now() });
    return result;
  } catch {
    // Server does not support resources — degrade gracefully
    resourceCache.set(serverUrl, { content: "", fetchedAt: Date.now() });
    return "";
  }
}

async function fetchPromptContext(
  client: Awaited<ReturnType<typeof createMCPClient>>,
  serverUrl: string,
): Promise<string> {
  const now = Date.now();
  const cached = promptCache.get(serverUrl);
  if (cached && (now - cached.fetchedAt) < PROMPT_CACHE_TTL_MS) {
    console.log(`[prompts] CACHE HIT — serving from memory`);
    return cached.content;
  }
  console.log(`[prompts] CACHE MISS — fetching from MCP server...`);

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await (client as any).getPrompt({ name: "apcbo_router_prompt" });
     
    const content = result?.messages
      ?.map((m: any) => {
        const c = m.content;
        return typeof c === "string" ? c : (c?.text ?? "");
      })
      .filter(Boolean)
      .join("\n") ?? "";

    promptCache.set(serverUrl, { content, fetchedAt: Date.now() });
    return content;
  } catch {
    // Prompt not available — degrade gracefully
    promptCache.set(serverUrl, { content: "", fetchedAt: Date.now() });
    return "";
  }
}