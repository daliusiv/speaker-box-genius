import { abs, add, cx, mul, scale, type Complex } from "./complex.ts";

/** How two outputs some distance apart add up: in front of the box, or from their total power. */
export type PathMode = "on-axis" | "power";

/**
 * Two sources (the cone and a port, PR group or line mouth; or a 6th-order box's two ports)
 * d_m apart, as volume velocities: what the listener gets.
 * - d = 0: side by side, `a + b` exactly.
 * - "on-axis": `b` is d farther from the listener than `a`: it arrives d/c later at the same level (far field,
 *   like the 1 m SPL itself, and as VituixCAD has a rear vent). A 1/r level drop is left out on purpose: below
 *   the tuning the two nearly cancel, and a level mismatch would leave bass that isn't there far away.
 * - "power": like Hornresp's Acoustic Path Length, the two as point sources d apart, their power
 *   summed over all directions: |a|² + |b|² + 2·Re(a·b*)·sinc(kd). Only the level changes; the phase
 *   stays the side-by-side one, as Hornresp's exports have it.
 */
export function combineAtDistance(a: Complex, b: Complex, d_m: number, w: number, c: number, mode: PathMode): Complex {
  if (!(d_m > 0)) return add(a, b);
  const kd = (w * d_m) / c;
  if (mode === "on-axis") {
    return add(a, mul(b, cx(Math.cos(kd), -Math.sin(kd))));
  }
  const sum = add(a, b);
  const pw = abs(a) ** 2 + abs(b) ** 2 + 2 * (a.re * b.re + a.im * b.im) * (Math.sin(kd) / kd);
  const m = abs(sum);
  return m > 0 ? scale(sum, Math.sqrt(Math.max(pw, 0)) / m) : sum;
}

/**
 * The cone `a` and several sources `parts` (PR groups, #994), each `d_m` from the cone: what the
 * listener gets. "on-axis": each part arrives its own d/c later. "power": point sources, every
 * pair's power summed with sinc(k·d) of their spacing: `spacing_m(i, j)` when the caller knows where
 * the parts are, else |d1 − d2| (equal distances = side by side). With one part (or all at the same
 * distance) it is exactly combineAtDistance of the cone and their sum.
 */
export function combineParts(a: Complex, parts: readonly { u: Complex; d_m: number }[], w: number, c: number, mode: PathMode, spacing_m?: (i: number, j: number) => number | undefined): Complex {
  const live = parts.map((p, k) => ({ ...p, k })).filter((p) => p.u.re !== 0 || p.u.im !== 0);
  if (live.length === 0) return a;
  const d0 = live[0]!.d_m;
  if (live.every((p) => p.d_m === d0) && (mode === "on-axis" || !spacing_m)) {
    let b: Complex = cx(0);
    for (const p of live) b = add(b, p.u);
    return combineAtDistance(a, b, d0, w, c, mode);
  }
  if (mode === "on-axis") {
    let out = a;
    for (const p of live) out = add(out, p.d_m > 0 ? mul(p.u, cx(Math.cos((w * p.d_m) / c), -Math.sin((w * p.d_m) / c))) : p.u);
    return out;
  }
  const src = [{ u: a, d_m: 0, k: -1 }, ...live];
  // Two parts' spacing: as given (their real places), else the difference of their distances.
  const apart = (x: { d_m: number; k: number }, y: { d_m: number; k: number }) => (x.k < 0 || y.k < 0 ? Math.abs(x.d_m - y.d_m) : (spacing_m?.(x.k, y.k) ?? Math.abs(x.d_m - y.d_m)));
  const sinc = (d: number) => {
    const kd = (w * d) / c;
    return kd > 0 ? Math.sin(kd) / kd : 1;
  };
  let pw = 0;
  let sum: Complex = cx(0);
  for (let i = 0; i < src.length; i++) {
    sum = add(sum, src[i]!.u);
    pw += abs(src[i]!.u) ** 2;
    for (let j = i + 1; j < src.length; j++) {
      const x = src[i]!.u, y = src[j]!.u;
      pw += 2 * (x.re * y.re + x.im * y.im) * sinc(apart(src[i]!, src[j]!));
    }
  }
  const m = abs(sum);
  return m > 0 ? scale(sum, Math.sqrt(Math.max(pw, 0)) / m) : sum;
}
