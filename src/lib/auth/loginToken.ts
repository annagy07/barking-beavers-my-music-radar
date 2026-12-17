import "server-only";
import { randomBytes } from "crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

/** What a token may be used for — see LoginToken in schema.prisma. A token
 * is only ever accepted for the purpose it was issued for. */
export type TokenPurpose = "login" | "confirm_signup";

const TOKEN_TTL_MS: Record<TokenPurpose, number> = {
  login: 15 * 60 * 1000, // 15 minutes
  confirm_signup: 48 * 60 * 60 * 1000, // 48 hours
};

/** Issues a fresh single-use token for a user, invalidating any still-unused
 * tokens of the same purpose first — only the most recently requested link
 * should ever work. Tokens of the other purpose are left alone, so asking
 * for a login link doesn't break a pending sign-up confirmation link. */
export async function createLoginToken(
  userId: string,
  purpose: TokenPurpose = "login",
): Promise<string> {
  await db.loginToken.deleteMany({ where: { userId, purpose, usedAt: null } });

  const token = randomBytes(32).toString("hex");
  await db.loginToken.create({
    data: { userId, token, purpose, expiresAt: new Date(Date.now() + TOKEN_TTL_MS[purpose]) },
  });
  return token;
}

/** Read-only check whether a token could still be used for `purpose`:
 * known, right purpose, not used, not expired. Does NOT use it up — safe to
 * call when merely showing a page, e.g. one a mail scanner opens. */
export async function isLoginTokenUsable(token: string, purpose: TokenPurpose): Promise<boolean> {
  const record = await db.loginToken.findUnique({ where: { token } });
  return Boolean(
    record && record.purpose === purpose && !record.usedAt && record.expiresAt > new Date(),
  );
}

/** Validates and consumes a token — single use, only within its TTL, and
 * only for the purpose it was issued for. Returns the userId it belongs to,
 * or null if the token is unknown, of the wrong purpose, expired, or already
 * used. Marking it used is a single conditional update, so two simultaneous
 * clicks on the same link can't both succeed. Pass `client` to consume it
 * inside a running transaction (then it only counts as used if that
 * transaction succeeds). */
export async function consumeLoginToken(
  token: string,
  purpose: TokenPurpose = "login",
  client: Prisma.TransactionClient = db,
): Promise<string | null> {
  const record = await client.loginToken.findUnique({ where: { token } });
  if (!record || record.purpose !== purpose) return null;

  const now = new Date();
  const { count } = await client.loginToken.updateMany({
    where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  return count === 1 ? record.userId : null;
}
