/**
 * POST /api/chat/restore
 *
 * Called when a user loads a named session from the sidebar.
 * Saves the loaded messages into a new chat session in DynamoDB
 * and returns the sessionId so the AI has full conversation context
 * for any follow-up prompts.
 *
 * Without this, loading a named session restores the UI messages
 * but the AI starts fresh with no memory of the conversation.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { decryptSession } from "../../../../src/lib/auth-session";
import {
  getOrCreateSession,
  appendMessage,
  saveSession,
  type ChatRole,
} from "../../../../src/lib/session-store";

type RestoreMessage = {
  role: string;
  content: string;
};

type RestoreRequestBody = {
  messages?: RestoreMessage[];
  serverName?: string;
};

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as RestoreRequestBody;
    const messages = body.messages ?? [];
    const serverName = body.serverName ?? "";

    if (messages.length === 0) {
      return NextResponse.json({ error: "No messages to restore." }, { status: 400 });
    }

    // Get the logged-in user for session ownership
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("swr_session");
    const sessionUser = sessionCookie?.value
      ? await decryptSession(sessionCookie.value)
      : null;

    if (!sessionUser) {
      return NextResponse.json({ error: "Not signed in or session expired. Please sign in again." }, { status: 401 });
    }

    // Create a brand new chat session stamped with the user's identity
    const session = await getOrCreateSession(
      undefined, // always create new — never reuse
      sessionUser?.userId,
      sessionUser?.loginName,
    );

    session.serverName = serverName;

    // Replay all messages from the named session into the new chat session.
    // This gives the AI full conversation history when the user sends their
    // next prompt — exactly as if they had never left the conversation.
    for (const msg of messages) {
      const role = (msg.role === "assistant" ? "assistant" : "user") as ChatRole;
      appendMessage(session, role, msg.content);
    }

    // Persist to DynamoDB (production) or file (local dev)
    await saveSession(session);

    return NextResponse.json({ sessionId: session.id }, { status: 200 });

  } catch (err) {
    console.error("/api/chat/restore error:", err);
    return NextResponse.json(
      { error: "Failed to restore session." },
      { status: 500 },
    );
  }
}
