import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, resetMocks, sentEmails } from "../../../test/mocks";
import type { RadarItem, RadarResult } from "@/lib/radar/types";
import { sendScheduledNewsletters } from "./sendScheduled";

vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../../test/mocks")).headersModule);
vi.mock("@/lib/email/provider", async () => (await import("../../../test/mocks")).emailModule);
vi.mock("@/lib/appUrl", async () => (await import("../../../test/mocks")).appUrlModule);
// The radar itself is not what we test here: every user simply gets one item.
vi.mock("@/lib/radar/generateRadar", () => ({
  generatePersonalizedRadar: vi.fn(async (userId: string) => radarWithOneItem(userId)),
}));

function radarWithOneItem(userId: string): RadarResult {
  const item: RadarItem = {
    id: `event-for-${userId}`,
    type: "release",
    subtype: "single",
    artistId: "artist-1",
    artistName: "Some Artist",
    title: "New Single",
    description: "Out now.",
    publishedAt: new Date("2026-12-10T00:00:00Z").toISOString(),
    eventDate: null,
    city: null,
    venue: null,
    imageUrl: null,
    sourceName: "Spotify",
    sourceType: "spotify",
    sourceUrl: null,
    credibilityScore: 90,
    score: 80,
    reasons: [],
  };
  return {
    generatedAt: new Date("2026-12-14T08:00:00Z").toISOString(),
    userId,
    cities: [],
    concertRadiusKm: 50,
    items: [item],
    sections: {
      justReleased: [item],
      upcoming: [],
      liveNearYou: [],
      tours: [],
      presales: [],
      videos: [],
      interviews: [],
      collaborations: [],
      facts: [],
      discovery: [],
    },
  };
}

// A Monday, so every frequency is due for someone who was never mailed.
const MONDAY = new Date("2026-12-14T08:00:00Z");

async function seedSubscriber(email: string, status: string) {
  const user = await fakeDb.user.create({ data: { email } });
  await fakeDb.newsletterSubscription.create({ data: { userId: user.id, email, status } });
  return user;
}

beforeEach(() => {
  resetMocks();

  // The real query also loads each subscriber's user + preferences
  // (Prisma "include"). The fake database applies the same `where` filter
  // as the real one and adds an empty user/preference to each row.
  const filterLikePrisma = fakeDb.newsletterSubscription.findMany.getMockImplementation()!;
  fakeDb.newsletterSubscription.findMany.mockImplementationOnce(async (args) =>
    (await filterLikePrisma(args)).map((sub) => ({ ...sub, user: { preference: null } })),
  );
});

describe("sendScheduledNewsletters", () => {
  it("mails active subscribers and never pending ones", async () => {
    await seedSubscriber("active@example.com", "active");
    await seedSubscriber("pending@example.com", "pending");

    const summary = await sendScheduledNewsletters(MONDAY);

    expect(sentEmails.map((m) => m.to)).toEqual(["active@example.com"]);
    expect(summary.sent).toBe(1);
    expect(summary.candidates).toBe(1);
  });

  it("only asks the database for active subscriptions", async () => {
    await sendScheduledNewsletters(MONDAY);

    expect(fakeDb.newsletterSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: "active" } }),
    );
  });
});
