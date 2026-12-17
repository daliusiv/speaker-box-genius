import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getText } from "../src/http.ts";

/** A fetch that answers from a script, one entry per call; counts the calls. */
function scripted(steps: ("drop" | "hang" | number)[]) {
  let calls = 0;
  const f = ((_url: string, init?: RequestInit) => {
    const step = steps[Math.min(calls++, steps.length - 1)]!;
    if (step === "drop") return Promise.reject(new TypeError("fetch failed"));
    if (step === "hang") return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
    return Promise.resolve(new Response(step === 200 ? "page" : "x", { status: step }));
  }) as unknown as typeof fetch;
  return { f, calls: () => calls };
}

const quick = { backoffMs: () => 1, timeoutMs: 50 };

// A real request keeps the process alive while it waits; the scripted "hang" has nothing to, and
// AbortSignal.timeout's timer doesn't hold the event loop open by itself.
let keepAlive: ReturnType<typeof setInterval>;
before(() => (keepAlive = setInterval(() => {}, 1000)));
after(() => clearInterval(keepAlive));

test("importers' GET: network errors, timeouts, 429 and 5xx are tried again; the page comes back", async () => {
  // The importers used to retry only HTTP errors: a dropped connection or a server that never
  // answered ended the whole import.
  const s = scripted(["drop", "hang", 200]);
  assert.equal(await getText("https://example.com/p", { ...quick, fetch: s.f }), "page");
  assert.equal(s.calls(), 3);
  const t = scripted([503, 429, 200]);
  assert.equal(await getText("https://example.com/p", { ...quick, fetch: t.f }), "page");
});

test("importers' GET: 403 and 404 are final at once; anything else after the last try names the address", async () => {
  for (const status of [403, 404, 400]) {
    const s = scripted([status]);
    await assert.rejects(getText("https://example.com/gone", { ...quick, fetch: s.f }), new RegExp(`^Error: ${status} https://example.com/gone$`));
    assert.equal(s.calls(), 1);
  }
  const hang = scripted(["hang"]);
  await assert.rejects(getText("https://example.com/slow", { ...quick, fetch: hang.f }), /example\.com\/slow: no answer in 0\.05 s \(after 3 tries\)/);
  assert.equal(hang.calls(), 3);
  const down = scripted([502]);
  await assert.rejects(getText("https://example.com/down", { ...quick, fetch: down.f }), /502 https:\/\/example\.com\/down/);
  assert.equal(down.calls(), 3);
});
