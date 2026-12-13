// Test doubles shared by the unit tests. Nothing in here talks to a real
// database, a real browser or a real mail server.
//
// Usage in a test file (vi.mock calls are hoisted, so the factories load
// this module themselves):
//
//   vi.mock("@/lib/db", async () => (await import("../../../test/mocks")).dbModule);
//   vi.mock("next/headers", async () => (await import("../../../test/mocks")).headersModule);
//   vi.mock("@/lib/email/provider", async () => (await import("../../../test/mocks")).emailModule);
//   vi.mock("@/lib/appUrl", async () => (await import("../../../test/mocks")).appUrlModule);
//
// and call resetMocks() in beforeEach.
import { vi } from "vitest";

// ---------------------------------------------------------------------------
// Fake Prisma client (in-memory)
// ---------------------------------------------------------------------------
// Supports just the subset of Prisma's API the code under test uses:
// equality filters, { equals, mode: "insensitive" }, { gt }, { lt }, { in },
// { notIn }, compound unique keys like { userId_artistId: {...} }, and
// unique constraints that throw Prisma's P2002 error code.

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !(value instanceof Date) && !Array.isArray(value);
}

function sameValue(a: unknown, b: unknown) {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function matchesField(actual: unknown, condition: unknown): boolean {
  if (!isPlainObject(condition)) return sameValue(actual, condition);

  if ("equals" in condition) {
    const insensitive = condition.mode === "insensitive";
    if (insensitive && typeof actual === "string" && typeof condition.equals === "string") {
      if (actual.toLowerCase() !== condition.equals.toLowerCase()) return false;
    } else if (!sameValue(actual, condition.equals)) {
      return false;
    }
  }
  if ("gt" in condition && !(actual instanceof Date && actual > (condition.gt as Date))) return false;
  if ("lt" in condition && !(actual instanceof Date && actual < (condition.lt as Date))) return false;
  if ("in" in condition && !(condition.in as unknown[]).includes(actual)) return false;
  if ("notIn" in condition && (condition.notIn as unknown[]).includes(actual)) return false;
  return true;
}

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    // Compound unique key, e.g. { userId_artistId: { userId, artistId } }
    if (key.includes("_") && isPlainObject(condition) && !(key in row)) {
      return matches(row, condition);
    }
    return matchesField(row[key], condition);
  });
}

let idCounter = 0;

class P2002Error extends Error {
  code = "P2002";
  constructor(field: string) {
    super(`Unique constraint failed on the fields: (\`${field}\`)`);
  }
}

function createModel(name: string, options: { defaults?: () => Row; unique?: string[] } = {}) {
  const rows: Row[] = [];

  function checkUnique(candidate: Row, ignore?: Row) {
    for (const field of options.unique ?? []) {
      if (candidate[field] == null) continue;
      if (rows.some((r) => r !== ignore && sameValue(r[field], candidate[field]))) {
        throw new P2002Error(field);
      }
    }
  }

  function insert(data: Row): Row {
    const row: Row = { id: `${name}-${++idCounter}`, ...(options.defaults?.() ?? {}), ...data };
    checkUnique(row);
    rows.push(row);
    return row;
  }

  const model = {
    rows,
    findUnique: vi.fn(async ({ where }: { where: Where }) => rows.find((r) => matches(r, where)) ?? null),
    findFirst: vi.fn(async ({ where }: { where?: Where } = {}) => rows.find((r) => matches(r, where)) ?? null),
    findMany: vi.fn(async ({ where }: { where?: Where } = {}) => rows.filter((r) => matches(r, where))),
    create: vi.fn(async ({ data }: { data: Row }) => insert(data)),
    createMany: vi.fn(async ({ data }: { data: Row[] }) => {
      data.forEach((d) => insert(d));
      return { count: data.length };
    }),
    update: vi.fn(async ({ where, data }: { where: Where; data: Row }) => {
      const row = rows.find((r) => matches(r, where));
      if (!row) throw new Error(`${name}.update: record not found`);
      checkUnique({ ...row, ...data }, row);
      Object.assign(row, data);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where?: Where; data: Row }) => {
      const hits = rows.filter((r) => matches(r, where));
      hits.forEach((r) => Object.assign(r, data));
      return { count: hits.length };
    }),
    upsert: vi.fn(async ({ where, create, update }: { where: Where; create: Row; update: Row }) => {
      const row = rows.find((r) => matches(r, where));
      if (row) {
        Object.assign(row, update);
        return row;
      }
      return insert(create);
    }),
    delete: vi.fn(async ({ where }: { where: Where }) => {
      const index = rows.findIndex((r) => matches(r, where));
      if (index === -1) throw new Error(`${name}.delete: record not found`);
      return rows.splice(index, 1)[0];
    }),
    deleteMany: vi.fn(async ({ where }: { where?: Where } = {}) => {
      const keep = rows.filter((r) => !matches(r, where));
      const count = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return { count };
    }),
  };
  return model;
}

function createFakeDb() {
  const now = () => new Date();
  const models = {
    user: createModel("user", { unique: ["email"], defaults: () => ({ createdAt: now(), updatedAt: now() }) }),
    loginToken: createModel("loginToken", {
      unique: ["token"],
      defaults: () => ({ purpose: "login", usedAt: null, createdAt: now() }),
    }),
    consent: createModel("consent", { defaults: () => ({ consentTimestamp: now(), withdrawalTimestamp: null }) }),
    newsletterSubscription: createModel("newsletterSubscription", {
      unique: ["userId"],
      defaults: () => ({ status: "active", lastSentAt: null, createdAt: now(), updatedAt: now() }),
    }),
    userArtistPreference: createModel("userArtistPreference", { defaults: () => ({ createdAt: now(), updatedAt: now() }) }),
    userPreference: createModel("userPreference", { unique: ["userId"], defaults: () => ({ updatedAt: now() }) }),
    connectedAccount: createModel("connectedAccount", { defaults: () => ({ connectedAt: now(), disconnectedAt: null }) }),
    spotifyImportDraft: createModel("spotifyImportDraft", { defaults: () => ({ connectedAt: now(), createdAt: now() }) }),
    sentDigestItem: createModel("sentDigestItem", { defaults: () => ({ sentAt: now() }) }),
    radarEdition: createModel("radarEdition", { defaults: () => ({ createdAt: now() }) }),
  };

  type Models = typeof models;
  const allModels = Object.values(models);

  const db = {
    ...models,
    // Like a real database transaction: if the callback throws, every row
    // change made inside it is undone ("all or nothing").
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg !== "function") return Promise.all(arg as unknown[]);
      const snapshot = allModels.map((m) => structuredClone(m.rows));
      try {
        return await (arg as (tx: Models) => unknown)(db);
      } catch (err) {
        allModels.forEach((m, i) => m.rows.splice(0, m.rows.length, ...snapshot[i]));
        throw err;
      }
    }),
  };
  return db;
}

export const fakeDb = createFakeDb();
export type FakeDb = typeof fakeDb;

function resetFakeDb() {
  for (const [key, model] of Object.entries(fakeDb)) {
    if (key.startsWith("$")) continue;
    const m = model as ReturnType<typeof createModel>;
    m.rows.splice(0, m.rows.length);
  }
  vi.clearAllMocks();
}

// ---------------------------------------------------------------------------
// Fake cookie store (stands in for next/headers' cookies())
// ---------------------------------------------------------------------------

const cookieValues = new Map<string, string>();

export const cookieStore = {
  get: vi.fn((name: string) => (cookieValues.has(name) ? { name, value: cookieValues.get(name)! } : undefined)),
  has: vi.fn((name: string) => cookieValues.has(name)),
  set: vi.fn((name: string, value: string) => {
    cookieValues.set(name, value);
  }),
  delete: vi.fn((name: string) => {
    cookieValues.delete(name);
  }),
};

// ---------------------------------------------------------------------------
// Fake email provider (collects mails instead of sending them)
// ---------------------------------------------------------------------------

export interface SentEmail {
  to: string;
  subject: string;
  html: string;
}

export const sentEmails: SentEmail[] = [];

export const TEST_ORIGIN = "http://localhost:3000";

/** Pulls the first link to the given path (e.g. "/api/auth/confirm") out of a
 * mail's HTML, so a test can follow it like a person clicking it would. */
export function extractLink(html: string, path: string): string | null {
  const match = html.match(new RegExp(`${TEST_ORIGIN}${path}\\?token=[a-f0-9]+`));
  return match ? match[0] : null;
}

// ---------------------------------------------------------------------------
// Module replacements for vi.mock
// ---------------------------------------------------------------------------

export const dbModule = { db: fakeDb };

export const headersModule = {
  cookies: async () => cookieStore,
  headers: async () => new Headers({ host: "localhost:3000" }),
};

export const emailModule = {
  emailProvider: {
    name: "test",
    sendEmail: vi.fn(async (params: SentEmail) => {
      sentEmails.push(params);
      return { id: `test-${sentEmails.length}` };
    }),
  },
};

export const appUrlModule = {
  getAppOrigin: async () => TEST_ORIGIN,
};

export function resetMocks() {
  resetFakeDb();
  cookieValues.clear();
  sentEmails.splice(0, sentEmails.length);
}
