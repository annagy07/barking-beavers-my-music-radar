import "server-only";
import { headers } from "next/headers";

/** The site's origin (scheme + host) for building absolute links inside
 * emails — a sign-in, confirmation or unsubscribe link is useless without
 * one.
 *
 * Production: always the configured NEXT_PUBLIC_APP_URL (e.g.
 * https://barkingbeaver.space), never the request's Host header. That
 * header is sent by the client, so trusting it would let someone trigger a
 * sign-in mail whose link points to their own site and hand them the
 * token. If the variable is missing or invalid, no link is built at all.
 * Note: Next.js fixes NEXT_PUBLIC_* values at build time, so it must be set
 * in Vercel before the deployment is built.
 *
 * Local development: the request's own host (so links work on localhost
 * or a LAN address), falling back to NEXT_PUBLIC_APP_URL, then localhost. */
export async function getAppOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL;

  if (process.env.NODE_ENV === "production") {
    const origin = parseHttpOrigin(configured);
    if (!origin) {
      throw new Error(
        "NEXT_PUBLIC_APP_URL must be set to the site's full URL (e.g. https://barkingbeaver.space) in production.",
      );
    }
    return origin;
  }

  const h = await headers();
  const host = h.get("host");
  if (host) {
    const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
    return `${proto}://${host}`;
  }
  return parseHttpOrigin(configured) ?? "http://localhost:3000";
}

function parseHttpOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}
