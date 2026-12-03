/**
 * POST /api/auth/auto-login
 *
 * Server-side auto-login using credentials stored in environment variables.
 * Intended for embedded/PoC use only.
 *
 * Only works when DEMO_USERNAME and DEMO_PASSWORD are set. They are validated
 * through src/lib/auth-provider.ts (PLACEHOLDER until the final authentication
 * plan is determined).
 * The standalone Next.js app never calls this endpoint.
 */

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { encryptSession } from "../../../../src/lib/auth-session";
import { authenticate } from "../../../../src/lib/auth-provider";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

export async function POST() {
  const loginName = process.env.DEMO_USERNAME?.trim();
  const password  = process.env.DEMO_PASSWORD?.trim();

  if (!loginName || !password) {
    return NextResponse.json(
      { error: "Auto-login is not configured. Set DEMO_USERNAME and DEMO_PASSWORD." },
      { status: 503 },
    );
  }

  const result = await authenticate(loginName, password);

  if (!result.ok) {
    if (result.reason === "not_configured") {
      return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
    }
    return NextResponse.json({ error: "Auto-login failed. Check DEMO_USERNAME / DEMO_PASSWORD." }, { status: 401 });
  }

  const sessionUser = result.user;
  const token = await encryptSession(sessionUser);
  const cookieStore = await cookies();
  cookieStore.set("eap_session", token, {
    httpOnly: true,
    secure: false,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8,
  });

  return NextResponse.json({ user: sessionUser }, { status: 200 });
}
