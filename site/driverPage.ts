/**
 * A driver page's data, and the small readings of it that its sections share. Apart from
 * drivers.ts, which builds the page from those sections, so they don't import it back.
 */
import { C } from "../packages/engine/src/index.ts";
import type { Flag } from "../packages/db-tools/src/plausibility.ts";
import type { Driver } from "../packages/schema/src/index.ts";
import type { Design } from "../packages/web/src/sim.ts";
import type { AppState, DesignState } from "../packages/web/src/state.ts";

type Pr = Extract<DesignState, { kind: "pr" }>;

/** A passive radiator in place of the page's chosen one, in the same box. */
export type PrPatch = Pick<Pr, "prName" | "params" | "count" | "addedMass_g">;

export interface DriverPage {
  id: string;
  brand: string;
  brandSlug: string;
  model: string;
  rec: Driver;
  state: AppState;
  designs: Design[];
  /** Why a box type was left out. */
  notes: string[];
  /** The PR chosen, if any. */
  pr?: { name: string; count: number; addedMass_g: number };
  /** The next passive radiators that also work in the PR box (best first, one row per PR), as patches of its design. */
  prOthers?: PrPatch[];
  /** The QB3 box when the ported curve is the smaller Compact one and QB3 goes meaningfully deeper. */
  deep?: { state: AppState; vb_l: number; fb: number; f3: number };
  /** Values that look implausible (packages/db-tools/src/plausibility.ts). */
  flags: Flag[];
}

const TYPE_LABEL: Record<string, string> = {
  woofer: "woofer",
  subwoofer: "subwoofer",
  midbass: "midbass",
  midrange: "midrange",
  "full-range": "full-range driver",
  "car-audio": "car audio subwoofer",
  other: "driver",
};

/** Car-audio drivers this size and up are subwoofers; smaller ones are door woofers and mid-bass. */
const CAR_SUB_MIN_IN = 8;

/** What a driver is in words: "subwoofer", "car audio woofer" (a 6.5″ car-audio driver), … */
export function typeLabel(rec: Pick<Driver, "type" | "size_in">): string {
  if (rec.type === "car-audio" && rec.size_in !== undefined && rec.size_in < CAR_SUB_MIN_IN) return "car audio woofer";
  return TYPE_LABEL[rec.type] ?? "driver";
}

/** A size without trailing zeros, up to two decimals: 12, 6.5, 5.25. */
export const inchText = (inches: number) => Number(inches.toFixed(2)).toString();

/** "12-inch", "6.5-inch", "5.25-inch": a size in words, and in the address of its page. */
export const sizeSlug = (inches: number) => `${inchText(inches)}-inch`;

/** The value at frequency f (log interpolation on the result's grid). */
export function valueAt(freq: Float64Array, y: Float64Array | number[], f: number): number {
  let i = 0;
  while (i < freq.length - 2 && freq[i + 1]! < f) i++;
  const t = Math.log(f / freq[i]!) / Math.log(freq[i + 1]! / freq[i]!);
  return y[i]! + (y[i + 1]! - y[i]!) * t;
}

/**
 * Sensitivity at 2.83 V and 1 m in half space (dB), from the T/S parameters: the reference
 * efficiency 4π²·Fs³·Vas/(c³·Qes), then 112.1 dB + 10·log10(η0) for 1 W, and 10·log10(8/Re) for 2.83 V.
 */
export function sens283(rec: Driver): number {
  const t = rec.ts;
  const eta0 = (4 * Math.PI ** 2 * t.fs ** 3 * (t.vas_l / 1000)) / (C ** 3 * t.qes);
  return 112.1 + 10 * Math.log10(eta0) + 10 * Math.log10(8 / t.re);
}

/** The one frequency a driver page compares max SPL at: the middle F3 of its boxes, rounded to 5 Hz (≥ 20 Hz). */
export function refFreq(p: DriverPage): number {
  const f3s = p.designs.map((d) => d.result.summary.f3).filter((x): x is number => x !== null).sort((a, b) => a - b);
  return Math.max(20, Math.round((f3s[Math.floor(f3s.length / 2)] ?? 40) / 5) * 5);
}
