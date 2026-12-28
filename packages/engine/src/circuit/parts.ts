/**
 * Crossover parts and the ladder they're written as. A way's network is a list of parts from
 * the amplifier to the driver, each in series (in line) or as a shunt (across). Units as on
 * a parts list: R and rL in Ω, L in mH, C in µF.
 */
import { add, cx, inv, type Complex } from "../complex.ts";

export type PartKind =
  /** Resistor. */
  | "R"
  /** Coil, with its DC resistance rL. */
  | "L"
  /** Capacitor. */
  | "C"
  /** R and C in series (a Zobel). */
  | "RC"
  /** R ∥ C (a shelf or contour). */
  | "RCp"
  /** R, L (with rL) and C in series (a trap). */
  | "RLC"
  /** R ∥ (L + rL) ∥ C (a notch; in line it's a tank trap). R = 0: no resistor. */
  | "RLCp";

export interface Part {
  pos: "series" | "shunt";
  kind: PartKind;
  R?: number;
  L?: number;
  C?: number;
  rL?: number;
  /** Left out of the network (switched off on the parts list). */
  off?: boolean;
  /** Its values stay as they are when the crossover is tuned (xoTune.ts); the solver ignores it. */
  lock?: boolean;
  /** The rating the builder typed for the part they bought (W for resistors, V for capacitors, A for coils); the solver ignores it. */
  rating?: number;
}

/** Smallest impedance a part is given, so a 0 Ω part stays a (very good) wire rather than a division by zero. */
export const Z_MIN = 1e-9;

/** A part's impedance at angular frequency w (rad/s). */
export function partZ(p: Part, w: number): Complex {
  const R = p.R ?? 0;
  const L = (p.L ?? 0) / 1000;
  const C = Math.max(p.C ?? 0, 1e-9) / 1e6;
  const rL = p.rL ?? 0;
  const xl = w * L;
  const xc = -1 / (w * C);
  let z: Complex;
  switch (p.kind) {
    case "R":
      z = cx(R);
      break;
    case "L":
      z = cx(rL, xl);
      break;
    case "C":
      z = cx(0, xc);
      break;
    case "RC":
      z = cx(R, xc);
      break;
    case "RCp":
      z = inv(add(R > 0 ? cx(1 / R) : cx(0), cx(0, w * C)));
      break;
    case "RLC":
      z = cx(R + rL, xl + xc);
      break;
    case "RLCp": {
      let y = add(inv(cx(rL, Math.max(xl, 1e-12))), cx(0, w * C));
      if (R > 0) y = add(y, cx(1 / R));
      z = inv(y);
      break;
    }
  }
  return Math.hypot(z.re, z.im) < Z_MIN ? cx(Z_MIN) : z;
}

/**
 * The ladder walked from the load back to the amplifier (the plain way, kept as the reference
 * for the circuit solver): the voltage across the load per volt at the network's input, and
 * the input impedance, with load impedance zl. No source resistance.
 */
export function ladder(parts: readonly Part[], zl: Complex, w: number): { t: Complex; zin: Complex } {
  // V at the load = 1; walk back: a series part adds I·Z to V, a shunt part adds V/Z to I.
  let v = cx(1);
  let i = inv(zl);
  for (let k = parts.length - 1; k >= 0; k--) {
    const p = parts[k]!;
    if (p.off) continue;
    const z = partZ(p, w);
    if (p.pos === "series") v = add(v, { re: i.re * z.re - i.im * z.im, im: i.re * z.im + i.im * z.re });
    else i = add(i, { re: (v.re * z.re + v.im * z.im) / (z.re * z.re + z.im * z.im), im: (v.im * z.re - v.re * z.im) / (z.re * z.re + z.im * z.im) });
  }
  const t = inv(v);
  const d = i.re * i.re + i.im * i.im;
  return { t, zin: { re: (v.re * i.re + v.im * i.im) / d, im: (v.im * i.re - v.re * i.im) / d } };
}
