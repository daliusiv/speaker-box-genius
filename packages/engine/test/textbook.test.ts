// Textbook check: the simulator against classical closed-box, vented-box and passive-radiator
// theory (Thiele, Small). WinISD, Hornresp and SPICE are other simulators; this is the theory.
//
// Where every reference number comes from (nothing here is a table value typed in):
//  (a) worked out below from a closed-form expression, stated with its source at the place it is
//      used; alignment coefficients are multiplied out from the filter's poles or polynomial;
//  (b) four published lossless (QL = ∞) alignment points, read on 7 Dec 2026 from
//      https://speakerbench.com/doc/alignment_theory.html ("Classic Vented Alignments"), used only
//      to confirm the derivations in (a): see PUBLISHED below.
// The simulator is run with Le = 0 and the box losses off (Ql = Qa = Qp = ∞), as the lossless
// theory assumes, and with its defaults otherwise: cone air load as a fixed mass in Mms, the cone
// and the port or passive radiator as point sources side by side, half space.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { bb4Alignment, c4Alignment, qb3Alignment } from "../src/alignments.ts";
import { logFrequencies, simulate } from "../src/simulate.ts";
import { cmsFromVas } from "../src/ts.ts";
import type { DriverInput, PortInput } from "../src/model.ts";

const LOSSLESS = { ql: Infinity, qa: Infinity, qp: Infinity };
const FS = 30;
const QMS = 5;
const VAS = 50;

/** A driver with the total Q asked for: 1/Qts = 1/Qms + 1/Qes. No inductance. */
function driverWithQts(qts: number): DriverInput {
  return { fs: FS, qms: QMS, qes: 1 / (1 / qts - 1 / QMS), vas_l: VAS, re: 6, sd_cm2: 330 };
}

/** Largest deviation seen per check, printed with the test (and quoted in docs/validation.md). */
class Worst {
  private max = new Map<string, number>();
  add(what: string, dev: number) {
    this.max.set(what, Math.max(this.max.get(what) ?? 0, Math.abs(dev)));
  }
  report(t: TestContext) {
    for (const [what, dev] of this.max) t.diagnostic(`max deviation, ${what}: ${dev.toExponential(2)}`);
  }
  get(what: string) {
    return this.max.get(what) ?? 0;
  }
}

const within = (dev: number, tol: number, what: string) => assert.ok(Math.abs(dev) <= tol, `${what}: off by ${dev} (tolerance ${tol})`);

/** Root of an increasing function between lo and hi. */
function bisect(f: (x: number) => number, lo: number, hi: number): number {
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------------------------------------
// Closed box
// ---------------------------------------------------------------------------------------------
// R. H. Small, "Closed-Box Loudspeaker Systems, Part I: Analysis", JAES 20(10), 1972:
//   α = Vas/Vb,  fc = fs·√(1 + α),  Qtc = Qts·√(1 + α)   (a lossless box),
//   G(s) = s²Tc² / (s²Tc² + s·Tc/Qtc + 1), a 2nd-order high-pass.
// From |G(jω)|² = x⁴ / (x⁴ + (1/Qtc² − 2)·x² + 1), x = f/fc:
//   |G| at fc is Qtc;
//   −3 dB (|G|² = ½): x² = (A + √(A² + 4))/2 with A = 1/Qtc² − 2;
//   for Qtc > 1/√2 the peak is Qtc²/√(Qtc² − ¼) at x = 1/√(1 − 1/(2Qtc²)) (d|G|²/dx = 0);
//   Qtc = 1/√2 is the 2nd-order Butterworth, |G|² = x⁴/(x⁴ + 1), f3 = fc.
// Impedance (Le = 0): Re in series with a parallel resonant circuit, so |Z| peaks at fc with
// r0 = Zmax/Re = 1 + Qmc/Qec = 1 + Qms/Qes, and at the two frequencies f1 < fc < f2 where
// |Z| = Re·√r0:  f1·f2 = fc²,  Qmc = fc·√r0/(f2 − f1),  Qec = Qmc/(r0 − 1),  Qtc = Qmc/r0
// (Thiele's and Small's way of measuring Q from an impedance curve; Small 1972, Part II, and
// "Direct-Radiator Loudspeaker System Analysis", JAES 20(5), 1972). Exact for this circuit.

/** [Qts, α]. The first three are Butterworth (Qts·√(1 + α) = 1/√2) to the last bit they allow. */
const CLOSED: [number, number][] = [
  [0.25, 7],
  [0.5, 1],
  [Math.SQRT1_2 / 2, 3],
  [0.2, 5.25],
  [0.3, 2],
  [0.35, 1],
  [0.4, 4],
  [0.45, 0.5],
  [0.6, 3],
  [0.7, 1.5],
];

test("textbook, closed box: fc, Qtc, f3, the peak and the whole curve against Small's 2nd-order formulas", (t) => {
  const worst = new Worst();
  const freq = logFrequencies(10, 1000, 2001);
  for (const [qts, alpha] of CLOSED) {
    const tag = `Qts ${qts.toFixed(4)}, α ${alpha}`;
    const d = driverWithQts(qts);
    const box = { kind: "sealed" as const, vb_l: VAS / alpha, ...LOSSLESS };
    const fc = FS * Math.sqrt(1 + alpha);
    const qtc = qts * Math.sqrt(1 + alpha);
    const A = 1 / (qtc * qtc) - 2;
    const gDb = (f: number) => {
      const x2 = (f / fc) ** 2;
      return 10 * Math.log10((x2 * x2) / (x2 * x2 + A * x2 + 1));
    };

    // The summary's own fc and Qtc.
    const r = simulate(d, box, { frequencies: freq });
    worst.add("fc, summary (relative)", r.summary.fc! / fc - 1);
    worst.add("Qtc, summary (relative)", r.summary.qtc! / qtc - 1);

    // fc where the simulated impedance peaks: a fine sweep, then the vertex of the parabola
    // through the highest point and its neighbours.
    const near = Array.from({ length: 4001 }, (_, i) => fc * (0.98 + (0.04 * i) / 4000));
    const z = simulate(d, box, { frequencies: near }).impedanceOhm;
    let k = 0;
    for (let i = 1; i < z.length; i++) if (z[i]! > z[k]!) k = i;
    assert.ok(k > 0 && k < z.length - 1, `${tag}: impedance peak inside the sweep`);
    const step = near[1]! - near[0]!;
    const fPeak = near[k]! + (0.5 * step * (z[k - 1]! - z[k + 1]!)) / (z[k - 1]! - 2 * z[k]! + z[k + 1]!);
    worst.add("fc, impedance peak (relative)", fPeak / fc - 1);

    // Qtc from the impedance curve, the way it is measured.
    const zAt = (f: number) => simulate(d, box, { frequencies: [f] }).impedanceOhm[0]!;
    const r0 = zAt(fc) / d.re;
    worst.add("r0 = 1 + Qms/Qes (relative)", r0 / (1 + d.qms / d.qes) - 1);
    const level = d.re * Math.sqrt(r0);
    const f1 = bisect((f) => zAt(f) - level, fc / 20, fc);
    const f2 = bisect((f) => level - zAt(f), fc, fc * 20);
    worst.add("f1·f2 = fc² (relative)", (f1 * f2) / (fc * fc) - 1);
    const qmc = (fc * Math.sqrt(r0)) / (f2 - f1);
    worst.add("Qmc from impedance (relative)", qmc / (d.qms * Math.sqrt(1 + alpha)) - 1);
    worst.add("Qec from impedance (relative)", qmc / (r0 - 1) / (d.qes * Math.sqrt(1 + alpha)) - 1);
    worst.add("Qtc from impedance (relative)", qmc / r0 / qtc - 1);

    // Qtc from the response: the level at fc over the passband level.
    const atFc = simulate(d, box, { frequencies: [fc] });
    worst.add("Qtc from response at fc (relative)", 10 ** ((atFc.spl[0]! - atFc.summary.referenceSpl) / 20) / qtc - 1);

    // The whole curve, 10 Hz – 1 kHz.
    for (let i = 0; i < freq.length; i++) worst.add("response curve (dB)", r.spl[i]! - r.summary.referenceSpl - gDb(freq[i]!));

    // f3: where the simulated curve is 3.0103 dB down, and the summary's F3 readout (−3 dB).
    const f3 = fc * Math.sqrt((A + Math.sqrt(A * A + 4)) / 2);
    const half = 10 * Math.log10(2);
    const rel = (f: number) => {
      const s = simulate(d, box, { frequencies: [f] });
      return s.spl[0]! - s.summary.referenceSpl;
    };
    worst.add("f3, simulated curve (relative)", bisect((f) => rel(f) + half, f3 / 3, f3) / f3 - 1);
    // The readout uses −3 dB exactly (not 3.0103): |G|² = 10^−0.3 gives (1 − c)x⁴ − c·A·x² − c = 0, c = 10^−0.3.
    const c = 10 ** -0.3;
    const f3At3dB = fc * Math.sqrt((c * A + Math.sqrt(c * c * A * A + 4 * c * (1 - c))) / (2 * (1 - c)));
    worst.add("F3 readout, 2001-point sweep (relative)", r.summary.f3! / f3At3dB - 1);

    // The peak, where there is one.
    if (qtc > Math.SQRT1_2 + 1e-9) {
      const fMax = fc / Math.sqrt(1 - 1 / (2 * qtc * qtc));
      const peak = simulate(d, box, { frequencies: [fMax * 0.999, fMax, fMax * 1.001] });
      const db = (i: number) => peak.spl[i]! - peak.summary.referenceSpl;
      worst.add("peak level (dB)", db(1) - 20 * Math.log10((qtc * qtc) / Math.sqrt(qtc * qtc - 0.25)));
      assert.ok(db(1) > db(0) && db(1) > db(2), `${tag}: the peak is at fc/√(1 − 1/(2Qtc²))`);
    }

    // Butterworth: f3 = fc and |G|² = x⁴/(x⁴ + 1).
    if (Math.abs(qtc - Math.SQRT1_2) < 1e-12) {
      worst.add("B2: level at fc + 3.0103 (dB)", atFc.spl[0]! - atFc.summary.referenceSpl + half);
      for (let i = 0; i < freq.length; i++) {
        const x4 = (freq[i]! / fc) ** 4;
        worst.add("B2: curve against x⁴/(x⁴ + 1) (dB)", r.spl[i]! - r.summary.referenceSpl - 10 * Math.log10(x4 / (x4 + 1)));
      }
    }
  }
  worst.report(t);
  for (const what of ["fc, summary (relative)", "Qtc, summary (relative)", "r0 = 1 + Qms/Qes (relative)", "f1·f2 = fc² (relative)", "Qmc from impedance (relative)", "Qec from impedance (relative)", "Qtc from impedance (relative)", "Qtc from response at fc (relative)", "f3, simulated curve (relative)"])
    within(worst.get(what), 1e-9, what);
  within(worst.get("fc, impedance peak (relative)"), 1e-7, "fc, impedance peak (relative)");
  for (const what of ["response curve (dB)", "peak level (dB)", "B2: level at fc + 3.0103 (dB)", "B2: curve against x⁴/(x⁴ + 1) (dB)"]) within(worst.get(what), 1e-9, what);
  // The readout is read off the sweep by interpolation between its points.
  within(worst.get("F3 readout, 2001-point sweep (relative)"), 1e-5, "F3 readout");
});

// ---------------------------------------------------------------------------------------------
// Vented box
// ---------------------------------------------------------------------------------------------
// A. N. Thiele, "Loudspeakers in Vented Boxes", JAES 19(5, 6), 1971; R. H. Small, "Vented-Box
// Loudspeaker Systems, Part I: Small-Signal Analysis", JAES 21(5), 1973. For a lossless box
// (acoustic circuit: the driver, Zd = (s²Ts² + s·Ts/Qts + 1)/(s·Cas), in series with the box's
// compliance Cab in parallel with the vent's mass Map; the sound is s × the net volume velocity):
//   G(s) = s⁴Ts²Tb² / [(s²Ts² + s·Ts/Qts + 1)(s²Tb² + 1) + α·s²Tb²],  Tb² = Map·Cab, α = Cas/Cab.
// With s normalised to ω0 = √(ωs·ωb) and h = fb/fs:
//   G(s) = s⁴ / (s⁴ + a1·s³ + a2·s² + a3·s + 1),
//   a1 = 1/(Qts·√h),  a2 = h + (α + 1)/h,  a3 = √h/Qts.
// So a filter polynomial (a1, a2, a3) is an alignment:
//   h = a3/a1,  Qts = 1/√(a1·a3),  α = a2·h − h² − 1,  f0 = fs·√h,  Vb = Vas/α,  fb = h·fs.

interface Poly {
  a1: number;
  a2: number;
  a3: number;
}

/** s⁴ + a1·s³ + a2·s² + a3·s + 1 from two quadratics s² + p·s + q, rescaled so the last term is 1. */
function fromQuadratics(p1: number, q1: number, p2: number, q2: number): Poly & { scale: number } {
  const b3 = p1 + p2;
  const b2 = q1 + q2 + p1 * p2;
  const b1 = p1 * q2 + p2 * q1;
  const b0 = q1 * q2;
  // s = u·b0^¼ turns s⁴ + b3·s³ + b2·s² + b1·s + b0 into b0·(u⁴ + a1·u³ + a2·u² + a3·u + 1).
  return { a1: b3 / b0 ** 0.25, a2: b2 / b0 ** 0.5, a3: b1 / b0 ** 0.75, scale: b0 ** 0.25 };
}

/** |G(jx)|² for G = s⁴/(s⁴ + a1·s³ + a2·s² + a3·s + 1), in dB. */
function polyDb(a: Poly, x: number): number {
  const re = x ** 4 - a.a2 * x * x + 1;
  const im = a.a3 * x - a.a1 * x ** 3;
  return 10 * Math.log10(x ** 8 / (re * re + im * im));
}

const boxOf = (a: Poly) => {
  const h = a.a3 / a.a1;
  return { h, qts: 1 / Math.sqrt(a.a1 * a.a3), alpha: a.a2 * h - h * h - 1 };
};

// --- The alignments, each from its filter's definition ---

// B4, 4th-order Butterworth: poles on the unit circle at angles ±π/8 and ±3π/8 from the negative
// real axis, i.e. (s² + 2cos(π/8)·s + 1)(s² + 2cos(3π/8)·s + 1); |G|² = x⁸/(x⁸ + 1); f3 = f0.
const B4 = fromQuadratics(2 * Math.cos(Math.PI / 8), 1, 2 * Math.cos((3 * Math.PI) / 8), 1);

// QB3, Thiele's quasi-Butterworth 3rd order: |G|² = x⁸/(x⁸ + A1·x⁶ + A2·x⁴ + A3·x² + 1) with
// A1 = a1² − 2a2, A2 = a2² + 2 − 2a1·a3, A3 = a3² − 2a2 (from |D(jx)|²), and A1 = A2 = 0, A3 > 0,
// so |G|² = x⁸/(x⁸ + A3·x² + 1). One free parameter; taking a2 as it:
// a1 = √(2a2), a3 = (a2² + 2)/(2a1). a2 = 2 + √2 is B4; larger a2 is QB3 (lower Qts).
const qb3 = (a2: number): Poly => {
  const a1 = Math.sqrt(2 * a2);
  return { a1, a2, a3: (a2 * a2 + 2) / (2 * a1) };
};

// C4, 4th-order Chebyshev (equal ripple): the low-pass prototype 1/(1 + ε²·T4²(Ω)),
// T4(Ω) = 8Ω⁴ − 8Ω² + 1, has its poles at −sinh φ·sin θ ± j·cosh φ·cos θ, θ = π/8 and 3π/8,
// φ = ¼·asinh(1/ε). The high-pass is s → 1/s: each pole pair σ ± jω becomes the quadratic
// s² + (2σ/|p|²)·s + 1/|p|². Ripple in dB = 10·log10(1 + ε²). Against the level far above the
// corner (T4(0) = 1): |G|² = (1 + ε²)/(1 + ε²·T4²(xc/x)), xc the band edge in units of f0.
function c4(rippleDb: number) {
  const eps = Math.sqrt(10 ** (rippleDb / 10) - 1);
  const phi = Math.asinh(1 / eps) / 4;
  const quad = (theta: number): [number, number] => {
    const sigma = Math.sinh(phi) * Math.sin(theta);
    const omega = Math.cosh(phi) * Math.cos(theta);
    const m = sigma * sigma + omega * omega;
    return [(2 * sigma) / m, 1 / m];
  };
  const [p1, q1] = quad(Math.PI / 8);
  const [p2, q2] = quad((3 * Math.PI) / 8);
  const a = fromQuadratics(p1, q1, p2, q2);
  const t4 = (o: number) => 8 * o ** 4 - 8 * o * o + 1;
  // The prototype's Ω = 1/s, and s = u·scale.
  const closedDb = (x: number) => 10 * Math.log10((1 + eps * eps) / (1 + (eps * t4(1 / (x * a.scale))) ** 2));
  return { a, eps, closedDb };
}

// BB4 / SBB4 (Hoge's "boom box", extended by Bullock): two identical 2nd-order high-passes,
// G = s⁴/(s² + 2ζ·s + 1)². Each section is the closed-box function with Q = 1/(2ζ), so
// |G|² = [x⁴/(x⁴ + (4ζ² − 2)·x² + 1)]². ζ > 1/√2: no peak (SBB4); ζ < 1/√2: a peak (BB4).
const bb4 = (zeta: number) => fromQuadratics(2 * zeta, 1, 2 * zeta, 1);

// BL4, 4th-order Bessel (Thomson): the low-pass denominator is the reverse Bessel polynomial
// θ4(s) = Σ c_k·s^k, c_k = (8 − k)! / (2^(4−k)·k!·(4 − k)!) = 105, 105, 45, 10, 1. The high-pass
// is s → 1/s: s⁴ + (c1/c0)·s³ + (c2/c0)·s² + (c3/c0)·s + c4/c0, rescaled like the others.
const fact = (n: number): number => (n <= 1 ? 1 : n * fact(n - 1));
const bessel4 = [0, 1, 2, 3, 4].map((k) => fact(8 - k) / (2 ** (4 - k) * fact(k) * fact(4 - k)));
const BL4: Poly = (() => {
  const [c0, c1, c2, c3, c4c] = bessel4 as [number, number, number, number, number];
  const b0 = c4c / c0;
  return { a1: c1 / c0 / b0 ** 0.25, a2: c2 / c0 / b0 ** 0.5, a3: c3 / c0 / b0 ** 0.75 };
})();

// Published lossless (QL = ∞) alignment points, as printed (rounded) on
// https://speakerbench.com/doc/alignment_theory.html, read 7 Dec 2026. LR4 there is
// (s² + √2·s + 1)², i.e. ζ = 1/√2 above; CD4 is (s + 1)⁴, ζ = 1.
const PUBLISHED: { name: string; a: Poly; qts: number; h: number; alpha: number; digits: [number, number, number] }[] = [
  { name: "B4", a: B4, qts: 0.3827, h: 1, alpha: 1.4142, digits: [4, 4, 4] },
  { name: "BL4", a: BL4, qts: 0.3162, h: 0.9759, alpha: 2.3333, digits: [4, 4, 4] },
  { name: "LR4", a: bb4(Math.SQRT1_2), qts: 0.3536, h: 1, alpha: 2, digits: [4, 4, 4] },
  { name: "CD4", a: bb4(1), qts: 0.25, h: 1, alpha: 4, digits: [4, 4, 4] },
];

const C4_RIPPLE_DB = 0.25;
const ALIGNMENTS: { name: string; a: Poly; closedDb?: (x: number) => number }[] = [
  { name: "B4", a: B4, closedDb: (x) => 10 * Math.log10(x ** 8 / (x ** 8 + 1)) },
  ...[4, 4.5, 6].map((a2) => {
    const a = qb3(a2);
    const A3 = a.a3 * a.a3 - 2 * a.a2;
    return { name: `QB3 (a2 = ${a2})`, a, closedDb: (x: number) => 10 * Math.log10(x ** 8 / (x ** 8 + A3 * x * x + 1)) };
  }),
  ...[0.1, C4_RIPPLE_DB, 1].map((db) => {
    const c = c4(db);
    return { name: `C4 (${db} dB ripple)`, a: c.a as Poly, closedDb: c.closedDb };
  }),
  ...[0.9, 0.6].map((zeta) => ({
    name: zeta > Math.SQRT1_2 ? `SBB4 (ζ = ${zeta})` : `BB4 (ζ = ${zeta})`,
    a: bb4(zeta) as Poly,
    closedDb: (x: number) => 20 * Math.log10(x ** 4 / (x ** 4 + (4 * zeta * zeta - 2) * x * x + 1)),
  })),
  { name: "BL4", a: BL4 },
];

test("textbook, vented box: the alignment derivations agree with each other and with published lossless values", (t) => {
  const worst = new Worst();
  // B4 in closed form: a1 = a3 = √(4 + 2√2), a2 = 2 + √2, so Qts = 1/√(4 + 2√2), h = 1, α = √2.
  const b = boxOf(B4);
  worst.add("B4: Qts − 1/√(4 + 2√2)", b.qts - 1 / Math.sqrt(4 + 2 * Math.SQRT2));
  worst.add("B4: h − 1", b.h - 1);
  worst.add("B4: α − √2", b.alpha - Math.SQRT2);
  // QB3 at a2 = 2 + √2 and C4 as the ripple goes to 0 are both B4.
  const q = qb3(2 + Math.SQRT2);
  worst.add("QB3 at a2 = 2 + √2 is B4 (coefficients)", Math.max(Math.abs(q.a1 - B4.a1), Math.abs(q.a3 - B4.a3)));
  // Each polynomial against its family's closed-form magnitude.
  for (const al of ALIGNMENTS) {
    if (!al.closedDb) continue;
    for (const x of logFrequencies(0.1, 30, 400)) worst.add("polynomial against closed-form |G|² (dB)", polyDb(al.a, x) - al.closedDb(x));
  }
  // The Bessel coefficients as usually printed.
  assert.deepEqual(bessel4, [105, 105, 45, 10, 1]);
  // Published points, to the digits printed.
  for (const p of PUBLISHED) {
    const box = boxOf(p.a);
    const round = (v: number, n: number) => Math.round(v * 10 ** n) / 10 ** n;
    assert.equal(round(box.qts, p.digits[0]), p.qts, `${p.name} Qts`);
    assert.equal(round(box.h, p.digits[1]), p.h, `${p.name} h`);
    assert.equal(round(box.alpha, p.digits[2]), p.alpha, `${p.name} α`);
    t.diagnostic(`${p.name}: derived Qts ${box.qts.toFixed(6)}, h ${box.h.toFixed(6)}, α ${box.alpha.toFixed(6)}; published ${p.qts}, ${p.h}, ${p.alpha}`);
  }
  worst.report(t);
  for (const what of ["B4: Qts − 1/√(4 + 2√2)", "B4: h − 1", "B4: α − √2", "QB3 at a2 = 2 + √2 is B4 (coefficients)"]) within(worst.get(what), 1e-12, what);
  within(worst.get("polynomial against closed-form |G|² (dB)"), 1e-9, "polynomial against closed-form |G|²");
});

test("textbook, vented box: B4, QB3, C4, SBB4, BB4 and BL4 boxes follow their filter's curve, 10 Hz – 1 kHz, and its f3", (t) => {
  const worst = new Worst();
  const freq = logFrequencies(10, 1000, 2001);
  const half = 10 * Math.log10(2);
  for (const al of ALIGNMENTS) {
    const { h, qts, alpha } = boxOf(al.a);
    assert.ok(alpha > 0 && h > 0 && qts < QMS, `${al.name}: a box exists`);
    const d = driverWithQts(qts);
    const vb = VAS / alpha;
    const fb = h * FS;
    const f0 = FS * Math.sqrt(h);
    // A 10 cm port of the length that tunes this box to fb, by bisection on the simulator's own fb.
    const fbOf = (len: number) => simulate(d, { kind: "vented", vb_l: vb, port: { shape: "round", diameter_cm: 10, length_cm: len }, ...LOSSLESS }, { frequencies: [fb] }).summary.fb!;
    const length = bisect((len) => fb - fbOf(len), 0.01, 2000);
    const port: PortInput = { shape: "round", diameter_cm: 10, length_cm: length };
    const box = { kind: "vented" as const, vb_l: vb, port, ...LOSSLESS };
    const r = simulate(d, box, { frequencies: freq });
    worst.add("fb (relative)", r.summary.fb! / fb - 1);

    // The whole curve.
    let devMax = 0;
    for (let i = 0; i < freq.length; i++) devMax = Math.max(devMax, Math.abs(r.spl[i]! - r.summary.referenceSpl - polyDb(al.a, freq[i]! / f0)));
    worst.add("response curve (dB)", devMax);

    // f3 of the ideal filter: the highest frequency at which it is 3.0103 dB down.
    let xHi = 30;
    const xs = logFrequencies(0.05, 30, 6000);
    for (let i = xs.length - 1; i >= 0; i--) {
      if (polyDb(al.a, xs[i]!) < -half) {
        xHi = xs[i + 1]!;
        break;
      }
    }
    const x3 = bisect((x) => polyDb(al.a, x) + half, xHi / 1.01, xHi);
    const f3 = x3 * f0;
    const rel = (f: number) => {
      const s = simulate(d, box, { frequencies: [f] });
      return s.spl[0]! - s.summary.referenceSpl;
    };
    const f3Sim = bisect((f) => rel(f) + half, f3 / 1.01, f3 * 1.01);
    worst.add("f3, simulated curve (relative)", f3Sim / f3 - 1);
    // The F3 readout is at −3 dB exactly, read off the sweep.
    const x3dB = bisect((x) => polyDb(al.a, x) + 3, x3, x3 * 1.01);
    worst.add("F3 readout, 2001-point sweep (relative)", r.summary.f3! / (x3dB * f0) - 1);
    t.diagnostic(`${al.name}: Qts ${qts.toFixed(4)}, h ${h.toFixed(4)}, α ${alpha.toFixed(4)}, f3/fs ${(f3 / FS).toFixed(4)}; curve within ${devMax.toExponential(1)} dB`);

    if (al.name === "B4") worst.add("B4: f3 = fs (relative)", f3Sim / FS - 1);
  }
  worst.report(t);
  within(worst.get("fb (relative)"), 1e-9, "fb");
  within(worst.get("response curve (dB)"), 1e-9, "response curve");
  within(worst.get("f3, simulated curve (relative)"), 1e-9, "f3");
  within(worst.get("B4: f3 = fs (relative)"), 1e-9, "B4 f3 = fs");
  within(worst.get("F3 readout, 2001-point sweep (relative)"), 1e-5, "F3 readout");
});

test("textbook, vented box: the engine's textbook presets size the boxes the filter polynomials give", (t) => {
  const worst = new Worst();
  const check = (name: string, a: Poly, got: { vb_l: number; fb: number } | null) => {
    const { h, alpha } = boxOf(a);
    assert.ok(got, `${name}: the engine offers a box`);
    worst.add(`${name}: Vb (relative)`, got.vb_l / (VAS / alpha) - 1);
    worst.add(`${name}: fb (relative)`, got.fb / (h * FS) - 1);
  };
  const al = (a: Poly) => {
    const d = driverWithQts(boxOf(a).qts);
    return { fs: d.fs, qms: d.qms, qes: d.qes, vas_l: d.vas_l };
  };
  check("B4", B4, qb3Alignment(al(B4)));
  for (const a2 of [4, 4.5, 6]) check("QB3", qb3(a2), qb3Alignment(al(qb3(a2))));
  for (const db of [0.1, C4_RIPPLE_DB, 1]) {
    const c = c4(db);
    const got = c4Alignment(al(c.a));
    check("C4", c.a, got);
    worst.add("C4: ripple (dB)", got!.db - db);
  }
  for (const zeta of [0.9, 0.6]) check("SBB4 / BB4", bb4(zeta), bb4Alignment(al(bb4(zeta))));
  worst.report(t);
  for (const what of ["B4: Vb (relative)", "B4: fb (relative)", "QB3: Vb (relative)", "QB3: fb (relative)", "SBB4 / BB4: Vb (relative)", "SBB4 / BB4: fb (relative)"]) within(worst.get(what), 1e-9, what);
  // The C4 preset is found by bisection on its shape parameter.
  for (const what of ["C4: Vb (relative)", "C4: fb (relative)", "C4: ripple (dB)"]) within(worst.get(what), 1e-9, what);
});

// ---------------------------------------------------------------------------------------------
// Passive radiator
// ---------------------------------------------------------------------------------------------
// R. H. Small, "Passive-Radiator Loudspeaker Systems, Part I: Analysis", JAES 22(8), 1974: the
// vented-box circuit with the passive radiator's suspension compliance Cap in series with its
// mass Map. Worked out here from that circuit (the paper's text was not available to copy from):
//   driver       Zd = Nd/(s·Cas),  Nd = s²Ts² + s·Ts/Qts + 1
//   radiator     Zp = Np/(s·Cap),  Np = s²Tp² + s·Tp/Qmp + 1,  Tp² = Map·Cap  (fp: its resonance
//                out of the box)
//   box          1/(s·Cab), in parallel with Zp
// The sound is s × the net volume velocity of cone and radiator, which is the flow into Cab, so
//   G(s) = s²Ts²·Np / [Nd·(Np + δ) + α·Np],   α = Cas/Cab = Vas/Vb,  δ = Cap/Cab = Vap/Vb.
// Lossless radiator (Qmp = ∞): the numerator s²Ts²(s²Tp² + 1) is zero at fp, the notch, and the
// denominator multiplies out to
//   s⁴Ts²Tp² + s³Ts·Tp²/Qts + s²[(1 + α)Tp² + (1 + δ)Ts²] + s·(1 + δ)Ts/Qts + (1 + α + δ).
// The radiator in the box resonates at fp·√(1 + δ) (its mass on Cap and Cab in series).

const PR_CASES: { qts: number; alpha: number; delta: number; fp: number }[] = [
  { qts: 0.35, alpha: 2, delta: 3, fp: 12 },
  { qts: 0.3, alpha: 3, delta: 1, fp: 20 },
  { qts: 0.45, alpha: 1, delta: 6, fp: 8 },
];

function prSetup(c: (typeof PR_CASES)[number], qmp: number) {
  const d = driverWithQts(c.qts);
  const vb = VAS / c.alpha;
  const sd_cm2 = 500;
  // The radiator's Vas is δ·Vb; its mass is what resonates with that compliance at fp.
  const vap = c.delta * vb;
  const mms_g = 1000 / ((2 * Math.PI * c.fp) ** 2 * cmsFromVas(vap, sd_cm2));
  const box = { kind: "passive-radiator" as const, vb_l: vb, pr: { mms_g, sd_cm2, vas_l: vap, qms: qmp }, ...LOSSLESS };
  return { d, box };
}

/** |G(j2πf)| in dB from the expression above. Qmp = ∞ for a lossless radiator. */
function prDb(c: (typeof PR_CASES)[number], qmp: number, f: number): number {
  type Z = [number, number];
  const mul = (a: Z, b: Z): Z => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const xs = f / FS; // ω·Ts
  const xp = f / c.fp; // ω·Tp
  const nd: Z = [1 - xs * xs, xs / c.qts];
  const np: Z = [1 - xp * xp, Number.isFinite(qmp) ? xp / qmp : 0];
  const a = mul(nd, [np[0] + c.delta, np[1]]);
  const den: Z = [a[0] + c.alpha * np[0], a[1] + c.alpha * np[1]];
  return 20 * Math.log10((xs * xs * Math.hypot(np[0], np[1])) / Math.hypot(den[0], den[1]));
}

/** The same for a lossless radiator, from the multiplied-out polynomial. */
function prPolyDb(c: (typeof PR_CASES)[number], f: number): number {
  const w = 2 * Math.PI * f;
  const ts = 1 / (2 * Math.PI * FS);
  const tp = 1 / (2 * Math.PI * c.fp);
  const re = w ** 4 * ts * ts * tp * tp - w * w * ((1 + c.alpha) * tp * tp + (1 + c.delta) * ts * ts) + (1 + c.alpha + c.delta);
  const im = (-(w ** 3) * ts * tp * tp + w * (1 + c.delta) * ts) / c.qts;
  return 20 * Math.log10(Math.abs(w * w * ts * ts * (1 - w * w * tp * tp)) / Math.hypot(re, im));
}

test("textbook, passive radiator: the notch at the radiator's own resonance and the whole curve against Small's circuit", (t) => {
  const worst = new Worst();
  for (const c of PR_CASES) {
    const tag = `Qts ${c.qts}, α ${c.alpha}, δ ${c.delta}, fp ${c.fp} Hz`;
    // The two forms of the lossless function agree.
    const freq = Array.from(logFrequencies(10, 1000, 2001)).filter((f) => Math.abs(f / c.fp - 1) > 1e-6);
    for (const f of freq) worst.add("polynomial against product form (dB)", prPolyDb(c, f) - prDb(c, Infinity, f));

    // Lossless radiator.
    const { d, box } = prSetup(c, 1e15);
    const r = simulate(d, box, { frequencies: freq });
    worst.add("fb = fp·√(1 + δ) (relative)", r.summary.fb! / (c.fp * Math.sqrt(1 + c.delta)) - 1);
    for (let i = 0; i < freq.length; i++) worst.add("lossless radiator: response curve (dB)", r.spl[i]! - r.summary.referenceSpl - prPolyDb(c, freq[i]!));

    // The notch: the lowest point of a fine sweep is at fp, and the level there is (nearly) nothing.
    const near = Array.from({ length: 4001 }, (_, i) => c.fp * (0.98 + (0.04 * i) / 4000));
    const n = simulate(d, box, { frequencies: near });
    let k = 0;
    for (let i = 1; i < near.length; i++) if (n.spl[i]! < n.spl[k]!) k = i;
    worst.add("notch frequency (relative, sweep step 1e-5)", near[k]! / c.fp - 1);
    const depth = n.spl[2000]! - n.summary.referenceSpl;
    assert.ok(depth < -150, `${tag}: notch depth at fp ${depth} dB`);

    // A radiator with losses (Qmp 10, the engine's default): the notch has a floor.
    const lossy = prSetup(c, 10);
    const rl = simulate(lossy.d, lossy.box, { frequencies: freq });
    for (let i = 0; i < freq.length; i++) worst.add("radiator Qmp 10: response curve (dB)", rl.spl[i]! - rl.summary.referenceSpl - prDb(c, 10, freq[i]!));
    const at = simulate(lossy.d, lossy.box, { frequencies: [c.fp] });
    worst.add("radiator Qmp 10: level at fp (dB)", at.spl[0]! - at.summary.referenceSpl - prDb(c, 10, c.fp));
    t.diagnostic(`${tag}: notch floor with Qmp 10 is ${prDb(c, 10, c.fp).toFixed(2)} dB`);
  }
  worst.report(t);
  within(worst.get("polynomial against product form (dB)"), 1e-9, "polynomial against product form");
  within(worst.get("fb = fp·√(1 + δ) (relative)"), 1e-9, "fb");
  within(worst.get("lossless radiator: response curve (dB)"), 1e-9, "lossless response curve");
  within(worst.get("notch frequency (relative, sweep step 1e-5)"), 1.01e-5, "notch frequency");
  within(worst.get("radiator Qmp 10: response curve (dB)"), 1e-9, "lossy response curve");
  within(worst.get("radiator Qmp 10: level at fp (dB)"), 1e-9, "lossy level at fp");
});
