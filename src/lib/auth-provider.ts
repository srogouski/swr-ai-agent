/**
 * src/lib/auth-provider.ts
 *
 * PLACEHOLDER authentication.
 *
 * The real authentication/authorization plan for the SWR AI Agent is still
 * to be determined. Until then, a single credential pair is read from the
 * environment. Replace authenticate() when the final approach is chosen;
 * the login and auto-login routes only depend on its return value.
 *
 * .env:
 *   AUTH_PLACEHOLDER_USERNAME=<username>
 *   AUTH_PLACEHOLDER_PASSWORD=<password>
 */

import { timingSafeEqual } from "node:crypto";
import type { SessionUser } from "./auth-session";

export type AuthResult =
  | { ok: true; user: SessionUser }
  | { ok: false; reason: "not_configured" | "invalid_credentials" };

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export async function authenticate(loginName: string, password: string): Promise<AuthResult> {
  const expectedUser = process.env.AUTH_PLACEHOLDER_USERNAME?.trim();
  const expectedPass = process.env.AUTH_PLACEHOLDER_PASSWORD;

  if (!expectedUser || !expectedPass) {
    return { ok: false, reason: "not_configured" };
  }

  if (!safeEqual(loginName, expectedUser) || !safeEqual(password, expectedPass)) {
    return { ok: false, reason: "invalid_credentials" };
  }

  // Placeholder identity. Replace with real user data from the chosen auth provider.
  return {
    ok: true,
    user: {
      userId:           1,
      loginName:        expectedUser,
      firstName:        expectedUser,
      lastName:         "",
      organizationId:   0,
      organizationName: "SWR",
      applicationMask:  0,
      status:           1,
    },
  };
}
