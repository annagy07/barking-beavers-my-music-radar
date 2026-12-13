"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser, clearSessionUserId } from "@/lib/session";
import { withdrawConsent, grantConsent } from "@/lib/consent";

async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

/** Stops the connection but keeps already-imported artist preferences —
 * those are now just regular artists the user can keep, edit or remove. */
export async function disconnectSpotify() {
  const user = await requireUser();
  await db.connectedAccount.updateMany({
    where: { userId: user.id, provider: "spotify", disconnectedAt: null },
    data: { disconnectedAt: new Date(), accessToken: null, refreshToken: null },
  });
  revalidatePath("/settings");
}

/** Deletes the derived taste data imported from Spotify — separate from
 * disconnecting the account, per the "delete imported Spotify taste data"
 * privacy control. */
export async function deleteSpotifyTasteData() {
  const user = await requireUser();
  await db.userArtistPreference.deleteMany({
    where: {
      userId: user.id,
      source: { in: ["spotify_followed_artist", "spotify_top_artist", "spotify_saved_music"] },
    },
  });
  revalidatePath("/settings");
  revalidatePath("/artists");
  revalidatePath("/radar");
}

export type NewsletterStatus = "pending" | "active" | "paused" | "unsubscribed";

/** Moves the user's subscription to `to`, but only from one of the `from`
 * states, and runs `onChange` (e.g. a consent record) in the same
 * transaction only if it actually moved. Returns the status afterwards.
 *
 * Server actions can be called directly, not just via the buttons shown,
 * so the allowed transitions are enforced here. In particular a "pending"
 * subscription (address never confirmed) can't be moved anywhere — only
 * the confirmation link activates it (double opt-in). */
async function changeNewsletterStatus(
  userId: string,
  from: NewsletterStatus[],
  to: NewsletterStatus,
  onChange?: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<NewsletterStatus> {
  const status = await db.$transaction(async (tx) => {
    const { count } = await tx.newsletterSubscription.updateMany({
      where: { userId, status: { in: from } },
      data: { status: to },
    });
    if (count === 1) {
      await onChange?.(tx);
      return to;
    }
    const subscription = await tx.newsletterSubscription.findUnique({ where: { userId } });
    return (subscription?.status ?? "unsubscribed") as NewsletterStatus;
  });
  revalidatePath("/settings");
  return status;
}

export async function pauseNewsletter() {
  const user = await requireUser();
  return changeNewsletterStatus(user.id, ["active"], "paused");
}

export async function resumeNewsletter() {
  const user = await requireUser();
  return changeNewsletterStatus(user.id, ["paused"], "active");
}

export async function unsubscribeNewsletter() {
  const user = await requireUser();
  return changeNewsletterStatus(user.id, ["active", "paused"], "unsubscribed", (tx) =>
    withdrawConsent(user.id, "email", tx),
  );
}

export async function resubscribeNewsletter() {
  const user = await requireUser();
  return changeNewsletterStatus(user.id, ["unsubscribed"], "active", (tx) =>
    grantConsent(user.id, "email", tx),
  );
}

export async function deleteAccount() {
  const user = await requireUser();
  await db.user.delete({ where: { id: user.id } });
  await clearSessionUserId();
  redirect("/");
}
