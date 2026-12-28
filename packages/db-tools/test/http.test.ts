import { after, before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { getText, plainGetText } from "../src/http.ts";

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

// SB Acoustics, SEAS and Sica: node:https with plain headers. `answers`: status, body and redirect, in order.
async function plain(t: TestContext, answers: [number, string, string?][]): Promise<{ got: string; asked: string[] }> {
  const asked: string[] = [];
  t.mock.method(https, "get", ((url: string, opts: { headers: Record<string, string> }, cb: (res: unknown) => void) => {
    assert.deepEqual(opts.headers, { "User-Agent": "ours" });
    asked.push(url);
    const [statusCode, body, location] = answers.shift()!;
    const res = Object.assign(new EventEmitter(), { statusCode, headers: location ? { location } : {} });
    queueMicrotask(() => {
      cb(res);
      res.emit("data", Buffer.from(body));
      res.emit("end");
    });
    return new EventEmitter();
  }) as unknown as typeof https.get);
  const got = await plainGetText("https://a.test/x", { headers: { "User-Agent": "ours" }, backoffMs: () => 0 }).catch((e: Error) => `error: ${e.message}`);
  return { got, asked };
}

test("plain GET: redirects are followed, a 5xx is tried again, 403 and 404 are final", async (t) => {
  assert.deepEqual(await plain(t, [[301, "", "/y"], [200, "page"]]), { got: "page", asked: ["https://a.test/x", "https://a.test/y"] });
  assert.deepEqual(await plain(t, [[503, ""], [200, "page"]]), { got: "page", asked: ["https://a.test/x", "https://a.test/x"] });
  assert.equal((await plain(t, [[500, ""], [500, ""], [500, ""]])).got, "error: 500 https://a.test/x");
  for (const s of [403, 404]) assert.deepEqual(await plain(t, [[s, ""]]), { got: `error: ${s} https://a.test/x`, asked: ["https://a.test/x"] });
});

// With a time limit: a request that nothing ends would leave it waiting.
test("plain GET: a network error or a timeout isn't tried again", { timeout: 5000 }, async (t) => {
  let asked = 0;
  let sent: { timeout?: number } = {};
  // Like node's own: "timeout" only says so, and the caller's destroy(error) is what ends the request.
  const failing = (fail: (req: EventEmitter) => void) => {
    t.mock.method(https, "get", ((_url: string, opts: { timeout?: number }) => {
      asked++;
      sent = opts;
      const req = Object.assign(new EventEmitter(), { destroy: (e: Error) => req.emit("error", e) });
      queueMicrotask(() => fail(req));
      return req;
    }) as unknown as typeof https.get);
    asked = 0;
  };
  const opts = { headers: {}, backoffMs: () => 0 };
  failing((req) => req.emit("error", new Error("socket hang up")));
  await assert.rejects(plainGetText("https://a.test/x", opts), /^Error: socket hang up$/);
  assert.equal(asked, 1);
  assert.equal(sent.timeout, 40_000);
  failing((req) => req.emit("timeout"));
  await assert.rejects(plainGetText("https://a.test/x", { ...opts, timeoutMs: 1234 }), /^Error: timeout https:\/\/a\.test\/x$/);
  assert.equal(asked, 1);
  assert.equal(sent.timeout, 1234);
});

test("plain GET: 5 redirects are followed, a sixth isn't", async (t) => {
  const hops = (n: number): [number, string, string?][] => Array.from({ length: n }, (_, i) => [302, "", `/${i + 1}`]);
  assert.equal((await plain(t, [...hops(5), [200, "page"]])).got, "page");
  const r = await plain(t, [...hops(6), ...hops(6), ...hops(6)]);
  assert.equal(r.got, "error: 302 https://a.test/x");
  // Each of the 3 tries: the page and 5 redirects.
  assert.equal(r.asked.length, 18);
});
