/**
 * src/lib/auth-session.ts
 *
 * Encrypts / decrypts the eAP login session stored in an HttpOnly cookie.
 *
 * Setup — add to .env (and AWS App Runner env vars):
 *   SESSION_SECRET=<32+ char random string>
 *
 * Generate one:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */

import { SignJWT, jwtVerify } from "jose";

export type SessionUser = {
  userId:           number;
  loginName:        string;
  firstName:        string;
  lastName:         string;
  organizationId:   number;
  organizationName: string;
  applicationMask:  number;
  status:           number;
};

const SESSION_DURATION_SECONDS = 60 * 60 * 8; // 8 hours

function getSecretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET environment variable is not set.");
  return new TextEncoder().encode(secret);
}

export async function encryptSession(user: SessionUser): Promise<string> {
  return new SignJWT({ ...user } as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DURATION_SECONDS}s`)
    .sign(getSecretKey());
}

export async function decryptSession(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), { algorithms: ["HS256"] });
    return payload as unknown as SessionUser;
  } catch {
    return null;
  }
}

/** Builds the system context string injected into every chat prompt */
export function buildUserSystemContext(user: SessionUser): string {
  return `You are an AP Commerce AI Agent assisting ${user.firstName} ${user.lastName} (${user.loginName}).
Their organization is "${user.organizationName}" (Organization ID: ${user.organizationId}).
When searching for users or data, default to scoping results to Organization ID ${user.organizationId} unless the user explicitly requests a broader search.
Always address the user by their first name (${user.firstName}).`;
}
