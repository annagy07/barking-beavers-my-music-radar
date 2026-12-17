import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for server-side logic only (no browser, no React rendering).
// Tests never touch a real database: Prisma, cookies and the email provider
// are replaced with fakes inside each test.
// Run them via `npm test` (see scripts/run-vitest.mjs for why not plain `vitest`).
export default defineConfig({
  resolve: {
    // Lets tests use the same "@/..." imports as the app (see tsconfig.json).
    tsconfigPaths: true,
    alias: {
      // "server-only" throws when imported outside a Next.js server bundle.
      // In tests we run server code directly, so swap it for an empty module.
      "server-only": fileURLToPath(new URL("./test/empty.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
