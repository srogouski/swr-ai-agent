/**
 * POST /api/auth/login
 *
 * Calls eBiz AuthenticateAndGetUser with the user's credentials.
 * Mirrors the eAP Admin loginPage.cs status checks (Inactive / Expired / Active).
 * Sets a secure HttpOnly session cookie on success — JWT never touches the browser.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { encryptSession, type SessionUser } from "../../../../src/lib/auth-session";

// Handle CORS preflight sent by browsers before cross-origin POST requests
export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}

const EBIZ_BASE_URL =
  process.env.EBIZ_BASE_URL ?? "https://apcapi-usw2.aptechlab.com/eBizGatewayService";

const EBIZ_AUTH_URL = `${EBIZ_BASE_URL}/user/AuthenticateAndGetUser/request`;

const APPLICATION_ID = 64; // eAP Administration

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

    let ebiz: EBizAuthResponse;
    try {
      const res = await fetch(EBIZ_AUTH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          loginName: loginName.trim(),
          password,
          applicationId: APPLICATION_ID,
        }),
      });

      // Always parse the body regardless of HTTP status.
      // eBiz returns non-200 for bad credentials but puts the real result
      // in the body — either directly or nested inside a Message field as a JSON string.
      const raw = await res.json() as EBizAuthResponse & { Message?: string };

      // Handle the nested Message wrapper eBiz uses for error responses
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
      // Only hits here on a genuine network failure (eBiz unreachable)
      console.error("eBiz auth network error:", err);
      return NextResponse.json(
        { error: "Authentication service unavailable. Please try again later." },
        { status: 503 },
      );
    }

    if (ebiz.StatusCode !== 1 || !ebiz.UserData) {
      return NextResponse.json({ error: "Invalid username or password." }, { status: 401 });
    }

    const u = ebiz.UserData;

    if (u.Status === UserStatus.Inactive) {
      return NextResponse.json(
        { error: "Login Error: Your account is Inactive. Please contact your administrator to activate it." },
        { status: 403 },
      );
    }
    if (u.Status === UserStatus.Expired) {
      return NextResponse.json(
        { error: "Login Error: Your account is Expired. Please contact your administrator to renew it." },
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
