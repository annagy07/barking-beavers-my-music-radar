"use server";

import { redirect } from "next/navigation";
import { confirmSignup } from "@/lib/auth/signup";
import { setSessionUserId } from "@/lib/session";

/** The "Confirm email" button on /confirm (double opt-in). Only this POST
 * uses up the token, activates the subscription and records consent —
 * merely opening the link (as mail scanners do) changes nothing. */
export async function confirmEmail(formData: FormData): Promise<void> {
  const token = formData.get("token");
  if (typeof token !== "string" || !token) {
    redirect("/login?error=missing");
  }

  const userId = await confirmSignup(token);
  if (!userId) {
    // Expired or already used: the login page explains this and lets the
    // person request a new link (a still-pending account gets a new
    // confirmation mail there, see requestLoginLink).
    redirect("/login?error=expired");
  }

  await setSessionUserId(userId);
  redirect("/radar");
}
