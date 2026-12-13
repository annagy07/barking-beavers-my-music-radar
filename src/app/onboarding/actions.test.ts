import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cookieStore,
  extractLink,
  fakeDb,
  resetMocks,
  sentEmails,
} from "../../../test/mocks";
import type { OnboardingSubmitPayload } from "@/lib/validation";
import { submitOnboarding } from "./actions";

// vi.mock replaces a module with a fake for this test file. Vitest moves
// these calls to the top automatically, so they apply before any import.
vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../../test/mocks")).headersModule);
vi.mock("@/lib/email/provider", async () => (await import("../../../test/mocks")).emailModule);
vi.mock("@/lib/appUrl", async () => (await import("../../../test/mocks")).appUrlModule);
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const SESSION_COOKIE = "mr_uid";
const DRAFT_ID_COOKIE = "mr_spotify_draft_id";
const HOUR = 60 * 60 * 1000;

function payload(email: string, overrides: Partial<OnboardingSubmitPayload> = {}): OnboardingSubmitPayload {
  return {
    artists: [
      { artistId: "artist-new-1", name: "New One", source: "manual", relevance: "essential" },
      { artistId: "artist-new-2", name: "New Two", source: "manual", relevance: "interested" },
      { artistId: "artist-new-3", name: "New Three", source: "manual", relevance: "occasional" },
    ],
    contentCategories: ["new_singles", "concerts"],
    discoveryLevel: 5,
    cities: ["Hamburg"],
    concertRadiusKm: 100,
    concertLookaheadDays: 180,
    newsletterFrequency: "monthly",
    email,
    consent: true,
    ...overrides,
  };
}

/** An account that already exists, with its own artists and settings. */
async function seedExistingUser(email: string, subscriptionStatus = "active") {
  const user = await fakeDb.user.create({ data: { email } });
  await fakeDb.userArtistPreference.create({
    data: {
      userId: user.id,
      artistId: "artist-old",
      source: "manual",
      relevance: "essential",
      baseWeight: 30,
      blocked: false,
      confirmedByUser: true,
    },
  });
  await fakeDb.userPreference.create({
    data: {
      userId: user.id,
      contentCategories: JSON.stringify(["albums_eps"]),
      discoveryLevel: 1,
      cities: JSON.stringify(["Berlin"]),
      concertRadiusKm: 25,
      concertLookaheadDays: 30,
      newsletterFrequency: "weekly",
    },
  });
  await fakeDb.newsletterSubscription.create({
    data: { userId: user.id, email, status: subscriptionStatus },
  });
  return user;
}

/** Someone connected Spotify during onboarding: the import waits in a draft. */
async function seedSpotifyDraft() {
  const draft = await fakeDb.spotifyImportDraft.create({
    data: { artistsJson: "[]", accessToken: "spotify-access", refreshToken: "spotify-refresh", scope: "user-follow-read" },
  });
  cookieStore.set(DRAFT_ID_COOKIE, draft.id as string);
  return draft;
}

/** Deep copy of everything that belongs to a user, to compare before/after. */
function snapshotAccount(userId: string) {
  const own = <T extends { userId?: unknown }>(rows: T[]) => rows.filter((r) => r.userId === userId);
  return structuredClone({
    user: fakeDb.user.rows.find((u) => u.id === userId),
    artists: own(fakeDb.userArtistPreference.rows),
    preference: own(fakeDb.userPreference.rows),
    subscription: own(fakeDb.newsletterSubscription.rows),
    consents: own(fakeDb.consent.rows),
    connectedAccounts: own(fakeDb.connectedAccount.rows),
  });
}

beforeEach(() => {
  resetMocks();
});

describe("submitOnboarding – new email (case A)", () => {
  it("creates the user with a pending subscription, no consent, no session, and sends one confirmation mail", async () => {
    const result = await submitOnboarding(payload("new@example.com"));

    expect(result).toEqual({ ok: true });

    const user = fakeDb.user.rows.find((u) => u.email === "new@example.com");
    expect(user).toBeDefined();

    const subscription = fakeDb.newsletterSubscription.rows.find((s) => s.userId === user!.id);
    expect(subscription?.status).toBe("pending");

    // Artists and settings are still saved, as before.
    expect(fakeDb.userArtistPreference.rows.filter((r) => r.userId === user!.id)).toHaveLength(3);
    expect(fakeDb.userPreference.rows.find((r) => r.userId === user!.id)).toBeDefined();

    // Consent is only recorded once the email address is confirmed.
    expect(fakeDb.consent.rows.filter((c) => c.consentStatus === "granted")).toHaveLength(0);

    // Not signed in yet.
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();

    // Exactly one mail, containing a confirmation link (not a login link).
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe("new@example.com");
    expect(extractLink(sentEmails[0].html, "/api/auth/confirm")).not.toBeNull();
    expect(extractLink(sentEmails[0].html, "/api/auth/verify")).toBeNull();

    // The token behind that link is a confirmation token, valid for ~48 h.
    const token = fakeDb.loginToken.rows.find((t) => t.userId === user!.id);
    expect(token?.purpose).toBe("confirm_signup");
    expect((token!.expiresAt as Date).getTime()).toBeGreaterThan(Date.now() + 47 * HOUR);
  });

  it("stores the email in lower case", async () => {
    await submitOnboarding(payload("  New.Person@Example.COM "));

    expect(fakeDb.user.rows.map((u) => u.email)).toEqual(["new.person@example.com"]);
  });
});

describe("submitOnboarding – email already registered (case B)", () => {
  it("changes nothing on the existing account, sets no session, sends a login mail and answers exactly like case A", async () => {
    const existing = await seedExistingUser("existing@example.com");
    await seedSpotifyDraft();
    const before = snapshotAccount(existing.id as string);

    // Different case and spacing must still be recognised as the same address.
    const result = await submitOnboarding(payload(" Existing@Example.com"));

    // Nothing about the existing account changed.
    expect(snapshotAccount(existing.id as string)).toEqual(before);
    expect(fakeDb.user.rows).toHaveLength(1);

    // The Spotify import from this onboarding run is thrown away, not attached.
    expect(fakeDb.connectedAccount.rows).toHaveLength(0);
    expect(fakeDb.spotifyImportDraft.rows).toHaveLength(0);
    expect(cookieStore.get(DRAFT_ID_COOKIE)).toBeUndefined();

    // Not signed in.
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();

    // One login mail to the address on record.
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe("existing@example.com");
    expect(extractLink(sentEmails[0].html, "/api/auth/verify")).not.toBeNull();
    expect(extractLink(sentEmails[0].html, "/api/auth/confirm")).toBeNull();

    // Same answer as for a brand-new address.
    const newResult = await submitOnboarding(payload("someone-else@example.com"));
    expect(result).toEqual(newResult);
  });

  it("sends a fresh confirmation mail (not a login mail) if the existing account was never confirmed", async () => {
    const existing = await seedExistingUser("pending@example.com", "pending");
    const before = snapshotAccount(existing.id as string);

    const result = await submitOnboarding(payload("pending@example.com"));

    expect(result).toEqual({ ok: true });
    expect(snapshotAccount(existing.id as string)).toEqual(before);
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();
    expect(sentEmails).toHaveLength(1);
    expect(extractLink(sentEmails[0].html, "/api/auth/confirm")).not.toBeNull();
  });

  it("treats a simultaneous second sign-up with the same email like case B", async () => {
    // Simulates a race: the lookup finds nothing, but by the time the user
    // is created someone else has created it (unique constraint P2002).
    await seedExistingUser("race@example.com");
    fakeDb.user.findFirst.mockResolvedValueOnce(null);

    const result = await submitOnboarding(payload("race@example.com"));

    expect(result).toEqual({ ok: true });
    expect(fakeDb.user.rows).toHaveLength(1);
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();
  });
});
