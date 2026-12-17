/**
 * Box response for crossover tools: a design's simulated response (.frd) and impedance (.zma),
 * for VituixCAD, XSim or another crossover tool. The driver in its box alone (no filters, EQ,
 * passive parts or source resistance), at 2.83 V and 1 m, the bank as wired, over 5 Hz–40 kHz.
 * Phase is the model's own (no time of flight), so the files need no minimum-phase step.
 */
import { baffleTransfer, baffleTrustedTo, type Baffle } from "./baffle.ts";
import { STANDARD_AIR } from "./constants.ts";
import { wrapDeg } from "./frd.ts";
import type { DriverInput, EnclosureInput } from "./model.ts";
import { simulate, type SimulationOptions } from "./simulate.ts";

export const SIM_FRD_FMIN = 5;
export const SIM_FRD_FMAX = 40000;
/** The drive the files are made at: 2.83 V, 1 m. */
export const SIM_FRD_VOLTS = 2.83;

/** Frequencies 1/48 octave apart from 5 Hz, ending on 40 kHz exactly. */
export function simFrdGrid(): number[] {
  const n = Math.floor(48 * Math.log2(SIM_FRD_FMAX / SIM_FRD_FMIN));
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push(SIM_FRD_FMIN * 2 ** (i / 48));
  if (out.at(-1)! < SIM_FRD_FMAX * (1 - 1e-9)) out.push(SIM_FRD_FMAX);
  return out;
}

/** A curve with phase: frequency (Hz), value (dB SPL or Ω) and phase (degrees, wrapped). */
export interface PhasedCurve {
  f: number[];
  v: number[];
  phase: number[];
}

export interface SimFrdResult {
  /** SPL at 2.83 V, 1 m: half space, or on the baffle when one is given. */
  response: PhasedCurve;
  /** What the amplifier sees (the bank as wired). */
  impedance: PhasedCurve;
  /** Above this the curve is approximate: the lower of ka ≈ 1 (no breakup or beaming in the model) and the baffle's trusted limit. */
  approxAboveHz: number;
}

/**
 * The options a crossover-tool export runs with: the box's own physics from `opts` (drivers and
 * wiring, air, losses, port and cone models), with the drive, distance, space and grid fixed and
 * everything ahead of the bank (filters, EQ, passive parts, Rg) and every limit left out.
 */
export function simFrdOptions(opts: SimulationOptions, cone: "piston" | "asSet" = "piston"): SimulationOptions {
  return {
    drivers: opts.drivers,
    wiring: opts.wiring,
    isobaric: opts.isobaric,
    air: opts.air,
    endCorrection: opts.endCorrection,
    splFrom: opts.splFrom,
    pathMode: opts.pathMode,
    portModel: opts.portModel,
    leakage: opts.leakage,
    // The exported files always use the piston load. A speaker's own sum (System) takes the
    // Settings choice, as each way's tab does, so the two draw the same way alike (#1340).
    coneLoad: cone === "asSet" ? opts.coneLoad : "piston",
    // A coil set hot (Settings › Coil) raises Re in the way's tab: System hears the same coil (#1299). The files stay cold.
    ...(cone === "asSet" && opts.coilTemp_C !== undefined ? { coilTemp_C: opts.coilTemp_C } : {}),
    power: SIM_FRD_VOLTS,
    convention: "volts",
    driveModel: "circuit",
    distance_m: 1,
    space: "half",
    frequencies: simFrdGrid(),
  };
}

/** The frequency where one cone's ka = 1. */
export function kaOneHz(sd_cm2: number, c = STANDARD_AIR.c): number {
  const a = Math.sqrt(sd_cm2 / 1e4 / Math.PI);
  return c / (2 * Math.PI * a);
}


/**
 * Simulate the design for a crossover tool. `baffle`: put the half-space response on this baffle
 * (complex diffraction, so phase follows), or null for half space (for VituixCAD's Diffraction tool).
 * Open baffles carry their own dipole model: pass null.
 */
export function simulatedFrd(driver: DriverInput, box: EnclosureInput, opts: SimulationOptions, baffle: Baffle | null, cone: "piston" | "asSet" = "piston"): SimFrdResult {
  const o = simFrdOptions(opts, cone);
  const r = simulate(driver, box, o);
  const f = Array.from(r.freq);
  let v = Array.from(r.spl);
  let phase = Array.from(r.phaseDeg);
  if (baffle) {
    const h = baffleTransfer(f, baffle);
    v = v.map((x, i) => x + 10 * Math.log10(h.re[i]! ** 2 + h.im[i]! ** 2));
    phase = phase.map((p, i) => wrapDeg(p + (Math.atan2(h.im[i]!, h.re[i]!) * 180) / Math.PI));
  }
  let approx = kaOneHz(driver.sd_cm2, (o.air ?? STANDARD_AIR).c);
  if (baffle) approx = Math.min(approx, baffleTrustedTo(baffle));
  return {
    response: { f, v, phase },
    impedance: { f, v: Array.from(r.impedanceOhm), phase: Array.from(r.impedancePhaseDeg) },
    approxAboveHz: approx,
  };
}

/** What the files describe, for their header lines. */
export interface SimFrdInfo {
  program: string;
  driver: string;
  design: string;
  drivers: number;
  wiring: "parallel" | "series";
  baffle: Baffle | null;
  approxAboveHz: number;
  link?: string;
}

const sig = (x: number) => Number(x.toPrecision(4)).toString();

/** Header lines shared by the .frd and the .zma. */
export function simFrdHeader(i: SimFrdInfo): string[] {
  const cm = (m: number) => sig(m * 100);
  const lines = [
    `${i.program}: simulated ${i.driver}, ${i.design}`,
    `Driver alone in its box: no filters, EQ or passive parts; ${SIM_FRD_VOLTS} V at 1 m`,
    i.drivers > 1 ? `${i.drivers} drivers, ${i.wiring} (the bank as wired)` : "1 driver",
    i.baffle
      ? `On a baffle ${cm(i.baffle.width)} x ${cm(i.baffle.height)} cm, driver ${cm(i.baffle.x)} cm from left, ${cm(i.baffle.y)} cm from top`
      : "Half space (2 pi), no baffle",
    "Phase: the model's own, no time of flight",
    `Approximate above ${Math.round(i.approxAboveHz)} Hz (cone breakup and beaming not modelled)`,
  ];
  if (i.link) lines.push(`Link: ${i.link}`);
  return lines;
}
