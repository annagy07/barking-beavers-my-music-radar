import "server-only";
import { db } from "@/lib/db";
import { grantConsent } from "@/lib/consent";
import { getAppOrigin } from "@/lib/appUrl";
import { emailProvider } from "@/lib/email/provider";
import { renderConfirmEmailHtml } from "@/lib/email/render";
import { consumeLoginToken, createLoginToken } from "@/lib/auth/loginToken";

/** Double opt-in, step 1: mails a one-time confirmation link (valid 48 h)
 * to the address someone just signed up with. The link opens /confirm,
 * where a button press confirms. Until then, the subscription stays
 * "pending" and nothing else is sent to that address. */
export async function sendConfirmationEmail(userId: string, email: string): Promise<void> {
  const token = await createLoginToken(userId, "confirm_signup");
  const origin = await getAppOrigin();
  const link = `${origin}/confirm?token=${token}`;
  await emailProvider.sendEmail({
    to: email,
    subject: "Confirm your email for Barking Beaver",
    html: renderConfirmEmailHtml(link),
  });
}

/** Double opt-in, step 2: the person confirmed. Consumes the token and, if
 * the subscription is still "pending", activates it and records email
 * consent. All of that happens in one transaction: if any part fails,
 * nothing is changed and the same link still works. A subscription in any
 * other state (e.g. "unsubscribed") is left as it is.
 *
 * Returns the userId the token belongs to (the caller signs them in), or
 * null if the token is unknown, expired, already used, or not a
 * confirmation token. */
export async function confirmSignup(token: string): Promise<string | null> {
  return db.$transaction(async (tx) => {
    const userId = await consumeLoginToken(token, "confirm_signup", tx);
    if (!userId) return null;

    const { count } = await tx.newsletterSubscription.updateMany({
      where: { userId, status: "pending" },
      data: { status: "active" },
    });
    if (count === 1) {
      await grantConsent(userId, "email", tx);
    }
    return userId;
  });
}
