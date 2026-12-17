"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { emailProvider } from "@/lib/email/provider";
import { renderLoginEmailHtml } from "@/lib/email/render";
import { createLoginToken } from "@/lib/auth/loginToken";
import { sendConfirmationEmail } from "@/lib/auth/signup";
import { clearSessionUserId } from "@/lib/session";
import { getAppOrigin } from "@/lib/appUrl";

/** Mails a sign-in link to the account registered under this address — or,
 * if that account never confirmed its address (subscription still
 * "pending"), a new confirmation link instead, so nobody gets in without
 * the double opt-in. Also used by onboarding when the address is taken.
 *
 * Always returns the same shape regardless of whether an account exists
 * for that email — otherwise the response itself would leak which emails
 * are registered. */
export async function requestLoginLink(email: string): Promise<{ ok: true }> {
  // Server actions can be called with anything, not just what the form sends.
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalized) return { ok: true };

  const user = await db.user.findFirst({
    where: { email: { equals: normalized, mode: "insensitive" } },
  });
  if (!user?.email) return { ok: true };

  const subscription = await db.newsletterSubscription.findUnique({
    where: { userId: user.id },
  });
  if (subscription?.status === "pending") {
    await sendConfirmationEmail(user.id, user.email);
    return { ok: true };
  }

  const token = await createLoginToken(user.id, "login");
  const origin = await getAppOrigin();
  const link = `${origin}/api/auth/verify?token=${token}`;
  await emailProvider.sendEmail({
    to: user.email,
    subject: "Sign in to Barking Beaver",
    html: renderLoginEmailHtml(link),
  });

  return { ok: true };
}

export async function logOut() {
  await clearSessionUserId();
  redirect("/");
}
