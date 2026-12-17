import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { failedChunkUrl, isChunkLoadError, loadChunk, RELOAD_KEY, type ChunkEnv } from "../src/lazyChunk.ts";

/**
 * A tab opened before a deploy asks for the old build's lazy files (issue #817:
 * "Failed to fetch dynamically imported module: …/assets/Box3D-CtJG21t9.js" on opening the 3D view).
 * The page must reload once for the new build instead of failing the view.
 */
function env(stored: string | null = null, at = 1_000_000) {
  const store = new Map<string, string>();
  if (stored !== null) store.set(RELOAD_KEY, stored);
  let reloads = 0;
  const e: ChunkEnv = {
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
    reload: () => void reloads++,
    now: () => at,
  };
  return { e, store, reloads: () => reloads };
}

const missing = (msg = "Failed to fetch dynamically imported module: https://x.test/assets/Box3D-CtJG21t9.js") => () =>
  Promise.reject(new TypeError(msg));

test("lazy file gone after a deploy: the page reloads once and the view waits", async () => {
  const t = env();
  let settled = false;
  void loadChunk(missing(), t.e).then(
    () => (settled = true),
    () => (settled = true),
  );
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(t.reloads(), 1, "reloaded for the new build");
  assert.equal(t.store.get(RELOAD_KEY), "1000000", "remembers when");
  assert.equal(settled, false, "no error reaches React while the page reloads");
});

test("the same failure again within a minute is thrown (no reload loop)", async () => {
  const t = env("990000", 1_000_000);
  await assert.rejects(loadChunk(missing(), t.e), /dynamically imported module/);
  assert.equal(t.reloads(), 0);
  const later = env("900000", 1_000_000);
  void loadChunk(missing(), later.e);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(later.reloads(), 1, "a minute later (a second deploy) reloads again");
});

test("other errors, and no storage, are thrown as before; a loaded file is returned", async () => {
  const t = env();
  await assert.rejects(loadChunk(() => Promise.reject(new Error("boom")), t.e), /boom/);
  assert.equal(t.reloads(), 0);
  await assert.rejects(loadChunk(missing(), { ...t.e, storage: null }), /dynamically imported module/);
  assert.equal(t.reloads(), 0);
  assert.equal(await loadChunk(() => Promise.resolve(42), t.e), 42);
});

test("each browser's wording of a missing module counts", () => {
  for (const m of [
    "Failed to fetch dynamically imported module: https://x/assets/a.js", // Chrome, Edge
    "Importing a module script failed.", // Safari
    "error loading dynamically imported module: https://x/assets/a.js", // Firefox
  ])
    assert.ok(isChunkLoadError(new TypeError(m)), m);
  assert.ok(!isChunkLoadError(new TypeError("x is undefined")));
});

test("every lazy view in the app goes through lazyChunk", () => {
  const dir = new URL("../src/", import.meta.url);
  const bare: string[] = [];
  for (const f of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(f) || f.endsWith("lazyChunk.ts")) continue;
    if (/\blazy\(\s*\(\)\s*=>\s*import\(/.test(readFileSync(new URL(f, dir), "utf8"))) bare.push(f);
  }
  assert.deepEqual(bare, [], "use lazyChunk(() => import(…)) so a deploy doesn't break the view");
});

test("Try again's retry finds the file the browser named (Chrome keeps a failed import failed, #1211)", () => {
  assert.equal(failedChunkUrl(new TypeError("Failed to fetch dynamically imported module: https://x.test/assets/SettingsPanel-CVIQDjdk.js")), "https://x.test/assets/SettingsPanel-CVIQDjdk.js");
  assert.equal(failedChunkUrl(new TypeError("error loading dynamically imported module: http://localhost:4179/assets/Box3D-a1.js")), "http://localhost:4179/assets/Box3D-a1.js");
  // Safari names no file: Try again imports as before.
  assert.equal(failedChunkUrl(new TypeError("Importing a module script failed.")), null);
  assert.equal(failedChunkUrl(new Error("something else https://x.test/a.js")), null);
});
