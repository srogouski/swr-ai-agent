/**
 * src/lib/llm.ts
 *
 * Builds the language model used for chat.
 *
 * By default this talks to OpenAI. Set OPENAI_BASE_URL to use another provider:
 *
 *  - Google Gemini (base URL contains generativelanguage.googleapis.com):
 *    uses the native Google provider. Gemini's OpenAI-compatibility layer does
 *    not round-trip the "thought signatures" that Gemini 3 models require for
 *    tool calling, so the native provider is used instead.
 *  - Anything else (Groq, Ollama, Azure, etc.): any OpenAI-compatible endpoint,
 *    called through the Chat Completions API.
 *
 * The API key is always read from OPENAI_API_KEY.
 *
 * .env examples:
 *   # Google Gemini (free tier)
 *   OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
 *   OPENAI_API_KEY=<gemini api key>
 *   OPENAI_MODEL=gemini-3.1-flash-lite
 *
 *   # Groq (free tier)
 *   OPENAI_BASE_URL=https://api.groq.com/openai/v1
 *   OPENAI_API_KEY=<groq api key>
 *   OPENAI_MODEL=openai/gpt-oss-120b
 */

import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI, openai } from "@ai-sdk/openai";

export function getBaseUrl(): string | undefined {
  const url = process.env.OPENAI_BASE_URL?.trim();
  return url ? url.replace(/\/+$/, "") : undefined;
}

export function getLanguageModel(modelId: string) {
  const baseURL = getBaseUrl();
  if (!baseURL) return openai(modelId);

  const apiKey = process.env.OPENAI_API_KEY;

  if (baseURL.includes("generativelanguage.googleapis.com")) {
    return createGoogleGenerativeAI({ apiKey })(modelId);
  }

  return createOpenAI({ baseURL, apiKey }).chat(modelId);
}
