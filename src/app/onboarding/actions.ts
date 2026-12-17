"use server";

import { cookies } from "next/headers";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { SOURCE_BASE_WEIGHT } from "@/lib/constants";
import { onboardingSubmitSchema, type OnboardingSubmitPayload } from "@/lib/validation";
import {
  DRAFT_ID_COOKIE,
  deleteSpotifyDraft,
  loadSpotifyDraft,
  type LoadedSpotifyDraft,
} from "@/lib/spotify/draftStore";
import { sendConfirmationEmail } from "@/lib/auth/signup";
import { requestLoginLink } from "@/app/login/actions";

export interface OnboardingSubmitResult {
  ok: boolean;
  error?: string;
}

/** The one answer for every valid submission, whether the address is new or
 * already registered — so the response never reveals which it was. The UI
 * then asks the person to check their inbox. */
const CHECK_YOUR_INBOX: OnboardingSubmitResult = { ok: true };

type CookieStore = Awaited<ReturnType<typeof cookies>>;

type Outcome =
  | { kind: "signup"; userId: string; email: string }
  | { kind: "registered" };

/**
 * Last step of the onboarding wizard (double opt-in).
 *
 * New address — or one that signed up before but never confirmed: saves
 * the account with exactly the artists, settings and Spotify connection
 * from this wizard run (replacing whatever an earlier unconfirmed run
 * left), with the newsletter subscription "pending". No consent record and
 * no session yet: those only follow once the link in the confirmation mail
 * is used (see confirmSignup in lib/auth/signup.ts).
 *
 * Confirmed address (active, paused or unsubscribed): nothing about that
 * account is changed and nobody is signed in. Instead the usual sign-in
 * mail goes to that address. What was entered in this wizard run is
 * discarded; the owner can change their settings after signing in.
 */
export async function submitOnboarding(
  payload: OnboardingSubmitPayload,
): Promise<OnboardingSubmitResult> {
  const parsed = onboardingSubmitSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid data" };
  }
  const data = parsed.data;
  const email = data.email.toLowerCase(); // already trimmed by the schema

  const cookieStore = await cookies();
  const draftId = cookieStore.get(DRAFT_ID_COOKIE)?.value;
  const spotifyDraft = draftId ? await loadSpotifyDraft(draftId) : null;

  let outcome: Outcome;
  try {
    // All or nothing: if any write fails, no half-created account is left
    // behind that would block a retry.
    outcome = await db.$transaction((tx) => saveSignup(tx, email, data, spotifyDraft));
  } catch (err) {
    // Someone else created this address between the lookup and the insert
    // (e.g. a double submit) — handle it like any registered address.
    if (!isUniqueConstraintError(err)) throw err;
    outcome = { kind: "registered" };
  }

  // This run's Spotify import has either just been saved with the account,
  // or must never be attached to an account the person hasn't proven they
  // own. Either way it is no longer needed. (On an error above it is kept,
  // so a retry still has it.)
  await discardSpotifyDraft(cookieStore, draftId);

  if (outcome.kind === "signup") {
    await sendConfirmationEmail(outcome.userId, outcome.email);
  } else {
    await requestLoginLink(email);
  }
  return CHECK_YOUR_INBOX;
}

async function saveSignup(
  tx: Prisma.TransactionClient,
  email: string,
  data: OnboardingSubmitPayload,
  spotifyDraft: LoadedSpotifyDraft | null,
): Promise<Outcome> {
  const existing = await tx.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
  });

  let userId: string;
  let emailOnRecord = email;
  if (existing) {
    const subscription = await tx.newsletterSubscription.findUnique({
      where: { userId: existing.id },
    });
    if (subscription?.status !== "pending") return { kind: "registered" };

    // Never confirmed: this run replaces everything the earlier one saved.
    userId = existing.id;
    emailOnRecord = existing.email ?? email;
    await tx.userArtistPreference.deleteMany({ where: { userId } });
    await tx.userPreference.deleteMany({ where: { userId } });
    await tx.connectedAccount.deleteMany({ where: { userId } });
    await tx.newsletterSubscription.deleteMany({ where: { userId } });
  } else {
    const user = await tx.user.create({ data: { email } });
    userId = user.id;
  }

  // Dedupe by artistId in case the client sent the same artist twice.
  const seen = new Set<string>();
  const artists = data.artists.filter((artist) => {
    if (seen.has(artist.artistId)) return false;
    seen.add(artist.artistId);
    return true;
  });
  await tx.userArtistPreference.createMany({
    data: artists.map((artist) => ({
      userId,
      artistId: artist.artistId,
      source: artist.source,
      relevance: artist.relevance,
      baseWeight: SOURCE_BASE_WEIGHT[artist.source] ?? 30,
      blocked: false,
      confirmedByUser: true,
    })),
  });

  await tx.userPreference.create({
    data: {
      userId,
      contentCategories: JSON.stringify(data.contentCategories),
      discoveryLevel: data.discoveryLevel,
      cities: JSON.stringify(data.cities),
      concertRadiusKm: data.concertRadiusKm,
      concertLookaheadDays: data.concertLookaheadDays,
      newsletterFrequency: data.newsletterFrequency,
    },
  });

  if (spotifyDraft) {
    await tx.connectedAccount.create({
      data: {
        userId,
        provider: "spotify",
        accessToken: spotifyDraft.accessToken,
        refreshToken: spotifyDraft.refreshToken,
        scope: spotifyDraft.scope,
        connectedAt: spotifyDraft.connectedAt,
      },
    });
  }

  await tx.newsletterSubscription.create({
    data: { userId, email: emailOnRecord, status: "pending" },
  });

  return { kind: "signup", userId, email: emailOnRecord };
}

async function discardSpotifyDraft(cookieStore: CookieStore, draftId: string | undefined) {
  if (!draftId) return;
  await deleteSpotifyDraft(draftId);
  cookieStore.delete(DRAFT_ID_COOKIE);
}

function isUniqueConstraintError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "P2002";
}
