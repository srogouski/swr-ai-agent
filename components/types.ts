export type ServerSummary = {
  name: string;
  transport: "sse" | "http";
  url: string;
  isDefault: boolean;
};

export type ApiServersResponse = {
  defaultServer?: string;
  servers: ServerSummary[];
};

export type ModelOption = {
  id: string;
  label: string;
  description: string;
};

export type ApiModelsResponse = {
  defaultModel?: string;
  models: ModelOption[];
};

export type McpResult = {
  toolName: string;
  input: unknown;
  output: unknown;
};

export type UIMessage = {
  role: "user" | "assistant";
  content: string;
  toolsUsed?: string[];
  mcpResults?: McpResult[];
};

export type NamedSessionSummary = {
  id: string;
  name: string;
  savedAt: string;
  serverName: string;
  messageCount: number;
};

export type CountSeries = {
  label: string;
  value: number;
};

export type ChartType = "bar" | "pie" | "line" | "area";

export type PieValueLabelProps = {
  cx?: number;
  cy?: number;
  midAngle?: number;
  innerRadius?: number;
  outerRadius?: number;
  value?: number | string;
};

export const TOOL_COLORS = [
  { bg: "#eff6ff", border: "#bfdbfe", text: "#1d4ed8", dot: "#2563eb" },
  { bg: "#f0fdf4", border: "#bbf7d0", text: "#15803d", dot: "#16a34a" },
  { bg: "#fdf4ff", border: "#e9d5ff", text: "#7e22ce", dot: "#7c3aed" },
  { bg: "#fff7ed", border: "#fed7aa", text: "#c2410c", dot: "#ea580c" },
  { bg: "#fef2f2", border: "#fecaca", text: "#b91c1c", dot: "#dc2626" },
  { bg: "#f0fdfa", border: "#99f6e4", text: "#0f766e", dot: "#0d9488" },
];
