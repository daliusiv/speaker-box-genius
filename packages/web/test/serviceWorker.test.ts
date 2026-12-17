import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP, makeWorker } from "./swHarness.ts";

/**
 * public/sw.js run against in-memory caches and a fake network: reading a site page online
 * must never replace the app's saved copy, and a site page not saved yet gets the offline page.
 */
test("a site page read online never replaces the app offline", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  await sw.navigate("/app/");
  await sw.navigate("/guides/port-tuning/");
  sw.setOnline(false);
  assert.equal((await sw.navigate("/app/")).title, "App");
  assert.equal((await sw.navigate("/app/#share-link")).title, "App");
  assert.equal((await sw.navigate("/guides/port-tuning/")).title, "Port tuning");
});

test("the landing page and the menu's site pages are saved with the app (offline, / still opens)", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  sw.setOnline(false);
  for (const [path, title] of [
    ["/", "Landing"],
    ["/guides/", "Guides"],
    ["/drivers/", "Drivers"],
    ["/validation/", "Validation"],
    ["/about/", "About"],
    ["/privacy/", "Privacy"],
  ]) {
    assert.equal((await sw.navigate(path!)).title, title);
  }
});

test("the website header's logo is saved with the app, so the saved site pages show it offline", async () => {
  const build = readFileSync(new URL("../../../site/build.ts", import.meta.url), "utf8");
  const logo = build.match(/<a class="brand"[^>]*><img src="([^"]+)"/)?.[1];
  assert.ok(logo, "the header has a logo");
  const sw = makeWorker({ [logo]: "the logo" });
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  sw.setOnline(false);
  assert.equal(await sw.get(logo), "the logo");
});

test("a site page not saved yet gets the offline page, with a way back to the app", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  sw.setOnline(false);
  const r = await sw.navigate("/guides/port-tuning/");
  assert.equal(r.title, "Offline · Speaker Box Genius");
  assert.equal(r.status, 503);
});

test("on-demand files in offline.json (3D, curve tracer, workers) are saved and survive the tidy-up", async () => {
  const sw = makeWorker({
    "/offline.json": JSON.stringify({ files: ["assets/main-abc.js", "assets/Box3D-abc.js", "assets/designsWorker-abc.js"] }),
    "/assets/Box3D-abc.js": "box3d()",
    "/assets/designsWorker-abc.js": "worker()",
  });
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  await sw.navigate("/app/"); // a fresh page runs the tidy-up again
  sw.setOnline(false);
  assert.equal(await sw.get("/assets/Box3D-abc.js"), "box3d()");
  assert.equal(await sw.get("/assets/designsWorker-abc.js"), "worker()");
});

test("without offline.json nothing used on demand is removed", async () => {
  const sw = makeWorker({
    "/offline.json": JSON.stringify({ files: ["assets/Box3D-abc.js"] }),
    "/assets/Box3D-abc.js": "box3d()",
  });
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  delete sw.site["/offline.json"]; // e.g. a build from before the list, or it fails to load
  await sw.navigate("/app/");
  sw.setOnline(false);
  assert.equal(await sw.get("/assets/Box3D-abc.js"), "box3d()");
});

test("files of an old build are still removed when the list is there", async () => {
  const sw = makeWorker({
    "/offline.json": JSON.stringify({ files: ["assets/main-abc.js"] }),
    "/assets/Box3D-old.js": "old()",
  });
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  assert.equal(await sw.get("/assets/Box3D-old.js"), "old()");
  await sw.navigate("/app/");
  sw.setOnline(false);
  assert.equal(await sw.get("/assets/Box3D-old.js"), null);
});

test("the app lives at /app/: the landing page at / is a site page, never the app", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  await sw.navigate("/");
  sw.setOnline(false);
  assert.equal((await sw.navigate("/")).title, "Landing");
  assert.equal((await sw.navigate("/app/")).title, "App");
  assert.equal((await sw.navigate("/app/index.html")).title, "App");
});

test("the offline page's way back goes to the app at /app/", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  sw.setOnline(false);
  const r = await sw.navigate("/guides/port-tuning/");
  assert.match(r.html, /<a href="https:\/\/sbg\.test\/app\/">Back to the app<\/a>/);
});

test("#1325: a stalled connection gets the saved app after a few seconds, not an endless wait", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  sw.stalled.add("/app/");
  const t0 = performance.now();
  assert.equal((await sw.navigate("/app/")).title, "App");
  assert.ok(performance.now() - t0 < 1000);
  // A database file the same way.
  sw.stalled.add("/db/index.json");
  assert.match((await sw.get("/db/index.json")) ?? "", /brands/);
});

test("the installed app's start screen gives way after 1 s on a slow connection; other files keep 4 s", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  sw.stalled.add("/app/");
  sw.timers.length = 0;
  assert.equal((await sw.navigate("/app/")).title, "App");
  assert.deepEqual(sw.timers, [1000]);
  sw.stalled.add("/db/index.json");
  sw.timers.length = 0;
  await sw.get("/db/index.json");
  assert.deepEqual(sw.timers, [4000]);
});

test("#1325: a server error (5xx) never beats the saved copy; without one it is shown as before", async () => {
  const sw = makeWorker();
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  await sw.navigate("/guides/port-tuning/");
  sw.statusOf.set("/app/", 503);
  sw.statusOf.set("/guides/port-tuning/", 502);
  const app = await sw.navigate("/app/");
  assert.equal(app.title, "App");
  assert.equal(app.status, 200);
  assert.equal((await sw.navigate("/guides/port-tuning/")).title, "Port tuning");
  sw.statusOf.set("/guides/", 500);
  sw.statusOf.set("/guides/new/", 500);
  assert.equal((await sw.navigate("/guides/new/")).status, 500, "nothing saved: the server's answer");
  // A 404 is an answer, not an outage.
  sw.statusOf.clear();
  delete sw.site["/guides/port-tuning/"];
  assert.equal((await sw.navigate("/guides/port-tuning/")).status, 404);
});

test("#1325: a picture with a fixed name is refreshed in the background; hashed files are not fetched again", async () => {
  const sw = makeWorker({ "/landing/hero.png": "old picture", "/assets/main-abc.js": "app()" });
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  assert.equal(await sw.getAndSettle("/landing/hero.png"), "old picture");
  sw.site["/landing/hero.png"] = "new picture";
  assert.equal(await sw.getAndSettle("/landing/hero.png"), "old picture", "the saved copy at once");
  assert.equal(await sw.getAndSettle("/landing/hero.png"), "new picture", "the refreshed copy next time");
  // A hashed file never changes under its name: no request for it once saved.
  assert.equal(await sw.getAndSettle("/assets/main-abc.js"), "app()");
  sw.site["/assets/main-abc.js"] = "changed";
  await sw.getAndSettle("/assets/main-abc.js");
  assert.equal(await sw.getAndSettle("/assets/main-abc.js"), "app()");
});

test("#1475: a network answer that comes after the saved app was shown still refreshes the saved files", async () => {
  const sw = makeWorker({ "/assets/main-new.js": "new()" });
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  // A new build: its page links a new file; the network answers after the 1 s wait (10 ms here; it answers at 40 ms).
  sw.site["/app/"] = APP.replace("main-abc.js", "main-new.js");
  sw.delayed.set("/app/", 40);
  assert.equal((await sw.navigate("/app/")).html.includes("main-abc.js"), true, "the saved copy at once");
  await new Promise((d) => setTimeout(d, 80));
  await Promise.all(sw.lateWaits);
  assert.equal(sw.refused(), 0, "the late refresh is kept alive (waitUntil was asked in time)");
  sw.setOnline(false);
  assert.equal(await sw.get("/assets/main-new.js"), "new()");
});
