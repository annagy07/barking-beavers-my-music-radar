import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, resetMocks } from "../../../test/mocks";
import { isLoginTokenUsable } from "./loginToken";

vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);

const HOUR = 60 * 60 * 1000;

async function seedToken(overrides: { purpose?: string; expiresAt?: Date; usedAt?: Date | null } = {}) {
  const user = await fakeDb.user.create({ data: { email: "someone@example.com" } });
  return fakeDb.loginToken.create({
    data: {
      userId: user.id,
      token: "a".repeat(64),
      purpose: overrides.purpose ?? "confirm_signup",
      expiresAt: overrides.expiresAt ?? new Date(Date.now() + 48 * HOUR),
      usedAt: overrides.usedAt ?? null,
    },
  });
}

beforeEach(() => {
  resetMocks();
});

// What the /confirm page uses to decide between showing the "Confirm" button
// and the "expired" hint. Opening the page (e.g. by a mail scanner that
// follows links) must never use the token up.
describe("isLoginTokenUsable", () => {
  it("says yes for a valid token and does not use it up", async () => {
    const token = await seedToken();

    expect(await isLoginTokenUsable("a".repeat(64), "confirm_signup")).toBe(true);
    expect(await isLoginTokenUsable("a".repeat(64), "confirm_signup")).toBe(true);

    expect(token.usedAt).toBeNull();
    expect(fakeDb.loginToken.updateMany).not.toHaveBeenCalled();
    expect(fakeDb.loginToken.update).not.toHaveBeenCalled();
  });

  it("says no for an expired, used, unknown or wrong-purpose token", async () => {
    await seedToken({ expiresAt: new Date(Date.now() - 1000) });
    expect(await isLoginTokenUsable("a".repeat(64), "confirm_signup")).toBe(false);

    resetMocks();
    await seedToken({ usedAt: new Date() });
    expect(await isLoginTokenUsable("a".repeat(64), "confirm_signup")).toBe(false);

    resetMocks();
    await seedToken({ purpose: "login" });
    expect(await isLoginTokenUsable("a".repeat(64), "confirm_signup")).toBe(false);

    expect(await isLoginTokenUsable("0".repeat(64), "confirm_signup")).toBe(false);
  });
});
