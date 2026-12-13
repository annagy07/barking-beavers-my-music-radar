import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cookieStore, fakeDb, resetMocks } from "../../../../../test/mocks";
import { GET } from "./route";

vi.mock("@/lib/db", async () => (await import("../../../../../test/mocks")).dbModule);
vi.mock("next/headers", async () => (await import("../../../../../test/mocks")).headersModule);

const SESSION_COOKIE = "mr_uid";

async function seedToken(value: string, purpose: string, expiresInMs: number) {
  const user = await fakeDb.user.create({ data: { email: "someone@example.com" } });
  await fakeDb.loginToken.create({
    data: { userId: user.id, token: value, purpose, expiresAt: new Date(Date.now() + expiresInMs) },
  });
  return user;
}

function open(token: string) {
  const url = new URL("http://localhost:3000/api/auth/verify");
  url.searchParams.set("token", token);
  return GET(new NextRequest(url));
}

beforeEach(() => {
  resetMocks();
});

describe("GET /api/auth/verify (login link)", () => {
  it("signs in with a valid login token", async () => {
    const user = await seedToken("1".repeat(64), "login", 10 * 60 * 1000);

    const response = await open("1".repeat(64));

    expect(response.headers.get("location")).toBe("http://localhost:3000/radar");
    expect(cookieStore.get(SESSION_COOKIE)?.value).toBe(user.id);
  });

  it("does not accept a sign-up confirmation token as a login token", async () => {
    await seedToken("2".repeat(64), "confirm_signup", 48 * 60 * 60 * 1000);

    const response = await open("2".repeat(64));

    expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=expired");
    expect(cookieStore.get(SESSION_COOKIE)).toBeUndefined();
  });
});
