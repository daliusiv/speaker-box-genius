/**
 * The speaker off axis: each driver's own directivity on the cabinet (cabinetDiffraction.ts),
 * relative to its on-axis response, and the ways summed at a listener in any direction.
 *
 * A way's on-axis curve (`WayInput.h`, with its baffle step, network and level) is kept as it
 * is; off axis it is multiplied by that driver's cabinet field there over its field on axis, so
 * 0° is exactly today's speaker sum. Path lengths from each acoustic centre to the listener are
 * worked out as in sumWays, for any direction.
 */
import type { Complex } from "./complex.ts";
import { cabinetFields, type Cabinet, type CabinetOptions, type FrontSource, type Dir3 } from "./cabinetDiffraction.ts";
import { C_AIR, type Listening, type WayInput } from "./system.ts";

/**
 * Each cone's directivity on the cabinet, against its own on-axis field: [source][dir][freq].
 * The front axis (0, 0, 1) is added to the directions internally.
 */
export function cabinetDirectivity(cab: Cabinet, srcs: readonly FrontSource[], freqs: readonly number[], dirs: readonly Dir3[], opts: CabinetOptions = {}): Complex[][][] {
  const all = cabinetFields(cab, srcs, freqs, [[0, 0, 1], ...dirs], opts);
  return all.map(([axis, ...rest]) =>
    rest.map((row) =>
      row.map((z, k) => {
        const a = axis![k]!;
        const d = a.re * a.re + a.im * a.im;
        if (d === 0) return { re: 0, im: 0 }; // outside opts.range
        return { re: (z.re * a.re + z.im * a.im) / d, im: (z.im * a.re - z.re * a.im) / d };
      }),
    ),
  );
}

/**
 * Sum every way at a listener in direction u (cabinet axes: x right as seen from the front, y up,
 * z out of the front; |u| = 1) at the listening distance from where the listening axis meets the
 * baffle. `directivity[w][d]` multiplies driver d of way w (null or missing: omnidirectional, as
 * sumWays). A file that includes timing keeps its own on-axis timing: only the change of path
 * from the listening axis is added.
 */
export function sumWaysToward(
  freqs: readonly number[],
  ways: readonly WayInput[],
  l: Listening,
  u: Dir3,
  directivity?: readonly (readonly (readonly Complex[] | null)[] | null)[],
): { sum: Complex[]; ways: Complex[][] } {
  // Baffle coordinates in metres: x right, y down, z out of the baffle (as system.ts).
  const L0: Dir3 = [l.x_cm / 100, l.y_cm / 100, 0];
  const lx = L0[0] + l.distance_m * u[0];
  const ly = L0[1] - l.distance_m * u[1];
  const lz = l.distance_m * u[2];
  const out = ways.map((w, wi) => {
    const sign = w.invert ? -1 : 1;
    const legs = w.drivers.map((d, di) => {
      const r = Math.hypot(lx - d.x_cm / 100, ly - d.y_cm / 100, lz + d.offset_mm / 1000);
      const r0 = Math.hypot(L0[0] - d.x_cm / 100, L0[1] - d.y_cm / 100, l.distance_m + d.offset_mm / 1000);
      const ref = w.includesTiming ? r0 : l.distance_m;
      return { g: (sign * ref) / r, dr: r - ref, D: directivity?.[wi]?.[di] ?? null };
    });
    return freqs.map((f, k) => {
      const k0 = (2 * Math.PI * f) / C_AIR;
      let re = 0;
      let im = 0;
      for (const leg of legs) {
        let c = Math.cos(-k0 * leg.dr) * leg.g;
        let s = Math.sin(-k0 * leg.dr) * leg.g;
        if (leg.D) {
          const z = leg.D[k]!;
          const cr = c * z.re - s * z.im;
          s = c * z.im + s * z.re;
          c = cr;
        }
        re += w.h[k]!.re * c - w.h[k]!.im * s;
        im += w.h[k]!.re * s + w.h[k]!.im * c;
      }
      return { re, im };
    });
  });
  const sum = freqs.map((_, k) => {
    let re = 0;
    let im = 0;
    out.forEach((w, i) => {
      if (ways[i]!.muted) return;
      re += w[k]!.re;
      im += w[k]!.im;
    });
    return { re, im };
  });
  return { sum, ways: out };
}
