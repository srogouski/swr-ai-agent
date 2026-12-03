/**
 * POST /api/auth/logout
 * Clears the session cookie. Mirrors FormsAuthentication.SignOut().
 */

import { NextResponse } from "next/server";
import { cookies } from "next/headers";

export async function POST() {
  const cookieStore = await cookies();
  cookieStore.delete("eap_session");
  return NextResponse.json({ success: true }, { status: 200 });
}
