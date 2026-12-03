import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
  createdAt: string;
};

export type ChatSession = {
  id: string;
  userId?: number;          // eAP user ID — scopes session to a specific user
  userLoginName?: string;   // for display/debug purposes
  serverName?: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
};

// ─── Storage backend selection ───────────────────────────────────────────────

const isProduction = process.env.NODE_ENV === "production";

// ─── DynamoDB client (module-scoped singleton — reused across requests) ───────
// FIX: Was previously created fresh on every request inside getDynamoClient(),
// causing connection exhaustion and cold-start overhead on every message.

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

const dynamoClient = DynamoDBDocumentClient.from(
  new DynamoDBClient({
    region: process.env.AWS_REGION ?? "us-east-1",
    maxAttempts: 3, // FIX: Built-in exponential backoff for transient errors
  })
);

function getTableName(): string {
  return process.env.DYNAMODB_TABLE ?? "mcp-sessions";
}

// ─── Public API ──────────────────────────────────────────────────────────────

export async function getOrCreateSession(
  sessionId?: string,
  userId?: number,
  userLoginName?: string,
): Promise<ChatSession> {
  if (sessionId) {
    const existing = await getSession(sessionId);
    // Only return the existing session if it belongs to the same user
    if (existing) {
      if (!existing.userId || existing.userId === userId) {
        return existing;
      }
      // Session belongs to a different user — create a new one
    }
  }

  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    userId,
    userLoginName,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export async function getSession(sessionId: string): Promise<ChatSession | null> {
  return isProduction
    ? getDynamoSession(sessionId)
    : getFileSession(sessionId);
}

// FIX: appendMessage no longer mutates the session in place — returns a new
// object to avoid subtle state bugs in concurrent/serverless environments.
export function appendMessage(session: ChatSession, role: ChatRole, content: string): ChatSession {
  const now = new Date().toISOString();
  return {
    ...session,
    messages: [...session.messages, { role, content, createdAt: now }],
    updatedAt: now,
  };
}

export async function saveSession(session: ChatSession): Promise<void> {
  return isProduction
    ? saveDynamoSession(session)
    : saveFileSession(session);
}

export function buildConversationPrompt(messages: ChatMessage[]): string {
  if (messages.length === 0) return "";
  return messages
    .map(m => `${m.role.toUpperCase()}: ${m.content}`)
    .join("\n\n");
}

// ─── File storage (local dev) ─────────────────────────────────────────────────

const dataDir = path.resolve(process.cwd(), ".data", "sessions");

function getSessionFilePath(sessionId: string): string {
  return path.resolve(dataDir, `${sessionId}.json`);
}

async function getFileSession(sessionId: string): Promise<ChatSession | null> {
  try {
    const raw = await readFile(getSessionFilePath(sessionId), "utf8");
    const parsed = JSON.parse(raw) as ChatSession;
    if (!parsed || typeof parsed !== "object" || parsed.id !== sessionId || !Array.isArray(parsed.messages)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function saveFileSession(session: ChatSession): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  await writeFile(getSessionFilePath(session.id), JSON.stringify(session, null, 2), "utf8");
}

// ─── DynamoDB storage (production) ───────────────────────────────────────────

async function getDynamoSession(sessionId: string): Promise<ChatSession | null> {
  // FIX: Was silently catching ALL errors and returning null, causing
  // getOrCreateSession to silently create a new empty session on any
  // DynamoDB failure (throttling, credentials, wrong table, etc.),
  // which made conversation history appear "lost" in production.
  // Now distinguishes between "not found" (null) and real errors (throws).
  try {
    const result = await dynamoClient.send(
      new GetCommand({
        TableName: getTableName(),
        Key: { id: sessionId },
      })
    );

    const item = result.Item;
    if (!item || item.id !== sessionId || !Array.isArray(item.messages)) {
      return null; // Legitimately not found
    }

    return item as ChatSession;
  } catch (err) {
    // Re-throw so the caller knows something went wrong rather than
    // silently starting a fresh session and losing history.
    console.error("[session-store] getDynamoSession error:", err);
    throw err;
  }
}

async function saveDynamoSession(session: ChatSession): Promise<void> {
  // TTL: 7 days from now (DynamoDB expects epoch seconds).
  // Ensure the DynamoDB table has TTL enabled on the "ttl" attribute
  // in the AWS console, otherwise this field is stored but never acted on.
  const ttl = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;

  // FIX: Added try/catch with logging so save failures surface clearly
  // instead of propagating as an unhandled rejection up the call stack.
  try {
    await dynamoClient.send(
      new PutCommand({
        TableName: getTableName(),
        Item: { ...session, ttl },
      })
    );
  } catch (err) {
    console.error("[session-store] saveDynamoSession error:", err);
    throw err;
  }
}