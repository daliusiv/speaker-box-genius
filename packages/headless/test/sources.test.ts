import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { buildIndex, buildShards, DB_FORMAT } from "../../db-tools/src/bundleData.ts";
import { loadDatabase } from "../../db-tools/src/load.ts";
import { defaultCacheDir, driverRecord, siteDatabase, treeDatabase, type DbIndex } from "../src/index.ts";

const EXAMPLES = resolve(import.meta.dirname, "../../../docs/examples");
const tmp: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "sbg-headless-"));
  tmp.push(d);
  return d;
};
after(() => tmp.forEach((d) => rmSync(d, { recursive: true, force: true })));

test("treeDatabase reads a checkout and hands out the bundle shapes", async () => {
  const db = treeDatabase(EXAMPLES);
  assert.equal(db.label, EXAMPLES);
  const index = await db.index();
  assert.equal(index.drivers[0]!.id, "example-audio/ex10-4");
  const shard = await db.shard("example-audio");
  assert.ok(shard.drivers["example-audio/ex10-4"]);
  assert.ok(shard.passiveRadiators["example-audio/ex10-pr"]);
  await assert.rejects(db.shard("nope"), /No brand "nope"/);
});

test("treeDatabase throws with the errors when the database is invalid", async () => {
  const root = tempDir();
  mkdirSync(join(root, "drivers", "bad-brand"), { recursive: true });
  writeFileSync(join(root, "drivers", "bad-brand", "broken.json"), "{ nope");
  await assert.rejects(treeDatabase(root).index(), /has errors[\s\S]*invalid JSON/);
});

test("defaultCacheDir follows the platform conventions", () => {
  assert.equal(defaultCacheDir({ XDG_CACHE_HOME: "/x" }, "linux"), join("/x", "speaker-box-genius", "db"));
  assert.equal(defaultCacheDir({ LOCALAPPDATA: "C:\\L" }, "win32"), join("C:\\L", "speaker-box-genius", "db"));
});

/** An in-process site serving the example database; counts requests and can be told to fail. */
async function startSite() {
  const gen = { value: "2026-01-01T00:00:00.000Z" };
  const db = loadDatabase(EXAMPLES);
  const requests: { method: string; url: string; inm?: string }[] = [];
  const state = { down: false };
  const server: Server = createServer((req, res) => {
    requests.push({ method: req.method!, url: req.url!, inm: req.headers["if-none-match"] as string | undefined });
    if (state.down) return void req.socket.destroy();
    const url = new URL(req.url!, "http://x");
    if (url.pathname === "/db/index.json") {
      const etag = `"${gen.value}"`;
      if (req.headers["if-none-match"] === etag) return void res.writeHead(304, { etag }).end();
      return void res.writeHead(200, { etag, "content-type": "application/json" }).end(JSON.stringify(buildIndex(db, gen.value)));
    }
    const brand = url.pathname.match(/^\/db\/([a-z0-9-]+)\.json$/)?.[1];
    const shard = brand ? buildShards(db).get(brand) : undefined;
    if (!shard) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(shard));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/db/`;
  return { base, gen, requests, state, close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))) };
}

test("siteDatabase: caches, honours maxAge, revalidates with ETag, survives outages", async () => {
  const site = await startSite();
  try {
    const cacheDir = tempDir();
    const mk = (maxAgeMs = 60_000) => siteDatabase({ base: site.base, cacheDir, maxAgeMs });

    // First fetch writes the cache; every request is a plain GET.
    const a = mk();
    const index = (await a.index()) as DbIndex;
    assert.equal(index.generated, site.gen.value);
    assert.ok(existsSync(join(cacheDir, "index.json")));
    assert.deepEqual(site.requests.map((r) => r.url), ["/db/index.json"]);
    const shard = await a.shard("example-audio");
    assert.ok(shard.drivers["example-audio/ex10-4"]);
    assert.equal(site.requests[1]!.url, `/db/example-audio.json?v=${encodeURIComponent(site.gen.value)}`);
    assert.ok(site.requests.every((r) => r.method === "GET"));
    assert.deepEqual(readdirSync(cacheDir).sort(), ["example-audio.json", "index.json"], "no temp files left behind");

    // A new instance within maxAge: no requests at all.
    const n = site.requests.length;
    const b = mk();
    await b.index();
    await b.shard("example-audio");
    assert.equal(site.requests.length, n);

    // Past maxAge: revalidates with If-None-Match, gets 304, keeps the cache (and touches it).
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(join(cacheDir, "index.json"), old, old);
    const c = mk();
    assert.equal((await c.index()).generated, site.gen.value);
    assert.equal(site.requests.length, n + 1);
    assert.equal(site.requests.at(-1)!.inm, `"${site.gen.value}"`);
    await c.shard("example-audio");
    assert.equal(site.requests.length, n + 1, "brand file still valid for this generation");
    await mk().index();
    assert.equal(site.requests.length, n + 1, "the 304 refreshed the cache age");

    // Network down: stale cache is used, whatever its age.
    utimesSync(join(cacheDir, "index.json"), old, old);
    site.state.down = true;
    const d = mk();
    assert.equal((await d.index()).generated, site.gen.value);
    assert.ok((await d.shard("example-audio")).drivers["example-audio/ex10-4"]);
    site.state.down = false;

    // New generation: index replaced, brand refetched; an unknown brand is a clear error.
    site.gen.value = "2026-02-02T00:00:00.000Z";
    utimesSync(join(cacheDir, "index.json"), old, old);
    const m = site.requests.length;
    const e = mk();
    assert.equal((await e.index()).generated, site.gen.value);
    await e.shard("example-audio");
    assert.equal(site.requests.length, m + 2);
    assert.match(site.requests.at(-1)!.url, /example-audio\.json\?v=2026-02-02/);
    await assert.rejects(e.shard("no-such-brand"), /No brand "no-such-brand"/);
    await assert.rejects(e.shard("../etc"), /No brand/);
  } finally {
    await site.close();
  }
});

test("siteDatabase: nothing cached and no network gives the clear error", async () => {
  const site = await startSite();
  site.state.down = true;
  try {
    await assert.rejects(siteDatabase({ base: site.base, cacheDir: tempDir() }).index(), /Can't reach speakerboxgenius\.com and nothing cached yet.*--db <repo checkout>/);
  } finally {
    await site.close();
  }
});

test("siteDatabase: a brand file that can't be read is never a missing driver; an earlier cached copy is used", async () => {
  const db0 = loadDatabase(EXAMPLES);
  const index = buildIndex(db0, "new");
  const shard = buildShards(db0).get("example-audio")!;
  const id = "example-audio/ex10-4";
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
  const serving = (brand: () => Promise<Response>) => (async (url: string) => (String(url).includes("index.json") ? json(index) : brand())) as unknown as typeof fetch;
  const fresh = (brand: () => Promise<Response>, cacheDir = tempDir()) => siteDatabase({ cacheDir, fetch: serving(brand), maxAgeMs: 0 });
  const down = async (): Promise<Response> => {
    throw new TypeError("fetch failed");
  };

  // Nothing cached: each failure says what happened, never "isn't in the database".
  await assert.rejects(driverRecord(fresh(down), id), /Can't reach .* to fetch brand "example-audio"/);
  await assert.rejects(driverRecord(fresh(async () => new Response("oops", { status: 503 })), id), /answered 503/);
  await assert.rejects(driverRecord(fresh(async () => new Response("<html>Sign in to Wi-Fi</html>", { status: 200 })), id), /isn't the driver database/);
  await assert.rejects(driverRecord(fresh(async () => json({ entries: [] })), id), /isn't in a form this version reads/);
  // A brand the database doesn't have (404) is still a plain "not found".
  assert.equal(await driverRecord(fresh(async () => new Response("", { status: 404 })), "no-brand/x"), null);

  // The brand was cached under an earlier index: used when the new one can't be fetched.
  const cacheDir = tempDir();
  writeFileSync(join(cacheDir, "example-audio.json"), JSON.stringify({ generated: "old", shard }));
  let online = false;
  const flaky = fresh(async () => (online ? json(shard) : down()), cacheDir);
  assert.ok(await driverRecord(flaky, id));
  // Not kept for the session: once the network is back, the current brand file is fetched and cached.
  online = true;
  assert.ok(await driverRecord(flaky, id));
  assert.match(readFileSync(join(cacheDir, "example-audio.json"), "utf8"), /"generated":"new"/);

  // An index.json this version can't read: the cached one is used, or the error says to update.
  const newer = (async () => json({ v: 9, data: {} })) as unknown as typeof fetch;
  await assert.rejects(siteDatabase({ cacheDir: tempDir(), fetch: newer }).index(), /isn't in a form this version reads.*speaker-box-genius@latest/);
  const withCache = tempDir();
  writeFileSync(join(withCache, "index.json"), JSON.stringify({ index }));
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(join(withCache, "index.json"), old, old);
  assert.equal((await siteDatabase({ cacheDir: withCache, fetch: newer, maxAgeMs: 1 }).index()).generated, "new");
});

test("siteDatabase: offline reads the cache only and never fetches", async () => {
  const never = (() => {
    throw new Error("fetch called");
  }) as unknown as typeof fetch;
  await assert.rejects(siteDatabase({ cacheDir: tempDir(), offline: true, fetch: never }).index(), /nothing cached yet/);

  const site = await startSite();
  try {
    const cacheDir = tempDir();
    const online = siteDatabase({ base: site.base, cacheDir });
    await online.index();
    await online.shard("example-audio");
    const n = site.requests.length;
    const off = siteDatabase({ base: site.base, cacheDir, offline: true, fetch: never, maxAgeMs: 0 });
    assert.ok((await off.index()).drivers.length > 0);
    assert.ok((await off.shard("example-audio")).drivers["example-audio/ex10-4"]);
    assert.equal(site.requests.length, n);
  } finally {
    await site.close();
  }
});

test("siteDatabase: the index's format number; missing reads as 1, a newer one is refused (#1204)", async () => {
  const db0 = loadDatabase(EXAMPLES);
  const index = buildIndex(db0, "new") as unknown as DbIndex & Record<string, unknown>;
  assert.equal(index.format, DB_FORMAT);
  assert.equal(DB_FORMAT, 1);
  const { format: _, ...noFormat } = index;
  const serve = (v: unknown) => (async () => new Response(JSON.stringify(v), { status: 200 })) as unknown as typeof fetch;

  // Format 1, and an index written before the field existed (today's live /db/), both read.
  assert.equal((await siteDatabase({ cacheDir: tempDir(), fetch: serve(index) }).index()).generated, "new");
  assert.equal((await siteDatabase({ cacheDir: tempDir(), fetch: serve(noFormat) }).index()).generated, "new");

  // Format 2: refused with the update message, even though its fields look readable.
  const newer = serve({ ...index, format: 2, generated: "newer" });
  await assert.rejects(siteDatabase({ cacheDir: tempDir(), fetch: newer }).index(), /isn't in a form this version reads.*npx -y speaker-box-genius@latest/);
  for (const bad of [0, 1.5, "1"]) {
    await assert.rejects(siteDatabase({ cacheDir: tempDir(), fetch: serve({ ...index, format: bad }) }).index(), /isn't in a form this version reads/, String(bad));
  }

  // ... and a readable cached copy (with or without the field) is used instead.
  const old = new Date(Date.now() - 3_600_000);
  for (const cachedIndex of [index, noFormat]) {
    const withCache = tempDir();
    writeFileSync(join(withCache, "index.json"), JSON.stringify({ index: cachedIndex }));
    utimesSync(join(withCache, "index.json"), old, old);
    assert.equal((await siteDatabase({ cacheDir: withCache, fetch: newer, maxAgeMs: 1 }).index()).generated, "new");
  }

  // A cached index of a higher format counts as no cache: fetched again, or the clear error offline.
  const newerCache = tempDir();
  writeFileSync(join(newerCache, "index.json"), JSON.stringify({ index: { ...index, format: 2, generated: "cached-newer" } }));
  assert.equal((await siteDatabase({ cacheDir: newerCache, fetch: serve(index) }).index()).generated, "new");
  const offlineNewer = tempDir();
  writeFileSync(join(offlineNewer, "index.json"), JSON.stringify({ index: { ...index, format: 2 } }));
  await assert.rejects(siteDatabase({ cacheDir: offlineNewer, offline: true }).index(), /isn't in a form this version reads/);
});

test("treeDatabase: a checkout's index carries this version's format", async () => {
  assert.equal((await treeDatabase(EXAMPLES).index()).format, DB_FORMAT);
});

test("#1323: a cache folder that can't be written still answers with what was downloaded", async () => {
  const db0 = loadDatabase(EXAMPLES);
  const index = buildIndex(db0, "new");
  const shard = buildShards(db0).get("example-audio")!;
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
  const fetchOk = (async (url: string) => json(String(url).includes("index.json") ? index : shard)) as unknown as typeof fetch;
  // A file where the cache folder should be: mkdir fails (EEXIST / ENOTDIR), as in a read-only home.
  const blocked = join(tempDir(), "cache");
  writeFileSync(blocked, "not a folder");
  const db = siteDatabase({ cacheDir: blocked, fetch: fetchOk, maxAgeMs: 0 });
  assert.equal((await db.index()).generated, "new", "the index, not \"can't reach\"");
  assert.ok(await driverRecord(db, "example-audio/ex10-4"), "the brand file, not a raw mkdir error");
  assert.equal(readFileSync(blocked, "utf8"), "not a folder", "nothing written");
});

test("#1260 B16: only brands the index lists are fetched or read from the cache", async () => {
  const db0 = loadDatabase(EXAMPLES);
  const index = buildIndex(db0, "new");
  const shard = buildShards(db0).get("example-audio")!;
  const urls: string[] = [];
  const fetchAll = (async (url: string) => {
    urls.push(String(url));
    return new Response(JSON.stringify(String(url).includes("index.json") ? index : shard), { status: 200 });
  }) as unknown as typeof fetch;
  const cacheDir = tempDir();
  // A brand file in the cache that the index doesn't list is not used either.
  writeFileSync(join(cacheDir, "planted.json"), JSON.stringify({ generated: "new", shard }));
  const db = siteDatabase({ cacheDir, fetch: fetchAll });

  // Listed: fetched as before.
  assert.ok(await driverRecord(db, "example-audio/ex10-4"));
  assert.equal(urls.filter((u) => !u.includes("index.json")).length, 1);

  // Not listed (well-formed slugs a site would answer, or one that's only in the cache): not found, no request.
  for (const id of ["no-such-brand/x", "planted/x", "index/x", "a-1/b"]) {
    assert.equal(await driverRecord(db, id), null, id);
    await assert.rejects(db.shard(id.split("/")[0]!), /No brand/, id);
  }
  assert.deepEqual(urls.filter((u) => !u.includes("index.json")).map((u) => new URL(u).pathname), ["/db/example-audio.json"]);

  // Offline too: a listed brand from the cache, an unlisted one not found.
  const off = siteDatabase({ cacheDir, offline: true });
  assert.ok(await driverRecord(off, "example-audio/ex10-4"));
  assert.equal(await driverRecord(off, "planted/x"), null);

  // A brand listed only through its PRs or a files-only tweeter counts as listed.
  const prOnly = { ...index, drivers: [], filesOnly: [], passiveRadiators: index.passiveRadiators };
  const viaPr = siteDatabase({ cacheDir: tempDir(), fetch: (async (u: string) => new Response(JSON.stringify(String(u).includes("index.json") ? prOnly : shard), { status: 200 })) as unknown as typeof fetch });
  assert.ok((await viaPr.shard("example-audio")).passiveRadiators["example-audio/ex10-pr"]);
});
