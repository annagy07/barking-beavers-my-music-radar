import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAppOrigin } from "./appUrl";

// The request headers of the current request, as next/headers would see them.
let requestHeaders = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
}));

beforeEach(() => {
  // Someone sends a request with a forged Host header.
  requestHeaders = new Headers({ host: "evil.example", "x-forwarded-proto": "https" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getAppOrigin in production", () => {
  it("uses NEXT_PUBLIC_APP_URL and ignores the request's Host header", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://barkingbeaver.space");

    expect(await getAppOrigin()).toBe("https://barkingbeaver.space");
  });

  it("uses only the origin part of NEXT_PUBLIC_APP_URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://barkingbeaver.space/some/path/");

    expect(await getAppOrigin()).toBe("https://barkingbeaver.space");
  });

  it("refuses to build links if NEXT_PUBLIC_APP_URL is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    await expect(getAppOrigin()).rejects.toThrow("NEXT_PUBLIC_APP_URL");
  });

  it("refuses to build links if NEXT_PUBLIC_APP_URL is not a full http(s) URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "barkingbeaver.space");

    await expect(getAppOrigin()).rejects.toThrow("NEXT_PUBLIC_APP_URL");
  });
});

describe("getAppOrigin outside production (local development)", () => {
  it("uses the request's own host, so links work on localhost", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    requestHeaders = new Headers({ host: "localhost:3000" });

    expect(await getAppOrigin()).toBe("http://localhost:3000");
  });

  it("falls back to NEXT_PUBLIC_APP_URL, then localhost, without a Host header", async () => {
    vi.stubEnv("NODE_ENV", "development");
    requestHeaders = new Headers();

    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:4000");
    expect(await getAppOrigin()).toBe("http://127.0.0.1:4000");

    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    expect(await getAppOrigin()).toBe("http://localhost:3000");
  });
});
