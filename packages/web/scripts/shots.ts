/**
 * Screenshots of screens at 390 and 1280 px for a UI PR (e2e/surfaces.ts lists them).
 *
 *   pnpm shots                    every surface
 *   pnpm shots boxes-line settings
 *   pnpm shots --list             the surface names
 *   pnpm shots --chrome <path>    use this Chrome (when Playwright's own can't be installed)
 *
 * PNGs go to packages/web/shots/<surface>-<phone|desktop>.png (not committed).
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SURFACES } from "../e2e/surfaces.ts";

const args = process.argv.slice(2);
if (args.includes("--list")) {
  console.log(Object.keys(SURFACES).join("\n"));
  process.exit(0);
}
const at = args.indexOf("--chrome");
const chrome = at >= 0 ? args.splice(at, 2)[1] : undefined;
const unknown = args.filter((a) => !SURFACES[a]);
if (unknown.length) {
  console.error(`Unknown surface: ${unknown.join(", ")}. Known: ${Object.keys(SURFACES).join(", ")}`);
  process.exit(1);
}
const web = fileURLToPath(new URL("..", import.meta.url));
const run = spawnSync("pnpm", ["exec", "playwright", "test", "e2e/shots.spec.ts"], {
  cwd: web,
  stdio: "inherit",
  env: { ...process.env, SHOTS: args.join(","), ...(chrome ? { SHOTS_CHROME: chrome } : {}) },
});
console.log(`\nShots in ${web}shots/`);
process.exit(run.status ?? 1);
