import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cookieStore, fakeDb, resetMocks } from "../../test/mocks";
import { DEMO_EMAIL, getCurrentUser } from "./session";

vi.mock("@/lib/db", async () => (await import("../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../test/mocks")).headersModule);

beforeEach(async () => {
  resetMocks();
  await fakeDb.user.create({ data: { email: DEMO_EMAIL } });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getCurrentUser", () => {
  it("returns null without a session cookie in production (no demo fallback)", async () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(await getCurrentUser()).toBeNull();
  });

  it("falls back to the demo user without a session cookie outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");

    expect((await getCurrentUser())?.email).toBe(DEMO_EMAIL);
  });

  it("returns the signed-in user when the session cookie is set", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const user = await fakeDb.user.create({ data: { email: "me@example.com" } });
    cookieStore.set("mr_uid", user.id as string);

    expect((await getCurrentUser())?.id).toBe(user.id);
  });
});
