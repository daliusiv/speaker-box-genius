import { test } from "node:test";
import assert from "node:assert/strict";
import { beamHz, firstPeak, glance, glanceTiles, rangeStrip, startBox, usefulRange } from "./driverFacts.ts";
import { designDriver, driverContent, loadDb, prCandidate, type DriverPage } from "./drivers.ts";
import { chart } from "./chart.ts";
import type { Driver } from "../packages/schema/src/index.ts";

const db = loadDb();
const prs = db.passiveRadiators.map(prCandidate);
const entry = (id: string) => db.drivers.find((e) => e.id === id)!;
const design = (id: string, ts: Partial<Driver["ts"]> = {}, rest: Partial<Driver> = {}): DriverPage => {
  const e = entry(id);
  return designDriver({ ...e, data: { ...e.data, ...rest, ts: { ...e.data.ts, ...ts } } }, prs)!;
};
const full = design("seas/l22rnx-p");
const names = (p: DriverPage) => glanceTiles(p).map((t) => t[0]);

test("box to start with: ported first, sealed first under 50 Fs/Qes, then the next one the page has", () => {
  const kind = (p: DriverPage) => startBox(p).design.kind;
  const only = (p: DriverPage, ...kinds: string[]): DriverPage => ({ ...p, designs: p.designs.filter((d) => kinds.includes(d.design.kind)) });
  assert.ok(full.rec.ts.fs / full.rec.ts.qes > 50 && full.rec.ts.fs / full.rec.ts.qes < 90, "in the either-way range");
  assert.equal(kind(full), "vented");
  assert.equal(kind(only(full, "sealed", "pr")), "pr");
  assert.equal(kind(only(full, "sealed")), "sealed");
  const low = { ...full, rec: { ...full.rec, ts: { ...full.rec.ts, qes: 0.6 } } };
  assert.equal(kind(low), "sealed");
  assert.equal(kind(only(low, "vented", "pr")), "vented");
});

test("at a glance: six numbers, the same as the boxes table and the Mechanical table", () => {
  assert.deepEqual(names(full), ["Box to start with", "F3 in that box", "Max SPL in that box", "Sensitivity", "Cutout", "Mounting depth"]);
  const html = driverContent(full, { all: "#", related: [] }, chart).content;
  const tiles = new Map(glanceTiles(full).map((t) => [t[0], t]));
  const row = /<\/span>Ported<\/td>(.*?)<\/tr>/.exec(html)![1]!;
  const [, value, tuned] = tiles.get("Box to start with")!;
  assert.ok(row.includes(`>${value.replace("Ported, ", "")} <`), value);
  assert.ok(row.includes(`>${tuned.replace("tuned to ", "")}<`), tuned);
  assert.ok(row.includes(`>${tiles.get("F3 in that box")![1]}<`));
  assert.ok(row.includes(`>${tiles.get("Max SPL in that box")![1]}<`));
  assert.match(html, new RegExp(`<td>Mounting depth</td><td class="n">${tiles.get("Mounting depth")![1]}</td>`));
});

test("at a glance: a number with nothing published behind it is left out", () => {
  assert.ok(!names(design("seas/l22rnx-p", { xmax_mm: undefined })).includes("Max SPL in that box"));
  assert.ok(!names(design("seas/l22rnx-p", { pe_w: undefined })).includes("Max SPL in that box"));
  assert.deepEqual(names(design("seas/l22rnx-p", {}, { physical: undefined })).slice(-1), ["Sensitivity"]);
  assert.doesNotMatch(glance(design("seas/l22rnx-p", {}, { physical: { frame_od_mm: 220 } })), /Cutout|depth/);
});

test("the method sentences are in a closed fold, and the ones about the box to build stay out of it", () => {
  const html = driverContent(full, { all: "#", related: [] }, chart).content;
  const fold = /<details class="how-fold">(.*?)<\/details>/s.exec(html)![1]!;
  assert.match(fold, /<summary>How the boxes and limits are worked out<\/summary><p>The boxes use the flattest standard alignments/);
  assert.match(fold, /<p>Maximum SPL is the loudest each box can play before the cone reaches Xmax/);
  const rest = html.replace(fold, "");
  assert.doesNotMatch(rest, /flattest standard alignments|the loudest each box can play/);
  for (const kept of [/Volumes are net: add the space/, /subsonic filter<\/a>/, /These are starting points/]) assert.match(rest, kept);
  assert.doesNotMatch(fold, /Volumes are net|subsonic/);
});

test("cone excursion: only with a published Xmax and power rating, at that rating, with the Xmax line", () => {
  const html = (p: DriverPage) => driverContent(p, { all: "#", related: [] }, chart).content;
  assert.match(html(full), /<figcaption>Cone excursion at 110 W, no high-pass filter<\/figcaption>/);
  assert.equal((html(full).match(/class="lim"[^>]*>Xmax 6 mm</g) ?? []).length, 2, "wide and phone drawing");
  for (const ts of [{ xmax_mm: undefined }, { pe_w: undefined }]) assert.doesNotMatch(html(design("seas/l22rnx-p", ts)), /Cone excursion|class="lim"/);
});

test("useful range: from the box's F3, the beam narrows at ka 1, and the first 5 dB peak of the traced response", () => {
  const u = usefulRange(full)!;
  assert.equal(u.low, startBox(full).result.summary.f3);
  // 220 cm²: a 8.37 cm radius, 343 / (2π · 0.0837) ≈ 653 Hz.
  assert.ok(Math.abs(beamHz(220) - 653) < 3, `${beamHz(220)}`);
  assert.ok(u.peak! > 4000 && u.peak! < 4400, `${u.peak}`);
  const html = rangeStrip(full);
  assert.match(html, /aria-label="Useful range: from 32 Hz in the ported box, beam narrows from about 650 Hz, cone peaks from about 4\.2 kHz"/);
  assert.match(html, /F3 of the ported box, where the cone is wide enough to narrow the sound, and the first peak in the traced response below\./);
});

test("useful range: no peak without a traced response, and no strip for a subwoofer or a driver that beams below its box's F3", () => {
  const untraced = design("seas/l22rnx-p", {}, { traced: undefined });
  const html = rangeStrip(untraced);
  assert.match(html, /F3 of the ported box, and where the cone is wide enough to narrow the sound\.</);
  assert.doesNotMatch(html, /peak|class="u3"/i);
  // It still shows, in the same place, without the traced charts' heading.
  const page = driverContent(untraced, { all: "#", related: [] }, chart).content;
  assert.doesNotMatch(page, /id="curves"/);
  assert.ok(page.indexOf("Useful range, for") > page.indexOf('id="parameters"') && page.indexOf("Useful range, for") < page.indexOf('id="mechanical"'));
  assert.equal(rangeStrip(design("dayton-audio/rss315ho-44")), "");
  assert.equal(rangeStrip({ ...full, rec: { ...full.rec, ts: { ...full.rec.ts, sd_cm2: 220000 } } }), "");
});

test("firstPeak: over the average between 200 Hz and the beam, above the beam only", () => {
  const f = [100, 200, 300, 400, 500, 600, 700, 800];
  assert.equal(firstPeak({ f, v: [120, 90, 90, 90, 90, 94, 95, 99] }, 500), 700);
  assert.equal(firstPeak({ f, v: [80, 90, 99, 90, 90, 92, 93, 94] }, 500), undefined, "a bump below the beam isn't one");
  assert.equal(firstPeak({ f: [1000, 2000], v: [90, 99] }, 500), undefined, "nothing to average");
});
