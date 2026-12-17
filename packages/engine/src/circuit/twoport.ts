/**
 * A network between the amplifier and the driver bank, as the box simulation sees it: what the
 * bank is driven by (a Thévenin source), what the amplifier sees, and the voltage across the bank.
 * The 1-way passive parts (passive.ts) and a crossover ladder (solved by mna.ts) both give one.
 */
import { add, cx, div, mul, type Complex } from "../complex.ts";
import { passiveBankGain, passiveInputImpedance, passiveThevenin, type PassiveBranch, type PassiveNetwork } from "../passive.ts";
import { ladderNetlist, solveCircuit, theveninAtLoad } from "./mna.ts";
import { ladder, partZ, Z_MIN, type Part } from "./parts.ts";

export interface TwoPort {
  /**
   * The source the bank sees, per volt from the amplifier behind rg. `dc`: the reference source,
   * which sets the passband level the way a plain resistance would. For a network that lets DC
   * through it is the resistive network (coils as their wire, capacitors as wires in line and gaps
   * across). A coil straight across the driver shorts DC, so the band is higher up (a high-pass or
   * band-pass): with `rLoad` (the bank's DC resistance) the reference is then the network's own
   * passband level into that resistance (passbandSource).
   */
  thevenin(w: number, rg: number, dc?: boolean, rLoad?: number): { v: Complex; z: Complex };
  /** What the amplifier sees with the bank (zb) on the far side; rg not included. */
  inputImpedance(w: number, zb: Complex): Complex;
  /** Voltage across the bank per volt from the amplifier behind rg. */
  bankGain(w: number, zb: Complex, rg: number): Complex;
}

export function passiveTwoPort(n: PassiveNetwork): TwoPort {
  const bankGain: TwoPort["bankGain"] = (w, zb, rg) => passiveBankGain(n, w, zb, rg);
  const highPass = n.branches.slice(0, 4).some((b, k) => k % 2 === 1 && branchCoilAcross(b));
  return {
    thevenin: (w, rg, dc, rLoad) => (dc && highPass && rLoad !== undefined && rLoad > 0 ? passbandSource(bankGain, rLoad, rg) : passiveThevenin(n, w, rg, dc)),
    inputImpedance: (w, zb) => passiveInputImpedance(n, w, zb),
    bankGain,
  };
}

/** A branch across the driver whose coil carries DC: the coil alone (with its resistance), or in parallel with the rest. */
function branchCoilAcross(b: PassiveBranch | undefined): boolean {
  if (!b || !((b.l_mH ?? 0) > 0)) return false;
  return b.join === "parallel" || !((b.c_uF ?? 0) > 0);
}

/** A part across the driver whose coil carries DC: a coil, or a coil in parallel with R and C. */
const partCoilAcross = (p: Part) => !p.off && p.pos === "shunt" && (p.kind === "L" || p.kind === "RLCp") && (p.L ?? 0) > 0;

/** Where the passband is looked for (Hz), and how finely (points per octave). */
const BAND_FROM = 10;
const BAND_TO = 40000;
const BAND_PPO = 12;

/**
 * The reference source of a high-pass or band-pass network: its passband level into a plain
 * resistance (the bank's DC resistance), as a source of that voltage with no resistance of its
 * own. The band is where the gain is within 6 dB of its highest point, 10 Hz to 40 kHz; the level
 * is the median over the flat part of it (under 1 dB per octave), so the peak at the corner of an
 * underdamped filter doesn't set it. A band with no flat part: the median of the whole band.
 */
export function passbandSource(bankGain: TwoPort["bankGain"], rLoad: number, rg: number): { v: Complex; z: Complex } {
  const zb = cx(rLoad);
  const g: number[] = [];
  const n = Math.round(Math.log2(BAND_TO / BAND_FROM) * BAND_PPO);
  for (let i = 0; i <= n; i++) {
    const t = bankGain(2 * Math.PI * BAND_FROM * 2 ** (i / BAND_PPO), zb, rg);
    const m = Math.hypot(t.re, t.im);
    g.push(Number.isFinite(m) ? m : 0);
  }
  const top = Math.max(...g);
  if (!(top > 0)) return { v: cx(0), z: cx(0) };
  const band: number[] = [];
  const flat: number[] = [];
  for (let i = 0; i <= n; i++) {
    if (g[i]! < top / 2) continue;
    band.push(g[i]!);
    const a = g[Math.max(0, i - 1)]!, b = g[Math.min(n, i + 1)]!;
    const octaves = (Math.min(n, i + 1) - Math.max(0, i - 1)) / BAND_PPO;
    if (a > 0 && b > 0 && Math.abs(20 * Math.log10(b / a)) < octaves) flat.push(g[i]!);
  }
  const of = (flat.length ? flat : band).sort((x, y) => x - y);
  return { v: cx(of[Math.floor(of.length / 2)]!), z: cx(0) };
}

/** A part at DC for the reference network: a resistance, or null for a gap (left out). */
function dcResistance(p: Part): number | null {
  const R = p.R ?? 0;
  const rL = p.rL ?? 0;
  const inLine = p.pos === "series";
  switch (p.kind) {
    case "R":
      return R;
    case "L":
      return rL;
    case "C":
      return inLine ? 0 : null;
    case "RC":
      return inLine ? R : null;
    case "RCp":
      return R > 0 ? R : inLine ? 0 : null;
    case "RLC":
      return inLine ? R + rL : null;
    case "RLCp":
      // The coil (its wire) in parallel with R.
      return R > 0 && rL > 0 ? (R * rL) / (R + rL) : rL;
  }
}

/**
 * A ladder's Thévenin source at its far end, walked from the amplifier: a series part adds to the
 * source impedance, a shunt part divides the voltage and sits in parallel with it. Exact for a
 * ladder; null when a step can't be taken (a series resonance against a shunt part), for the
 * circuit solver to handle.
 */
export function ladderThevenin(parts: readonly Part[], w: number, rg: number): { v: Complex; z: Complex } | null {
  let v: Complex = { re: 1, im: 0 };
  let z: Complex = { re: rg, im: 0 };
  for (const p of parts) {
    if (p.off) continue;
    const zp = partZ(p, w);
    if (p.pos === "series") z = add(z, zp);
    else {
      const sum = add(z, zp);
      v = div(mul(v, zp), sum);
      z = div(mul(z, zp), sum);
    }
  }
  return Number.isFinite(v.re + v.im + z.re + z.im) ? { v, z } : null;
}

const finite = (c: Complex) => Number.isFinite(c.re + c.im);

/** A crossover ladder as a two-port (any number of parts). The ladder walks answer; the circuit solver backs them up where they can't. */
export function ladderTwoPort(parts: readonly Part[]): TwoPort {
  const net = ladderNetlist(parts);
  const dcParts: Part[] = [];
  for (const p of parts) {
    if (p.off) continue;
    const r = dcResistance(p);
    if (r !== null) dcParts.push({ pos: p.pos, kind: "R", R: Math.max(r, Z_MIN) });
  }
  const dcNet = ladderNetlist(dcParts);
  const withRg = (rg: number): Part[] => (rg > 0 ? [{ pos: "series", kind: "R", R: rg }, ...parts] : [...parts]);
  const bankGain: TwoPort["bankGain"] = (w, zb, rg) => {
    const t = ladder(withRg(rg), zb, w).t;
    return finite(t) ? t : solveCircuit(net, w, zb, rg).vLoad;
  };
  const highPass = parts.some(partCoilAcross);
  return {
    thevenin: (w, rg, dc, rLoad) =>
      dc && highPass && rLoad !== undefined && rLoad > 0
        ? passbandSource(bankGain, rLoad, rg)
        : (ladderThevenin(dc ? dcParts : parts, dc ? 1 : w, rg) ?? theveninAtLoad(dc ? dcNet : net, dc ? 1 : w, rg)),
    inputImpedance: (w, zb) => {
      const z = ladder(parts, zb, w).zin;
      return finite(z) ? z : solveCircuit(net, w, zb, 0).zin;
    },
    bankGain,
  };
}

