/**
 * POST /api/auth/login
 *
 * Validates credentials through src/lib/auth-provider.ts (PLACEHOLDER until the
 * final authentication plan is determined).
 * Sets a secure HttpOnly session cookie on success — JWT never touches the browser.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { encryptSession } from "../../../../src/lib/auth-session";
import { authenticate } from "../../../../src/lib/auth-provider";

// Handle CORS preflight sent by browsers before cross-origin POST requests
export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

export async function POST(request: NextRequest) {
  try {
    const { loginName, password } = (await request.json()) as {
      loginName?: string;
      password?: string;
    };

    if (!loginName?.trim() || !password?.trim()) {
      return NextResponse.json(
        { error: "Please enter a valid username and password." },
        { status: 400 },
      );
    }

    const result = await authenticate(loginName.trim(), password);

    if (!result.ok) {
      if (result.reason === "not_configured") {
        return NextResponse.json(
          { error: "Authentication is not configured. Set AUTH_PLACEHOLDER_USERNAME and AUTH_PLACEHOLDER_PASSWORD." },
          { status: 503 },
        );
      }
      return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
    }

    const sessionUser = result.user;
    const token = await encryptSession(sessionUser);
    const cookieStore = await cookies();
    cookieStore.set("eap_session", token, {
      httpOnly: true,
      //secure: process.env.NODE_ENV === "production",
      secure: false,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    });

    return NextResponse.json({ user: sessionUser }, { status: 200 });

  } catch (err) {
    console.error("/api/auth/login error:", err);
    return NextResponse.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 },
    );
  }
}
