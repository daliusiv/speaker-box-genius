import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const src = (f: string) => join(import.meta.dirname, "../src", f);

// #1918: GLADEN's importer read 356 pages, found no drivers and still ended green.
test("a website import that reads no drivers fails the run", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "none-read-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A page whose layout changed: nothing on it is read.
  const pages = join(dir, "pages.json");
  writeFileSync(pages, JSON.stringify([]));
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", src("accuton.ts"), "--pages", pages, "--dry-run"], {
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: "", REPORT_DIR: dir },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /::error::Accuton: no drivers found/);
  assert.match(r.stdout, /Written: 0\./, "the report is still there to read");
});

// Each importer with its own product loop, run against a site that answers but lists nothing it can read.
const site = {
  "bishopsound.ts": { brand: "BishopSound", files: { "products.json": "{\"products\":[]}", "product.html": "" } },
  "dayton.ts": { brand: "Dayton Audio", pages: {} },
  // An empty product list stops SB's run earlier, so its one page has no product on it.
  "sb.ts": { brand: "SB Acoustics", pages: { "/sitemap.xml": "<urlset><url><loc>https://sbacoustics.com/products/x</loc></url></urlset>" } },
  "seas.ts": { brand: "SEAS", pages: {} },
  "sica.ts": { brand: "Sica", pages: { "/wp-json/": "[]" } },
} as Record<string, { brand: string; files?: Record<string, string>; pages?: Record<string, string> }>;

// Run before the importer: no request leaves the test, every address answers 200 with its text ("" when it has none).
const OFFLINE = `
import https from "node:https";
import { EventEmitter } from "node:events";
const pages = JSON.parse(process.env.FAKE_SITE);
const body = (url) => Object.entries(pages).find(([k]) => String(url).includes(k))?.[1] ?? "";
globalThis.fetch = async (url) => new Response(body(url), { status: 200 });
https.get = (url, _opts, cb) => {
  const res = Object.assign(new EventEmitter(), { statusCode: 200, headers: {} });
  queueMicrotask(() => { cb(res); res.emit("data", Buffer.from(body(url))); res.emit("end"); });
  return new EventEmitter();
};`;

for (const [file, { brand, files, pages }] of Object.entries(site))
  test(`${brand}: an import that reads no drivers fails the run`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "none-read-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const offline = join(dir, "offline.mjs");
    writeFileSync(offline, OFFLINE);
    for (const [name, text] of Object.entries(files ?? {})) writeFileSync(join(dir, name), text);
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--import", offline, src(file), ...(files ? ["--pages", dir] : []), "--dry-run"], {
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: "", REPORT_DIR: dir, DELAY_MS: "0", FAKE_SITE: JSON.stringify(pages ?? {}) },
      timeout: 60_000,
    });
    assert.equal(r.status, 1, r.stderr);
    assert.ok(r.stderr.includes(`::error::${brand}: no drivers found`), r.stderr);
    assert.ok(existsSync(join(dir, `${file.replace(".ts", "")}-import-report.md`)), "the report is still there to read, and not in the repo");
  });
