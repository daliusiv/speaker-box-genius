import { test } from "node:test";
import assert from "node:assert/strict";
import { fillOffAxis, fitPistonRadius, polarFromName, polarGrid, polarKey, soundPowerWeight, spinorama } from "../src/spinorama.ts";
import { besselJ1 } from "../src/line.ts";

const jinc = (x: number) => (Math.abs(x) < 1e-6 ? 1 : (2 * besselJ1(x)) / x);
const curvesFrom = (db: (deg: number, plane: "hor" | "ver") => number) => {
  const c: Record<string, number[]> = {};
  for (const g of polarGrid()) c[polarKey(g.plane, g.deg)] = [db(g.deg, g.plane)];
  return c;
};

test("the grid has 70 points; the sound-power weights (72 points: on axis and 180° in both planes) sum to 1", () => {
  const g = polarGrid();
  assert.equal(g.length, 70);
  assert.equal(new Set(g.map((p) => polarKey(p.plane, p.deg))).size, 70);
  const sum = g.reduce((s, p) => s + soundPowerWeight(p.deg), 0) + soundPowerWeight(0) + soundPowerWeight(180);
  assert.ok(Math.abs(sum - 1) < 1e-12, `${sum}`);
  assert.equal(polarKey("ver", 0), "hor 0");
  assert.equal(polarKey("ver", -180), "hor 180");
  assert.equal(polarKey("hor", 190), "hor -170");
});

test("an omnidirectional source: every curve equals on axis, both DIs 0 dB", () => {
  const s = spinorama(curvesFrom(() => 3));
  for (const k of ["listeningWindow", "earlyReflections", "soundPower", "predictedInRoom", "floor", "rearWall"] as const) assert.ok(Math.abs(s[k][0]! - 3) < 1e-9, k);
  assert.ok(Math.abs(s.soundPowerDI[0]!) < 1e-9 && Math.abs(s.earlyReflectionsDI[0]!) < 1e-9);
});

// The standard samples two planes every 10° with its table's weights: for a piston that reads 0.1 dB
// low at ka 1.5 and 0.4–0.7 dB low at ka 3–5 (exact sphere-area weights were within 0.3 dB, but
// would not be CTA-2034's sound power, nor VituixCAD's).
test("a baffled piston into half space: on axis − CTA-2034 sound power within 0.8 dB of its exact directivity index", () => {
  for (const ka of [0.5, 1.5, 3, 5]) {
    const c = curvesFrom((d) => (Math.abs(d) < 90 ? 20 * Math.log10(Math.abs(jinc(ka * Math.sin((d * Math.PI) / 180)))) : Math.abs(d) === 90 ? 20 * Math.log10(Math.abs(jinc(ka))) - 3.0103 : -300));
    const s = spinorama(c);
    const exact = 10 * Math.log10((ka * ka) / (1 - besselJ1(2 * ka) / ka)); // half-space piston DI
    const di = s.onAxis[0]! - s.soundPower[0]!;
    assert.ok(Math.abs(di - exact) < 0.8, `ka ${ka}: ${di.toFixed(2)} vs ${exact.toFixed(2)}`);
  }
});

test("polar file names: VituixCAD naming, angle suffixes, and names it can't read", () => {
  const cases: [string, ReturnType<typeof polarFromName>][] = [
    ["SB26 hor 30.frd", { plane: "hor", deg: 30 }],
    ["woofer_ver_-20.txt", { plane: "ver", deg: -20 }],
    ["Tweeter hor-10.frd", { plane: "hor", deg: -10 }],
    ["mid H 40.frd", { plane: "hor", deg: 40 }],
    ["Woofer horizontal 60deg.txt", { plane: "hor", deg: 60 }],
    ["Woofer vertical_-30.frd", { plane: "ver", deg: -30 }],
    ["woofer_45.frd", { plane: null, deg: 45 }],
    ["woofer 90°.txt", { plane: null, deg: 90 }],
    ["SB17NAC35-8.frd", { plane: null, deg: null }],
    ["woofer 0.frd", { plane: null, deg: 0 }],
  ];
  for (const [name, want] of cases) assert.deepEqual(polarFromName(name), want, name);
});

test("a maker's 0/30/60° curves: the fitted piston comes back, given angles stay exact, between them interpolated", () => {
  const f = Array.from({ length: 31 }, (_, i) => 500 * 40 ** (i / 30));
  const a = 0.05;
  const k = (fq: number) => (2 * Math.PI * fq) / 343.2;
  const curve = (deg: number) => f.map((fq) => 20 * Math.log10(Math.abs(jinc(k(fq) * a * Math.sin((deg * Math.PI) / 180))) + 1e-12));
  const given = [30, 60].map((deg) => ({ deg, db: curve(deg) }));
  const fit = fitPistonRadius(f, given);
  f.forEach((fq, i) => {
    if (k(fq) * a > 1) assert.ok(Math.abs(fit[i]! - a) < 0.002, `${fq.toFixed(0)} Hz: ${fit[i]}`); // below ka ≈ 1 any small radius fits
  });
  const full = fillOffAxis(f, given, [-30, 20, 45, 75, 120]);
  assert.deepEqual(full.get(-30), given[0]!.db);
  // Between two given angles: halfway in sound pressure (VituixCAD's interpolation).
  full.get(45)!.forEach((v, i) => assert.ok(Math.abs(10 ** (v / 20) - (10 ** (given[0]!.db[i]! / 20) + 10 ** (given[1]!.db[i]! / 20)) / 2) < 1e-9));
  // Outside the given range (no 0° here, past 60°): the fitted piston.
  const c75 = curve(75);
  full.get(75)!.forEach((v, i) => {
    if (k(f[i]!) * a > 1 && c75[i]! > -25) assert.ok(Math.abs(v - c75[i]!) < 0.5, `${f[i]} Hz`);
  });
});

// VituixCAD 3's CTA-2034-A export against the app's averages of the same 70 curves (its own polar
// export of a 2-way, 27 Nov 2026; fixtures/crosscheck/vituixcad-spin). Its curves carry 3 decimals.
test("the CTA-2034 set from VituixCAD's polar curves equals VituixCAD's own (rear wall: 180° counted once)", async () => {
  const { readFileSync } = await import("node:fs");
  const fx = JSON.parse(readFileSync(new URL("./fixtures/crosscheck/vituixcad-spin/spin2way.json", import.meta.url), "utf8")) as { f: number[]; curves: Record<string, number[]>; cta: Record<string, number[]> };
  const s = spinorama(fx.curves);
  const pairs: [string, number[], number][] = [
    ["On-axis", s.onAxis, 0.001],
    ["Listening Window", s.listeningWindow, 0.002],
    ["Floor Bounce", s.floor, 0.002],
    ["Ceiling Bounce", s.ceiling, 0.002],
    ["Front Wall Bounce", s.frontWall, 0.002],
    ["Side Wall Bounce", s.sideWall, 0.002],
    ["Sound Power", s.soundPower, 0.002],
    ["Sound Power DI", s.soundPowerDI, 0.002],
    // VituixCAD's rear wall takes 180° twice (its −180° and 180° curves), the standard's 19 curves once:
    // that moves early reflections by up to 0.02 dB and the in-room curve by less.
    ["Early Reflections", s.earlyReflections, 0.03],
    ["Early Reflections DI", s.earlyReflectionsDI, 0.03],
    ["Predicted In-room", s.predictedInRoom, 0.02],
  ];
  for (const [name, ours, tol] of pairs) {
    const ref = fx.cta[name]!;
    let worst = 0;
    ref.forEach((v, k) => (worst = Math.max(worst, Math.abs(ours[k]! - v))));
    assert.ok(worst < tol, `${name}: ${worst.toFixed(4)} dB`);
  }
  // The rear wall itself, with 180° counted twice as VituixCAD does, is the same curve.
  const p2 = (db: number) => 10 ** (db / 10);
  const rearKeys = [90, 100, 110, 120, 130, 140, 150, 160, 170].flatMap((d) => [`hor ${d}`, `hor -${d}`]).concat(["hor 180", "hor 180"]);
  const vxRear = fx.f.map((_, k) => 10 * Math.log10(rearKeys.reduce((a, key) => a + p2(fx.curves[key]![k]!), 0) / rearKeys.length));
  vxRear.forEach((v, k) => assert.ok(Math.abs(v - fx.cta["Rear Wall Bounce"]![k]!) < 0.002, `rear ${fx.f[k]} Hz`));
});
