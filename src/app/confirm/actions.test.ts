import { beforeEach, describe, expect, it, vi } from "vitest";
import { cookieStore, fakeDb, resetMocks } from "../../../test/mocks";
import { confirmEmail } from "./actions";

vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../../test/mocks")).headersModule);
vi.mock("@/lib/email/provider", async () => (await import("../../../test/mocks")).emailModule);
vi.mock("@/lib/appUrl", async () => (await import("../../../test/mocks")).appUrlModule);
// Next's redirect() ends the action by throwing; the fake does the same and
// carries the target, so a test can check where the person was sent.
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Redirect(url);
  }),
}));

class Redirect extends Error {
  constructor(public url: string) {
    super(`redirect to ${url}`);
  }
}

const SESSION_COOKIE = "mr_uid";
const HOUR = 60 * 60 * 1000;

/** A freshly signed-up person: pending subscription plus a token in the mail. */
async function seedPendingSignup(token: {
  value: string;
  purpose?: string;
  expiresAt?: Date;
  usedAt?: Date | null;
  subscriptionStatus?: string;
}) {
  const user = await fakeDb.user.create({ data: { email: "new@example.com" } });
  await fakeDb.newsletterSubscription.create({
    data: { userId: user.id, email: "new@example.com", status: token.subscriptionStatus ?? "pending" },
  });
  await fakeDb.loginToken.create({
    data: {
      userId: user.id,
      token: token.value,
      purpose: token.purpose ?? "confirm_signup",
      expiresAt: token.expiresAt ?? new Date(Date.now() + 48 * HOUR),
      usedAt: token.usedAt ?? null,
    },
  });
  return user;
}

/** Submits the confirm form, like clicking the "Confirm" button, and returns
 * where the person was redirected to. */
async function submitConfirm(token: string | null): Promise<string> {
  const form = new FormData();
  if (token !== null) form.set("token", token);
  try {
    await confirmEmail(form);
  } catch (err) {
    if (err instanceof Redirect) return err.url;
    throw err;
  }
  throw new Error("confirmEmail did not redirect");
}

function subscriptionStatus(userId: unknown) {
  return fakeDb.newsletterSubscription.rows.find((s) => s.userId === userId)?.status;
}

function grantedConsents(userId: unknown) {
  return fakeDb.consent.rows.filter((c) => c.userId === userId && c.consentStatus === "granted");
}

beforeEach(() => {
  resetMocks();
});

describe("confirmEmail (the Confirm button) – valid token", () => {
  it("activates the subscription, records consent, signs in and redirects to /radar", async () => {
    const user = await seedPendingSignup({ value: "a".repeat(64) });

    const target = await submitConfirm("a".repeat(64));

    expect(target).toBe("/radar");
    expect(subscriptionStatus(user.id)).toBe("active");

    const consents = grantedConsents(user.id);
    expect(consents).toHaveLength(1);
    expect(consents[0].channel).toBe("email");
    expect(consents[0].consentTextVersion).toEqual(expect.any(String));
    expect(consents[0].consentTimestamp).toBeInstanceOf(Date);

    expect(cookieStore.get(SESSION_COOKIE)?.value).toBe(user.id);
  });

  it("cannot be used a second time", async () => {
    const user = await seedPendingSignup({ value: "b".repeat(64) });

    await submitConfirm("b".repeat(64));
    cookieStore.delete(SESSION_COOKIE);
    const second = await submitConfirm("b".repeat(64));

    expect(second).toBe("/login?error=expired");
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();
    expect(grantedConsents(user.id)).toHaveLength(1);
  });

  it("does not re-activate a subscription that is no longer pending", async () => {
    const user = await seedPendingSignup({ value: "c".repeat(64), subscriptionStatus: "unsubscribed" });

    await submitConfirm("c".repeat(64));

    expect(subscriptionStatus(user.id)).toBe("unsubscribed");
    expect(grantedConsents(user.id)).toHaveLength(0);
  });
});

describe("confirmEmail (the Confirm button) – rejected tokens", () => {
  const cases: Array<[string, Parameters<typeof seedPendingSignup>[0]]> = [
    ["expired", { value: "d".repeat(64), expiresAt: new Date(Date.now() - 1000) }],
    ["already used", { value: "e".repeat(64), usedAt: new Date(Date.now() - 1000) }],
    ["a login token, not a confirmation token", { value: "f".repeat(64), purpose: "login" }],
  ];

  it.each(cases)("rejects a token that is %s and leaves the subscription pending", async (_label, token) => {
    const user = await seedPendingSignup(token);

    const target = await submitConfirm(token.value);

    expect(target).toBe("/login?error=expired");
    expect(subscriptionStatus(user.id)).toBe("pending");
    expect(grantedConsents(user.id)).toHaveLength(0);
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();
  });

  it("rejects an unknown token", async () => {
    expect(await submitConfirm("0".repeat(64))).toBe("/login?error=expired");
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();
  });

  it("rejects a request without a token", async () => {
    expect(await submitConfirm(null)).toBe("/login?error=missing");
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();
  });
});
