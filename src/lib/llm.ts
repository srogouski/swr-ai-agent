/**
 * src/lib/llm.ts
 *
 * Builds the language model used for chat.
 *
 * By default this talks to OpenAI. Set OPENAI_BASE_URL to use any
 * OpenAI-compatible provider instead (Gemini, Groq, Ollama, Azure, etc.).
 * Custom providers are called through the Chat Completions API, which is the
 * part of the OpenAI protocol they all support.
 *
 * .env examples:
 *   # Google Gemini (free tier)
 *   OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
 *   OPENAI_API_KEY=<gemini api key>
 *   OPENAI_MODEL=gemini-2.5-flash
 *
 *   # Groq (free tier)
 *   OPENAI_BASE_URL=https://api.groq.com/openai/v1
 *   OPENAI_API_KEY=<groq api key>
 *   OPENAI_MODEL=openai/gpt-oss-120b
 */

import { createOpenAI, openai } from "@ai-sdk/openai";

export function getBaseUrl(): string | undefined {
  const url = process.env.OPENAI_BASE_URL?.trim();
  return url ? url.replace(/\/+$/, "") : undefined;
}

export function getLanguageModel(modelId: string) {
  const baseURL = getBaseUrl();
  if (!baseURL) return openai(modelId);

  const provider = createOpenAI({ baseURL, apiKey: process.env.OPENAI_API_KEY });
  return provider.chat(modelId);
}
