import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { computeSweep, SweepCache, sweepSizes, type BoxSweep, type SweepLine } from "./boxSweep.ts";
import { designDriver, driverContent, loadDb, prCandidate, type DriverPage } from "./drivers.ts";
import { chart } from "./chart.ts";
import { tempDir } from "./tempDir.ts";
import { runDesigns, solveDriver } from "../packages/web/src/sim.ts";
import { flatTuning } from "../packages/web/src/presets.ts";
import { portCandidates, portFieldsOf } from "../packages/web/src/ports.ts";
import { airOf, endCorrectionOf } from "../packages/web/src/sim.ts";
import type { DesignState } from "../packages/web/src/state.ts";

const db = loadDb();
const prs = db.passiveRadiators.map(prCandidate);
const pageOf = (id: string) => designDriver(db.drivers.find((e) => e.id === id)!, prs)!;
const seas = pageOf("seas/l22rnx-p");
const box = (p: DriverPage, kind: string) => p.designs.find((d) => d.design.kind === kind)!;
const at = (line: SweepLine, v: number) => line.find((q) => q[0] === v)?.[1];

test("box sizes: a third of the smallest suggested box to twice the biggest, with the boxes' own sizes among them", () => {
  const v = sweepSizes(seas);
  const [sealed, ported] = [box(seas, "sealed").vb_l, box(seas, "vented").vb_l];
  assert.ok(Math.abs(v[0]! - sealed / 3) < 0.1 && Math.abs(v.at(-1)! - 2 * ported) < 0.1, v.join(" "));
  assert.ok(v.includes(sealed) && v.includes(ported));
  assert.deepEqual(v, [...v].sort((a, b) => a - b));
  assert.deepEqual(sweepSizes(pageOf("beyma/4fr40")), [], "only an infinite baffle: no box to size");
});

test("the lines pass through the suggested boxes, also when a QB3 box peaks more than a flat tuning may", () => {
  for (const p of [seas, pageOf("dayton-audio/rss315ho-44")]) {
    const r = computeSweep(p);
    for (const [line, kind] of [[r.sealed, "sealed"], [r.ported, "vented"]] as const) {
      const d = box(p, kind);
      assert.ok(Math.abs(at(line, d.vb_l)! - d.result.summary.f3!) < 0.3, `${p.id} ${kind}: ${at(line, d.vb_l)} against ${d.result.summary.f3}`);
    }
  }
});

test("the quick tuning search finds what the app's own search does", () => {
  // Where the suggested box is itself a flat tuning, both look for the same thing.
  const p = { ...seas, designs: seas.designs.map((d) => (d.design.kind === "vented" ? { ...d, design: { ...d.design, targetFb: 26 } as DesignState } : d)) };
  const { ported } = computeSweep(p);
  const s = p.state;
  for (const v of ported.filter((q) => q[0] > 45).map((q) => q[0])) {
    const fb = flatTuning(s, v, 2 * p.rec.ts.fs, p.rec.ts.fs / 2)!;
    const port = portCandidates(v, fb, airOf(s), null, endCorrectionOf(s))[0]!;
    const [d] = runDesigns({ ...s, designs: [{ ...box(p, "vented").design, flare_cm: 0, ...portFieldsOf(port), vb_l: v, targetFb: fb } as DesignState] }, solveDriver(s));
    assert.ok(Math.abs(at(ported, v)! - d!.result.summary.f3!) <= 0.5, `${v} L: ${at(ported, v)} against ${d!.result.summary.f3}`);
  }
});

test("the ported line starts where a flat tuning with a port that fits does, and is missing without a ported box", () => {
  const r = computeSweep(seas);
  assert.ok(r.ported.length > 3 && r.ported[0]![0] > r.sealed[0]![0]);
  const none = computeSweep({ ...seas, designs: seas.designs.filter((d) => d.design.kind !== "vented") });
  assert.deepEqual(none.ported, []);
  assert.ok(none.sealed.length > 3);
});

test("the sweep cache: reuses a driver's sweep until its data or the source changes, and forgets drivers no longer asked for", () => {
  const file = join(tempDir("sweep-"), "a", "box-sweep.json");
  let n = 0;
  const work = (): BoxSweep => ({ sealed: [[1, ++n]], ported: [] });
  const build = (pages: DriverPage[], salt = "v1") => {
    const c = new SweepCache(file, salt);
    const out = pages.map((p) => c.sweep(p, work));
    c.save();
    return { c, out };
  };
  const other = { ...seas, id: "x/y" };
  assert.equal(build([seas, other]).c.misses, 2);
  const again = build([seas, other]);
  assert.equal(again.c.hits, 2);
  assert.deepEqual(again.out[0]!.sealed, [[1, 1]]);
  assert.equal(build([{ ...seas, state: { ...seas.state, power: 5 } }, other]).c.misses, 1);
  assert.equal(build([other], "v2").c.misses, 1);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8"))), ["x/y"]);
  writeFileSync(file, "{broken");
  assert.equal(build([other], "v2").c.misses, 1);
  assert.ok(existsSync(file));
});

test("the chart: both lines, the boxes as dots with their volumes, and no chart without a box", () => {
  const sweep = computeSweep(seas);
  const html = (p: DriverPage, s: BoxSweep | undefined) => driverContent(p, { all: "#", related: [], sweep: s }, chart).content;
  const figure = (h: string) => /<figure>(?:(?!<figure>).)*<figcaption>F3 against net box size.*?<\/figcaption><\/figure>/s.exec(h)?.[0] ?? "";
  const both = figure(html(seas, sweep));
  assert.match(both, /aria-label="F3 of a sealed and a ported box for the SEAS L22RNX\/P, from 10 to 99\.6 litres"|from 9\.97 to 99\.6 litres/);
  assert.equal((both.match(/class="pt"/g) ?? []).length, 4, "two dots in each of the two drawings");
  for (const t of ["29.9 L", "49.8 L", "Sealed", "Ported"]) assert.ok(both.includes(`>${t}</text>`), t);
  assert.match(both, /Dots are the boxes above\. The ported line starts where a flat tuning is possible\./);
  const one = figure(html(seas, { ...sweep, ported: [] }));
  assert.match(one, /The dot is the box above\.<\/figcaption>/);
  assert.doesNotMatch(one, /[Pp]orted/);
  assert.equal(figure(html(seas, undefined)), "");
  assert.equal(figure(html(seas, { sealed: [], ported: [] })), "");
});
