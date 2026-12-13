import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractLink, fakeDb, resetMocks, sentEmails } from "../../../test/mocks";
import { requestLoginLink } from "./actions";

vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../../test/mocks")).headersModule);
vi.mock("@/lib/email/provider", async () => (await import("../../../test/mocks")).emailModule);
vi.mock("@/lib/appUrl", async () => (await import("../../../test/mocks")).appUrlModule);
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

async function seedUser(email: string, subscriptionStatus: string | null) {
  const user = await fakeDb.user.create({ data: { email } });
  if (subscriptionStatus) {
    await fakeDb.newsletterSubscription.create({ data: { userId: user.id, email, status: subscriptionStatus } });
  }
  return user;
}

beforeEach(() => {
  resetMocks();
});

describe("requestLoginLink", () => {
  it("sends a login link to a confirmed account", async () => {
    await seedUser("active@example.com", "active");

    const result = await requestLoginLink("active@example.com");

    expect(result).toEqual({ ok: true });
    expect(sentEmails).toHaveLength(1);
    expect(extractLink(sentEmails[0].html, "/api/auth/verify")).not.toBeNull();
    expect(fakeDb.loginToken.rows[0].purpose).toBe("login");
  });

  it("sends a new confirmation link (not a login link) to an account that was never confirmed", async () => {
    await seedUser("pending@example.com", "pending");

    const result = await requestLoginLink("pending@example.com");

    expect(result).toEqual({ ok: true });
    expect(sentEmails).toHaveLength(1);
    expect(extractLink(sentEmails[0].html, "/api/auth/confirm")).not.toBeNull();
    expect(extractLink(sentEmails[0].html, "/api/auth/verify")).toBeNull();
    expect(fakeDb.loginToken.rows.map((t) => t.purpose)).toEqual(["confirm_signup"]);
  });

  it("still lets paused or unsubscribed accounts sign in", async () => {
    await seedUser("paused@example.com", "paused");

    await requestLoginLink("paused@example.com");

    expect(extractLink(sentEmails[0].html, "/api/auth/verify")).not.toBeNull();
  });

  it("finds the account regardless of upper/lower case and spaces", async () => {
    await seedUser("Mixed.Case@Example.com", "active");

    await requestLoginLink("  mixed.case@EXAMPLE.com ");

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe("Mixed.Case@Example.com");
  });

  it("sends nothing for an unknown address and gives the same answer", async () => {
    const result = await requestLoginLink("nobody@example.com");

    expect(result).toEqual({ ok: true });
    expect(sentEmails).toHaveLength(0);
  });

  it("ignores input that is not a usable email string", async () => {
    await seedUser("active@example.com", "active");

    expect(await requestLoginLink("")).toEqual({ ok: true });
    expect(await requestLoginLink(undefined as unknown as string)).toEqual({ ok: true });
    expect(await requestLoginLink({ contains: "@" } as unknown as string)).toEqual({ ok: true });
    expect(sentEmails).toHaveLength(0);
  });
});
