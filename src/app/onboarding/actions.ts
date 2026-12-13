"use server";

import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { SOURCE_BASE_WEIGHT } from "@/lib/constants";
import { onboardingSubmitSchema, type OnboardingSubmitPayload } from "@/lib/validation";
import { DRAFT_ID_COOKIE, deleteSpotifyDraft, loadSpotifyDraft } from "@/lib/spotify/draftStore";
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

/**
 * Last step of the onboarding wizard (double opt-in).
 *
 * New address: creates the account with its artists and settings, but the
 * newsletter subscription starts as "pending" — no consent record and no
 * session yet. Those only follow once the link in the confirmation mail is
 * clicked (see confirmSignup in lib/auth/signup.ts).
 *
 * Address already registered: nothing about that account is changed and
 * nobody is signed in. Instead the usual sign-in mail goes to that address
 * (or a new confirmation mail, if it was never confirmed). What was entered
 * in this wizard run is discarded; the owner can change their settings
 * after signing in.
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

  const existing = await db.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
  });
  if (existing) {
    return respondForExistingAccount(email, cookieStore, draftId);
  }

  let user;
  try {
    user = await db.user.create({ data: { email } });
  } catch (err) {
    // Someone else created this address between the lookup and here
    // (e.g. a double submit) — handle it like any registered address.
    if (isUniqueConstraintError(err)) {
      return respondForExistingAccount(email, cookieStore, draftId);
    }
    throw err;
  }

  // Dedupe by artistId in case the client sent the same artist twice.
  const seen = new Set<string>();
  for (const artist of data.artists) {
    if (seen.has(artist.artistId)) continue;
    seen.add(artist.artistId);

    await db.userArtistPreference.create({
      data: {
        userId: user.id,
        artistId: artist.artistId,
        source: artist.source,
        relevance: artist.relevance,
        baseWeight: SOURCE_BASE_WEIGHT[artist.source] ?? 30,
        blocked: false,
        confirmedByUser: true,
      },
    });
  }

  await db.userPreference.create({
    data: {
      userId: user.id,
      contentCategories: JSON.stringify(data.contentCategories),
      discoveryLevel: data.discoveryLevel,
      cities: JSON.stringify(data.cities),
      concertRadiusKm: data.concertRadiusKm,
      concertLookaheadDays: data.concertLookaheadDays,
      newsletterFrequency: data.newsletterFrequency,
    },
  });

  const spotifyDraft = draftId ? await loadSpotifyDraft(draftId) : null;
  if (spotifyDraft) {
    await db.connectedAccount.create({
      data: {
        userId: user.id,
        provider: "spotify",
        accessToken: spotifyDraft.accessToken,
        refreshToken: spotifyDraft.refreshToken,
        scope: spotifyDraft.scope,
        connectedAt: spotifyDraft.connectedAt,
      },
    });
  }
  await discardSpotifyDraft(cookieStore, draftId);

  await db.newsletterSubscription.create({
    data: { userId: user.id, email, status: "pending" },
  });

  await sendConfirmationEmail(user.id, email);

  return CHECK_YOUR_INBOX;
}

async function respondForExistingAccount(
  email: string,
  cookieStore: CookieStore,
  draftId: string | undefined,
): Promise<OnboardingSubmitResult> {
  // The Spotify connection made during this wizard run must never be
  // attached to an account the person hasn't proven they own.
  await discardSpotifyDraft(cookieStore, draftId);
  await requestLoginLink(email);
  return CHECK_YOUR_INBOX;
}

async function discardSpotifyDraft(cookieStore: CookieStore, draftId: string | undefined) {
  if (!draftId) return;
  await deleteSpotifyDraft(draftId);
  cookieStore.delete(DRAFT_ID_COOKIE);
}

function isUniqueConstraintError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "P2002";
}
