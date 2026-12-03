import "dotenv/config";

import { createMCPClient } from "@ai-sdk/mcp";
import { getLanguageModel } from "./lib/llm.js";
import { generateText } from "ai";
import { listServers, loadServerRegistry, pickServerConfig } from "./lib/server-registry.js";

const TOOL_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;
const MCP_ACCEPT_HEADER = "application/json, text/event-stream";
const MCP_REQUEST_TIMEOUT_MS = Number.parseInt(process.env.MCP_REQUEST_TIMEOUT_MS ?? "30000", 10);

const cliArgs = parseCliArgs(process.argv.slice(2));
const serverRegistry = await loadServerRegistry();

if (cliArgs.listServers) {
  printServers(serverRegistry);
  process.exit(0);
}

const selectedServer = pickServerConfig(serverRegistry, cliArgs.serverName);
const prompt = cliArgs.prompt;

console.log(`Using server: ${selectedServer.name} (${selectedServer.config.transport}) ${selectedServer.config.url}`);

const client = await withTimeout(
  createMCPClient({
    transport: {
      type: selectedServer.config.transport,
      url: selectedServer.config.url,
      headers: {
        Accept: MCP_ACCEPT_HEADER,
        ...(selectedServer.config.headers ?? {}),
      },
    },
  }),
  MCP_REQUEST_TIMEOUT_MS,
  `Timed out connecting to ${selectedServer.name} after ${MCP_REQUEST_TIMEOUT_MS}ms`
);

try {
  const rawTools = await withTimeout(
    client.tools(),
    MCP_REQUEST_TIMEOUT_MS,
    `Timed out loading tools from ${selectedServer.name} after ${MCP_REQUEST_TIMEOUT_MS}ms`
  );
  const { tools, renamedTools } = normalizeToolNames(rawTools);
  const toolNames = Object.keys(tools);

  if (toolNames.length === 0) {
    console.log("Connected to MCP server, but no tools were exposed.");
  } else {
    console.log(`Connected to MCP server with tools: ${toolNames.join(", ")}`);
    if (renamedTools.length > 0) {
      const renames = renamedTools.map(item => `${item.from} -> ${item.to}`).join(", ");
      console.log(`Renamed invalid tool names for model compatibility: ${renames}`);
    }
  }

  if (!prompt) {
    console.log("No prompt provided. Pass a prompt after the script to run a model call.");
    process.exit(0);
  }

  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is required to run model calls.");
  }

  const model = process.env.OPENAI_MODEL ?? "gpt-4.1-mini";
  const result = await generateText({
    model: getLanguageModel(model),
    tools,
    prompt,
  });

  console.log("\nModel response:\n");
  console.log(result.text);
} finally {
  await client.close();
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

function parseCliArgs(args: string[]): { listServers: boolean; serverName?: string; prompt: string } {
  let listServers = false;
  let serverName: string | undefined;
  const promptParts: string[] = [];

  for (let i = 0; i < args.length; i += 1) {
    const current = args[i];

    if (current === "--list-servers") {
      listServers = true;
      continue;
    }

    if (current === "--server") {
      const next = args[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--server requires a server name. Example: --server local-http");
      }
      serverName = next;
      i += 1;
      continue;
    }

    promptParts.push(current);
  }

  return {
    listServers,
    serverName,
    prompt: promptParts.join(" ").trim(),
  };
}

function printServers(registry: Awaited<ReturnType<typeof loadServerRegistry>>): void {
  const servers = listServers(registry);

  if (servers.length === 0) {
    console.log("No servers configured.");
    return;
  }

  console.log("Configured MCP servers:");
  for (const server of servers) {
    const marker = server.isDefault ? " (default)" : "";
    console.log(`- ${server.name}${marker}: [${server.transport}] ${server.url}`);
  }
}

function normalizeToolNames(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sourceTools: Record<string, any>,
): {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools: Record<string, any>;
  renamedTools: Array<{ from: string; to: string }>;
} {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const normalized: Record<string, any> = {};
  const usedNames = new Set<string>();
  const renamedTools: Array<{ from: string; to: string }> = [];

  for (const [name, def] of Object.entries(sourceTools)) {
    const normalizedName = toUniqueValidToolName(name, usedNames);
    normalized[normalizedName] = def;
    if (normalizedName !== name) {
      renamedTools.push({ from: name, to: normalizedName });
    }
  }

  return { tools: normalized, renamedTools };
}

function toUniqueValidToolName(rawName: string, usedNames: Set<string>): string {
  const base = sanitizeToolName(rawName);
  let candidate = base;
  let suffix = 2;

  while (usedNames.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }

  usedNames.add(candidate);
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