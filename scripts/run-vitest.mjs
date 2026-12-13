// Starts Vitest, passing on any arguments (`npm test` → `vitest run`).
//
// Why not call `vitest` directly: on Windows a terminal can sit in
// "c:\..." instead of "C:\..." (VS Code does this, for example). Vitest
// then loads its own code twice under two spellings of the same path and
// every test file fails with "Vitest failed to find the runner". Starting
// it from the same folder spelled with an upper-case drive letter avoids
// that. On macOS/Linux this changes nothing.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path
  .resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  .replace(/^[a-z]:/, (drive) => drive.toUpperCase());

const result = spawnSync(
  process.execPath,
  [path.join(projectRoot, "node_modules", "vitest", "vitest.mjs"), ...process.argv.slice(2)],
  { cwd: projectRoot, stdio: "inherit" },
);

process.exit(result.status ?? 1);
