import { access, readFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";

export type MCPTransportType = "sse" | "http";

export type ServerConfig = {
  transport: MCPTransportType;
  url: string;
  headers?: Record<string, string>;
};

export type ServerRegistry = {
  defaultServer?: string;
  servers: Record<string, ServerConfig>;
};

export async function loadServerRegistry(): Promise<ServerRegistry> {
  const filePath = path.resolve(process.cwd(), "mcp.servers.json");

  if (await exists(filePath)) {
    const raw = await readFile(filePath, "utf8");
    return parseServerRegistry(raw, filePath);
  }

  if (process.env.MCP_SERVERS_JSON) {
    return parseServerRegistry(process.env.MCP_SERVERS_JSON, "MCP_SERVERS_JSON");
  }

  return {
    defaultServer: "env-default",
    servers: {
      "env-default": parseEnvServerConfig(),
    },
  };
}

export function pickServerConfig(
  registry: ServerRegistry,
  requestedName?: string,
): { name: string; config: ServerConfig } {
  const availableNames = Object.keys(registry.servers);

  if (availableNames.length === 0) {
    throw new Error("No servers configured. Add mcp.servers.json or set .env values.");
  }

  if (requestedName) {
    const chosen = registry.servers[requestedName];
    if (!chosen) {
      throw new Error(`Server '${requestedName}' not found. Run with --list-servers to view options.`);
    }
    return { name: requestedName, config: chosen };
  }

  const defaultName = registry.defaultServer && registry.servers[registry.defaultServer]
    ? registry.defaultServer
    : availableNames[0];

  return { name: defaultName, config: registry.servers[defaultName] };
}

export function listServers(registry: ServerRegistry): Array<{
  name: string;
  transport: MCPTransportType;
  url: string;
  isDefault: boolean;
}> {
  return Object.entries(registry.servers).map(([name, config]) => ({
    name,
    transport: config.transport,
    url: config.url,
    isDefault: registry.defaultServer === name,
  }));
}

function parseServerRegistry(raw: string, filePath: string): ServerRegistry {
  const parsed = JSON.parse(raw) as unknown;

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid server registry in ${filePath}. Expected a JSON object.`);
  }

  const record = parsed as Record<string, unknown>;
  const serversRaw = record.servers;

  if (!serversRaw || typeof serversRaw !== "object" || Array.isArray(serversRaw)) {
    throw new Error(`Invalid server registry in ${filePath}. 'servers' must be an object.`);
  }

  const servers: Record<string, ServerConfig> = {};
  for (const [name, config] of Object.entries(serversRaw)) {
    servers[name] = parseServerConfig(config, `servers.${name}`);
  }

  const defaultServer = typeof record.defaultServer === "string" ? record.defaultServer : undefined;

  if (defaultServer && !servers[defaultServer]) {
    throw new Error(`defaultServer '${defaultServer}' is not present in 'servers'.`);
  }

  return {
    defaultServer,
    servers,
  };
}

function parseServerConfig(raw: unknown, label: string): ServerConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`Invalid ${label}. Expected an object.`);
  }

  const config = raw as Record<string, unknown>;
  const transport = parseTransportType(asString(config.transport, `${label}.transport`));
  const url = asString(config.url, `${label}.url`);
  const headers = parseHeadersObject(config.headers, `${label}.headers`);

  return {
    transport,
    url,
    headers,
  };
}

function parseEnvServerConfig(): ServerConfig {
  const mcpTransport = parseTransportType(process.env.MCP_TRANSPORT);
  const mcpServerUrl = process.env.MCP_SERVER_URL;
  const mcpHeaders = parseHeaders(process.env.MCP_HEADERS_JSON);

  if (!mcpServerUrl) {
    throw new Error("MCP_SERVER_URL is required. Set it in your .env file.");
  }

  return {
    transport: mcpTransport,
    url: mcpServerUrl,
    headers: mcpHeaders,
  };
}

function parseTransportType(rawType: string | undefined): MCPTransportType {
  if (!rawType) {
    return "sse";
  }

  const normalized = rawType.toLowerCase();

  if (normalized === "sse" || normalized === "http") {
    return normalized;
  }

  throw new Error("MCP_TRANSPORT must be either 'sse' or 'http'.");
}

function parseHeadersObject(rawHeaders: unknown, label: string): Record<string, string> | undefined {
  if (rawHeaders === undefined) {
    return undefined;
  }

  if (!rawHeaders || typeof rawHeaders !== "object" || Array.isArray(rawHeaders)) {
    throw new Error(`${label} must be an object of string values.`);
  }

  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (typeof value !== "string") {
      throw new Error(`${label}.${key} must be a string.`);
    }
    result[key] = value;
  }

  return result;
}

function parseHeaders(rawHeaders: string | undefined): Record<string, string> | undefined {
  if (!rawHeaders) {
    return undefined;
  }

  const parsed = JSON.parse(rawHeaders) as unknown;

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("MCP_HEADERS_JSON must be a JSON object of string values.");
  }

  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "string") {
      throw new Error(`MCP_HEADERS_JSON value for '${key}' must be a string.`);
    }
  }

  return parsed as Record<string, string>;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}
