/**
 * Warnings for a response or impedance file loaded as a way's data: the mistakes that make a
 * crossover come out wrong without any error (an uncalibrated level, a kept time of flight, an
 * impedance file that isn't one, a curve that doesn't reach where it's needed).
 */
import type { Curve } from "./measured.ts";
import { excessDelayMs } from "./minphase.ts";

export type ImportWarning =
  | { kind: "level"; db: number }
  | { kind: "delay"; ms: number }
  | { kind: "no-phase" }
  | { kind: "impedance-floor"; ohm: number }
  | { kind: "bandwidth"; from: number; to: number };

/** Passband level: the median of the loudest 2 octaves' worth of points. */
function passbandDb(c: Curve): number {
  const v = [...c.v].sort((a, b) => b - a);
  const n = Math.max(1, Math.round(v.length / 6));
  return v[Math.floor(n / 2)]!;
}

/**
 * A response file's warnings. `need`: the band this way must cover (its crossover region),
 * checked against the file's range.
 */
export function responseWarnings(c: Curve, need?: [number, number]): ImportWarning[] {
  const out: ImportWarning[] = [];
  const level = passbandDb(c);
  if (level < 65 || level > 115) out.push({ kind: "level", db: level });
  if (!c.phase) out.push({ kind: "no-phase" });
  else {
    // A delay over ~25 ms isn't a driver's offset: the file has its time of flight or a wrong time
    // reference. Its phase turns 360° every 40 Hz, so only where the points are under ~15 Hz apart
    // can it be read without the steps wrapping round (REW's own exports are that dense).
    let safeTop = 0;
    for (let i = 1; i < c.f.length; i++) if (c.f[i]! - c.f[i - 1]! < 15) safeTop = c.f[i]!;
    const top = Math.min(10000, safeTop, c.f[c.f.length - 1]! / 1.5);
    const lo = Math.max(c.f[0]! * 2, top / 10);
    const ms = top > lo * 2 ? excessDelayMs(c.f, c.v, c.phase, [lo, top]) : null;
    if (ms !== null && Math.abs(ms) > 25) out.push({ kind: "delay", ms });
  }
  if (need && (c.f[0]! > need[0] || c.f[c.f.length - 1]! < need[1])) out.push({ kind: "bandwidth", from: c.f[0]!, to: c.f[c.f.length - 1]! });
  return out;
}

/** An impedance file's warnings. */
export function impedanceWarnings(c: Curve, need?: [number, number]): ImportWarning[] {
  const out: ImportWarning[] = [];
  const floor = Math.min(...c.v);
  if (floor < 1) out.push({ kind: "impedance-floor", ohm: floor });
  if (!c.phase) out.push({ kind: "no-phase" });
  if (need && (c.f[0]! > need[0] || c.f[c.f.length - 1]! < need[1])) out.push({ kind: "bandwidth", from: c.f[0]!, to: c.f[c.f.length - 1]! });
  return out;
}

/** One line per warning, for the source sheet. */
export function warningText(w: ImportWarning, file: "response" | "impedance"): string {
  switch (w.kind) {
    case "level":
      return `The level reads ${Math.round(w.db)} dB: is it calibrated? Measurements at 2.83 V, 1 m are usually 80–95 dB.`;
    case "delay":
      return `The phase lags by ${w.ms.toFixed(1)} ms: the file kept its time of flight or a wrong time reference. Choose Phase → “Timed on the listening axis” only if the mic stayed put for every driver, or remove the delay.`;
    case "no-phase":
      return file === "response" ? "No phase in the file: minimum phase is used (estimated)." : "No phase in the file: the impedance's phase is estimated.";
    case "impedance-floor":
      return `The impedance falls to ${w.ohm.toFixed(2)} Ω: is this an impedance file, in ohms?`;
    case "bandwidth":
      return `The file covers ${Math.round(w.from)} Hz–${Math.round(w.to / 100) / 10} kHz, less than this way needs.`;
  }
}
