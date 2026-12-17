import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, resetMocks } from "../../../test/mocks";
import { confirmSignup } from "./signup";

vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../../test/mocks")).headersModule);
vi.mock("@/lib/email/provider", async () => (await import("../../../test/mocks")).emailModule);
vi.mock("@/lib/appUrl", async () => (await import("../../../test/mocks")).appUrlModule);

const TOKEN = "a".repeat(64);

async function seedPendingSignup() {
  const user = await fakeDb.user.create({ data: { email: "new@example.com" } });
  await fakeDb.newsletterSubscription.create({
    data: { userId: user.id, email: "new@example.com", status: "pending" },
  });
  await fakeDb.loginToken.create({
    data: {
      userId: user.id,
      token: TOKEN,
      purpose: "confirm_signup",
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    },
  });
  return user;
}

beforeEach(() => {
  resetMocks();
});

describe("confirmSignup", () => {
  it("keeps the link usable if activating the account fails halfway", async () => {
    const user = await seedPendingSignup();
    fakeDb.consent.create.mockRejectedValueOnce(new Error("database timeout"));

    await expect(confirmSignup(TOKEN)).rejects.toThrow("database timeout");

    // Nothing was half-done: token unused, still pending, no consent.
    expect(fakeDb.loginToken.rows[0].usedAt).toBeNull();
    expect(fakeDb.newsletterSubscription.rows[0].status).toBe("pending");
    expect(fakeDb.consent.rows).toHaveLength(0);

    // So clicking the same link again simply works.
    expect(await confirmSignup(TOKEN)).toBe(user.id);
    expect(fakeDb.newsletterSubscription.rows[0].status).toBe("active");
    expect(fakeDb.consent.rows).toHaveLength(1);
  });
});
