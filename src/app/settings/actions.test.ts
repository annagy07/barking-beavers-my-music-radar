import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cookieStore, fakeDb, resetMocks } from "../../../test/mocks";
import {
  pauseNewsletter,
  resubscribeNewsletter,
  resumeNewsletter,
  unsubscribeNewsletter,
} from "./actions";

vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../../test/mocks")).headersModule);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

/** A signed-in user whose subscription has the given status. */
async function signInWithSubscription(status: string) {
  const user = await fakeDb.user.create({ data: { email: "me@example.com" } });
  await fakeDb.newsletterSubscription.create({ data: { userId: user.id, email: "me@example.com", status } });
  cookieStore.set("mr_uid", user.id as string);
  return user;
}

function currentStatus() {
  return fakeDb.newsletterSubscription.rows[0].status;
}

function consentEvents() {
  return fakeDb.consent.rows.map((c) => c.consentStatus);
}

beforeEach(() => {
  resetMocks();
  vi.stubEnv("NODE_ENV", "production"); // no demo-user fallback
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("newsletter settings for an unconfirmed (pending) subscription", () => {
  const actions = [
    ["pause", pauseNewsletter],
    ["resume", resumeNewsletter],
    ["unsubscribe", unsubscribeNewsletter],
    ["resubscribe", resubscribeNewsletter],
  ] as const;

  it.each(actions)("%s changes nothing and records no consent", async (_name, action) => {
    await signInWithSubscription("pending");

    expect(await action()).toBe("pending");

    expect(currentStatus()).toBe("pending");
    expect(consentEvents()).toEqual([]);
  });

  it("cannot be activated by pausing and then resuming", async () => {
    await signInWithSubscription("pending");

    await pauseNewsletter();
    await resumeNewsletter();

    expect(currentStatus()).toBe("pending");
  });
});

describe("newsletter settings for a confirmed subscription", () => {
  it("pauses an active subscription and resumes it", async () => {
    await signInWithSubscription("active");

    expect(await pauseNewsletter()).toBe("paused");
    expect(currentStatus()).toBe("paused");

    expect(await resumeNewsletter()).toBe("active");
    expect(currentStatus()).toBe("active");
  });

  it("unsubscribes (withdrawing consent) and resubscribes (granting it again)", async () => {
    await signInWithSubscription("active");

    expect(await unsubscribeNewsletter()).toBe("unsubscribed");
    expect(currentStatus()).toBe("unsubscribed");
    expect(consentEvents()).toEqual(["withdrawn"]);

    expect(await resubscribeNewsletter()).toBe("active");
    expect(currentStatus()).toBe("active");
    expect(consentEvents()).toEqual(["withdrawn", "granted"]);
  });

  it("can also unsubscribe while paused", async () => {
    await signInWithSubscription("paused");

    expect(await unsubscribeNewsletter()).toBe("unsubscribed");
  });

  it("does not resume an unsubscribed subscription without consent", async () => {
    await signInWithSubscription("unsubscribed");

    expect(await resumeNewsletter()).toBe("unsubscribed");
    expect(consentEvents()).toEqual([]);
  });
});
