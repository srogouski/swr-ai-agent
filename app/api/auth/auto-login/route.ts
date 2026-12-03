/**
 * POST /api/auth/auto-login
 *
 * Server-side auto-login using credentials stored in environment variables.
 * Intended for embedded/PoC use only (e.g. Angular admin portal where the
 * host app does not have its own auth flow yet).
 *
 * Only works when DEMO_USERNAME and DEMO_PASSWORD are set.
 * The standalone Next.js app never calls this endpoint.
 */

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { encryptSession, type SessionUser } from "../../../../src/lib/auth-session";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

const EBIZ_BASE_URL =
  process.env.EBIZ_BASE_URL ?? "https://apcapi-usw2.aptechlab.com/eBizGatewayService";

const EBIZ_AUTH_URL = `${EBIZ_BASE_URL}/user/AuthenticateAndGetUser/request`;

const APPLICATION_ID = 64;

const UserStatus = { Active: 1, Inactive: 0, Expired: 2 } as const;

type EBizAuthResponse = {
  StatusCode: number;
  StatusMessage: string;
  UserData?: {
    UserId: number;
    LoginName: string;
    FirstName: string;
    LastName: string;
    OrganizationId: number;
    OrganizationName: string;
    ApplicationMask: number;
    Status: number;
  };
};

export async function POST() {
  const loginName = process.env.DEMO_USERNAME?.trim();
  const password  = process.env.DEMO_PASSWORD?.trim();

  if (!loginName || !password) {
    return NextResponse.json(
      { error: "Auto-login is not configured. Set DEMO_USERNAME and DEMO_PASSWORD." },
      { status: 503 },
    );
  }

  let ebiz: EBizAuthResponse;
  try {
    const res = await fetch(EBIZ_AUTH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ loginName, password, applicationId: APPLICATION_ID }),
    });

    const raw = await res.json() as EBizAuthResponse & { Message?: string };

    if (raw.Message && typeof raw.Message === "string") {
      try {
        ebiz = JSON.parse(raw.Message) as EBizAuthResponse;
      } catch {
        ebiz = raw;
      }
    } else {
      ebiz = raw;
    }
  } catch (err) {
    console.error("eBiz auto-login network error:", err);
    return NextResponse.json(
      { error: "Authentication service unavailable." },
      { status: 503 },
    );
  }

  if (ebiz.StatusCode !== 1 || !ebiz.UserData) {
    console.error("eBiz auto-login failed:", ebiz.StatusMessage);
    return NextResponse.json({ error: "Auto-login failed. Check DEMO_USERNAME / DEMO_PASSWORD." }, { status: 401 });
  }

  const u = ebiz.UserData;

  if (u.Status === UserStatus.Inactive || u.Status === UserStatus.Expired) {
    return NextResponse.json(
      { error: "Auto-login account is inactive or expired." },
      { status: 403 },
    );
  }

  const sessionUser: SessionUser = {
    userId:           u.UserId,
    loginName:        u.LoginName,
    firstName:        u.FirstName,
    lastName:         u.LastName,
    organizationId:   u.OrganizationId,
    organizationName: u.OrganizationName,
    applicationMask:  u.ApplicationMask,
    status:           u.Status,
  };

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
