import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { LANDING_REDIRECT } from "./landingRedirect.ts";

/** Runs the shipped inline script against a fake address; returns where it sent the visitor (null: stayed). */
function run(url: string, opts: { stored?: string[]; standalone?: boolean; storageThrows?: boolean; referrer?: string } = {}): string | null {
  const u = new URL(url, "https://speakerboxgenius.com");
  let to: string | null = null;
  const store = new Map((opts.stored ?? []).map((k) => [k, "1"]));
  const localStorage = {
    getItem(k: string) {
      if (opts.storageThrows) throw new Error("SecurityError");
      return store.has(k) ? store.get(k)! : null;
    },
  };
  const window = { matchMedia: (q: string) => ({ matches: !!opts.standalone && q === "(display-mode: standalone)" }) };
  const code = /<script>([\s\S]*)<\/script>/.exec(LANDING_REDIRECT)![1]!;
  runInNewContext(code, {
    location: { hash: u.hash, search: u.search, host: u.host, replace: (x: string) => (to = x) },
    document: { referrer: opts.referrer ?? "" },
    URL,
    window,
    navigator: {},
    localStorage,
  });
  return to;
}

test("old links to the app at / open it at /app/, with the design and query kept", () => {
  assert.equal(run("/#z=abc"), "/app/#z=abc");
  assert.equal(run("/#s=abc"), "/app/#s=abc");
  assert.equal(run("/#assistant"), "/app/#assistant");
  assert.equal(run("/#assistant=xyz"), "/app/#assistant=xyz");
  assert.equal(run("/#assistant:car"), "/app/#assistant:car");
  assert.equal(run("/?view=system#z=abc"), "/app/?view=system#z=abc");
  assert.equal(run("/?ref=mcp#z=abc"), "/app/?ref=mcp#z=abc");
  // A link with `?home` still opens a design it carries.
  assert.equal(run("/?home#z=abc"), "/app/?home#z=abc");
});

test("a first visit, a crawler and the page's own anchors stay on the landing page", () => {
  assert.equal(run("/"), null);
  assert.equal(run("/#examples"), null);
  assert.equal(run("/#faq"), null);
  assert.equal(run("/?utm_source=x"), null);
});

test("a returning visitor stays on the landing page: the app and its last project are at /app/", () => {
  for (const k of ["sbg.visited", "sbg.tips-dismissed", "speaker-box-genius.projects"]) assert.equal(run("/", { stored: [k] }), null, k);
  assert.equal(run("/", { stored: ["sbg.visited"], referrer: "https://www.google.com/" }), null);
  assert.equal(run("/?home", { stored: ["sbg.visited"] }), null);
  // A design link always opens the app, wherever it was clicked.
  assert.equal(run("/#z=abc", { stored: ["sbg.visited"], referrer: "https://speakerboxgenius.com/guides/x/" }), "/app/#z=abc");
});

test("the installed app (its old start address was /) opens the app", () => {
  assert.equal(run("/", { standalone: true }), "/app/");
});
