/**
 * GET /api/auth/me
 * Returns the current logged-in user from the HttpOnly session cookie.
 * Called by AuthContext on every page load to restore session state.
 */

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { decryptSession } from "../../../../src/lib/auth-session";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("eap_session");

    if (!sessionCookie?.value) {
      return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    }

    const user = await decryptSession(sessionCookie.value);
    if (!user) {
      return NextResponse.json({ error: "Session expired. Please sign in again." }, { status: 401 });
    }

    return NextResponse.json({ user }, { status: 200 });
  } catch (err) {
    console.error("/api/auth/me error:", err);
    return NextResponse.json({ error: "Session error." }, { status: 401 });
  }
}
