import { test } from "node:test";
import assert from "node:assert/strict";
import { ladder, type Part } from "@sbg/engine";
import { ESR_KEEP, parseDxo, pins, xsimWays, type Dxo, type XsimResult } from "../src/formats/xsim.ts";
import { AM, part, twoWay, withTweeter, write, type Draw } from "./xsimDraw.ts";

/* -------- A direct solve of the drawn circuit, to check the ladder against. -------- */

type C = { re: number; im: number };
const c = (re: number, im = 0): C => ({ re, im });
const add = (a: C, b: C) => c(a.re + b.re, a.im + b.im);
const sub = (a: C, b: C) => c(a.re - b.re, a.im - b.im);
const mul = (a: C, b: C) => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a: C, b: C) => {
  const d = b.re * b.re + b.im * b.im;
  return c((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};

/** Each way's driver voltage per amplifier volt, solved on the whole drawn circuit (drivers as 6 Ω). */
function solveDrawn(d: Dxo, w: number): C[] {
  const par = new Map<string, string>();
  const fd = (p: string): string => {
    if (!par.has(p)) par.set(p, p);
    while (par.get(p) !== p) p = par.get(p)!;
    return p;
  };
  const j = (a: string, b: string) => par.set(fd(a), fd(b));
  const P = (x: number, y: number) => `${x},${y}`;
  const [ap, am] = pins("amp", d.amp.x, d.amp.y);
  const pts = new Set<string>([ap, am]);
  for (const g of d.grounds) {
    j(P(g.x, g.y), am);
    pts.add(P(g.x, g.y));
  }
  for (const [a, b] of d.wires) {
    j(P(...a), P(...b));
    pts.add(P(...a));
    pts.add(P(...b));
  }
  for (const p of d.parts) for (const q of pins("part", p.x, p.y, p.horizontal)) pts.add(q);
  for (const x of d.drivers) for (const q of pins("driver", x.x, x.y)) pts.add(q);
  for (const [[x1, y1], [x2, y2]] of d.wires) {
    for (const q of pts) {
      const [x, y] = q.split(",").map(Number) as [number, number];
      if ((x1 === x2 && x === x1 && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) || (y1 === y2 && y === y1 && x >= Math.min(x1, x2) && x <= Math.max(x1, x2))) j(q, P(x1, y1));
    }
  }
  for (const p of d.parts) if (p.state === 0) j(...pins("part", p.x, p.y, p.horizontal));
  const br: { a: string; b: string; z: C }[] = [];
  for (const p of d.parts.filter((p) => p.state === 1)) {
    const [a, b] = pins("part", p.x, p.y, p.horizontal);
    const z = p.type === "R" ? c(p.value) : p.type === "L" ? c(p.esr, w * p.value) : c(p.esr >= ESR_KEEP ? p.esr : 0, -1 / (w * p.value));
    br.push({ a: fd(a), b: fd(b), z });
  }
  const drv = d.drivers.map((x) => pins("driver", x.x, x.y).map(fd) as [string, string]);
  d.drivers.forEach((x, k) => {
    if (!x.muted) br.push({ a: drv[k]![0], b: drv[k]![1], z: c(6) });
  });
  const G = fd(am);
  const A = fd(ap);
  const nodes = [...new Set(br.flatMap((b) => [b.a, b.b]))].filter((n) => n !== G && n !== A);
  const idx = new Map(nodes.map((n, i) => [n, i]));
  const N = nodes.length;
  const Y = Array.from({ length: N }, () => Array.from({ length: N + 1 }, () => c(0)));
  for (const b of br) {
    const y = div(c(1), b.z);
    for (const [p, q] of [[b.a, b.b], [b.b, b.a]] as const) {
      if (!idx.has(p)) continue;
      const i = idx.get(p)!;
      Y[i]![i] = add(Y[i]![i]!, y);
      if (idx.has(q)) Y[i]![idx.get(q)!] = sub(Y[i]![idx.get(q)!]!, y);
      else if (q === A) Y[i]![N] = add(Y[i]![N]!, y);
    }
  }
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < N; k++) {
      if (k === i) continue;
      const m = div(Y[k]![i]!, Y[i]![i]!);
      for (let l = i; l <= N; l++) Y[k]![l] = sub(Y[k]![l]!, mul(m, Y[i]![l]!));
    }
  }
  const V = (n: string) => (n === A ? c(1) : n === G ? c(0) : div(Y[idx.get(n)!]![N]!, Y[idx.get(n)!]![idx.get(n)!]!));
  return drv.map(([p, m]) => sub(V(p), V(m)));
}

function ways(text: string): XsimResult {
  const r = xsimWays(parseDxo(text));
  assert.ok(!("reason" in r), `refused: ${JSON.stringify(r)}`);
  return r as XsimResult;
}

/** Every way's ladder gives the drawn circuit's driver voltage (≤ 1e-9 dB, 1e-6°). */
function sameAsDrawn(text: string) {
  const d = parseDxo(text);
  const r = ways(text);
  for (const hz of [50, 300, 1500, 6000, 18000]) {
    const w = 2 * Math.PI * hz;
    const v = solveDrawn(d, w);
    for (const way of r.ways) {
      const n = way.drivers.length;
      const t = ladder(way.network, c(way.wiring === "series" ? 6 * n : way.wiring === "parallel" ? 6 / n : 6), w).t;
      let got = v[way.drivers[0]!]!;
      if (way.wiring === "series") got = mul(got, c(n));
      const db = 20 * Math.log10(Math.hypot(got.re, got.im) / Math.hypot(t.re, t.im));
      const deg = (((Math.atan2(got.im, got.re) - Math.atan2(t.im, t.re)) * 180) / Math.PI + 540) % 360 - 180;
      assert.ok(Math.abs(db) < 1e-9 && Math.abs(deg) < 1e-6, `${hz} Hz, way ${way.drivers}: ${db} dB, ${deg}°`);
    }
  }
  return r;
}

/* -------- Circuits. Amp + at (103,98), − at (103,102); a ground rail at y 110. -------- */

test("a 2-way reads as two ladders in the app's units, the same circuit as drawn", () => {
  const text = write(twoWay({ tweeterInverted: true }));
  const r = sameAsDrawn(text);
  assert.equal(r.ways.length, 2);
  const [wf, tw] = r.ways;
  assert.deepEqual(wf!.network, [
    { pos: "series", kind: "L", L: 1.8, rL: 0.35 },
    { pos: "shunt", kind: "C", C: 22 },
  ] satisfies Part[]);
  assert.equal(tw!.network[0]!.kind, "C");
  assert.ok(Math.abs(tw!.network[0]!.C! - 6.8) < 1e-9);
  assert.deepEqual(tw!.network[1], { pos: "shunt", kind: "L", L: 0.33, rL: 0.25 });
  assert.equal(tw!.invert, true);
  assert.equal(wf!.invert, false);
  assert.equal(tw!.levelDb, -1.5);
  assert.ok(r.notes.some((n) => /ESR under 0\.1/.test(n)));
});

test("driver details and embedded data are read, from 34- and 39-line driver blocks", () => {
  for (const xsim4 of [false, true]) {
    const d = parseDxo(write(twoWay({ xsim4, hilbert: true })));
    assert.equal(d.drivers.length, 2);
    const [w, t] = d.drivers;
    assert.equal(w!.name, "Woofer");
    assert.equal(w!.frdName, "W18.frd");
    assert.equal(w!.zmaName, "W18.zma");
    assert.equal(w!.delay, 1.6e-5);
    assert.equal(t!.hilbert, true);
    assert.equal(w!.hilbert, false);
    assert.equal(w!.frd, "100\t85\t0\n1000\t86\t-10");
    assert.equal(t!.zma, "100\t8\t0\n1000\t6.5\t5");
    assert.ok(Math.abs(d.vrms - 2.828427) < 1e-5);
  }
  const bare = parseDxo(write(twoWay({ data: false })));
  assert.equal(bare.drivers[0]!.frd, null);
  assert.equal(bare.drivers[0]!.frdName, "W18.frd");
});

test("Zobel, contour (R ∥ C), notch (R ∥ L ∥ C) and trap (R + L + C) become the app's part kinds", () => {
  const d: Draw = {
    parts: [
      part("R", 4.7, [103, 98], [109, 98]), // series R …
      part("C", 3.3e-6, [103, 94], [109, 94]), // … with C across it: R ∥ C
      part("R", 2.2, [115, 92], [121, 92]), // notch R
      part("L", 0.0005, [115, 98], [121, 98], 0.2), // notch L
      part("C", 47e-6, [115, 104], [121, 104]), // notch C
      part("R", 5.6, [127, 98], [127, 104]), // Zobel R …
      part("C", 10e-6, [127, 104], [127, 110]), // … + C to ground
      part("R", 1, [133, 98], [133, 104]), // trap R …
      part("L", 0.0002, [133, 104], [133, 110], 0.1), // … L …
      part("C", 20e-6, [133, 110], [133, 116]), // … C to ground
    ],
    grounds: [AM, [127, 110], [133, 116], [140, 100]],
    wires: [
      [[103, 94], [103, 98]],
      [[109, 94], [109, 98]],
      [[109, 98], [115, 98]],
      [[115, 92], [115, 104]],
      [[121, 92], [121, 104]],
      [[121, 98], [140, 98]],
    ],
    drivers: [{ plus: [140, 98] }],
  };
  const r = sameAsDrawn(write(withTweeter(d)));
  assert.deepEqual(
    r.ways[0]!.network.map((p) => `${p.pos} ${p.kind}`),
    ["series RCp", "series RLCp", "shunt RC", "shunt RLC"],
  );
  const notch = r.ways[0]!.network[1]!;
  assert.equal(notch.R, 2.2);
  assert.equal(notch.L, 0.5);
  assert.equal(notch.rL, 0.2);
  assert.ok(Math.abs(notch.C! - 47) < 1e-9);
});

test("two woofers on one network are one way: parallel or series", () => {
  const parallel: Draw = {
    parts: [part("L", 0.0025, [103, 98], [109, 98], 0.4)],
    grounds: [AM, [120, 100], [126, 100]],
    wires: [
      [[109, 98], [120, 98]],
      [[120, 98], [126, 98]],
    ],
    drivers: [{ plus: [120, 98], frd: "W.frd" }, { plus: [126, 98], frd: "W.frd" }],
  };
  const p = sameAsDrawn(write(withTweeter(parallel)));
  assert.equal(p.ways.length, 2);
  assert.equal(p.ways[0]!.wiring, "parallel");
  assert.deepEqual(p.ways[0]!.drivers, [0, 1]);

  const series: Draw = {
    parts: [part("L", 0.0025, [103, 98], [109, 98], 0.4)],
    grounds: [AM, [120, 108]],
    wires: [
      [[109, 98], [120, 98]],
      [[120, 100], [120, 106]],
    ],
    drivers: [{ plus: [120, 98], frd: "W.frd" }, { plus: [120, 106], frd: "W.frd" }],
  };
  const s = sameAsDrawn(write(withTweeter(series)));
  assert.equal(s.ways[0]!.wiring, "series");

  const mixed = write({ ...withTweeter(parallel), drivers: [{ plus: [120, 98], frd: "A.frd" }, { plus: [126, 98], frd: "B.frd" }, { plus: [150, 70], frd: "T.frd" }] });
  assert.deepEqual(xsimWays(parseDxo(mixed)), { reason: "bank", why: "files", drivers: ["A.frd", "B.frd"] });
});

test("a part in the return wire moves to the hot side (same circuit for a way on its own)", () => {
  const d: Draw = {
    parts: [part("C", 8e-6, [103, 98], [109, 98]), part("R", 3, [121, 100], [121, 106])],
    grounds: [AM, [121, 106]],
    wires: [[[109, 98], [120, 98]], [[120, 100], [121, 100]]],
    drivers: [{ plus: [120, 98] }],
  };
  const r = sameAsDrawn(write(withTweeter(d)));
  assert.deepEqual(
    r.ways[0]!.network.map((p) => p.kind),
    ["C", "R"],
  );
});

test("a pin on the middle of a wire is connected to it", () => {
  const d: Draw = {
    parts: [part("L", 0.001, [103, 98], [109, 98]), part("C", 30e-6, [114, 98], [114, 104])],
    grounds: [AM, [114, 104], [120, 100]],
    wires: [[[109, 98], [120, 98]]], // the cap's top pin (114,98) sits on this wire
    drivers: [{ plus: [120, 98] }],
  };
  const r = sameAsDrawn(write(withTweeter(d)));
  assert.deepEqual(
    r.ways[0]!.network.map((p) => `${p.pos} ${p.kind}`),
    ["series L", "shunt C"],
  );
});

test("refused, with the parts named: shared parts, a coil across R + C, sub-circuits, series-parallel banks", () => {
  // One series coil feeding both drivers' branches.
  const shared: Draw = {
    parts: [part("L", 0.001, [103, 98], [109, 98]), part("C", 10e-6, [109, 98], [115, 98]), part("L", 0.0005, [109, 98], [109, 104])],
    grounds: [AM, [109, 104], [120, 100], [120, 92]],
    wires: [[[115, 98], [120, 98]], [[109, 98], [109, 90]], [[109, 90], [120, 90]]],
    drivers: [{ plus: [120, 98], name: "Tweeter" }, { plus: [120, 90], name: "Woofer" }],
  };
  const s = xsimWays(parseDxo(write(shared)));
  assert.ok("reason" in s && s.reason === "shared");
  assert.ok(s.reason === "shared" && s.refs.includes("L1"));

  // L ∥ (R + C): no single app part holds it.
  const bridge: Draw = {
    parts: [part("L", 0.0035, [103, 98], [109, 98]), part("C", 2.2e-6, [103, 92], [109, 92]), part("R", 10, [109, 92], [115, 92])],
    grounds: [AM, [120, 100]],
    wires: [[[103, 92], [103, 98]], [[115, 92], [115, 98]], [[109, 98], [120, 98]]],
    drivers: [{ plus: [120, 98] }],
  };
  // The C–R node only touches C and R, so they merge first; the coil is in parallel with them.
  const bt = withTweeter(bridge);
  const b = xsimWays(parseDxo(write({ ...bt, wires: [[[103, 92], [103, 98]], [[115, 92], [115, 98]], [[109, 98], [115, 98]], [[115, 98], [120, 98]], ...bt.wires.slice(-2)] })));
  assert.ok("reason" in b && b.reason === "not-ladder");
  assert.deepEqual(b.reason === "not-ladder" && [...b.refs].sort(), ["C1", "L1", "R1"]);

  assert.deepEqual(xsimWays(parseDxo(write({ ...twoWay(), subckts: 1 }))), { reason: "subckt" });

  const twoByTwo: Draw = {
    parts: [part("L", 0.002, [103, 98], [109, 98])],
    grounds: [AM, [120, 116], [130, 116]],
    wires: [[[109, 98], [130, 98]], [[120, 100], [130, 100]], [[120, 100], [120, 114]], [[120, 114], [130, 114]]],
    drivers: [{ plus: [120, 98], frd: "W.frd" }, { plus: [130, 98], frd: "W.frd" }, { plus: [120, 114], frd: "W.frd" }, { plus: [130, 114], frd: "W.frd" }],
  };
  const tb = xsimWays(parseDxo(write(withTweeter(twoByTwo))));
  assert.ok("reason" in tb && tb.reason === "bank" && tb.why === "series-parallel");
});

test("muted, open and unconnected things are left out with a note; one way left is refused", () => {
  const d = twoWay();
  d.drivers.push({ plus: [160, 60], name: "Spare" }); // drawn, not wired
  d.parts.push({ ...part("R", 100, [103, 98], [103, 104]), state: 2 }); // open (and across the amp anyway)
  const r = ways(write(d));
  assert.equal(r.ways.length, 2);
  assert.ok(r.notes.some((n) => /Not connected to the amplifier.*Spare/.test(n)));
  assert.ok(r.notes.some((n) => /open in XSim/.test(n)));
  d.drivers[1]!.muted = true;
  assert.deepEqual(xsimWays(parseDxo(write(d))), { reason: "one-way" });
});

test("not an XSim file: a clear error", () => {
  assert.throws(() => parseDxo("100\t85\n1000\t86\n"), /Not an XSim design/);
});

test("a file XSim 4 saved itself (lower-case driver section, data embedded): both ways and every part kind", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const text = readFileSync(join(import.meta.dirname, "fixtures", "xsim4-2way.dxo"), "latin1");
  const d = parseDxo(text);
  assert.equal(d.drivers.length, 2);
  assert.ok(d.drivers.every((x) => x.frd && x.zma), "embedded FRD and ZMA read");
  const r = xsimWays(d);
  assert.ok("ways" in r, JSON.stringify(r));
  const nets = r.ways.map((w) => w.network.map(({ rating: _r, ...p }) => p));
  // The 2-way of the XSim crosscheck (packages/engine/test/fixtures/crosscheck/xsim-2way/parts.json).
  assert.deepEqual(nets.find((n) => n[0]!.kind === "L"), [
    { pos: "series", kind: "L", L: 1.5, rL: 0.4 },
    { pos: "shunt", kind: "C", C: 10 },
    { pos: "shunt", kind: "RC", R: 6.8, C: 12 },
    { pos: "series", kind: "RLCp", R: 10, L: 0.33, rL: 0.2, C: 8.2 },
    { pos: "shunt", kind: "RLC", R: 2, L: 1, rL: 0.3, C: 22 },
  ]);
  assert.deepEqual(nets.find((n) => n[0]!.kind === "C"), [
    { pos: "series", kind: "C", C: 4.7 },
    { pos: "shunt", kind: "L", L: 0.5, rL: 0.25 },
    { pos: "series", kind: "RCp", R: 4, C: 2.2 },
    { pos: "series", kind: "R", R: 2.2 },
    { pos: "shunt", kind: "R", R: 8.2 },
  ]);
  assert.equal(r.ways.find((w) => w.network[0]!.kind === "C")!.invert, true);
});
