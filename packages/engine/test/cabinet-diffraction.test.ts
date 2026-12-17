import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cabinetDirection, cabinetField, cabinetFields } from "../src/cabinetDiffraction.ts";
import { cabinetDirectivity, sumWaysToward } from "../src/offAxis.ts";
import { sumWays, type WayInput } from "../src/system.ts";
import { besselJ1 } from "../src/line.ts";

// The cabinet edge-diffraction model (driver on the front of a closed box, any direction) against
// the Python model it ports (validation/bem/btm_box.py) and a closed-box BEM (bem_box.py).
const BEM = join(import.meta.dirname, "..", "validation", "bem");
const dB = (z: { re: number; im: number }) => 20 * Math.log10(Math.hypot(z.re, z.im));
const deg = (z: { re: number; im: number }) => (Math.atan2(z.im, z.re) * 180) / Math.PI;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

// Within 0.3 dB: near ±80–100° (close to the front's plane, not on it) the 5 cm edge nodes of the
// low band leave up to ~0.25 dB (the Python model converges to ~0.02 dB at 1–2 cm nodes).
test("a small cabinet at low frequency radiates as a free point source in every direction", () => {
  const cab = { w: 0.2, h: 0.35, d: 0.28, x: 0.1, y: 0.28, a: 0.065 };
  const dirs = [];
  for (let t = -170; t <= 180; t += 10) dirs.push(cabinetDirection(t, "hor"), cabinetDirection(t, "ver"));
  for (const row of cabinetField(cab, [20, 30], dirs, { perOctave: 0 })) for (const z of row) assert.ok(Math.abs(dB(z)) < 0.3, `${dB(z)}`);
});

test("matches the Python edge model (all orders, point cone) to 0.01 dB / 0.1°", () => {
  type Row = { plane: "hor" | "ver"; deg: number; db: number[]; ph: number[] };
  const cases = JSON.parse(readFileSync(join(BEM, "box-btm-reference.json"), "utf8")) as { box: { w: number; h: number; d: number; x: number; y: number }; f: number[]; rows: Row[] }[];
  for (const c of cases) {
    const F = cabinetField({ ...c.box, a: 0 }, c.f, c.rows.map((r) => cabinetDirection(r.deg, r.plane)), { perOctave: 0, orderTol: 1e-6 });
    c.rows.forEach((r, i) =>
      c.f.forEach((f, k) => {
        const z = F[i]![k]!;
        assert.ok(Math.abs(dB(z) - r.db[k]!) < 0.01, `${c.box.w}×${c.box.h} ${r.plane} ${r.deg}° ${f} Hz: ${dB(z)} vs ${r.db[k]}`);
        assert.ok(Math.abs(wrap(deg(z) - r.ph[k]!)) < 0.1, `${r.plane} ${r.deg}° ${f} Hz phase`);
      }),
    );
  }
});

test("matches a closed-box BEM within 0.1 dB at 0°, 90° and 180° (cone 5 cm, lit as a point times its grazing directivity)", () => {
  // bem_box.py, 25 × 40 × 30 cm, cone a = 5 cm at (12.5, 28) cm, 2245 unknowns (README).
  const bem: Record<number, number[]> = { 0: [0.021, 3.595, 8.197], 90: [-0.021, -0.047, 0.675], 180: [-0.002, 0.744, -1.108] };
  const F = cabinetField({ w: 0.25, h: 0.4, d: 0.3, x: 0.125, y: 0.28, a: 0.05 }, [30, 300, 800], [0, 90, 180].map((t) => cabinetDirection(t, "hor")), { perOctave: 0 });
  [0, 90, 180].forEach((t, i) => F[i]!.forEach((z, k) => assert.ok(Math.abs(dB(z) - bem[t]![k]!) < 0.1, `${t}° ${dB(z)} vs ${bem[t]![k]}`)));
});

// bem_box.py runs (README): three boxes, horizontal and vertical 0–180°, 50 Hz–2 kHz. Below 1.2 kHz
// within 0.5 dB everywhere (worst 0.43 dB, 170° behind the 15 cm deep box). Above it, behind the
// box at −8 to −16 dB, up to ~1.3 dB: the BEM mesh is λ/6 at 2 kHz and the cone is lit as a point.
test("full BEM curves, horizontal and vertical 0–180°: 0.5 dB to 1.2 kHz, 0.4 dB in front, 1.5 dB above", (t) => {
  const names = ["A-woofer", "A-tweeter", "B-wide"].filter((n) => existsSync(join(BEM, "box", `${n}.csv`)));
  if (!names.length) return t.skip("box/*.csv not generated yet (bem_box.py, README)");
  for (const name of names) {
    const g = JSON.parse(readFileSync(join(BEM, "box", `${name}.json`), "utf8")) as { W: number; H: number; D: number; x: number; y: number; a: number };
    const lines = readFileSync(join(BEM, "box", `${name}.csv`), "utf8").trim().split("\n");
    const head = lines[0]!.split(",");
    const rows = lines.slice(1).map((l) => l.split(",").map(Number));
    const f = rows.map((r) => r[0]!);
    const cols = head.slice(1).filter((h) => h.endsWith("_dB"));
    const dirs = cols.map((h) => cabinetDirection(Number(h.slice(3, -3)), h.startsWith("hor") ? "hor" : "ver"));
    const F = cabinetField({ w: g.W, h: g.H, d: g.D, x: g.x, y: g.y, a: g.a }, f, dirs, { perOctave: 48 });
    const worst = { low: 0, front: 0, high: 0 };
    cols.forEach((h, i) => {
      const j = head.indexOf(h);
      const front = Number(h.slice(3, -3)) <= 60;
      rows.forEach((r, k) => {
        if (r[j]! < -20) return; // deep nulls: compare levels that matter
        const e = Math.abs(dB(F[i]![k]!) - r[j]!);
        if (front) worst.front = Math.max(worst.front, e);
        if (f[k]! <= 1200) worst.low = Math.max(worst.low, e);
        else worst.high = Math.max(worst.high, e);
      });
    });
    assert.ok(worst.low < 0.5 && worst.front < 0.4 && worst.high < 1.5, `${name}: ${JSON.stringify(worst)}`);
  }
});

// The edges still ripple the response by a few tenths of a dB however far away they are (sharp
// edges), so the check is ±0.6 dB around the piston.
test("a cone far from every edge: 2 × the baffled piston in front, at high frequency", () => {
  const a = 0.013;
  const cab = { w: 3, h: 3, d: 0.5, x: 1.57, y: 1.61, a };
  const f = 8000;
  const k = (2 * Math.PI * f) / 343.2;
  const angles = [0, 15, 30, 45, 60];
  const F = cabinetField(cab, [f], angles.map((t) => cabinetDirection(t, "hor")), { perOctave: 0 });
  angles.forEach((t, i) => {
    const x = k * a * Math.sin((t * Math.PI) / 180);
    const piston = 20 * Math.log10(2 * (x < 1e-6 ? 1 : (2 * besselJ1(x)) / x));
    assert.ok(Math.abs(dB(F[i]![0]!) - piston) < 0.6, `${t}°: ${dB(F[i]![0]!)} vs ${piston}`);
  });
});

test("a centred cone is mirror-symmetric left/right; cones share one call", () => {
  const cab = { w: 0.22, h: 0.4, d: 0.3 };
  const srcs = [{ x: 0.11, y: 0.12, a: 0.07 }, { x: 0.11, y: 0.32, a: 0.013 }];
  const f = [200, 1500, 6000];
  const dirs = [40, -40, 110, -110].map((t) => cabinetDirection(t, "hor"));
  const both = cabinetFields(cab, srcs, f, dirs, { perOctave: 0 });
  for (const F of both)
    for (let k = 0; k < f.length; k++) {
      assert.ok(Math.abs(dB(F[0]![k]!) - dB(F[1]![k]!)) < 1e-6);
      assert.ok(Math.abs(dB(F[2]![k]!) - dB(F[3]![k]!)) < 1e-6);
    }
  const alone = cabinetField({ ...cab, ...srcs[1]! }, f, dirs, { perOctave: 0 });
  alone.forEach((row, i) => row.forEach((z, k) => assert.ok(Math.abs(dB(z) - dB(both[1]![i]![k]!)) < 1e-9)));
});

test("directivity is 0 dB / 0° on axis; the off-axis sum on axis is exactly sumWays", () => {
  const cab = { w: 0.22, h: 0.4, d: 0.3 };
  const f = Array.from({ length: 41 }, (_, i) => 100 * 100 ** (i / 40));
  const D = cabinetDirectivity(cab, [{ x: 0.11, y: 0.12, a: 0.07 }], f, [[0, 0, 1], cabinetDirection(60, "ver")]);
  for (const z of D[0]![0]!) assert.ok(Math.abs(dB(z)) < 1e-9 && Math.abs(deg(z)) < 1e-9);
  const h = f.map((x) => ({ re: Math.cos(x / 900), im: Math.sin(x / 1300) }));
  const ways: WayInput[] = [
    { h, drivers: [{ x_cm: 11, y_cm: 28, offset_mm: 20 }] },
    { h, drivers: [{ x_cm: 11, y_cm: 8, offset_mm: 0 }], invert: true },
  ];
  const L = { distance_m: 2, x_cm: 11, y_cm: 12 };
  const ref = sumWays(f, ways, L);
  const at0 = sumWaysToward(f, ways, L, [0, 0, 1], [[D[0]![0]!], null]);
  at0.sum.forEach((z, k) => assert.ok(Math.abs(z.re - ref.sum[k]!.re) < 1e-9 && Math.abs(z.im - ref.sum[k]!.im) < 1e-9));
  // Vertical angles without directivity: the same geometry as sumWays(…, angle).
  const v = sumWays(f, ways, L, 25).sum;
  const t = sumWaysToward(f, ways, L, cabinetDirection(25, "ver")).sum;
  t.forEach((z, k) => assert.ok(Math.abs(z.re - v[k]!.re) < 1e-9 && Math.abs(z.im - v[k]!.im) < 1e-9));
});

test("parts of one call worked out by frequency range merge into the whole call", () => {
  const cab = { w: 0.4, h: 0.6, d: 0.15 };
  const srcs = [{ x: 0.12, y: 0.45, a: 0.04 }];
  const f = Array.from({ length: 40 }, (_, i) => 50 * 160 ** (i / 39));
  const dirs = [0, 70, 150].map((t) => cabinetDirection(t, "hor"));
  const whole = cabinetFields(cab, srcs, f, dirs)[0]!;
  const cuts = [0, 300, 2400, 6000, Infinity];
  for (let p = 0; p < cuts.length - 1; p++) {
    const part = cabinetFields(cab, srcs, f, dirs, { range: [cuts[p]!, cuts[p + 1]! * (1 - 1e-12)] })[0]!;
    part.forEach((row, i) =>
      row.forEach((z, k) => {
        const inside = f[k]! >= cuts[p]! && f[k]! < cuts[p + 1]!;
        const w = inside ? whole[i]![k]! : { re: 0, im: 0 };
        assert.ok(Math.abs(z.re - w.re) < 1e-9 && Math.abs(z.im - w.im) < 1e-9, `${f[k]} Hz part ${p}`);
      }),
    );
  }
});

test("a way whose file includes timing gets the same off-axis path change from sumWays (vertical) as from sumWaysToward", async () => {
  const { sumWays } = await import("../src/system.ts");
  const { sumWaysToward } = await import("../src/offAxis.ts");
  const f = Array.from({ length: 41 }, (_, i) => 100 * 100 ** (i / 40));
  const h = f.map((x) => ({ re: Math.cos(x / 900), im: Math.sin(x / 1300) }));
  const ways = [
    { h, drivers: [{ x_cm: 11, y_cm: 28, offset_mm: 20 }] },
    { h, drivers: [{ x_cm: 11, y_cm: 8, offset_mm: 0 }], includesTiming: true },
  ];
  const L = { distance_m: 2, x_cm: 11, y_cm: 12 };
  // On axis a timed file is used as it is.
  const on = sumWays(f, ways, L, 0).ways[1]!;
  on.forEach((z, k) => assert.ok(Math.abs(z.re - h[k]!.re) < 1e-12 && Math.abs(z.im - h[k]!.im) < 1e-12));
  for (const deg of [-30, 15, 40]) {
    const v = sumWays(f, ways, L, deg).sum;
    const t = sumWaysToward(f, ways, L, cabinetDirection(deg, "ver")).sum;
    t.forEach((z, k) => assert.ok(Math.abs(z.re - v[k]!.re) < 1e-9 && Math.abs(z.im - v[k]!.im) < 1e-9, `${deg}° at ${f[k]!.toFixed(0)} Hz`));
  }
});
