import { test } from "node:test";
import assert from "node:assert/strict";
import { cachedLoad, dbFetch, LOAD_TIMEOUT_MS } from "../src/library.ts";

test("database downloads: shared while on their way, kept when they arrive, tried again after a failure", async () => {
  const cache = new Map<string, Promise<string>>();
  let calls = 0;
  let fail = true;
  const load = () => {
    calls++;
    return fail ? Promise.reject(new Error("offline")) : Promise.resolve("shard");
  };
  // A dropped connection: both asks share the one failed download.
  const a = cachedLoad(cache, "dayton-audio", load);
  const b = cachedLoad(cache, "dayton-audio", load);
  assert.equal(a, b);
  await assert.rejects(a);
  assert.equal(calls, 1);
  // Back online: the brand loads (before, the failed download was kept for the rest of the visit).
  fail = false;
  assert.equal(await cachedLoad(cache, "dayton-audio", load), "shard");
  assert.equal(calls, 2);
  // Once in, it's kept.
  assert.equal(await cachedLoad(cache, "dayton-audio", load), "shard");
  assert.equal(calls, 2);
});

test("#1325: a database download that never answers fails after its time limit and is tried again", async () => {
  assert.ok(LOAD_TIMEOUT_MS >= 10_000 && LOAD_TIMEOUT_MS <= 60_000);
  // A connection that stalls: answers only when the download is called off.
  const stall = ((_url: string, init?: RequestInit) =>
    new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;
  const cache = new Map<string, Promise<Response>>();
  // AbortSignal.timeout's timer doesn't keep Node running: hold the test open while it waits.
  const hold = setTimeout(() => {}, 5000);
  const first = cachedLoad(cache, "dayton-audio", () => dbFetch("/db/dayton-audio.json", {}, 20, stall));
  await assert.rejects(first, (e: Error) => e.name === "TimeoutError");
  clearTimeout(hold);
  assert.equal(cache.has("dayton-audio"), false, "forgotten, so the next ask downloads it again");
  const ok = (async () => new Response("{}")) as typeof fetch;
  assert.equal(await (await cachedLoad(cache, "dayton-audio", () => dbFetch("/db/dayton-audio.json", {}, 20, ok))).text(), "{}");
});
