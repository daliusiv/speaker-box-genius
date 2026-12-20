import { test } from "node:test";
import assert from "node:assert/strict";
import { boxesDrawing, dimensionDrawing, exampleBox, insideFor, shapeOf, titleDrawing } from "./driverDrawing.ts";
import { designDriver, loadDb, prCandidate } from "./drivers.ts";
import type { Driver, Physical } from "../packages/schema/src/index.ts";

const rec = (physical: Physical | undefined, sd_cm2 = 220) => ({ brand: "Test", model: "W8", type: "woofer", nominal_ohms: 8, size_in: 8, ts: { fs: 30, qms: 5, qes: 0.4, vas_l: 60, re: 6, sd_cm2 }, physical }) as unknown as Driver;
/** What a drawing says: its texts, caption and label. */
const words = (html: string) => [...html.matchAll(/<text[^>]*>([^<]*)<\/text>|<figcaption>(.*?)<\/figcaption>|aria-label="([^"]*)"/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
const numbers = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

test("dimension drawing: only with a published cutout and a depth", () => {
  assert.equal(dimensionDrawing(rec(undefined)), "");
  assert.equal(dimensionDrawing(rec({ cutout_mm: 186 })), "");
  assert.equal(dimensionDrawing(rec({ depth_mm: 90, frame_od_mm: 220 })), "");
  assert.notEqual(dimensionDrawing(rec({ cutout_mm: 186, depth_mm: 90 })), "");
  assert.equal(titleDrawing(rec({ depth_mm: 90, frame_od_mm: 220 })), "");
});

test("dimension drawing: estimated parts are dashed and named in the caption, published ones are neither", () => {
  const part = dimensionDrawing(rec({ cutout_mm: 124, depth_mm: 83 }, 88));
  assert.match(part, /Dashed: the frame, flange and magnet sizes are not fully published, so drawn as an estimate\./);
  assert.match(part, /<circle class="a e"/);
  assert.match(part, /<circle class="c"/, "the published cutout is solid");
  assert.deepEqual(words(part).filter((w) => /frame \d|frame ⌀/.test(w)), []);
  const full = dimensionDrawing(rec({ cutout_mm: 186, depth_mm: 90, frame_od_mm: 220, flange_mm: 5, magnet_od_mm: 110, magnet_h_mm: 30, bolt_holes: 6, bolt_hole_mm: 5, bolt_circle_mm: 209 }));
  assert.match(full, /<figcaption>Sizes in mm\.<\/figcaption>/);
  assert.doesNotMatch(full, / e"/);
  assert.match(full, />6 holes ⌀ 5 on ⌀ 209</);
  assert.match(full, />frame ⌀ 220</);
  assert.match(titleDrawing(rec({ cutout_mm: 124 })), /class="t1 e"/);
  assert.match(titleDrawing(rec({ cutout_mm: 186, frame_od_mm: 220 })), /class="t1"/);
  assert.match(titleDrawing(rec({ cutout_mm: 186 })), /aria-hidden="true"/);
  assert.doesNotMatch(titleDrawing(rec({ cutout_mm: 186 })), /<text|<title/);
});

test("dimension drawing: rectangular frames and cutouts are rectangles, with both sizes to read in the label", () => {
  const html = dimensionDrawing(rec({ frame_w_mm: 153, frame_h_mm: 252, cutout_w_mm: 130, cutout_h_mm: 230, depth_mm: 84 }));
  assert.match(html, /<rect class="a"/);
  assert.match(html, /<rect class="c"/);
  assert.match(html, /cutout 130 × 230 mm, depth 84 mm, frame 153 × 252 mm/);
});

test("dimension drawing: with only the overall depth, that is the size given, from the front of the flange", () => {
  const html = dimensionDrawing(rec({ cutout_mm: 186, depth_overall_mm: 96 }));
  assert.match(html, />96 overall</);
  assert.doesNotMatch(html, /deep</);
});

test("no driver's drawing prints a size that isn't published, or runs off its edge", () => {
  let drawn = 0;
  for (const { data, id } of loadDb().drivers) {
    const html = dimensionDrawing(data);
    if (!html) continue;
    drawn++;
    const p = data.physical!;
    const published = new Set(Object.values(p).filter((v): v is number => typeof v === "number").map((v) => Math.round(v * 100) / 100));
    const said = words(html).map((w) => w.replace(`${data.brand} ${data.model}`.replace(/&/g, "&amp;").replace(/"/g, "&quot;"), ""));
    for (const n of said.flatMap(numbers)) assert.ok(published.has(n), `${id} prints ${n}, which the datasheet doesn't give`);
    // Every estimated part it draws is dashed.
    const est = shapeOf(data).estimated;
    assert.equal(/<(circle|rect) class="a e"/.test(html), est.includes("frame"), id);
    assert.equal(/Dashed:/.test(html), est.some((k) => k !== "depth"), id);
    for (const svg of html.match(/<svg.*?<\/svg>/g)!) {
      const [w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!.slice(1).map(Number) as [number, number];
      for (const t of svg.matchAll(/<text[^>]* x="([\d.-]+)" y="([\d.-]+)" text-anchor="(\w+)">([^<]*)</g)) {
        const wide = t[4]!.length * 6.6;
        const x0 = Number(t[1]) - (t[3] === "end" ? wide : t[3] === "middle" ? wide / 2 : 0);
        assert.ok(x0 >= 0 && x0 + wide <= w && Number(t[2]) <= h, `${id}: "${t[4]}" runs off the drawing`);
      }
    }
  }
  assert.ok(drawn > 1800, `${drawn} drivers drawn`);
});

test("example box: the golden ratio at the design's volume, or the nearest shape the parts fit, never a smaller box", () => {
  const litres = (b: { h: number; w: number; d: number }) => (b.h * b.w * b.d) / 1e6;
  const free = insideFor(50, { h: 0, w: 0, d: 0 })!;
  assert.ok(Math.abs(litres(free) - 50) < 1e-6);
  assert.ok(Math.abs(free.h / free.w - 1.618) < 0.001 && Math.abs(free.w / free.d - 1.618) < 0.001);
  const wide = insideFor(50, { h: 0, w: 450, d: 0 })!;
  assert.equal(wide.w, 450);
  assert.ok(Math.abs(litres(wide) - 50) < 1e-6, "same volume");
  assert.ok(Math.abs(wide.h / wide.d - 1.618 ** 2) < 0.01, "the other two keep their ratio");
  // Giving one side what it needs makes another too small: both are given theirs.
  const both = insideFor(20, { h: 0, w: 400, d: 160 })!;
  assert.deepEqual([both.w, both.d], [400, 160]);
  assert.ok(Math.abs(litres(both) - 20) < 1e-6);
  assert.equal(insideFor(5, { h: 300, w: 300, d: 100 }), null);
});

const db = loadDb();
const prs = db.passiveRadiators.map(prCandidate);
const pageOf = (id: string) => designDriver(db.drivers.find((e) => e.id === id)!, prs)!;

test("boxes to scale: every part is on the front, apart from the others, and the driver fits the depth", () => {
  let wider = 0;
  for (const id of ["seas/l22rnx-p", "18-sound/12ntls3500-4ohm", "gladen/sigma-130-2", "sb-acoustics/sb15sfcr39-8", "18-sound/8nmb750-8ohm"]) {
    const p = pageOf(id);
    for (const d of p.designs) {
      const b = exampleBox(p.rec, d);
      if (!b) continue;
      if (!b.golden) wider++;
      assert.ok(Math.abs((b.inside.h * b.inside.w * b.inside.d) / 1e6 - d.vb_l) < 1e-6, `${id}: net volume`);
      assert.ok(b.inside.d >= shapeOf(p.rec).depth + 10 - 1e-6, `${id}: the driver fits the depth`);
      const tall = b.rows.reduce((n, r) => n + Math.max(...r.map((x) => x.h)), 0);
      const wide = Math.max(...b.rows.map((r) => r.reduce((n, x) => n + x.w, 0)));
      assert.ok(tall + 10 * (b.rows.length + 1) <= b.inside.h + 36 + 1e-6 && wide + 20 <= b.inside.w + 36 + 1e-6, `${id}: the parts fit the front`);
    }
  }
  assert.ok(wider > 0, "some need a shape of their own");
  // A 1.2 L sealed box can't hold an 8-inch driver: not drawn.
  const tiny = pageOf("18-sound/8nmb750-8ohm");
  assert.equal(exampleBox(tiny.rec, tiny.designs.find((d) => d.design.kind === "sealed")!), null);
});

test("boxes to scale: one scale, the volume and outside size under each, a PR's and an unpublished frame dashed, no driver size printed", () => {
  const p = pageOf("seas/l22rnx-p");
  const html = boxesDrawing(p.rec, p.designs);
  assert.match(html, />29\.9 L · 54 × 35 × 23 cm</);
  assert.match(html, /aria-label="The three suggested boxes drawn to the same scale"/);
  assert.match(html, /Example shapes \(golden ratio, 18 mm walls\).* the driver and port take\. Dashed: frame size not published\./);
  const only = boxesDrawing(p.rec, p.designs.filter((d) => d.design.kind === "sealed"));
  assert.match(only, /aria-label="The suggested box drawn to scale"/);
  assert.match(only, /the driver takes\.<\/figcaption>/);
  assert.doesNotMatch(only, / e"/);
  const est = pageOf("18-sound/12ntls3500-4ohm");
  assert.ok(shapeOf(est.rec).estimated.includes("frame"));
  const drawn = boxesDrawing(est.rec, est.designs);
  assert.match(drawn, /class="w e"/);
  for (const t of words(drawn).filter((w) => /\d/.test(w) && !/To scale/.test(w))) assert.match(t, /^[\d.]+ L · \d+ × \d+ × \d+ cm$/);
  // An infinite baffle has no box.
  assert.equal(boxesDrawing(p.rec, pageOf("beyma/4fr40").designs), "");
});
