import { test } from "node:test";
import assert from "node:assert/strict";
import { change, defaultEnd, formatReport, indexStatus, inspectAll, nearMisses, pagesToInspect, path, weekly, windows, type Row } from "../scripts/search-console.ts";

const row = (q: string, clicks: number, impressions: number, position: number): Row =>
  ({ keys: [q], clicks, impressions, ctr: impressions ? clicks / impressions : 0, position });

test("windows: 28 days ending on the end date, then the 28 before", () => {
  const { current, previous } = windows("2026-11-18");
  assert.deepEqual(current, { start: "2026-10-22", end: "2026-11-18" });
  assert.deepEqual(previous, { start: "2026-09-24", end: "2026-10-21" });
  assert.equal(defaultEnd(new Date("2026-11-21T10:00:00Z")), "2026-11-18");
});

test("change", () => {
  assert.equal(change(12, 10), "+20 %");
  assert.equal(change(5, 10), "−50 %");
  assert.equal(change(10, 10), "0 %");
  assert.equal(change(3, 0), "new");
  assert.equal(change(0, 0), "–");
});

test("near misses: page 1–2, often shown, rarely clicked", () => {
  const rows = [
    row("winisd online", 0, 300, 8.2), // in
    row("bandpass box", 0, 10, 14), // in: ten are enough at this site's volume
    row("passive radiator calculator", 1, 120, 12), // in (0.8 %)
    row("speaker box genius", 40, 100, 1.2), // top position: out
    row("rare", 0, 9, 9), // too few impressions: out
    row("deep", 0, 500, 35), // page 4: out
    row("clicked", 5, 100, 6), // 5 % CTR: out
  ];
  assert.deepEqual(nearMisses(rows).map((r) => r.keys![0]), ["winisd online", "passive radiator calculator", "bandpass box"]);
});

test("path", () => {
  assert.equal(path("https://speakerboxgenius.com/guides/port-tuning/"), "/guides/port-tuning/");
  assert.equal(path("https://speakerboxgenius.com"), "/");
});

test("formatReport: totals with change, escaped cells, query change vs before", () => {
  const md = formatReport({
    site: "sc-domain:speakerboxgenius.com",
    ...windows("2026-11-18"),
    totals: { current: row("", 30, 1000, 9), previous: row("", 20, 800, 11) },
    queries: [row("12|inch sub", 6, 100, 5), row("winisd", 2, 300, 8)],
    allQueries: [row("12|inch sub", 6, 100, 5), row("winisd", 2, 300, 8)],
    previousQueries: [row("winisd", 4, 200, 9)],
    pages: [row("https://speakerboxgenius.com/app/", 20, 400, 6)],
    devices: [row("MOBILE", 10, 500, 10)],
    countries: [row("ita", 3, 50, 7)],
    sitemaps: [{ path: "https://speakerboxgenius.com/sitemap.xml", lastDownloaded: "2026-11-17T03:00:00Z", errors: "0", warnings: "1", contents: [{ type: "web", submitted: "812" }] }],
  });
  assert.match(md, /^## Search Console 2026-11-18/);
  assert.match(md, /\| Clicks \| 30 \| 20 \| \+50 % \|/);
  assert.match(md, /\| 12\\\|inch sub \| 6 \| 100 \| 6\.0 % \| 5\.0 \| new \|/);
  assert.match(md, /\| winisd \| 2 \| 300 \| 0\.7 % \| 8\.0 \| −50 % \|/);
  assert.match(md, /\| \/app\/ \| 20 \|/);
  assert.match(md, /\| mobile \|/);
  assert.match(md, /\| ITA \|/);
  assert.match(md, /\| \/sitemap\.xml \| 2026-11-17 \| 0 \| 1 \| 812 \|/);
  assert.match(md, /Near misses[\s\S]*\| winisd \| 300 \|/);
});

test("weekly: 7-day weeks back from the end date, days without a row count as none", () => {
  const days = [row("2026-12-18", 2, 30, 10), row("2026-12-12", 1, 10, 20), row("2026-12-11", 4, 50, 8), row("2026-10-24", 9, 90, 5), row("2026-10-23", 7, 70, 5)];
  const w = weekly(days, "2026-12-18");
  assert.equal(w.length, 8);
  assert.deepEqual(w[0], { start: "2026-12-12", end: "2026-12-18", clicks: 3, impressions: 40, position: 12.5 });
  assert.deepEqual([w[1]!.start, w[1]!.end, w[1]!.clicks], ["2026-12-05", "2026-12-11", 4]);
  assert.deepEqual([w[2]!.impressions, w[2]!.position], [0, 0]);
  assert.deepEqual([w[7]!.start, w[7]!.end, w[7]!.clicks], ["2026-10-24", "2026-10-30", 9], "the day before the eighth week is out");
});

test("pages to look up in the index: the most shown, then the main ones, each once", () => {
  const pages = [row("https://speakerboxgenius.com/", 9, 90, 3), ...Array.from({ length: 25 }, (_, i) => row(`https://speakerboxgenius.com/drivers/${i}/`, 5, 100 + i, 9))];
  const urls = pagesToInspect(pages);
  assert.equal(urls[0], "https://speakerboxgenius.com/drivers/24/");
  assert.equal(urls.filter((u) => u.includes("/drivers/") && !u.endsWith("/drivers/")).length, 20);
  assert.equal(urls.filter((u) => u === "https://speakerboxgenius.com/").length, 1);
  assert.equal(new Set(urls).size, urls.length);
});

test("formatReport: single weeks and index status; a refused lookup is one line, not a failed report", () => {
  const base = {
    site: "sc-domain:speakerboxgenius.com", ...windows("2026-12-18"), totals: {},
    queries: [], previousQueries: [], pages: [], devices: [], countries: [], sitemaps: [],
  };
  const home = "https://speakerboxgenius.com/";
  const md = formatReport({
    ...base,
    days: [row("2026-12-18", 2, 30, 10)],
    index: [
      { url: home, verdict: "PASS", coverageState: "Submitted and indexed", lastCrawlTime: "2026-12-17T05:00:00Z", googleCanonical: home },
      { url: `${home}drivers/`, verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed", googleCanonical: `${home}app/` },
    ],
  });
  assert.match(md, /\| 2026-12-12 → 2026-12-18 \| 2 \| 30 \| 10\.0 \|/);
  assert.match(md, /\| 2026-12-05 → 2026-12-11 \| 0 \| 0 \| – \|/);
  assert.match(md, /\| \/ \| Submitted and indexed \| 2026-12-17 \| same \|/);
  assert.match(md, /\| \/drivers\/ \| ⚠ Crawled - currently not indexed \| – \| https:\/\/speakerboxgenius\.com\/app\/ \|/);
  const refused = formatReport({ ...base, index: [{ url: home, error: "403 no scope" }, { url: `${home}app/`, error: "403 no scope" }] });
  assert.match(refused, /Not read for 2 of 2 pages: 403 no scope\n/);
});

test("index lookup: one that never answers, or fails, costs its own page only; past the total the rest aren't asked", async () => {
  const asked: string[] = [];
  let aborted = false;
  const inspect = (url: string, signal: AbortSignal) => {
    asked.push(url);
    if (url === "stuck") {
      signal.addEventListener("abort", () => (aborted = true));
      return new Promise<never>(() => {});
    }
    return url === "down" ? Promise.reject(new Error("network")) : Promise.resolve({ url, verdict: "PASS" });
  };
  assert.deepEqual(await inspectAll(["stuck", "down", "ok"], inspect, { each: 20, all: 60_000 }), [
    { url: "stuck", error: "no answer in time" }, { url: "down", error: "network" }, { url: "ok", verdict: "PASS" },
  ]);
  assert.ok(aborted, "the request is given up too");
  asked.length = 0;
  assert.deepEqual((await inspectAll(["stuck", "ok"], inspect, { each: 60_000, all: 20 })).map((x) => x.error), ["no answer in time", "no time left"]);
  assert.deepEqual(asked, ["stuck"]);
});

test("index lookup: the total is over once it cut a lookup off, even if the clock is a moment behind the timer", async (t) => {
  // The clock stands still while the timers run, as when one fires just before Date.now() gets there.
  t.mock.method(Date, "now", () => 1_000);
  const asked: string[] = [];
  const stuck = (url: string) => (asked.push(url), new Promise<never>(() => {}));
  assert.deepEqual((await inspectAll(["a", "b"], stuck, { each: 60_000, all: 20 })).map((x) => x.error), ["no answer in time", "no time left"]);
  assert.deepEqual(asked, ["a"]);
});

test("index lookup: an answer without a result is a page not read, not a page with a problem", () => {
  assert.deepEqual(indexStatus("u", {}), { url: "u", error: "no result in the answer" });
  assert.deepEqual(indexStatus("u", { inspectionResult: { indexStatusResult: {} } }), { url: "u", error: "no result in the answer" });
  assert.equal(indexStatus("u", { inspectionResult: { indexStatusResult: { verdict: "NEUTRAL" } } }).verdict, "NEUTRAL");
});
