import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { cookies } from "next/headers";
import { decryptSession } from "../../../src/lib/auth-session";

// ─── Storage backend selection ────────────────────────────────────────────────

const isProduction = process.env.NODE_ENV === "production";
const NAMED_SESSIONS_DIR = path.join(process.cwd(), ".data", "named-sessions");

function getTableName(): string {
  return process.env.DYNAMODB_TABLE ?? "mcp-sessions";
}

// ─── Types ────────────────────────────────────────────────────────────────────

export type NamedSession = {
  id: string;
  name: string;
  savedAt: string;
  serverName: string;
  messageCount: number;
  userId: number;
  userLoginName: string;
  messages: Array<{
    role: string;
    content: string;
    toolsUsed?: string[];
    mcpResults?: unknown[];
  }>;
};

export type NamedSessionSummary = Omit<NamedSession, "messages">;

// ─── Auth helper ──────────────────────────────────────────────────────────────

async function getSessionUser() {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("swr_session");
    if (!sessionCookie?.value) return null;
    return await decryptSession(sessionCookie.value);
  } catch {
    return null;
  }
}

// ─── DynamoDB client (module-scoped singleton — reused across requests) ───────
// FIX: Was previously created fresh on every request, causing connection
// exhaustion and cold-start overhead. Now initialized once at module load.

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand, GetCommand, PutCommand, DeleteCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";

const _dynamoBaseClient = new DynamoDBClient({
  region: process.env.AWS_REGION ?? "us-east-1",
  maxAttempts: 3, // FIX: Built-in exponential backoff for transient errors
});
const dynamoClient = DynamoDBDocumentClient.from(_dynamoBaseClient);

// ─── DynamoDB helpers ─────────────────────────────────────────────────────────

async function getDynamoNamedSessions(userId: number): Promise<NamedSessionSummary[]> {
  // FIX: Was using ScanCommand (full table scan) — replaced with QueryCommand
  // against a GSI on userId for O(result) instead of O(table) reads.
  //
  // Required table setup (add this GSI if not already present):
  //   GSI name: "userId-index"
  //   Partition key: userId (Number)
  //
  // If the GSI doesn't exist yet, the ScanCommand fallback below can be used
  // temporarily, but the GSI should be added ASAP for production reliability.
  try {
    const result = await dynamoClient.send(
      new QueryCommand({
        TableName: getTableName(),
        IndexName: "userId-index",
        KeyConditionExpression: "userId = :uid",
        FilterExpression: "#t = :type",
        ExpressionAttributeNames: { "#t": "type", "#n": "name" }, // FIX: #n is now used in ProjectionExpression
        ExpressionAttributeValues: { ":type": "named-session", ":uid": userId },
        ProjectionExpression: "id, #n, savedAt, serverName, messageCount, userId, userLoginName",
      })
    );
    const items = (result.Items ?? []) as NamedSessionSummary[];
    return items.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  } catch (err: unknown) {
    // If GSI doesn't exist yet, fall back to Scan temporarily
    const isResourceNotFound =
      err instanceof Error && err.name === "ResourceNotFoundException";
    const isIndexMissing =
      err instanceof Error && err.name === "ValidationException" && err.message.includes("index");
    if (isResourceNotFound || isIndexMissing) {
      console.warn("[sessions] userId-index GSI not found, falling back to Scan. Add the GSI to fix this.");
      try {
        const items: NamedSessionSummary[] = [];
        let lastKey: Record<string, unknown> | undefined;
        do {
          const result = await dynamoClient.send(
            new ScanCommand({
              TableName: getTableName(),
              FilterExpression: "#t = :type AND userId = :uid",
              ExpressionAttributeNames: { "#t": "type", "#n": "name" },
              ExpressionAttributeValues: { ":type": "named-session", ":uid": userId },
              ProjectionExpression: "id, #n, savedAt, serverName, messageCount, userId, userLoginName",
              ConsistentRead: true,
              ExclusiveStartKey: lastKey,
            })
          );
          items.push(...(result.Items ?? []) as NamedSessionSummary[]);
          lastKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
        } while (lastKey);
        console.log(`[sessions] Scan fallback returned ${items.length} items for userId=${userId}`);
        return items.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
      } catch (scanErr) {
        console.error("[sessions] Scan fallback failed:", scanErr);
        throw scanErr;
      }
    }
    console.error("[sessions] getDynamoNamedSessions query failed:", err);
    throw err;
  }
}

async function getDynamoNamedSession(userId: number, id: string): Promise<NamedSession | null> {
  const result = await dynamoClient.send(
    new GetCommand({
      TableName: getTableName(),
      Key: { id },
    })
  );
  const item = result.Item as NamedSession | undefined;
  if (!item || (item as unknown as Record<string, unknown>)["type"] !== "named-session") return null;

  // FIX: Enforce ownership at the read level (userId param was previously unused)
  if (item.userId && userId && item.userId !== userId) return null;

  return item;
}

async function putDynamoNamedSession(session: NamedSession, isNew = false): Promise<void> {
  // Strip mcpResults from messages before writing — they contain raw tool API
  // responses (images, large HTML) that easily exceed DynamoDB's 400KB item limit.
  // The formatted content field already has everything needed for context restoration.
  const sessionToWrite: NamedSession = {
    ...session,
    messages: session.messages.map(m => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { mcpResults: _dropped, ...rest } = m as typeof m & { mcpResults?: unknown };
      return rest as typeof m;
    }),
  };

  // FIX: For new sessions, add ConditionExpression to prevent silent overwrites
  // on duplicate IDs (e.g. double-click race condition).
  await dynamoClient.send(
    new PutCommand({
      TableName: getTableName(),
      Item: { ...sessionToWrite, type: "named-session" },
      // No TTL — named sessions live forever until explicitly deleted by the user.
      // Think of them like Claude projects — you would never want these to disappear.
      // Only unnamed chat sessions get a 7-day TTL via session-store.ts.
      ...(isNew ? { ConditionExpression: "attribute_not_exists(id)" } : {}),
    })
  );
}

async function deleteDynamoNamedSession(userId: number, id: string): Promise<void> {
  // FIX: Added ConditionExpression to enforce ownership — previously userId was
  // accepted but never used, allowing any authenticated user to delete any session.
  await dynamoClient.send(
    new DeleteCommand({
      TableName: getTableName(),
      Key: { id },
      ConditionExpression: "userId = :uid",
      ExpressionAttributeValues: { ":uid": userId },
    })
  );
}

// ─── File helpers (local dev) ─────────────────────────────────────────────────

function getUserSessionDir(userId?: number): string {
  const folder = userId ? String(userId) : "anonymous";
  return path.join(NAMED_SESSIONS_DIR, folder);
}

async function getFileNamedSessions(userId?: number): Promise<NamedSessionSummary[]> {
  const userDir = getUserSessionDir(userId);
  await fs.mkdir(userDir, { recursive: true });
  const files = await fs.readdir(userDir);
  const sessions: NamedSessionSummary[] = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    try {
      const raw = await fs.readFile(path.join(userDir, file), "utf-8");
      const session = JSON.parse(raw) as NamedSession;
      sessions.push({
        id: session.id,
        name: session.name,
        savedAt: session.savedAt,
        serverName: session.serverName,
        messageCount: session.messageCount,
        userId: session.userId,
        userLoginName: session.userLoginName,
      });
    } catch { /* skip corrupt files */ }
  }
  return sessions.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
}

async function getFileNamedSession(userId: number | undefined, id: string): Promise<NamedSession | null> {
  const userDir = getUserSessionDir(userId);
  const safeId = path.basename(id);
  try {
    const raw = await fs.readFile(path.join(userDir, `${safeId}.json`), "utf-8");
    return JSON.parse(raw) as NamedSession;
  } catch {
    return null;
  }
}

async function putFileNamedSession(session: NamedSession): Promise<void> {
  const userDir = getUserSessionDir(session.userId);
  await fs.mkdir(userDir, { recursive: true });
  const safeId = path.basename(session.id);
  await fs.writeFile(
    path.join(userDir, `${safeId}.json`),
    JSON.stringify(session, null, 2),
    "utf-8"
  );
}

async function deleteFileNamedSession(userId: number | undefined, id: string): Promise<void> {
  const userDir = getUserSessionDir(userId);
  const safeId = path.basename(id);
  await fs.unlink(path.join(userDir, `${safeId}.json`));
}

/** 401 when the login cookie is missing or expired, so the UI can ask the user to sign in again. */
function unauthorized() {
  return NextResponse.json({ error: "Not signed in or session expired. Please sign in again." }, { status: 401 });
}

// ─── GET /api/sessions — list saved sessions for the logged-in user ───────────
export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) return unauthorized();
    const sessions = isProduction
      ? await getDynamoNamedSessions(sessionUser?.userId ?? 0)
      : await getFileNamedSessions(sessionUser?.userId);
    return NextResponse.json({ sessions });
  } catch (err) {
    console.error("[sessions] GET /api/sessions failed:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

// ─── POST /api/sessions — save a new named session ────────────────────────────
export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) return unauthorized();
    const body = await request.json() as {
      name: string;
      serverName: string;
      messages: NamedSession["messages"];
    };

    if (!body.name?.trim()) {
      return NextResponse.json({ error: "Session name is required." }, { status: 400 });
    }

    const id = `named-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const session: NamedSession = {
      id,
      name: body.name.trim(),
      savedAt: new Date().toISOString(),
      serverName: body.serverName ?? "",
      messageCount: body.messages?.length ?? 0,
      userId: sessionUser?.userId ?? 0,
      userLoginName: sessionUser?.loginName ?? "anonymous",
      messages: (body.messages ?? []).map(m => ({
        role: m.role,
        content: m.content,
        ...(m.toolsUsed?.length ? { toolsUsed: m.toolsUsed } : {}),
        ...(m.mcpResults?.length ? { mcpResults: m.mcpResults } : {}), // FIX: mcpResults was silently dropped
      })),
    };

    if (isProduction) {
      console.log(`[sessions] POST saving session id=${id} userId=${session.userId} name="${session.name}"`);
      await putDynamoNamedSession(session, true);
    } else {
      await putFileNamedSession(session);
    }

    return NextResponse.json({ session: { ...session, messages: undefined } });
  } catch (err) {
    // FIX: Surface ConditionalCheckFailedException as a meaningful 409 error
    if (err instanceof Error && err.name === "ConditionalCheckFailedException") {
      return NextResponse.json({ error: "A session with this ID already exists." }, { status: 409 });
    }
    console.error("[sessions] POST /api/sessions failed:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

// ─── DELETE /api/sessions?id=xxx ──────────────────────────────────────────────
export async function DELETE(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) return unauthorized();
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Session ID is required." }, { status: 400 });

    if (isProduction) {
      await deleteDynamoNamedSession(sessionUser?.userId ?? 0, id);
    } else {
      await deleteFileNamedSession(sessionUser?.userId, id);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    // FIX: Surface ownership violation as 403 instead of 500
    if (err instanceof Error && err.name === "ConditionalCheckFailedException") {
      return NextResponse.json({ error: "Unauthorized or session not found." }, { status: 403 });
    }
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

// ─── PUT /api/sessions?id=xxx — overwrite an existing session ─────────────────
export async function PUT(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) return unauthorized();
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Session ID is required." }, { status: 400 });

    const existing = isProduction
      ? await getDynamoNamedSession(sessionUser?.userId ?? 0, id)
      : await getFileNamedSession(sessionUser?.userId, id);

    if (!existing) return NextResponse.json({ error: "Session not found." }, { status: 404 });

    if (existing.userId && sessionUser?.userId && existing.userId !== sessionUser.userId) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 403 });
    }

    const body = await request.json() as {
      name: string;
      serverName: string;
      messages: NamedSession["messages"];
    };

    const updated: NamedSession = {
      ...existing,
      name: body.name?.trim() || existing.name,
      savedAt: new Date().toISOString(),
      serverName: body.serverName ?? existing.serverName,
      messageCount: body.messages?.length ?? existing.messageCount,
      messages: (body.messages ?? existing.messages).map((m: { role: string; content: string; toolsUsed?: string[]; mcpResults?: unknown[] }) => ({
        role: m.role,
        content: m.content,
        ...(m.toolsUsed?.length ? { toolsUsed: m.toolsUsed } : {}),
        ...(m.mcpResults?.length ? { mcpResults: m.mcpResults } : {}), // FIX: mcpResults was silently dropped
      })),
    };

    if (isProduction) {
      await putDynamoNamedSession(updated, false); // isNew=false — no condition check on update
    } else {
      await putFileNamedSession(updated);
    }

    return NextResponse.json({ session: { ...updated, messages: undefined } });
  } catch (err) {
    console.error("[sessions] PUT /api/sessions failed:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

// ─── PATCH /api/sessions?id=xxx — load a session (returns full messages) ──────
export async function PATCH(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) return unauthorized();
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Session ID is required." }, { status: 400 });

    const session = isProduction
      ? await getDynamoNamedSession(sessionUser?.userId ?? 0, id)
      : await getFileNamedSession(sessionUser?.userId, id);

    if (!session) return NextResponse.json({ error: "Session not found." }, { status: 404 });

    if (session.userId && sessionUser?.userId && session.userId !== sessionUser.userId) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 403 });
    }

    return NextResponse.json({ session });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}