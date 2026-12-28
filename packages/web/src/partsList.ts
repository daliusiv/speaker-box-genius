/**
 * The crossover's parts list: what to buy for each way's network. Values as typed or on the ones
 * parts are sold in (Snap values), and what each part goes through with a given amplifier playing music (power in
 * resistors, peak voltage on capacitors, peak current in coils), with a suggested rating.
 */
import { ladder, ladderNetlist, partStresses, snapPart, spectrumWeights, type Complex, type Part, type Series } from "@sbg/engine";
import { partRefs } from "./crossoverPreset.ts";
import type { SpeakerResult } from "./speakerSim.ts";
import type { AppState } from "./state.ts";
import { csvCell } from "./formats/csvCell.ts";

export type Rounding = "exact" | Series;

/** The amplifier the ratings assume: its rated power into 8 Ω, playing music (pink, as IEC 60268-1). */
export const AMP_POWERS = [25, 50, 100, 200, 400] as const;
export const DEFAULT_AMP_W = 100;

/** The amplifier the ratings assume (saved with the speaker's crossover settings). */
export const ampWOf = (p: AppState) => {
  const v = p.speaker.crossover.ampW;
  return typeof v === "number" && (AMP_POWERS as readonly number[]).includes(v) ? v : DEFAULT_AMP_W;
};
/** Ratings assume the amplifier's rated power into this load. */
export const AMP_LOAD_OHM = 8;

/** What a part's rating is in: watts (anything with a resistor, or a plain coil's DCR), volts (capacitors), amps (coils). */
export type RatingUnit = "W" | "V" | "A";

/** A resistor's suggested rating: twice its music power, up to the next size sold. */
const WATTS = [5, 10, 15, 20, 25, 50, 100];
/** A capacitor's: its peak voltage with half again in hand. */
const VOLTS = [50, 100, 160, 250, 400, 630];

export interface ListedPart {
  way: number;
  index: number;
  ref: string;
  part: Part;
  /** The value(s) as listed ("6.8 µF", "0.47 mH · 0.3 Ω"), after rounding. */
  value: string;
  /** Changed by the rounding. */
  rounded: boolean;
  /** Music power (W), peak volts and peak amps at the chosen amplifier. */
  powerW: number;
  vPeak: number;
  iPeak: number;
  /** What to buy: a rating and its unit, and what it's checked against. */
  unit: RatingUnit;
  suggested: number;
  /** The typed rating is below what it should be (twice the music power for watts). */
  under: boolean;
}

const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1).replace(/\.0$/, "") : v >= 1 ? v.toFixed(2).replace(/\.?0+$/, "") : String(Number(v.toPrecision(2))));

/** A part's values as on a parts list. */
export function partValue(p: Part): string {
  const bits: string[] = [];
  if (p.R !== undefined && p.kind !== "L") bits.push(`${fmt(p.R)} Ω`);
  if (p.L !== undefined) bits.push(`${fmt(p.L)} mH${p.rL ? ` (${fmt(p.rL)} Ω DCR)` : ""}`);
  // A baffle step's notch has no capacitor (C 0): not a part to list.
  if (p.C !== undefined && (p.kind === "C" || p.C > 0)) bits.push(`${fmt(p.C)} µF`);
  return bits.join(" · ") || "—";
}

/** A part's value for `speakers` speakers (#1127): "2 × 17.4 µF" for a pair; as it is for one. */
export function valueFor(value: string, speakers: number): string {
  return speakers > 1 && value !== "—" ? `${speakers} × ${value}` : value;
}

/** A part on the series' values, a coil on the sizes coils come in (its DCR follows: snapPart). A locked part keeps its own: it is bought already. */
export function roundPart(p: Part, r: Rounding): Part {
  return r === "exact" || p.lock ? p : snapPart(p, r);
}

/** What a part's rating is in. */
export function ratingUnit(p: Part): RatingUnit {
  if (p.kind === "C") return "V";
  if (p.kind === "L") return "A";
  return "W";
}

const upTo = (list: number[], v: number) => list.find((x) => x >= v * (1 - 1e-9)) ?? Math.ceil(v / 50) * 50;

/** The amplifier's RMS volts for its rated power into AMP_LOAD_OHM. */
export const ampVolts = (w: number) => Math.sqrt(w * AMP_LOAD_OHM);

/**
 * Every way's parts with their stresses at `ampW`. Uses the way's driver load as simulated (or
 * its ZMA); a way without a load or a network lists its parts with no stresses.
 */
export function partsList(result: SpeakerResult, networks: readonly (readonly Part[])[], ampW: number, rounding: Rounding): ListedPart[] {
  const out: ListedPart[] = [];
  // Every 4th grid point (about 1/24 octave) is plenty for peaks and music power.
  const ks = result.f.map((_, k) => k).filter((k) => k % 4 === 0);
  const freqs = ks.map((k) => result.f[k]!);
  const volts = ampVolts(ampW);
  networks.forEach((parts, w) => {
    const refs = partRefs(parts);
    const zb = result.ways[w]?.zBank;
    const on = parts.map((p, i) => ({ p: roundPart(p, rounding), i })).filter(({ p }) => !p.off);
    let stress = new Map<number, { powerW: number; vPeak: number; iPeak: number }>();
    if (zb && on.length) {
      try {
        const zAt = new Map(freqs.map((f, j) => [f, zb[ks[j]!]!] as [number, Complex]));
        const st = partStresses(ladderNetlist(on.map((x) => x.p)), on.map((x) => x.p), freqs, (f) => zAt.get(f)!, 0, volts);
        stress = new Map(st.map((s) => [on[s.part]!.i, s]));
      } catch {
        // An unsolvable network: the way's card says why; the list shows no stresses.
      }
    }
    parts.forEach((p0, i) => {
      const p = roundPart(p0, rounding);
      const s = stress.get(i) ?? { powerW: 0, vPeak: 0, iPeak: 0 };
      const unit = ratingUnit(p);
      const need = unit === "W" ? 2 * s.powerW : unit === "V" ? 1.5 * s.vPeak : s.iPeak;
      const suggested = unit === "W" ? upTo(WATTS, need) : unit === "V" ? upTo(VOLTS, need) : Math.max(0.5, Math.ceil(need * 2) / 2);
      const typed = p0.rating;
      out.push({
        way: w,
        index: i,
        ref: refs[i]!,
        part: p,
        value: partValue(p),
        rounded: partValue(p) !== partValue(p0),
        powerW: s.powerW,
        vPeak: s.vPeak,
        iPeak: s.iPeak,
        unit,
        suggested,
        under: typed !== undefined && typed > 0 && !p.off && typed < need,
      });
    });
  });
  return out;
}

/**
 * Music power reaching each way's driver(s) per watt of amplifier (pink noise, as the parts'
 * ratings): the amp's volts through the way's network into the driver bank's impedance.
 * One amplifier drives every way, so the speaker's limit is the lowest amp power at which some
 * way's drivers reach their rated power.
 */
export function driverShares(result: SpeakerResult, networks: readonly (readonly Part[])[]): (number | null)[] {
  const ks = result.f.map((_, k) => k).filter((k) => k % 4 === 0);
  const freqs = ks.map((k) => result.f[k]!);
  const weights = spectrumWeights(freqs);
  const volts2 = ampVolts(1) ** 2;
  return networks.map((parts, w) => {
    const zb = result.ways[w]?.zBank;
    if (!zb) return null;
    const on = parts.filter((p) => !p.off);
    let p = 0;
    ks.forEach((k, j) => {
      const z = zb[k]!;
      const t = on.length ? ladder(on, z, 2 * Math.PI * result.f[k]!).t : { re: 1, im: 0 };
      const g = z.re / (z.re * z.re + z.im * z.im); // Re(1/Z)
      p += weights[j]! * volts2 * (t.re * t.re + t.im * t.im) * g;
    });
    return p > 0 && Number.isFinite(p) ? p : null;
  });
}

/** The speaker's rated amplifier power: the lowest at which a way's drivers reach their rated power (W), and which way. */
export function speakerLimit(shares: readonly (number | null)[], rated: readonly number[]): { watts: number; way: number } | null {
  let best: { watts: number; way: number } | null = null;
  shares.forEach((k, i) => {
    const pe = rated[i] ?? 0;
    if (!k || !(pe > 0)) return;
    const w = pe / k;
    if (!best || w < best.watts) best = { watts: w, way: i };
  });
  return best;
}

/** Below this (mH) a coil is air-cored whatever the way: small iron cores saturate easily and gain little. */
export const IRON_FROM_MH = 1.5;

/**
 * Which coil to buy: air core for tweeter and mid networks and small coils (no saturation,
 * DCR heat only); iron core only for big woofer coils, where air-core DCR costs too much.
 */
export function coilCore(p: Part, role: string): "air" | "iron" {
  return (role === "subwoofer" || role === "woofer" || role === "driver" || role === "midbass") && (p.L ?? 0) >= IRON_FROM_MH ? "iron" : "air";
}

/** A line of the parts list with each number kept beside its unit when the line wraps ("buy 100 V", #1725 item 27). */
export const keepUnits = (text: string): string => text.replace(/(\d) (?=[kmµn]?[FHΩWVA](?![a-z]))/g, "$1\u00a0");

/** What a part goes through, in a few words ("3.1 W music", "41 V peak", "2.4 A peak"). */
export function stressText(x: ListedPart): string {
  if (x.part.off) return "Switched off";
  if (x.unit === "V") return `${fmt(x.vPeak)} V peak`;
  if (x.unit === "A") return `${fmt(x.iPeak)} A peak · ${fmt(x.powerW)} W`;
  return `${fmt(x.powerW)} W music`;
}

const POS = { series: "In line", shunt: "Across" } as const;

/** The list as CSV (one row per part), for a shop basket or a spreadsheet. */
export function partsCsv(list: readonly ListedPart[], wayNames: readonly string[], ampW: number, rounding: Rounding, speakers = 1): string {
  const q = (s: string) => csvCell(s);
  // Qty (#1151): how many of the part to buy, one per speaker built; the value as one part's.
  const rows = [["Way", "Part", "Kind", "Position", "Qty", "Value", "Music power (W)", "Peak voltage (V)", "Peak current (A)", "Suggested rating", "Your rating", "Switched off"]];
  for (const x of list) {
    rows.push([wayNames[x.way] ?? `Way ${x.way + 1}`, x.ref, x.part.kind, POS[x.part.pos], String(speakers), x.value, x.powerW.toFixed(2), x.vPeak.toFixed(1), x.iPeak.toFixed(2), `${x.suggested} ${x.unit}`, x.part.rating ? `${x.part.rating} ${x.unit}` : "", x.part.off ? "yes" : ""]);
  }
  const head = `# Speaker Box Genius parts list · ${rounding === "exact" ? "values as typed" : `${rounding} values`} · ${ampW} W amplifier (into ${AMP_LOAD_OHM} Ω) playing music (pink, IEC 60268-1)`;
  return [csvCell(head, true), ...rows.map((r) => r.map(q).join(","))].join("\n") + "\n";
}

/** Warnings about a way's network that a parts list should carry. */
export function networkWarnings(role: string, parts: readonly Part[]): string[] {
  const on = parts.filter((p) => !p.off);
  const w: string[] = [];
  if ((role === "tweeter" || role === "supertweeter") && !on.some((p) => p.pos === "series" && (p.kind === "C" || p.kind === "RCp"))) {
    w.push("This tweeter has no capacitor in line: nothing keeps the bass out of it. Add a high-pass before playing it loud.");
  }
  // Values no passive crossover part has: most likely a typo (mH for µH, an extra zero).
  const refs = partRefs(parts);
  parts.forEach((p, k) => {
    if (p.off) return;
    const odd = [p.L !== undefined && p.L > PART_LIMITS.L ? `${fmt(p.L)} mH` : "", p.C !== undefined && p.C > PART_LIMITS.C ? `${fmt(p.C)} µF` : "", p.R !== undefined && p.R > PART_LIMITS.R ? `${fmt(p.R)} Ω` : ""].filter(Boolean);
    if (odd.length) w.push(`${refs[k]} at ${odd.join(" and ")}: far outside a crossover part's range (coils up to ${PART_LIMITS.L} mH, capacitors ${PART_LIMITS.C} µF, resistors ${PART_LIMITS.R} Ω). Check the value.`);
  });
  return w;
}

/** The largest values a passive crossover part plausibly has. */
export const PART_LIMITS = { L: 100, C: 2000, R: 1000 };
