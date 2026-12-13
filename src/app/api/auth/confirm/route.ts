import { NextRequest, NextResponse } from "next/server";
import { confirmSignup } from "@/lib/auth/signup";
import { setSessionUserId } from "@/lib/session";

/** Target of the link in the sign-up confirmation mail (double opt-in). */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const origin = request.nextUrl.origin;

  if (!token) {
    return NextResponse.redirect(`${origin}/login?error=missing`);
  }

  const userId = await confirmSignup(token);
  if (!userId) {
    // Expired or already used: the login page explains this and lets the
    // person request a new link (a still-pending account gets a new
    // confirmation mail there, see requestLoginLink).
    return NextResponse.redirect(`${origin}/login?error=expired`);
  }

  await setSessionUserId(userId);
  return NextResponse.redirect(`${origin}/radar`);
}
