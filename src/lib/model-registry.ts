import { getBaseUrl } from "./llm";

type OpenAIModelListResponse = {
  data?: Array<{ id?: string }>;
};

export type ModelOption = {
  id: string;
  label: string;
  description: string;
};

const DEFAULT_MODELS = [
  "gpt-4.1-mini",
  "gpt-4.1",
  "gpt-4o",
  "gpt-5.1",
  "gpt-5.2",
  "gpt-5.2-codex",
  "gpt-5.3-codex",
  "gpt-5.4-mini",
  "gpt-5.4",
];

const DISCOVERY_CACHE_TTL_MS = 5 * 60 * 1000;
let discoveryCache: { models: string[]; fetchedAt: number } | null = null;

const EXCLUDED_MODEL_KEYWORDS = [
  "transcribe",
  "tts",
  "audio",
  "image",
  "vision-preview",
  "realtime",
  "omni-moderation",
  "moderation",
  "embedding",
  "search",
];

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function parseCsvModels(value: string | undefined): string[] {
  if (!value) return [];
  return unique(value.split(",").map(v => v.trim()).filter(Boolean));
}

function humanizeModelId(modelId: string): string {
  return modelId
    .split("-")
    .map(part => {
      if (/^gpt$/i.test(part)) return "GPT";
      if (/^o\d+$/i.test(part)) return part.toUpperCase();
      if (/^\d+(\.\d+)*$/i.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(" ");
}

function describeModel(modelId: string): string {
  if (modelId.includes("codex")) return "Code optimized";
  if (modelId.includes("mini")) return "Fast";
  if (/^gpt-5/i.test(modelId)) return "Most capable";
  return "Available";
}

function isToolCapableChatModel(modelId: string): boolean {
  if (!modelId.startsWith("gpt-")) return false;
  const normalized = modelId.toLowerCase();
  return !EXCLUDED_MODEL_KEYWORDS.some(keyword => normalized.includes(keyword));
}

async function discoverModelsFromOpenAI(): Promise<string[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return [];

  const now = Date.now();
  if (discoveryCache && now - discoveryCache.fetchedAt < DISCOVERY_CACHE_TTL_MS) {
    return discoveryCache.models;
  }

  try {
    const response = await fetch("https://api.openai.com/v1/models", {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return [];
    }

    const payload = (await response.json()) as OpenAIModelListResponse;
    const discovered = unique(
      (payload.data ?? [])
        .map(model => model.id?.trim() ?? "")
        .filter(isToolCapableChatModel),
    ).sort((a, b) => a.localeCompare(b));

    discoveryCache = { models: discovered, fetchedAt: now };
    return discovered;
  } catch {
    return [];
  }
}

export async function getAllowedModelIds(): Promise<string[]> {
  // Custom OpenAI-compatible provider: model IDs are provider-specific, so only
  // use the ones configured explicitly instead of OpenAI discovery/defaults.
  if (getBaseUrl()) {
    const configured = parseCsvModels(process.env.OPENAI_MODELS);
    const defaultModelId = (process.env.OPENAI_MODEL ?? "").trim();
    return unique(defaultModelId ? [defaultModelId, ...configured] : configured);
  }

  const fromEnv = parseCsvModels(process.env.OPENAI_MODELS);
  const discovered = fromEnv.length > 0 ? fromEnv : await discoverModelsFromOpenAI();
  const fallback = discovered.length > 0 ? discovered : DEFAULT_MODELS;
  const defaultModel = (process.env.OPENAI_MODEL ?? "").trim();

  return unique(defaultModel ? [defaultModel, ...fallback] : fallback);
}

export async function getModelOptions(): Promise<ModelOption[]> {
  const modelIds = await getAllowedModelIds();
  return modelIds.map(id => ({
    id,
    label: humanizeModelId(id),
    description: describeModel(id),
  }));
}
