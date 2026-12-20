import { abs, add, arg, cx, div, inv, mul, parallel, scale, sub, type Complex } from "./complex.ts";
import { passiveActive, type PassiveNetwork } from "./passive.ts";
import { passiveTwoPort, type TwoPort } from "./circuit/twoport.ts";
import { AIR_GAMMA, STANDARD_AIR, type Air } from "./constants.ts";
import { combineAtDistance, combineParts, type PathMode } from "./combine.ts";
import { baffledPistonImpedance, lineNetwork, pathHd2, pistonPowerFactor, type LineInput } from "./line.ts";
import { coilTempForCurrent, reAt, rthOf, DEFAULT_TMAX_C, type CoilParts } from "./thermal.ts";
import { SINE_CREST_DB } from "./program.ts";
import { eqResponse, highPassResponse, lowPassResponse, type EqStage, type HighPass } from "./filters.ts";
import { flatModel, frameModel, openBaffleFrequencies, openBaffleGeometry } from "./openBaffle.ts";
import {
  boxCompliance,
  DEFAULT_END_CORRECTION,
  DEFAULT_LOSSES,
  driverModel,
  passiveRadiatorModel,
  portAcousticMass,
  portArea,
  portEffectiveLength,
  portFlare,
  portLossCoefficient,
  portPipe,
  coilHeatFactor,
  suspensionImpedance,
  portMouthArea,
  prFb,
  prGroupsFb,
  ventedFb,
  voiceCoilImpedance,
  type BandpassChamber,
  type PassiveRadiatorModel,
  type PrGroup,
  type BandpassInput,
  type DriverInput,
  type EnclosureInput,
  type PortInput,
} from "./model.ts";

/**
 * Lumped-element simulation of a driver (or N identical drivers) in a box.
 *
 * Everything is referred to the acoustic side (impedance analogy):
 *
 *   Pg ──[ Z_AE + Z_AS ]──┬─────────────┬──────────────┬───────────────┐
 *                         │             │              │               │
 *                     R_AB + C_AB      R_AL     ports or PRs      (other drivers)
 *                     (box air)      (leakage)   (parallel)
 *
 *   Pg   = V·Bl / (Ze·Sd)            source pressure
 *   Z_AE = Bl² / (Sd²·Ze)            electrical damping
 *   Z_AS = (Rms + jωMms + 1/jωCms)/Sd²
 *
 * Radiated volume velocity is the air that leaves the box system, which equals
 * minus the flow into the box air spring: U0 = −P_box / Z_box-air.
 */

/**
 * Tuning of a line from its impedance: the minimum between the first two peaks (like a
 * vented box's Fb), or the shoulder below the first peak when stuffing has damped the
 * lower peak away. Null if the curve shows neither in range.
 */
function lineTuning(freq: Float64Array, z: Float64Array): number | null {
  let i = 1;
  while (i < z.length - 1 && !(z[i]! >= z[i - 1]! && z[i]! > z[i + 1]!)) i++;
  if (i >= z.length - 1) return null;
  // Stuffing can damp the lower peak into a shoulder on the rising flank of the upper one:
  // then the tuning is the shoulder, where the impedance rises least steeply (log–log).
  const slope = (k: number) => Math.log(z[k + 1]! / z[k - 1]!) / Math.log(freq[k + 1]! / freq[k - 1]!);
  let before = -Infinity;
  for (let k = 1; k < i - 1; k++) {
    const sk = slope(k);
    if (k > 1 && before > 0.3 && sk < slope(k - 1) && sk <= slope(k + 1) && sk < 0.75 * before) {
      let after = -Infinity;
      for (let m = k + 1; m < i; m++) after = Math.max(after, slope(m));
      if (sk < 0.75 * after) return freq[k]!;
    }
    before = Math.max(before, sk);
  }
  let j = i + 1;
  while (j < z.length - 1 && !(z[j]! <= z[j - 1]! && z[j]! < z[j + 1]!)) j++;
  if (j >= z.length - 1) return null;
  // A tuning is a minimum between two peaks. Heavy stuffing can leave one peak only: the next
  // minimum is then just where the coil's inductance takes over (hundreds of Hz), not a tuning.
  let k = j + 1;
  while (k < z.length - 1 && !(z[k]! >= z[k - 1]! && z[k]! > z[k + 1]!)) k++;
  return k < z.length - 1 ? freq[j]! : null;
}

/** Dynamic viscosity of air at about 20 °C (Pa·s). */
const AIR_VISCOSITY = 1.81e-5;

export type PowerConvention = "re" | "nominal" | "volts";

type AmpLimit = "volts" | "amps" | "watts";

/** How much faster than the chuffing line a flared port's throat may run (its mouths set the noise; #1110). */
export const FLARED_THROAT = 2;

/** What sets the maximum SPL at a frequency (see SimulationResult.limitedBy). */
export type LimitKind = "thermal" | "xmax" | "pr-xmax" | "port" | "amp" | "air" | "none";

/**
 * Whether a limit holds the signal's peaks or its average (RMS) power. Excursion, port speed,
 * air distortion and the amplifier's volts and current follow the waveform, so a signal with a
 * higher crest factor meets them sooner; the driver's power rating and the amplifier's power
 * rating hold its average.
 */
export function limitSide(kind: LimitKind, amp: AmpLimit | null = null): "peak" | "avg" {
  return kind === "thermal" || (kind === "amp" && amp === "watts") ? "avg" : "peak";
}

export interface SimulationOptions {
  /** Input power in watts (or volts if convention is "volts"). Default 1. */
  power?: number;
  /** How power is turned into voltage. "re": V = √(P·Re) like WinISD (default). */
  convention?: PowerConvention;
  /** Nominal impedance used by the "nominal" convention (Ω). */
  nominalOhms?: number;
  /** Number of identical drivers sharing the box. Default 1. */
  drivers?: number;
  wiring?: "parallel" | "series";
  fMin?: number;
  fMax?: number;
  points?: number;
  /** Exact frequencies (Hz, ascending, above 0) in place of the log sweep (fMin, fMax, points). */
  frequencies?: ArrayLike<number>;
  distance_m?: number;
  /** "half" = 2π (infinite baffle / on the floor), "full" = 4π. Default half, like WinISD. */
  space?: "half" | "full";
  /**
   * What the driver's power rating (Pe) is held against for the max-SPL curve: "nominal"
   * (default, like WinISD) V²/Re; "real" the real power the driver takes, V·I·cos φ (like
   * Hornresp), which is less than V²/Re wherever the impedance rises above Re. "coil": the voice
   * coil's temperature instead (opt-in): the coil heats with the current a steady sine at each
   * frequency drives through it (thermal.ts), Re rises and output falls, and the limit is the
   * current that holds it at `thermal.tmax_C`; the amplifier's limits are checked with the coil at
   * that temperature. Needs Pe or `thermal.rth`; without either there is no thermal limit.
   */
  thermalLimit?: "nominal" | "real" | "coil";
  /**
   * Coil mode only: the program signal's crest factor (peak ÷ RMS, dB) for `programSpl`. Default
   * 3.01 (a sine: programSpl = maxSpl). Elsewhere the program envelope comes from `ceilings`.
   */
  crest_dB?: number;
  /** The coil's thermal model: R_th (K/W; default (T_max − 20)/Pe), T_max (°C, default 200), the air around it (°C, default 20). */
  thermal?: { rth?: number; tmax_C?: number; ambient_C?: number } | null;
  /** Fill `power`: where the amplifier's power goes at each frequency (costs a little; off for searches). */
  powerBreakdown?: boolean;
  /** Fill `coilParts`, to solve the coil's temperature at any drive without simulating again (thermal.ts). */
  coilParts?: boolean;
  /**
   * Port end correction (× the port's equivalent diameter) for boxes that don't set their own:
   * default 0.732, one end flanged and one free, like WinISD.
   */
  endCorrection?: number;
  /**
   * Amplifier limits for the max-SPL curve, at its output: RMS volts, RMS amps and its maximum
   * output power (W, RMS) into whatever the speaker's impedance is at each frequency. Each is a
   * separate ceiling (rail, output stage, supply); the lowest applies.
   */
  amp?: { volts?: number; amps?: number; watts?: number } | null;
  /**
   * Port air velocity limit (m/s, peak) used for the max-SPL curve. Default 17. A port flared at
   * both ends is judged at its mouths, and its throat may not pass FLARED_THROAT × this (#1110, #1227).
   */
  portVelocityLimit?: number;
  /** Electrical high-pass filter ahead of the amplifier (e.g. a subsonic filter). */
  highPass?: HighPass | null;
  /** Electrical low-pass ahead of the amplifier: a subwoofer's crossover (#1111). */
  lowPass?: HighPass | null;
  /** EQ stages (Linkwitz Transform, peaking, shelving) ahead of the amplifier. */
  eq?: EqStage[];
  /**
   * "on-axis" (default, like WinISD) treats the cone, ports and mouths as point sources;
   * "power" scales each by the share of power a baffled piston of its size really radiates,
   * as Hornresp does. They agree in the bass and part once a source is large next to the
   * wavelength: a horn's mouth, a big cone, or two side by side (a 10″ cone: about 0.2 dB at 300 Hz).
   */
  splFrom?: "on-axis" | "power";
  /**
   * How a port, PR group or line mouth some distance from the cone (ventDistance_cm, mouthDistance_cm)
   * adds to it: "on-axis" delays it by the extra distance; "power" sums the two sources' power, as
   * Hornresp's Acoustic Path Length. Default: as splFrom.
   */
  pathMode?: PathMode;
  /**
   * Vented and bandpass boxes: "lumped" (default, like WinISD) treats each port as a mass of air; "pipe"
   * treats it as a short pipe with its own resonances (the first near c / 2L), which show as
   * peaks in the response higher up.
   */
  portModel?: "lumped" | "pipe";
  /**
   * Box leakage (Ql): the air that leaks out "radiates" as sound (default: a real gap does, and
   * WinISD counts it), or is "absorbed", a pure loss, as Hornresp has it. Changes the output
   * only, mostly where the box's own output is low (a bandpass box away from its passband).
   */
  leakage?: "radiates" | "absorbed";
  /**
   * Where box F3/F6/F10 are measured from. "passband" (default, like WinISD): the plain cone's mass-controlled level (referenceSpl). "peak" (like VituixCAD): the response's highest point in the bass (below 5 × fc/fb); falls back to the passband if the response is still rising there. Lines and bandpass boxes keep their own rules.
   */
  f3From?: "passband" | "peak";
  /**
   * Sealed, ported and PR boxes: the air the cone's front moves. "mass" (default, like WinISD)
   * keeps it in Mms, a fixed mass. "piston" (like Hornresp) takes the front's share out of Mms
   * and loads the cone with a baffled piston's full radiation impedance instead: the same at low
   * frequencies, less mass and more resistance higher up. Several drivers then push one piston of
   * n·Sd together (side by side), so each sees n × its impedance, as do identical boxes side by side.
   */
  coneLoad?: "mass" | "piston";
  /**
   * Voice-coil temperature (°C). Above 20 °C the coil's resistance rises (copper, about
   * 0.39 %/°C) while Bl stays: less output for the same voltage and a higher Qes, i.e. the
   * driver's power compression. Default 20 (the datasheet's cold values, like WinISD).
   */
  coilTemp_C?: number;
  /**
   * Watts stand for the amplifier voltage they give a cold coil, whatever coilTemp_C is: a coil the
   * drive itself has heated plays at the volts set before it warmed up (#1694). Only the WinISD
   * drive model differs: "circuit" always does this.
   */
  coldWatts?: boolean;
  /** Air properties. Default: 20 °C. Use WINISD_AIR to match WinISD exactly. */
  air?: Air;
  /** Amplifier output + cable resistance (Ω), shared by the whole driver bank. Default 0. */
  rg?: number;
  /**
   * Passive parts between the amplifier (after rg) and the driver bank: up to four branches,
   * in line and across, as in Hornresp's passive Filter Wizard. The impedance chart then shows
   * what the amplifier sees.
   */
  passive?: PassiveNetwork | null;
  /**
   * A crossover network between the amplifier (after rg) and the driver bank, any topology
   * (circuit/twoport.ts). Used when there are no 1-way passive parts; the bank is driven through it.
   */
  network?: TwoPort | null;
  /**
   * Isobaric (compound) loading: each "driver" is a pair of identical drivers
   * working as one (twice the moving mass, half the compliance, same Sd), with the
   * two voice coils in series or in parallel. `drivers` then counts pairs.
   */
  isobaric?: { coils: "series" | "parallel" } | null;
  /**
   * Port compression (vented boxes): the port's turbulent loss grows with air speed
   * (ΔP = ½ρK·v², as an equivalent resistance for a sine), solved at this drive level.
   * Approximate; off by default so results stay comparable with WinISD.
   */
  portCompression?: boolean;
  /**
   * How the amplifier drives the coil. "winisd" does what WinISD 0.7 does (measured
   * 9 Nov 2026 against about 1,300 of its readouts):
   * - the source resistance Rg is folded into the driver (Qes·(Re+Rg)/Re, Le·Re/(Re+Rg)) rather
   *   than put in the circuit, while the impedance curve shows the real driver;
   * - watts become volts with the hot coil's Re (V = √(P·Re_hot)), and the watts are what the
   *   coil takes;
   * - an isobaric pair (series coils) is driven at √(P·Re) of one driver.
   * (WinISD plots one driver's impedance, per coil; the impedance here is always what the amplifier sees.)
   * "circuit" (default) keeps Rg as a resistor in series with the coil and turns watts into volts
   * with the cold Re, as an amplifier's rating would (Hornresp's way). A drive in volts is always
   * the amplifier's volts.
   */
  driveModel?: "winisd" | "circuit";
  /**
   * Air distortion (sealed, vented, PR and bandpass boxes): the air in the box is a spring that
   * stiffens more when squeezed than it softens when stretched, adding 2nd harmonic. Solved as a
   * 2nd-order perturbation: the box pressure at f gives a pressure source ∝ P² at 2f, which drives
   * the same circuit (amplifier silent) at 2f; HD2 is the radiated 2f over the radiated f. `n` is
   * the air's polytropic exponent for the distortion (1.4 empty box, towards 1.0 with heavy fill;
   * the linear model is unchanged). `limit` adds `threshold` (fraction, 0.1 = 10 %) to the max-SPL limits.
   */
  airDistortion?: { threshold: number; limit: boolean; n?: number } | null;
}

/** The driver with a source resistance folded in, as WinISD does: Bl²/Re → Bl²/(Re+Rg), inductances × Re/(Re+Rg). */
function foldSourceResistance(d: ReturnType<typeof driverModel>, rg: number): ReturnType<typeof driverModel> {
  if (!(rg > 0)) return d;
  const k = d.re / (d.re + rg);
  return {
    ...d,
    bl: d.bl * Math.sqrt(k),
    le: d.le * k,
    l2: d.l2 * k,
    r2: d.r2 * k,
    semi: d.semi && { leb: d.semi.leb * k, le: d.semi.le * k, ke: d.semi.ke * k, rss: d.semi.rss * k },
  };
}

/** The single equivalent driver of an isobaric pair. */
export function isobaricPair(d: ReturnType<typeof driverModel>, coils: "series" | "parallel"): ReturnType<typeof driverModel> {
  const k = coils === "series" ? 2 : 0.5;
  return {
    ...d,
    re: d.re * k,
    le: d.le * k,
    l2: d.l2 * k,
    r2: d.r2 * k,
    semi: d.semi && { leb: d.semi.leb * k, le: d.semi.le * k, ke: d.semi.ke * k, rss: d.semi.rss * k },
    bl: coils === "series" ? d.bl * 2 : d.bl,
    mms: d.mms * 2,
    cms: d.cms / 2,
    rms: d.rms * 2,
    fdd: d.fdd && { rms: d.fdd.rms * 2, ams: d.fdd.ams / 2 },
    pe: d.pe === null ? null : d.pe * 2,
  };
}

/** How a cone or passive radiator moves (peak values, per radiator), from its peak excursion. */
export interface Motion {
  /** Peak velocity (m/s): ω·x. */
  velocity_ms: Float64Array;
  /** Peak acceleration (m/s²): ω²·x. */
  accel_ms2: Float64Array;
  /**
   * Peak force (N) of the moving mass: M·a, with M = Mms (air load included) for a cone or
   * Mmp (added mass included) for a passive radiator, as VituixCAD's peak force. It is the force
   * each radiator pushes into the box; how several of them add up on the cabinet isn't modelled here.
   */
  forceN: Float64Array;
  /** The moving mass the force is taken with (kg). */
  mass_kg: number;
}

/** Velocity, acceleration and force (M·a) from a peak excursion curve (mm) and the moving mass (kg). */
export function motionOf(freq: ArrayLike<number>, xMm: ArrayLike<number>, massKg: number): Motion {
  const n = freq.length;
  const v = new Float64Array(n);
  const a = new Float64Array(n);
  const f = new Float64Array(n);
  for (let i = 0; i < freq.length; i++) {
    const w = 2 * Math.PI * freq[i]!;
    const x = xMm[i]! / 1000;
    v[i] = w * x;
    a[i] = w * w * x;
    f[i] = massKg * a[i]!;
  }
  return { velocity_ms: v, accel_ms2: a, forceN: f, mass_kg: massKg };
}

export interface SimulationResult {
  freq: Float64Array;
  /** Sound pressure level (dB SPL) at the given input power and distance. */
  spl: Float64Array;
  phaseDeg: Float64Array;
  groupDelayMs: Float64Array;
  /**
   * Lines and horns: the line's acoustic impedance (Hornresp's Za), resistance and reactance
   * divided by ρc/S at the driver (or the horn's throat). Null for boxes.
   */
  acousticImpedance: { resistance: Float64Array; reactance: Float64Array; area_cm2: number } | null;
  /** Peak one-way cone excursion per driver (mm). */
  excursionMm: Float64Array;
  /** Peak cone velocity, acceleration and force (Mms·a) per driver, from excursionMm. Isobaric: the pair. */
  coneMotion: Motion;
  /** Peak one-way excursion per passive radiator (mm), PR designs only. With mixed PRs: the first group. */
  prExcursionMm: Float64Array | null;
  /** PR designs: excursion of each group of identical PRs, with its Xmax (mm) and its motion (per PR). Group 0 = prExcursionMm. */
  prGroups: { excursionMm: Float64Array; xmax_mm: number | null; chamber?: "front" | "rear"; motion: Motion }[] | null;
  /** Peak air velocity per port (m/s), vented designs only. For bandpass: the front chamber's port (null if it has PRs). */
  portVelocity: Float64Array | null;
  /** Bandpass only: peak air velocity in the rear chamber's port (to the outside, or into the front chamber). */
  rearPortVelocity: Float64Array | null;
  /**
   * Peak sound pressure inside the box (Pa): what pushes on the cone's back and the walls
   * (Hornresp's "Rear Chamber Diaphragm Peak Pressure"). Bandpass: the rear chamber. Null for lines.
   */
  boxPressurePa: Float64Array | null;
  /** Bandpass only: peak sound pressure in the front chamber (Pa), on the cone's front. */
  frontChamberPressurePa: Float64Array | null;
  impedanceOhm: Float64Array;
  impedancePhaseDeg: Float64Array;
  /**
   * Open transmission lines: the cone's front and the mouth (or port) on their own (dB SPL);
   * spl is their sum, with the phase between them. Null for other designs and horns (only their mouth radiates).
   */
  parts: { cone: Float64Array; mouth: Float64Array } | null;
  /** With a port, PRs or 6th-order rear opening some way off (ventDistance_cm > 0): the SPL with it side by side, to compare. */
  splSideBySide: Float64Array | null;
  /** Highest input power (W) before any limit is reached, per frequency. */
  maxPowerW: Float64Array;
  /** SPL at maxPowerW. */
  maxSpl: Float64Array;
  /**
   * What the amplifier must deliver at each frequency to reach maxSpl: RMS volts and amps at
   * its output terminals, and the real power it sends into the speaker. Unlike maxPowerW (the
   * drive setting, before filters and EQ), these include the high-pass filter, any EQ boost
   * and the speaker's impedance at that frequency. NaN where no limit applies.
   */
  ampAtMax: { volts: Float64Array; amps: Float64Array; watts: Float64Array };
  /** Which limit sets maxPower at each frequency. */
  limitedBy: LimitKind[];
  /** Where limitedBy is "amp": which of the amplifier's limits it is (ties go volts, then amps, then watts); else null. */
  ampLimitBy: ("volts" | "amps" | "watts" | null)[];
  /**
   * maxSpl split into two sine-equivalent SPL ceilings (dB): the lowest of the limits that hold
   * the signal's average power (the driver's and the amplifier's power ratings) and the lowest of
   * those that hold its peaks (excursion, port speed, air distortion, amplifier volts and current).
   * maxSpl = min(avgSpl, peakSpl). +Infinity and "none" where a side has no limit. A signal with
   * crest factor C reaches min(avgSpl, peakSpl − (C − 3.01)) on average (programEnvelope).
   */
  ceilings: { avgSpl: Float64Array; avgKind: LimitKind[]; peakSpl: Float64Array; peakKind: LimitKind[] };
  /**
   * Coil mode only (thermalLimit "coil"): the average SPL a signal with crest factor `crest_dB`
   * reaches, with the coil heated by that average and the peak limits met C − 3.01 dB sooner. The
   * coil's temperature depends on the signal, so this one needs the engine (not programEnvelope).
   */
  programSpl?: Float64Array;
  /** Coil mode only: the coil's temperature (°C) at maxSpl and the output it loses there against a cold coil (dB, ≤ 0). */
  coilAtMax?: { tempC: Float64Array; compressionDb: Float64Array };
  /**
   * With `powerBreakdown`: where the power into the driver bank goes (W, the whole bank; the source
   * resistance and passive parts left out). inW = coilW + eddyW + mechW + boxW + acousticW: the coil's
   * resistance, the rest of the coil's losses (inductance, eddy currents), the suspensions (cones and
   * PRs), the box, port and line losses (the remainder, ≥ 0), and the sound radiated (a baffled
   * piston's share, capped at inW: where the cap acts the parts add up to more than inW). efficiency = acousticW / inW (≤ 1).
   */
  power?: { inW: Float64Array; coilW: Float64Array; eddyW: Float64Array; mechW: Float64Array; boxW: Float64Array; acousticW: Float64Array; efficiency: Float64Array };
  /** With `coilParts` (or `powerBreakdown`, or coil mode): the coil's current and loop, for thermal.ts. */
  coilParts?: CoilParts;
  /**
   * With `airDistortion`: the air's own 2nd harmonic (%) against the fundamental at this
   * frequency, at the input power (airHd2) and at maxPowerW (airHd2AtMax). Boxes: the box air
   * spring, radiated. Lines and horns: the wave steepening along the path, at the exit. Null when off.
   */
  airHd2: Float64Array | null;
  airHd2AtMax: Float64Array | null;
  /** Which air distortion model filled airHd2: "spring" (boxes), "path" (lines and horns). */
  airModel: "spring" | "path" | null;
  /** With `airDistortion`: peak compression of the box air, ΔV/Vb, at the input power (fraction; bandpass: the larger chamber's). Above 0.1 the estimate loosens. NaN for lines. */
  airCompression: Float64Array | null;
  summary: {
    volts: number;
    /** Passband SPL of the mass-controlled region (ignores Le). */
    referenceSpl: number;
    f3: number | null;
    f6: number | null;
    /** −10 dB point, from f3RefSpl (same walk as f3/f6). */
    f10: number | null;
    /** The level f3, f6 and f10 are measured from (dB SPL): referenceSpl, a bandpass box's bandPeakSpl, or with f3From "peak" a box's bass peak. */
    f3RefSpl: number;
    /** Bandpass: upper −3 dB point. A bandpass box's f3, f6 and f3High are taken from its band's peak (bandPeakSpl), not referenceSpl. */
    f3High?: number | null;
    /** Bandpass: the band's peak SPL (its gain over a plain cone is bandPeakSpl − referenceSpl). */
    bandPeakSpl?: number;
    fb?: number;
    /** Vented (and a bandpass box's front port): where portVelocity is taken: the throat, or the mouths of a port flared at both ends. */
    portVelocityAt?: "throat" | "ends";
    /** A port flared at both ends: its mouth area over its throat area, so the throat runs this many times the speed at the mouths (#1110). */
    portThroatRatio?: number;
    /** Vented with portCompression: largest output loss from port compression (dB) and where (Hz). */
    portCompression?: { db: number; f: number };
    /** Bandpass: tuning of the rear chamber's port (6th order). */
    fbRear?: number;
    fc?: number;
    qtc?: number;
    /** Open baffle: the mean front-to-rear path D (m), dipole peak c/2D, first null c/D, and an H/U frame's duct resonance (Hz). */
    ob?: { d_m: number; fPeak: number; fNull: number; fQuarter: number | null };
  };
}

export function logFrequencies(fMin: number, fMax: number, points: number): Float64Array {
  const f = new Float64Array(points);
  if (points === 1) {
    f[0] = fMin;
    return f;
  }
  const r = Math.log(fMax / fMin);
  for (let i = 0; i < points; i++) f[i] = fMin * Math.exp((r * i) / (points - 1));
  return f;
}

const finiteOr = (v: number | undefined, d: number) => (v === undefined ? d : v);

/**
 * Resistance the amplifier sees across the whole driver bank (cold Re, after isobaric pairing
 * and series/parallel wiring): what simulate() turns watts into volts with, V = √(P · R).
 */
export function bankResistance(driverIn: DriverInput, opts: Pick<SimulationOptions, "isobaric" | "drivers" | "wiring"> = {}): number {
  const base = driverModel(driverIn);
  const re = (opts.isobaric ? isobaricPair(base, opts.isobaric.coils) : base).re;
  const n = opts.drivers ?? 1;
  return (opts.wiring ?? "parallel") === "parallel" ? re / n : re * n;
}

/**
 * The amplifier voltage (RMS, at its terminals, before Rg) that `power` watts stand for, per √W:
 * drive the same design with convention "volts" at √P times this and the results are the same.
 * With the WinISD drive model the watts go into the coil and Rg together (hot coil, one driver's
 * Re for an isobaric pair); with the circuit model they set the volts from the cold Re.
 */
export function voltsPerRootWatt(driverIn: DriverInput, opts: Pick<SimulationOptions, "isobaric" | "drivers" | "wiring" | "rg" | "coilTemp_C" | "coldWatts" | "driveModel" | "passive" | "network"> = {}): number {
  const base = driverModel(driverIn);
  const cold = opts.isobaric ? isobaricPair(base, opts.isobaric.coils) : base;
  const n = opts.drivers ?? 1;
  const bank = (re: number) => ((opts.wiring ?? "parallel") === "parallel" ? re / n : re * n);
  if (opts.driveModel !== "winisd") return Math.sqrt(bank(cold.re));
  const heat = opts.coldWatts ? 1 : coilHeatFactor(opts.coilTemp_C);
  const reVolts = bank((opts.isobaric?.coils === "series" ? base.re : cold.re) * heat);
  const rg = passiveActive(opts.passive) || opts.network ? 0 : (opts.rg ?? 0);
  const hotBank = bank(cold.re * heat);
  return Math.sqrt((reVolts * (hotBank + rg)) / hotBank);
}

export function simulate(driverIn: DriverInput, boxIn: EnclosureInput, opts: SimulationOptions = {}): SimulationResult {
  const air = opts.air ?? STANDARD_AIR;
  // An infinite baffle is a sealed box whose rear space isn't the room: its leak is never heard.
  // An open rear (or a sealed box of infinite volume) has no box at all: no air spring, no losses.
  // An open baffle is a driver with an open rear (a plain board) or in a frame's ducts (a line
  // with an open mouth), radiating into full space with its rear wave round the edges.
  const ob = boxIn.kind === "open-baffle" ? openBaffleGeometry(boxIn) : null;
  const encl: Exclude<EnclosureInput, { kind: "open-baffle" }> = boxIn.kind === "open-baffle" ? (ob!.rearLine ?? { kind: "infinite-baffle" }) : boxIn;
  const ib = encl.kind === "infinite-baffle";
  const asSealed = ib ? { kind: "sealed" as const, vb_l: encl.rear_l ?? Infinity, ql: encl.ql, qa: encl.qa } : encl;
  const openRear = asSealed.kind === "sealed" && !Number.isFinite(asSealed.vb_l) && asSealed.vb_l > 0;
  const box: Exclude<EnclosureInput, { kind: "infinite-baffle" | "open-baffle" }> = openRear ? { kind: "sealed", vb_l: Infinity, ql: Infinity, qa: Infinity } : asSealed;
  const leakAbsorbed = opts.leakage === "absorbed" || ib;
  const base = driverModel(driverIn, air);
  const cold = opts.isobaric ? isobaricPair(base, opts.isobaric.coils) : base;
  // A hot voice coil: Re rises, Bl doesn't, so Qes rises and the same voltage drives less current.
  const heat = coilHeatFactor(opts.coilTemp_C);
  const hot = heat === 1 ? cold : { ...cold, re: cold.re * heat };
  const n = opts.drivers ?? 1;
  const wiring = opts.wiring ?? "parallel";
  const winisd = opts.driveModel === "winisd";
  const power = opts.power ?? 1;
  const r = opts.distance_m ?? 1;
  const space = ob || opts.space === "full" ? 4 : 2;
  const vLimit = opts.portVelocityLimit ?? 17;

  // Voltage at the terminals of the whole driver bank, and per driver.
  // Watts are turned into volts with the datasheet (cold) Re, as an amplifier's rating would be.
  // WinISD instead uses the hot coil's Re, and one driver's Re for an isobaric pair with its coils in series.
  const reTotal = wiring === "parallel" ? cold.re / n : cold.re * n;
  const reVolts = winisd ? (opts.isobaric?.coils === "series" ? base.re : cold.re) * heat : cold.re;
  const reVoltsTotal = wiring === "parallel" ? reVolts / n : reVolts * n;
  const nominalTotal =
    opts.nominalOhms !== undefined ? (wiring === "parallel" ? opts.nominalOhms / n : opts.nominalOhms * n) : reTotal;
  let volts =
    opts.convention === "volts"
      ? power
      : Math.sqrt(power * (opts.convention === "nominal" ? nominalTotal : reVoltsTotal));
  // A coil the drive heated (coldWatts): the amplifier stays at the cold coil's volts. `volts` is across
  // the coil with Rg folded in (below), so it is those volts less the share the hot coil leaves to Rg.
  if (winisd && opts.coldWatts && heat !== 1 && (opts.convention ?? "re") === "re") {
    const rg = passiveActive(opts.passive) || opts.network ? 0 : (opts.rg ?? 0);
    const reHotTotal = reTotal * heat;
    volts = Math.sqrt(power) * voltsPerRootWatt(driverIn, { ...opts, coilTemp_C: undefined }) * Math.sqrt(reHotTotal / (reHotTotal + rg));
  }
  const vDriver = wiring === "parallel" ? volts : volts / n;
  // Power the limits are scaled from, in watts as the thermal limit counts them. In "volts"
  // mode the input is a voltage, so take the power it puts into the coils (V²/Re); every limit
  // below is then "how far the drive can rise", and SPL and excursion follow from that.
  // A hot coil takes less power from the same voltage (V²/Re): the thermal limit counts that.
  // WinISD counts its watts as the drive setting (V²/Re as above): the limits are then in those
  // watts, and the coil's own rating is scaled to them by the power it really takes (V²/Re_hot).
  const pCoil = (volts * volts) / (reTotal * heat);
  const wattsIn = winisd && (opts.convention ?? "re") === "re";
  const pNow = wattsIn ? power : (opts.convention === "volts" ? (volts * volts) / reTotal : power) / heat;
  const thermalScale = wattsIn ? power / pCoil : 1;
  // A source resistance shared by N parallel drivers looks like N·Rg to each one (Rg/N in series).
  const rgTotal = opts.rg ?? 0;
  const rgDriver = wiring === "parallel" ? rgTotal * n : rgTotal / n;
  const net: TwoPort | null = passiveActive(opts.passive) ? passiveTwoPort(opts.passive) : (opts.network ?? null);
  // WinISD folds Rg into the driver (see driveModel); the impedance curve keeps the real driver.
  // (Equivalent to keeping Rg in the circuit and driving it with √(P·(Re+Rg)): WinISD's watts go into coil and Rg.)
  // Only for watts: a set voltage, or passive parts in front of the coil, keep the real circuit.
  const fold = wattsIn && !net && rgDriver > 0;
  const d = fold ? foldSourceResistance(hot, rgDriver) : hot;
  const obFlat = ob?.frame === "flat" ? flatModel(boxIn as Extract<EnclosureInput, { kind: "open-baffle" }>, d.sd, air) : null;
  const obFrame = ob && ob.frame !== "flat" ? frameModel(boxIn as Extract<EnclosureInput, { kind: "open-baffle" }>, d.sd, air) : null;
  const rgCircuit = fold ? 0 : rgDriver;
  // The amplifier's real output voltage: the folded driver at `volts` is the real one with Rg at this.
  const ampVolts = fold ? volts * Math.sqrt((hot.re + rgDriver) / hot.re) : volts;
  // Per driver, a source shared by the bank: N parallel drivers each see N × its impedance.
  const perDriverZ = (z: Complex) => (wiring === "parallel" ? scale(z, n) : scale(z, 1 / n));

  // Box elements
  const summary: SimulationResult["summary"] = { volts: ampVolts, referenceSpl: 0, f3: null, f6: null, f10: null, f3RefSpl: 0 };
  const bp = box.kind === "bandpass" ? bandpassNetwork({ ...box, endCorrection: box.endCorrection ?? opts.endCorrection }, d, n, air, summary, opts.portModel === "pipe", opts.leakage === "absorbed") : null;
  const line = box.kind === "line" ? lineNetwork(box, air) : null;
  // H-frame: the duct in front of the cone.
  const obFront = ob?.frontLine ? lineNetwork(ob.frontLine, air) : null;
  // A line or horn models the air on the cone's sides explicitly, so the cone carries its bare
  // moving mass Mmd = Mms − 16ρa³/3 (both sides' free-air load, as Hornresp defines it). An open
  // line adds the front's radiation load (a piston in a baffle); the rear's is in the line's load.
  // Cone loaded by a piston's radiation impedance: Mms less one side's air (8ρa³/3), as for lines.
  const pistonLoad = opts.coneLoad === "piston" && !bp && !line;
  // An open rear (infinite baffle) radiates from the cone's back too: both sides' air comes out of
  // Mms and each face gets a baffled piston's load.
  const pistonFaces = pistonLoad && openRear ? 2 : 1;
  const boxMms = pistonLoad ? Math.max(d.mms - (pistonFaces * 8 * air.rho * Math.pow(d.sd / Math.PI, 1.5)) / 3, d.mms * 0.05) : d.mms;
  // The moving mass in the bass with a piston load: n cones side by side carry √n × one cone's front air.
  const mLow = pistonLoad ? boxMms + (pistonFaces * Math.sqrt(n) * 8 * air.rho * Math.pow(d.sd / Math.PI, 1.5)) / 3 : d.mms;
  const lineMmd = line ? Math.max(d.mms - (16 * air.rho * Math.pow(d.sd / Math.PI, 1.5)) / 3, d.mms * 0.05) : 0;
  // Port compression in a mass-loaded line's port (same model as vented boxes).
  let lineNl = 0;
  let lineReynoldsPerQ = 0;
  if (line && box.kind === "line" && box.port && opts.portCompression) {
    lineNl = ((8 / (3 * Math.PI)) * 0.5 * air.rho * portLossCoefficient(box.port)) / (line.exitThroatArea * line.exitThroatArea);
    lineReynoldsPerQ = (Math.sqrt(line.exitArea / Math.PI) * air.rho) / (AIR_VISCOSITY * line.exitArea);
  }
  const single = box.kind === "bandpass" || box.kind === "line" ? null : box;
  // The port, PRs or (6th order) rear opening some way from the cone or front opening (m).
  let ventDist = box.kind === "vented" || box.kind === "passive-radiator" || box.kind === "bandpass" ? Math.max(0, (box.ventDistance_cm ?? 0) / 100) : 0;
  // PR groups at their own distances (#994): each group's flow heard at its own path; null when they all share one.
  let groupDist: number[] | null = null;
  // Their real spacing in pairs, when the box says (m).
  const spacingIn = box.kind === "passive-radiator" ? box.groupSpacing_cm : undefined;
  const groupSpacing = spacingIn ? (i: number, j: number) => { const x = spacingIn[i]?.[j] ?? spacingIn[j]?.[i]; return Number.isFinite(x) ? Math.max(0, x!) / 100 : undefined; } : undefined;
  const pathMode: PathMode = (opts.pathMode ?? opts.splFrom) === "power" ? "power" : "on-axis";
  const cab = single ? boxCompliance(single.vb_l, air) : 0;
  const ql = finiteOr(single?.ql, DEFAULT_LOSSES.ql);
  const qa = finiteOr(single?.qa, DEFAULT_LOSSES.qa);

  // Reference frequency for the loss Qs, and branch impedance builders.
  let fRef = 1;
  let ventZ: ((w: number) => Complex) | null = null; // total of all ports / PRs in parallel
  let ventPortZ: ((w: number) => Complex) | null = null; // one port (vented boxes)
  let ventPipe: ReturnType<typeof portPipe> | null = null; // ports as pipes: flow out per flow in
  let velocityScale = 1; // throat → where velocity is judged
  let nlCoef = 0; // port compression: extra resistance per unit peak volume velocity
  let reynoldsPerQ = 0; // Reynolds number at the port's ends per unit peak volume velocity
  let compression = { db: 0, f: 0 };
  let ventCount = 1;
  let ventArea = 0;
  let prXmax: number | null = null;
  let prModels: { m: PassiveRadiatorModel; count: number; z: (w: number) => Complex }[] | null = null;

  if (!single) {
    // bandpass: handled by `bp`
  } else if (single.kind === "sealed") {
    const alpha = (d.cms * d.sd * d.sd) / cab;
    fRef = (1 / (2 * Math.PI * Math.sqrt(mLow * d.cms))) * Math.sqrt(1 + n * alpha);
    summary.fc = fRef;
    // Qtc as WinISD shows it with its leak off: the coil's Q counts the source resistance in front
    // of it (Rg: Qes·(Re + Rg)/Re), and the box's absorption Qa adds its damping (measured 9 Nov 2026).
    // Both Qs scale with √(mass) at a fixed compliance and resistance.
    const k = Math.sqrt(1 + n * alpha);
    const qes = ((driverIn.qes * (d.re + rgDriver)) / cold.re) * Math.sqrt(mLow / d.mms); // a hot coil (d.re) raises Qes too
    const qms = driverIn.qms * Math.sqrt(mLow / d.mms);
    const qaBox = finiteOr(single.qa, DEFAULT_LOSSES.qa);
    summary.qtc = 1 / (1 / (qes * k) + 1 / (qms * k) + (Number.isFinite(qaBox) ? 1 / qaBox : 0));
  } else if (single.kind === "vented") {
    ventCount = single.portCount ?? 1;
    const ec = single.endCorrection ?? opts.endCorrection ?? DEFAULT_END_CORRECTION;
    fRef = ventedFb(single.vb_l, single.port, ventCount, ec, air);
    summary.fb = fRef;
    const map = portAcousticMass(single.port, ec, air);
    const qp = finiteOr(single.qp, DEFAULT_LOSSES.qp);
    const rap = Number.isFinite(qp) ? (2 * Math.PI * fRef * map) / qp : 0;
    ventArea = portArea(single.port);
    if (opts.portModel === "pipe") {
      const pipe = portPipe(single.port, ec, air);
      ventPipe = pipe;
      ventZ = (w) => scale(add(cx(rap), pipe(w).zIn), 1 / ventCount);
      ventPortZ = (w) => add(cx(rap), pipe(w).zIn);
    } else {
      ventZ = (w) => scale(cx(rap, w * map), 1 / ventCount);
      ventPortZ = (w) => cx(rap, w * map);
    }
    // Peak velocity is judged where the air leaves: the mouths when both ends are flared.
    if (portFlare(single.port).ends === 2) {
      velocityScale = ventArea / portMouthArea(single.port);
      summary.portVelocityAt = "ends";
      summary.portThroatRatio = portMouthArea(single.port) / ventArea;
    } else summary.portVelocityAt = "throat";
    if (opts.portCompression) {
      // Equivalent resistance of a quadratic loss for a sine of peak volume velocity Q:
      // R = (8 / 3π) · ½ρK · Q / S².
      nlCoef = ((8 / (3 * Math.PI)) * 0.5 * air.rho * portLossCoefficient(single.port)) / (ventArea * ventArea);
      // The loss only builds up once the flow at the ends turns turbulent: from a Reynolds
      // number of about 20 000 to full effect by about 50 000 (Raczynski, after Vanderkooy).
      // Re = r·v·ρ/μ at the mouth; per unit peak volume velocity:
      const mouth = portMouthArea(single.port);
      const ends = portFlare(single.port).ends === 2 ? mouth : ventArea;
      reynoldsPerQ = (Math.sqrt(ends / Math.PI) * air.rho) / (AIR_VISCOSITY * ends);
    }
  } else {
    const groups: PrGroup[] = [
      { pr: single.pr, count: single.prCount ?? 1, addedMass_g: single.addedMass_g ?? 0 },
      ...(single.extraPrs ?? []),
    ];
    fRef = groups.length === 1 ? prFb(single.vb_l, single.pr, groups[0]!.count, groups[0]!.addedMass_g, air) : prGroupsFb(single.vb_l, groups, air);
    summary.fb = fRef;
    prModels = groups.map((g) => {
      const m = passiveRadiatorModel(g.pr, g.addedMass_g ?? 0, air);
      const s2 = m.sd * m.sd;
      // Branch impedance of the whole group (count identical PRs in parallel).
      return { m, count: g.count, z: (w: number) => scale(cx(m.rmp / s2, (w * m.mmp - 1 / (w * m.cmp)) / s2), 1 / g.count) };
    });
    const dists = groups.map((g) => Math.max(0, (g.ventDistance_cm ?? single.ventDistance_cm ?? 0) / 100));
    // Groups at their own distances, or (radiated power) at known places apart: each group heard on its own.
    if (dists.some((x) => x !== dists[0]) || (groupSpacing && pathMode === "power" && groups.length > 1)) {
      groupDist = dists;
      ventDist = Math.max(...dists);
    } else ventDist = dists[0]!;
    ventCount = groups[0]!.count;
    ventArea = prModels[0]!.m.sd;
    prXmax = prModels[0]!.m.xmax;
    ventZ = (w) => parallel(...prModels!.map((g) => g.z(w)))!;
  }

  /**
   * The vent's flow as one part per PR group at its own distance: each group takes its share of
   * the flow by admittance (all see the box pressure); a radiating leak goes with group 1.
   */
  const ventParts = (vent: Complex, w: number, zLeakNow: Complex | null): { u: Complex; d_m: number }[] => {
    const ys = prModels!.map((g) => div(cx(1), g.z(w)));
    let yTot = ys.reduce((a, y) => add(a, y), cx(0));
    if (zLeakNow && !leakAbsorbed) yTot = add(yTot, div(cx(1), zLeakNow));
    const parts = ys.map((y, k) => ({ u: mul(vent, div(y, yTot)), d_m: groupDist![k]! }));
    let rest = vent;
    for (let k = 1; k < parts.length; k++) rest = sub(rest, parts[k]!.u);
    parts[0] = { u: rest, d_m: groupDist![0]! };
    return parts;
  };

  const wRef = 2 * Math.PI * fRef;
  // The loss Qs are WinISD's (measured 9 Nov 2026): each at the box's tuning, against the box's
  // compliance, except where WinISD takes the box in series with the part that resonates with it:
  // a sealed box's absorption (Qa) against box + driver suspension, and both Qs of a PR box
  // against box + PR suspensions.
  let cLeak = cab;
  let cAbs = cab;
  if (single?.kind === "sealed") {
    const cas = n * d.cms * d.sd * d.sd;
    cAbs = Number.isFinite(cab) ? (cab * cas) / (cab + cas) : cas;
  } else if (single?.kind === "passive-radiator" && prModels) {
    let cap = 0;
    for (const g of prModels) cap += g.count * g.m.cmp * g.m.sd * g.m.sd;
    cLeak = cAbs = (cab * cap) / (cab + cap);
  }
  const ral = Number.isFinite(ql) ? ql / (wRef * cLeak) : Infinity;
  const rab = Number.isFinite(qa) ? 1 / (qa * wRef * cAbs) : 0;

  // Air distortion. Boxes: the air spring, p_nl = airK · S² (peak phasor at 2ω), S = P̂/ρc² the
  // compression the linear model gives. Lines and horns: the wave steepening along the path (pathHd2).
  const airOpt = opts.airDistortion ?? null;
  const airN = Math.min(AIR_GAMMA, Math.max(1, airOpt?.n ?? AIR_GAMMA));
  const rhoC2 = air.rho * air.c * air.c;
  const airK = ((airN * (airN + 1)) / 4) * (rhoC2 / AIR_GAMMA);

  // Whether the cone's front faces the room (everything but horns that radiate only from the mouth).
  const frontOut = !(line && line.mouthOnly);
  const freq = opts.frequencies ? Float64Array.from(opts.frequencies) : logFrequencies(opts.fMin ?? 10, opts.fMax ?? 500, opts.points ?? 400);
  const N = freq.length;
  const out = {
    spl: new Float64Array(N),
    parts: box.kind === "line" && box.tap_cm === undefined && !box.frontLoaded && !ob ? { cone: new Float64Array(N), mouth: new Float64Array(N) } : null,
    splSide: ventDist > 0 ? new Float64Array(N) : null,
    phase: new Float64Array(N),
    gd: new Float64Array(N),
    x: new Float64Array(N),
    xpr: box.kind === "passive-radiator" || (bp && bp.frontPrs.length + bp.rearPrs.length > 0) ? new Float64Array(N) : null,
    xprGroups: prModels
      ? prModels.map(() => new Float64Array(N))
      : bp && bp.frontPrs.length + bp.rearPrs.length > 0
        ? [...bp.frontPrs, ...bp.rearPrs].map(() => new Float64Array(N))
        : null,
    vport: box.kind === "vented" || box.kind === "line" || bp?.front ? new Float64Array(N) : null,
    vport2: bp?.rear ? new Float64Array(N) : null,
    pbox: box.kind !== "line" ? new Float64Array(N) : null,
    pfront: bp ? new Float64Array(N) : null,
    airHd2: airOpt ? new Float64Array(N) : null,
    airMax: airOpt ? new Float64Array(N) : null,
    airC: airOpt ? new Float64Array(N) : null,
    zmag: new Float64Array(N),
    zph: new Float64Array(N),
    pmax: new Float64Array(N),
    splmax: new Float64Array(N),
    ampV: new Float64Array(N),
    ampI: new Float64Array(N),
    ampW: new Float64Array(N),
    zaR: line ? new Float64Array(N) : null,
    zaX: line ? new Float64Array(N) : null,
  };
  const limitedBy: SimulationResult["limitedBy"] = [];
  const ampLimitBy: SimulationResult["ampLimitBy"] = [];
  const ceilings: SimulationResult["ceilings"] = { avgSpl: new Float64Array(N), avgKind: [], peakSpl: new Float64Array(N), peakKind: [] };
  const unwrapped = new Float64Array(N);
  const sd2 = d.sd * d.sd;
  // The cone's side of the circuit (per driver, acoustic units): the coil through its source, and the suspension.
  const coneSide = (w: number) => {
    const zvc = voiceCoilImpedance(d, w);
    // Through a passive network the bank sees a Thévenin source: a voltage and an impedance per frequency.
    const th = net ? net.thevenin(w, rgTotal) : null;
    const ze = add(zvc, th ? perDriverZ(th.z) : cx(rgCircuit));
    const zae = div(cx((d.bl * d.bl) / sd2), ze);
    const susp = suspensionImpedance(d, w);
    let zas = cx(susp.re / sd2, (w * boxMms + susp.im) / sd2);
    if (pistonLoad) zas = add(zas, scale(baffledPistonImpedance(n * d.sd, w, air), n * pistonFaces));
    return { zvc, th, ze, zae, zas };
  };
  // All the cones as one passive branch, the amplifier silent: for the air's 2nd harmonic.
  const conesAt = (w: number) => {
    const c = coneSide(w);
    return scale(add(c.zae, c.zas), 1 / n);
  };

  // Voice-coil heating (thermal.ts): the coil current in the real circuit and the rest of its loop.
  const coilMode = opts.thermalLimit === "coil";
  const wantParts = coilMode || !!opts.coilParts || !!opts.powerBreakdown;
  const simTemp = heat === 1 ? 20 : opts.coilTemp_C!;
  const tAmb = opts.thermal?.ambient_C ?? 20;
  const tMax = opts.thermal?.tmax_C ?? DEFAULT_TMAX_C;
  const rth = rthOf(hot.pe, tMax, opts.thermal?.rth);
  // The current (RMS, per driver) that holds the coil at T_max: P = (T_max − T_amb)/R_th into Re(T_max).
  const iTh = rth === null ? Infinity : Math.sqrt(Math.max(0, (tMax - tAmb) / rth) / reAt(cold.re, tMax));
  const crestExtra = (opts.crest_dB ?? SINE_CREST_DB) - SINE_CREST_DB;
  const parts: CoilParts | null = wantParts
    ? { re20: cold.re, simTemp_C: simTemp, reSim: hot.re, iRe: new Float64Array(N), iIm: new Float64Array(N), zRe: new Float64Array(N), zIm: new Float64Array(N), drivers: n, thermal: rth === null ? null : { rth, tmax_C: tMax, ambient_C: tAmb } }
    : null;
  const powerOut = opts.powerBreakdown
    ? { inW: new Float64Array(N), coilW: new Float64Array(N), eddyW: new Float64Array(N), mechW: new Float64Array(N), boxW: new Float64Array(N), acousticW: new Float64Array(N), efficiency: new Float64Array(N) }
    : null;
  const programSpl = coilMode ? new Float64Array(N) : null;
  const coilAtMax = coilMode ? { tempC: new Float64Array(N), compressionDb: new Float64Array(N) } : null;
  // The port limit's rule is Checks' (#1110, #1227): a port flared at both ends is judged at its
  // mouths, and its throat (portThroatRatio × faster) may not pass FLARED_THROAT × the line, so the
  // speed counted against the line is the mouths' times this.
  const throatGrade = Math.max(1, (summary.portThroatRatio ?? 0) / FLARED_THROAT);

  for (let i = 0; i < N; i++) {
    const f = freq[i]!;
    const w = 2 * Math.PI * f;

    const { zvc, th, ze, zae, zas } = coneSide(w);
    let filter = opts.highPass ? highPassResponse(opts.highPass, f) : cx(1);
    if (opts.lowPass) filter = mul(filter, lowPassResponse(opts.lowPass, f));
    if (opts.eq && opts.eq.length > 0) filter = mul(filter, eqResponse(opts.eq, f));
    const filterGain2 = filter.re * filter.re + filter.im * filter.im;
    const pg = div(mul(mul(filter, th ? th.v : cx(1)), cx((vDriver * d.bl) / d.sd)), ze);

    let zLoad: Complex;
    let ui: Complex;
    let u0: Complex;
    let zMech: Complex;
    let xpr = 0;
    let vport = 0;
    let prLimitPower = Infinity;
    let prLossW = 0; // the PRs' suspension losses (W, all of them), single PR boxes
    let airHd2Now = NaN;
    let u0Side: Complex | null = null; // with the port etc. side by side, when ventDist > 0
    if (bp) {
      const unit = bp.solve(w); // chamber pressures for unit total cone volume velocity
      zLoad = sub(unit.pF, unit.pR);
      zMech = add(zas, scale(zLoad, n));
      ui = div(pg, add(zae, zMech));
      const ud = scale(ui, n);
      const flows = bp.flows(w, scale(unit.pF, 1), scale(unit.pR, 1));
      out.pbox![i] = Math.SQRT2 * abs(mul(ud, unit.pR));
      out.pfront![i] = Math.SQRT2 * abs(mul(ud, unit.pF));
      u0 = mul(ud, flows.radiated);
      // 6th order (parallel): the rear chamber's opening some way from the front one's.
      if (ventDist > 0 && flows.rearOut) {
        const rearU = mul(ud, flows.rearOut);
        u0Side = u0;
        u0 = combineAtDistance(sub(u0, rearU), rearU, ventDist, w, air.c, pathMode);
      }
      if (out.airC) {
        const sF = scale(mul(ud, unit.pF), Math.SQRT2 / rhoC2);
        const sR = scale(mul(ud, unit.pR), Math.SQRT2 / rhoC2);
        const u2 = bp.harmonic(2 * w, conesAt(2 * w), scale(mul(sF, sF), airK), scale(mul(sR, sR), airK));
        airHd2Now = abs(u0) > 0 ? (100 * 2 * abs(u2)) / (Math.SQRT2 * abs(u0)) : NaN;
        out.airC[i] = Math.max(abs(sF), abs(sR));
      }
      if (bp.front && out.vport) {
        // A pipe's air moves fastest at whichever end its standing wave puts the motion.
        const vF = Math.max(abs(mul(ud, flows.frontPortEach)), abs(mul(ud, flows.frontPortOutEach))) * Math.SQRT2 / bp.front.area;
        out.vport[i] = vF;
        vport = vF * throatGrade;
      }
      if (bp.rear && out.vport2) {
        const vR = Math.max(abs(mul(ud, flows.rearPortEach)), abs(mul(ud, flows.rearPortOutEach))) * Math.SQRT2 / bp.rear.area;
        out.vport2[i] = vR;
        vport = Math.max(vport, vR);
      }
      if (out.xprGroups) {
        const groups = [...bp.frontPrs, ...bp.rearPrs];
        const each = [...flows.frontPrEach, ...flows.rearPrEach];
        groups.forEach((g, k) => {
          const xk = (Math.SQRT2 * abs(mul(ud, each[k]!))) / (g.m.sd * w);
          out.xprGroups![k]![i] = xk * 1000;
          if (g.m.xmax !== null && xk > 0) prLimitPower = Math.min(prLimitPower, pNow * (g.m.xmax / xk) ** 2);
        });
        out.xpr![i] = out.xprGroups[0]![i]!;
      }
    } else if (line) {
      // Transmission line (or tapped horn): the line loads the cone; the mouth (or port) radiates.
      const susp = suspensionImpedance(d, w);
      let zasLine = cx(susp.re / sd2, (w * lineMmd + susp.im) / sd2);
      // Several drivers side by side load each other's fronts: together they push one piston
      // of n·Sd, so each sees n × that piston's impedance (√n × one cone's air mass), as Hornresp has it.
      if (!line.mouthOnly) zasLine = add(zasLine, scale(obFront ? obFront.zLoad(w) : baffledPistonImpedance(n * d.sd, w, air), n));
      const solveLine = () => {
        const zl = line.zLoad(w);
        const zm = add(zasLine, scale(zl, n));
        const u = div(pg, add(zae, zm));
        return { zl, zm, u, exit: mul(scale(u, n), line.exitPerCone(w)) };
      };
      let sol = solveLine();
      let rNlLine = 0;
      if (lineNl > 0) {
        // Port compression in a mass-loaded line's port, as for vented boxes.
        const linearExit = abs(sol.exit);
        let rNl = 0;
        for (let k = 0; k < 40; k++) {
          const qPeak = Math.SQRT2 * abs(sol.exit);
          const onset = Math.min(1, Math.max(0, (lineReynoldsPerQ * qPeak - 20000) / 30000));
          const target = lineNl * qPeak * onset;
          if (Math.abs(target - rNl) <= 1e-4 * Math.max(1, rNl)) break;
          rNl = 0.5 * (rNl + target);
          line.setExitLoss(rNl);
          sol = solveLine();
        }
        rNlLine = rNl;
        line.setExitLoss(0);
        const loss = 20 * Math.log10(linearExit / Math.max(abs(sol.exit), 1e-30));
        if (loss > compression.db) compression = { db: loss, f };
      }
      zLoad = sol.zl;
      zMech = sol.zm;
      const za = line.za(w);
      out.zaR![i] = za.re / line.zaRef;
      out.zaX![i] = za.im / line.zaRef;
      ui = sol.u;
      const ud = scale(ui, n);
      if (out.airC) {
        // Air distortion along the path to the mouth, with the port loss the solution settled on.
        if (rNlLine > 0) line.setExitLoss(rNlLine);
        airHd2Now = 100 * pathHd2(line.profile(w), line.sourceX, abs(ud), w, air);
        if (rNlLine > 0) line.setExitLoss(0);
        out.airC[i] = NaN; // no box air to squeeze: see airModel
      }
      const dm = line.mouthDistance;
      const power = opts.splFrom === "power";
      const pathPower = (opts.pathMode ?? opts.splFrom) === "power";
      // On axis: the mouth's sound arrives dm/c later, at the same level (far field, as a box's port: combine.ts).
      // From radiated power (like Hornresp's Acoustic Path Length) the mouth stays where it is: see below.
      const exitAtListener = dm > 0 && !pathPower ? mul(sol.exit, cx(Math.cos((w * dm) / air.c), -Math.sin((w * dm) / air.c))) : sol.exit;
      // Open line: the front of the cone radiates −ud as well. Tapped horn: only the mouth.
      const mouthOut = power ? scale(exitAtListener, pistonPowerFactor(line.exitArea, w, air)) : exitAtListener;
      const coneOut = power ? scale(ud, pistonPowerFactor(n * d.sd, w, air)) : ud;
      u0 = line.mouthOnly ? mouthOut : sub(mouthOut, coneOut);
      if (ob) {
        // Open baffle frame: the front source (the cone, or an H-frame's front mouth; its outward
        // flow is −front) and the rear mouth, each heard round the frame's edges (edge diffraction
        // of the frame as a block: F against a free source of the same flow).
        const frontMouth = obFront ? mul(ud, obFront.exitPerCone(w)) : null;
        const front = frontMouth ? (power ? scale(frontMouth, pistonPowerFactor(obFront!.exitArea, w, air)) : frontMouth) : coneOut;
        u0 = sub(mul(mouthOut, obFrame!.rear.at(f)), mul(front, obFrame!.front.at(f)));
      }
      // Two sources dm apart, their power over all directions (Hornresp's Path): the level only.
      if (pathPower && dm > 0 && !line.mouthOnly) u0 = combineAtDistance(mouthOut, scale(coneOut, -1), dm, w, air.c, "power");
      if (out.parts) {
        const k = (w * air.rho) / (space * Math.PI * r) / 2e-5;
        // On the same footing as the total (from radiated power when that's asked for).
        out.parts.cone[i] = 20 * Math.log10(Math.max(abs(coneOut) * k, 1e-12));
        out.parts.mouth[i] = 20 * Math.log10(Math.max(abs(mouthOut) * k, 1e-12));
      }
      if (out.vport) {
        vport = (Math.SQRT2 * abs(sol.exit)) / line.exitArea;
        out.vport[i] = vport;
      }
    } else {
      const zAir = cx(rab, -1 / (w * cab));
      const zLeak = Number.isFinite(ral) ? cx(ral) : null;
      const zLeakHere = zLeak;
      let zVent = ventZ ? ventZ(w) : null;
      const solve = () => {
        const zl = openRear ? cx(0) : parallel(zAir, zLeak, zVent)!;
        // N identical drivers into one load: each driver sees N × the load impedance.
        const zm = add(zas, scale(zl, n)); // per driver, acoustic units
        const u = div(pg, add(zae, zm));
        const pb = mul(scale(u, n), zl);
        return { zl, zm, u, pb };
      };
      let sol = solve();
      let rNlNow = 0;
      if (nlCoef > 0 && ventPortZ && zVent) {
        // Port compression: the loss depends on the flow it limits, so iterate to agreement.
        const linear = abs(scale(div(sol.pb, zAir), -1));
        const zPort = ventPortZ(w);
        let rNl = 0;
        for (let k = 0; k < 40; k++) {
          const qPeak = (Math.SQRT2 * abs(div(sol.pb, zVent))) / ventCount;
          const onset = Math.min(1, Math.max(0, (reynoldsPerQ * qPeak - 20000) / 30000));
          const target = nlCoef * qPeak * onset;
          if (Math.abs(target - rNl) <= 1e-4 * Math.max(1, rNl)) break;
          rNl = 0.5 * (rNl + target);
          zVent = scale(add(zPort, cx(rNl)), 1 / ventCount);
          sol = solve();
        }
        rNlNow = rNl;
        const loss = 20 * Math.log10(linear / abs(scale(div(sol.pb, zAir), -1)));
        if (loss > compression.db) compression = { db: loss, f };
      }
      zLoad = sol.zl;
      zMech = sol.zm;
      ui = sol.u;
      const pBox = sol.pb;
      out.pbox![i] = Math.SQRT2 * abs(pBox);

      // Radiated volume velocity = −(flow into the box air spring).
      // An open rear: nothing behind the cone, so the room gets the cones' front flow.
      u0 = openRear ? scale(sol.u, -n) : scale(div(pBox, zAir), -1);
      // Leakage as a pure loss (like Hornresp; always for an infinite baffle's rear space): the air leaving through it isn't heard.
      if (leakAbsorbed && Number.isFinite(ral)) u0 = sub(u0, scale(pBox, 1 / ral));
      // A port as a pipe: what leaves its outer end differs from what enters from the box.
      let pipeOutEach: Complex | null = null;
      if (ventPipe && zVent) {
        const uIn = div(pBox, zVent); // all ports
        const ratio = ventPipe(w).outPerIn;
        u0 = add(u0, mul(uIn, sub(ratio, cx(1))));
        pipeOutEach = scale(mul(uIn, ratio), 1 / ventCount);
      }
      // From radiated power (like Hornresp): the cone and the vent each as a baffled piston of
      // its own area, which radiates less than a point source once it's large next to the wavelength.
      if (opts.splFrom === "power" || ventDist > 0) {
        let cone = scale(sol.u, -n);
        let vent = sub(u0, cone);
        if (opts.splFrom === "power") {
          const ventTotal = prModels ? prModels.reduce((a, g) => a + g.m.sd * g.count, 0) : ventArea * ventCount;
          cone = scale(cone, pistonPowerFactor(n * d.sd, w, air));
          if (ventTotal > 0) vent = scale(vent, pistonPowerFactor(ventTotal, w, air));
        }
        // The port or PRs some way from the cone (0: side by side, exactly the sum).
        if (ventDist > 0) u0Side = add(cone, vent);
        u0 = groupDist ? combineParts(cone, ventParts(vent, w, zLeakHere), w, air.c, pathMode, groupSpacing) : combineAtDistance(cone, vent, ventDist, w, air.c, pathMode);
      }

      if (obFlat) {
        // Plain open baffle: the cone's front and back on the board's two faces, the back heard
        // round the edges (edge diffraction, all orders): F against a free source of the front's flow.
        const front = opts.splFrom === "power" ? scale(sol.u, -n * pistonPowerFactor(n * d.sd, w, air)) : scale(sol.u, -n);
        u0 = mul(front, obFlat.at(f));
      }

      if (out.airC && openRear) {
        // No air spring behind the cone: no box air to distort.
        airHd2Now = 0;
        out.airC[i] = 0;
      } else if (out.airC) {
        // The air's 2nd harmonic: a pressure source in series with the air spring, at 2ω, amplifier silent.
        const s1 = scale(pBox, Math.SQRT2 / rhoC2); // peak compression ΔV/Vb (phasor)
        const pnl = scale(mul(s1, s1), airK);
        const w2 = 2 * w;
        const zd = conesAt(w2);
        const zAir2 = cx(rab, -1 / (w2 * cab));
        // Port compression: the loss resistance the fundamental settled on.
        const zVent2 = ventPortZ && rNlNow > 0 ? scale(add(ventPortZ(w2), cx(rNlNow)), 1 / ventCount) : ventZ ? ventZ(w2) : null;
        const pNode = mul(div(pnl, zAir2), parallel(zAir2, zLeak, zVent2, zd)!);
        let u2 = scale(div(sub(pNode, pnl), zAir2), -1);
        if (leakAbsorbed && Number.isFinite(ral)) u2 = sub(u2, scale(pNode, 1 / ral));
        if (ventPipe && zVent2) u2 = add(u2, mul(div(pNode, zVent2), sub(ventPipe(w2).outPerIn, cx(1))));
        if (opts.splFrom === "power" || ventDist > 0) {
          let cone = div(pNode, zd);
          let vent = sub(u2, cone);
          if (opts.splFrom === "power") {
            const ventTotal = prModels ? prModels.reduce((a, g) => a + g.m.sd * g.count, 0) : ventArea * ventCount;
            cone = scale(cone, pistonPowerFactor(n * d.sd, w2, air));
            if (ventTotal > 0) vent = scale(vent, pistonPowerFactor(ventTotal, w2, air));
          }
          u2 = groupDist ? combineParts(cone, ventParts(vent, w2, zLeakHere), w2, air.c, pathMode, groupSpacing) : combineAtDistance(cone, vent, ventDist, w2, air.c, pathMode);
        }
        airHd2Now = abs(u0) > 0 ? (100 * 2 * abs(u2)) / (Math.SQRT2 * abs(u0)) : NaN;
        out.airC[i] = abs(s1);
      }

      if (prModels && out.xprGroups) {
        // Each group sees the box pressure; flow per PR = p / (group impedance × count).
        prModels.forEach((g, k) => {
          const zg = g.z(w);
          if (powerOut) prLossW += abs(div(pBox, zg)) ** 2 * zg.re;
          const uEach = scale(div(pBox, zg), 1 / g.count);
          const xk = (Math.SQRT2 * abs(uEach)) / (g.m.sd * w);
          out.xprGroups![k]![i] = xk * 1000;
          if (g.m.xmax !== null && xk > 0) prLimitPower = Math.min(prLimitPower, pNow * (g.m.xmax / xk) ** 2);
        });
        xpr = out.xprGroups[0]![i]! / 1000;
        out.xpr![i] = out.xprGroups[0]![i]!;
      } else if (zVent) {
        const uVentEach = scale(div(pBox, zVent), 1 / ventCount);
        if (out.xpr) {
          xpr = (Math.SQRT2 * abs(uVentEach)) / (ventArea * w);
          out.xpr[i] = xpr * 1000;
        }
        if (out.vport) {
          // A pipe's air moves fastest at whichever end its standing wave puts the motion.
          const uMax = pipeOutEach ? Math.max(abs(uVentEach), abs(pipeOutEach)) : abs(uVentEach);
          out.vport[i] = ((Math.SQRT2 * uMax) / ventArea) * velocityScale;
          vport = out.vport[i]! * throatGrade;
        }
      }
    }
    // Far-field pressure (RMS): p = jωρ·U0 / (k·π·r)
    const p = mul(cx(0, (w * air.rho) / (space * Math.PI * r)), u0);
    out.spl[i] = 20 * Math.log10(abs(p) / 2e-5);
    if (out.splSide) out.splSide[i] = 20 * Math.log10(abs(mul(cx(0, (w * air.rho) / (space * Math.PI * r)), u0Side ?? u0)) / 2e-5);
    // The cone's flow (ud) is counted into the box or line behind it, so a cone that faces the
    // room pushes out −ud: turn the phase round so a positive voltage gives a positive pressure
    // in front (the cone moving out), as a real driver wired + to + does. A front horn's or
    // tapped horn's flow is counted into the horn, which is already the way out.
    // A bandpass box's cone faces into its front chamber, not the room: its sound is the ports' (as WinISD has it).
    unwrapped[i] = arg(p) + (frontOut && !bp ? Math.PI : 0);

    // Excursion (peak, one way) = √2·|U|/(Sd·ω)
    const x = (Math.SQRT2 * abs(ui)) / (d.sd * w);
    out.x[i] = x * 1000;

    // Electrical input impedance of the whole bank
    const zDriver = fold ? add(voiceCoilImpedance(hot, w), div(cx((hot.bl * hot.bl) / sd2), zMech)) : add(zvc, div(cx((d.bl * d.bl) / sd2), zMech));
    const zBank = wiring === "parallel" ? scale(zDriver, 1 / n) : scale(zDriver, n);
    // What the amplifier sees: the bank, through the passive network if there is one.
    const zIn = net ? net.inputImpedance(w, zBank) : zBank;
    out.zmag[i] = abs(zIn);
    out.zph[i] = (arg(zIn) * 180) / Math.PI;

    // The coil's current per driver in the real circuit (the folded driver's force Bl'·I' is the
    // real Bl·I), and the rest of its loop: source, coil inductance and losses, motional impedance.
    let iCoil = cx(0);
    let zRest = cx(0); // coil (less Re) + motional, per driver
    let zLoop = cx(0); // zRest + the source's impedance, per driver
    if (parts) {
      const zvcReal = fold ? voiceCoilImpedance(hot, w) : zvc;
      const zSrc = fold ? cx(rgDriver) : th ? perDriverZ(th.z) : cx(rgCircuit);
      iCoil = scale(sub(scale(pg, d.sd), div(scale(ui, (d.bl * d.bl) / d.sd), ze)), 1 / hot.bl);
      zRest = add(sub(zvcReal, cx(hot.re)), div(cx((hot.bl * hot.bl) / sd2), zMech));
      zLoop = add(zSrc, zRest);
      parts.iRe[i] = iCoil.re;
      parts.iIm[i] = iCoil.im;
      parts.zRe[i] = zLoop.re;
      parts.zIm[i] = zLoop.im;
      if (powerOut) {
        const i2 = iCoil.re * iCoil.re + iCoil.im * iCoil.im;
        const u2 = ui.re * ui.re + ui.im * ui.im;
        // Power into each driver: its coil's resistance and losses, and what the cone takes (|U|²·Re Zmech).
        const inW = n * (i2 * zvcReal.re + u2 * zMech.re);
        const coilW = n * i2 * hot.re;
        const eddyW = n * i2 * (zvcReal.re - hot.re);
        const mechW = n * u2 * (suspensionImpedance(d, w).re / sd2) + prLossW;
        // Sound power: the far-field intensity over the solid angle it radiates into (2π or 4π), as
        // a baffled piston of the radiating area (on-axis SPL overstates it once that's large).
        const ppf = opts.splFrom === "power" ? 1 : pistonPowerFactor(line?.mouthOnly ? line.exitArea : n * d.sd, w, air);
        // At most what the driver takes in (#1229): with the fixed-mass cone load the radiated power
        // isn't drawn from the circuit, so a very efficient driver in a lossless box went past 100 %.
        const acousticW = Math.min(inW, (space * Math.PI * r * r * abs(p) ** 2 * ppf * ppf) / (air.rho * air.c));
        powerOut.inW[i] = inW;
        powerOut.coilW[i] = coilW;
        powerOut.eddyW[i] = eddyW;
        powerOut.mechW[i] = mechW;
        powerOut.acousticW[i] = acousticW;
        powerOut.boxW[i] = Math.max(0, inW - coilW - eddyW - mechW - acousticW);
        powerOut.efficiency[i] = inW > 0 ? acousticW / inW : NaN;
      }
    }

    // Power limits: SPL ∝ V², excursion and velocity ∝ V.
    const limits: [SimulationResult["limitedBy"][number], number, AmpLimit?][] = [];
    // The amplifier's output now, through the filter and EQ, into the bank plus the source resistance.
    const zAmpNow = add(zIn, cx(rgTotal));
    const vAmpNow = ampVolts * Math.sqrt(filterGain2);
    if (d.pe !== null && !coilMode) {
      if (opts.thermalLimit === "real") {
        // Real power into the bank: |V_bank|² · Re(Z) / |Z|².
        const vBank = net ? vAmpNow * abs(net.bankGain(w, zBank, rgTotal)) : (vAmpNow * abs(zIn)) / abs(zAmpNow);
        const pReal = (vBank * vBank * zBank.re) / (abs(zBank) * abs(zBank));
        limits.push(["thermal", pReal > 0 ? (pNow * d.pe * n) / pReal : Infinity]);
      } else {
        // Thermal: the filter (and any passive parts) reduce the voltage reaching the coil at this frequency.
        const gNet = net ? abs(net.bankGain(w, zBank, 0)) ** 2 : 1;
        limits.push(["thermal", (d.pe * n * thermalScale) / Math.max(filterGain2 * gNet, 1e-12)]);
      }
    }
    if (opts.amp?.volts && vAmpNow > 0) limits.push(["amp", pNow * (opts.amp.volts / vAmpNow) ** 2, "volts"]);
    if (opts.amp?.amps && vAmpNow > 0) limits.push(["amp", pNow * (opts.amp.amps / (vAmpNow / abs(zAmpNow))) ** 2, "amps"]);
    // Output power: real power into the bank and the source resistance, I² · Re(Z), which grows with V².
    if (opts.amp?.watts && vAmpNow > 0 && zAmpNow.re > 0) {
      const iNow = vAmpNow / abs(zAmpNow);
      limits.push(["amp", pNow * (opts.amp.watts / (iNow * iNow * zAmpNow.re)), "watts"]);
    }
    if (d.xmax !== null) limits.push(["xmax", pNow * (d.xmax / x) ** 2]);
    if (prModels || out.xprGroups) {
      if (Number.isFinite(prLimitPower)) limits.push(["pr-xmax", prLimitPower]);
    } else if (prXmax !== null && xpr > 0) limits.push(["pr-xmax", pNow * (prXmax / xpr) ** 2]);
    if (out.vport && vport > 0) limits.push(["port", pNow * (vLimit / vport) ** 2]);
    // HD2 grows with the drive's amplitude (∝ √power).
    if (airOpt?.limit && airHd2Now > 0) limits.push(["air", pNow * ((airOpt.threshold * 100) / airHd2Now) ** 2]);
    if (out.airHd2) out.airHd2[i] = airHd2Now;

    if (coilMode) {
      // Coil temperature: limits as coil currents (RMS, per driver). Excursion, port speed and air
      // follow the current whatever the coil's temperature; the amplifier's depend on it (a hot
      // coil draws less current from the same volts), so solve the temperature at the limit and
      // check them there (fixed point).
      const iSim = abs(iCoil);
      const gainAt = (t: number) => abs(add(zLoop, cx(hot.re))) / abs(add(zLoop, cx(reAt(cold.re, t))));
      const zAmpAt = (t: number) => {
        const zd = add(cx(reAt(cold.re, t)), zRest);
        const zb = wiring === "parallel" ? scale(zd, 1 / n) : scale(zd, n);
        return add(net ? net.inputImpedance(w, zb) : zb, cx(rgTotal));
      };
      type Lim = [LimitKind, number, AmpLimit | null];
      let fixedPeak: Lim = ["none", Infinity, null];
      for (const l of limits) {
        const cur = iSim * Math.sqrt(l[1] / pNow);
        if (l[0] !== "amp" && cur < fixedPeak[1]) fixedPeak = [l[0], cur, null];
      }
      const solveCoil = (extra: number) => {
        let t = simTemp;
        let res!: { iLim: number; t: number; tCoil: number; peak: Lim; avg: Lim; iNowT: number; za: Complex };
        for (let k = 0; k < 8; k++) {
          const iNowT = iSim * gainAt(t);
          const za = zAmpAt(t);
          let peak = fixedPeak;
          let avg: Lim = [rth === null ? "none" : "thermal", iTh, null];
          if (vAmpNow > 0 && iNowT > 0) {
            const lims: Lim[] = [];
            if (opts.amp?.volts) lims.push(["amp", (opts.amp.volts / vAmpNow) * iNowT, "volts"]);
            if (opts.amp?.amps) lims.push(["amp", ((opts.amp.amps * abs(za)) / vAmpNow) * iNowT, "amps"]);
            if (opts.amp?.watts && za.re > 0) lims.push(["amp", Math.sqrt(opts.amp.watts / ((vAmpNow / abs(za)) ** 2 * za.re)) * iNowT, "watts"]);
            for (const l of lims) {
              if (limitSide(l[0], l[2]) === "avg") {
                if (l[1] < avg[1]) avg = l;
              } else if (l[1] < peak[1]) peak = l;
            }
          }
          const iLim = Math.min(avg[1], peak[1] * 10 ** (-extra / 20));
          const tCoil = rth !== null && Number.isFinite(iLim) ? coilTempForCurrent(iLim, cold.re, rth, tAmb).tempC : simTemp;
          res = { iLim, t, tCoil, peak, avg, iNowT, za };
          if (Math.abs(tCoil - t) < 1e-4) break;
          t = tCoil;
        }
        return res;
      };
      const sine = solveCoil(0);
      const win = sine.avg[1] <= sine.peak[1] ? sine.avg : sine.peak;
      const db = (cur: number) => (Number.isFinite(cur) ? out.spl[i]! + 20 * Math.log10(cur / iSim) : Infinity);
      limitedBy.push(win[0]);
      ampLimitBy.push(win[0] === "amp" ? win[2] : null);
      ceilings.avgKind.push(sine.avg[0]);
      ceilings.peakKind.push(sine.peak[0]);
      ceilings.avgSpl[i] = db(sine.avg[1]);
      ceilings.peakSpl[i] = db(sine.peak[1]);
      if (Number.isFinite(sine.iLim) && iSim > 0) {
        const sc = sine.iLim / sine.iNowT; // amplifier volts at the limit ÷ now
        out.pmax[i] = pNow * sc * sc;
        out.splmax[i] = db(sine.iLim);
        if (out.airMax) out.airMax[i] = airHd2Now * (sine.iLim / iSim);
        out.ampV[i] = vAmpNow * sc;
        out.ampI[i] = out.ampV[i]! / abs(sine.za);
        out.ampW[i] = out.ampI[i]! ** 2 * sine.za.re;
        coilAtMax!.tempC[i] = sine.tCoil;
        coilAtMax!.compressionDb[i] = 20 * Math.log10(abs(add(zLoop, cx(cold.re))) / abs(add(zLoop, cx(reAt(cold.re, sine.tCoil)))));
        programSpl![i] = crestExtra === 0 ? out.splmax[i]! : db(solveCoil(crestExtra).iLim);
      } else {
        out.pmax[i] = Infinity;
        out.splmax[i] = NaN;
        if (out.airMax) out.airMax[i] = NaN;
        out.ampV[i] = out.ampI[i] = out.ampW[i] = NaN;
        coilAtMax!.tempC[i] = coilAtMax!.compressionDb[i] = NaN;
        programSpl![i] = NaN;
      }
      continue;
    }
    let best: [SimulationResult["limitedBy"][number], number, AmpLimit?] = ["none", Infinity];
    let bestAvg: [LimitKind, number] = ["none", Infinity];
    let bestPeak: [LimitKind, number] = ["none", Infinity];
    for (const l of limits) {
      if (l[1] < best[1]) best = l;
      if (limitSide(l[0], l[2] ?? null) === "avg") {
        if (l[1] < bestAvg[1]) bestAvg = [l[0], l[1]];
      } else if (l[1] < bestPeak[1]) bestPeak = [l[0], l[1]];
    }
    limitedBy.push(best[0]);
    ampLimitBy.push(best[0] === "amp" ? (best[2] ?? null) : null);
    // The same sum as splmax below, per side, so min(avgSpl, peakSpl) is maxSpl exactly.
    ceilings.avgKind.push(bestAvg[0]);
    ceilings.peakKind.push(bestPeak[0]);
    ceilings.avgSpl[i] = Number.isFinite(bestAvg[1]) ? out.spl[i]! + 10 * Math.log10(bestAvg[1] / pNow) : Infinity;
    ceilings.peakSpl[i] = Number.isFinite(bestPeak[1]) ? out.spl[i]! + 10 * Math.log10(bestPeak[1] / pNow) : Infinity;
    out.pmax[i] = best[1];
    out.splmax[i] = Number.isFinite(best[1]) ? out.spl[i]! + 10 * Math.log10(best[1] / pNow) : NaN;
    if (out.airMax) out.airMax[i] = Number.isFinite(best[1]) ? airHd2Now * Math.sqrt(best[1] / pNow) : NaN;
    // The amplifier at that limit: the drive voltage scaled up to it, through the filter and EQ,
    // into the bank's impedance plus the shared source resistance.
    if (Number.isFinite(best[1])) {
      const vAmp = ampVolts * Math.sqrt(best[1] / pNow) * Math.sqrt(filterGain2);
      const zAmp = add(zIn, cx(rgTotal));
      const iAmp = vAmp / abs(zAmp);
      out.ampV[i] = vAmp;
      out.ampI[i] = iAmp;
      // Real power into the speaker (and Rg): I² × Re(Z).
      out.ampW[i] = iAmp * iAmp * zAmp.re;
    } else {
      out.ampV[i] = NaN;
      out.ampI[i] = NaN;
      out.ampW[i] = NaN;
    }
  }

  // Phase unwrap and group delay
  for (let i = 1; i < N; i++) {
    let dphi = unwrapped[i]! - unwrapped[i - 1]!;
    while (dphi > Math.PI) dphi -= 2 * Math.PI;
    while (dphi < -Math.PI) dphi += 2 * Math.PI;
    unwrapped[i] = unwrapped[i - 1]! + dphi;
  }
  for (let i = 0; i < N; i++) {
    out.phase[i] = (((unwrapped[i]! * 180) / Math.PI + 180) % 360 + 360) % 360 - 180;
    const a = Math.max(0, i - 1);
    const b = Math.min(N - 1, i + 1);
    const dw = 2 * Math.PI * (freq[b]! - freq[a]!);
    // One frequency only (or the same one twice): no slope to take, so no delay to report (not 0/0).
    out.gd[i] = dw > 0 ? (-(unwrapped[b]! - unwrapped[a]!) / dw) * 1000 : 0;
  }

  // Passband reference: mass-controlled asymptote  p = ρ·N·V·Bl·Sd / (Re·Mms·k·π·r)
  // Through a passive network: its resistive part (coils as wires, capacitors left out), as a plain resistance would;
  // a high-pass or band-pass network (a coil across the driver): its own passband level into the bank's resistance.
  const thRef = net ? net.thevenin(1, rgTotal, true, wiring === "parallel" ? d.re / n : d.re * n) : null;
  const vRef = thRef ? vDriver * thRef.v.re : vDriver;
  const rRef = thRef ? perDriverZ(thRef.z).re : rgCircuit;
  const pRef = (air.rho * n * vRef * d.bl * d.sd) / ((d.re + rRef) * mLow * space * Math.PI * r);
  summary.referenceSpl = 20 * Math.log10(pRef / 2e-5);
  summary.f3 = crossing(freq, out.spl, summary.referenceSpl - 3);
  summary.f6 = crossing(freq, out.spl, summary.referenceSpl - 6);
  summary.f10 = crossing(freq, out.spl, summary.referenceSpl - 10);
  if (nlCoef > 0 || lineNl > 0) summary.portCompression = compression;
  if (line?.mouthOnly) {
    // Horns: the mouth's gain puts the passband well above a plain cone's, so the reference
    // is the horn's own: the median level over the two octaves above where the response
    // first comes within 6 dB of its peak (a horn without a throat chamber keeps rising, so
    // the very top would overstate it).
    let top = -Infinity;
    for (const v of out.spl) if (Number.isFinite(v)) top = Math.max(top, v);
    let i0 = 0;
    while (i0 < N - 1 && !(out.spl[i0]! >= top - 6)) i0++;
    const band: number[] = [];
    for (let i = i0; i < N && freq[i]! <= 4 * freq[i0]!; i++) if (Number.isFinite(out.spl[i]!)) band.push(out.spl[i]!);
    band.sort((a, b) => a - b);
    if (band.length > 0) summary.referenceSpl = band[Math.floor(band.length / 2)]!;
  }
  if (line) {
    summary.fb = ob ? undefined : (lineTuning(freq, out.zmag) ?? undefined);
    // A line's response ripples above its tuning, so its F3 is the low-frequency edge:
    // where the response first reaches −3 dB coming up from the bottom.
    summary.f3 = crossingUp(freq, out.spl, summary.referenceSpl - 3);
    summary.f6 = crossingUp(freq, out.spl, summary.referenceSpl - 6);
    summary.f10 = crossingUp(freq, out.spl, summary.referenceSpl - 10);
  }
  if (bp) {
    // A bandpass box's band is judged against its own peak, not a plain cone's level: its gain
    // over a cone (bandPeakSpl − referenceSpl) is part of the design, and a band that sits
    // below a cone's level would otherwise get edges that say little about it.
    let peak = -Infinity;
    for (const v of out.spl) if (Number.isFinite(v)) peak = Math.max(peak, v);
    summary.bandPeakSpl = peak;
    summary.f3 = crossingUp(freq, out.spl, peak - 3);
    summary.f6 = crossingUp(freq, out.spl, peak - 6);
    summary.f3High = crossingHigh(freq, out.spl, peak - 3);
    summary.f10 = crossingUp(freq, out.spl, peak - 10);
  }
  summary.f3RefSpl = bp ? summary.bandPeakSpl! : summary.referenceSpl;
  if (boxIn.kind === "open-baffle") summary.ob = openBaffleFrequencies(boxIn, air, base.sd);
  // An H- or U-frame's Fc (#1286 item 11, T-049): the impedance peak, where its air load leaves the
  // cone's resonance (a flat board's Fc is the free-air one, above).
  if (ob && ob.frame !== "flat") summary.fc = impedancePeak(freq, out.zmag, driverIn.fs) ?? undefined;
  if (opts.f3From === "peak" && !line && !bp) {
    // VituixCAD style: measure from the bass peak (not above 5 × the box's tuning, where the
    // cone's own roll-off or breakup would take over). Still rising at the cap = no bass peak,
    // so keep the passband reference.
    const fSys = summary.fc ?? summary.fb ?? driverIn.fs;
    const fCap = Math.min(freq[N - 1]!, 5 * fSys);
    let iPk = -1;
    let iLast = -1;
    for (let k = 0; k < N && freq[k]! <= fCap; k++) {
      iLast = k;
      if (Number.isFinite(out.spl[k]!) && (iPk < 0 || out.spl[k]! > out.spl[iPk]!)) iPk = k;
    }
    if (iPk >= 0 && iPk < iLast) {
      const top = out.spl[iPk]!;
      summary.f3RefSpl = top;
      summary.f3 = crossing(freq, out.spl, top - 3, iPk);
      summary.f6 = crossing(freq, out.spl, top - 6, iPk);
      summary.f10 = crossing(freq, out.spl, top - 10, iPk);
    }
  }

  return {
    freq,
    spl: out.spl,
    phaseDeg: out.phase,
    groupDelayMs: out.gd,
    acousticImpedance: line ? { resistance: out.zaR!, reactance: out.zaX!, area_cm2: ((air.rho * air.c) / line.zaRef) * 1e4 } : null,
    excursionMm: out.x,
    coneMotion: motionOf(freq, out.x, d.mms),
    prExcursionMm: out.xpr,
    prGroups: prModels
      ? prModels.map((g, k) => ({ excursionMm: out.xprGroups![k]!, xmax_mm: g.m.xmax === null ? null : g.m.xmax * 1000, motion: motionOf(freq, out.xprGroups![k]!, g.m.mmp) }))
      : bp && out.xprGroups
        ? [
            ...bp.frontPrs.map((g) => ({ chamber: "front" as const, g })),
            ...bp.rearPrs.map((g) => ({ chamber: "rear" as const, g })),
          ].map(({ chamber, g }, k) => ({ chamber, excursionMm: out.xprGroups![k]!, xmax_mm: g.m.xmax === null ? null : g.m.xmax * 1000, motion: motionOf(freq, out.xprGroups![k]!, g.m.mmp) }))
        : null,
    portVelocity: out.vport,
    rearPortVelocity: out.vport2,
    boxPressurePa: out.pbox,
    frontChamberPressurePa: out.pfront,
    impedanceOhm: out.zmag,
    impedancePhaseDeg: out.zph,
    parts: out.parts,
    splSideBySide: out.splSide,
    maxPowerW: out.pmax,
    maxSpl: out.splmax,
    ampAtMax: { volts: out.ampV, amps: out.ampI, watts: out.ampW },
    limitedBy,
    ampLimitBy,
    ceilings,
    ...(programSpl ? { programSpl } : {}),
    ...(coilAtMax ? { coilAtMax } : {}),
    ...(powerOut ? { power: powerOut } : {}),
    ...(parts ? { coilParts: parts } : {}),
    airHd2: out.airHd2,
    airHd2AtMax: out.airMax,
    airModel: airOpt ? (line ? "path" : "spring") : null,
    airCompression: out.airC,
    summary,
  };
}

/**
 * Walking down from the loudest point, the frequency where the response first
 * falls below `level` (log-interpolated). Null if it never reaches `level`.
 * Starting at the peak keeps voice-coil inductance roll-off at the top from
 * hiding the bass corner.
 */
function crossing(freq: Float64Array, spl: Float64Array, level: number, iStart?: number): number | null {
  let i = 0;
  if (iStart !== undefined) i = iStart;
  else for (let k = 1; k < spl.length; k++) if (spl[k]! > spl[i]!) i = k;
  if (spl[i]! < level) return null;
  while (i > 0 && spl[i - 1]! >= level) i--;
  if (i === 0) return freq[0]!;
  const f1 = Math.log(freq[i - 1]!);
  const f2 = Math.log(freq[i]!);
  const t = (level - spl[i - 1]!) / (spl[i]! - spl[i - 1]!);
  return Math.exp(f1 + t * (f2 - f1));
}


/** Coming up from the lowest frequency, where the response first reaches `level`. */
function crossingUp(freq: Float64Array, spl: Float64Array, level: number): number | null {
  if (spl[0]! >= level) return freq[0]!;
  for (let i = 1; i < spl.length; i++) {
    if (spl[i]! >= level) {
      const t = (level - spl[i - 1]!) / (spl[i]! - spl[i - 1]!);
      return Math.exp(Math.log(freq[i - 1]!) + t * (Math.log(freq[i]!) - Math.log(freq[i - 1]!)));
    }
  }
  return null;
}

/** Walking up from the loudest point, where the response first falls below `level`. */
function crossingHigh(freq: Float64Array, spl: Float64Array, level: number): number | null {
  let i = 0;
  for (let k = 1; k < spl.length; k++) if (spl[k]! > spl[i]!) i = k;
  if (spl[i]! < level) return null;
  while (i < spl.length - 1 && spl[i + 1]! >= level) i++;
  if (i === spl.length - 1) return null;
  const f1 = Math.log(freq[i]!);
  const f2 = Math.log(freq[i + 1]!);
  const t = (level - spl[i]!) / (spl[i + 1]! - spl[i]!);
  return Math.exp(f1 + t * (f2 - f1));
}

interface ChamberElements {
  cab: number;
  /** Absorption resistance in series with the air spring. */
  rab: number;
  /** Leakage resistance to the outside (Infinity = none). */
  ral: number;
}

interface PortElements {
  map: number; // acoustic mass of one port
  rap: number; // loss resistance of one port
  count: number;
  area: number; // m², one port, where its air speed is judged (the mouths when flared at both ends)
  /** The port as a short pipe (portModel "pipe"), for ports that open to the outside. */
  pipe?: ReturnType<typeof portPipe>;
  /** A pipe between the two chambers (a series box's rear port): its admittances, one port. */
  between?: (w: number) => { y11: Complex; y12: Complex; y22: Complex };
}

/**
 * A port as a pipe between two chambers, with its loss resistance at the near end: the
 * admittances relating the flows into each end to the two pressures (y12 couples them).
 */
function pipeBetween(p: PortInput, ec: number, rap: number, air: Air) {
  const L = portEffectiveLength(p, ec);
  const zc = (air.rho * air.c) / portArea(p);
  return (w: number) => {
    const kl = (w / air.c) * L;
    const c = Math.cos(kl);
    const sn = Math.sin(kl);
    // ABCD = [1 rap; 0 1] · [c, j·zc·s; j·s/zc, c]
    const A = cx(c, (rap * sn) / zc);
    const B = cx(rap * c, zc * sn);
    return { y11: div(cx(c), B), y12: scale(inv(B), -1), y22: div(A, B) };
  };
}

/**
 * Two-chamber network for bandpass boxes, solved by nodal analysis with the
 * outside air as reference. The driver bank pushes volume velocity U from the
 * rear chamber into the front one; each chamber has an air spring (with
 * absorption), leakage to the outside and optional ports.
 */
/** A bandpass chamber's opening: a port, or groups of passive radiators. */
type Vent =
  | { kind: "port"; port: PortElements }
  | { kind: "pr"; groups: { m: PassiveRadiatorModel; count: number }[] };

function bandpassNetwork(
  box: BandpassInput,
  d: ReturnType<typeof driverModel>,
  n: number,
  air: Air,
  summary: SimulationResult["summary"],
  pipes = false,
  leaksAbsorbed = false,
) {
  const ec = box.endCorrection ?? DEFAULT_END_CORRECTION;
  const series = box.rearPortTo === "front";
  // As pipes (like a vented box's with portModel "pipe"), when asked: ports that open to the
  // outside end in their radiation load; a series box's rear port joins the two chambers.
  const portOf = (p: PortInput, count: number, fRef: number, qp: number, outside: boolean): PortElements => {
    const map = portAcousticMass(p, ec, air);
    // Air speed is judged where it leaves: the mouths of a port flared at both ends (as for a vented box).
    const area = portFlare(p).ends === 2 ? portMouthArea(p) : portArea(p);
    const rap = Number.isFinite(qp) ? (2 * Math.PI * fRef * map) / qp : 0;
    const pipe = pipes && outside ? portPipe(p, ec, air) : undefined;
    const between = pipes && !outside ? pipeBetween(p, ec, rap, air) : undefined;
    return { map, rap, count, area, pipe, between };
  };
  const hasPrs = (c: BandpassChamber) => (c.prs?.length ?? 0) > 0;
  /** Tuning of a chamber's opening: Helmholtz for a port, PR mass against the air spring for PRs. */
  const tuningOf = (c: BandpassChamber) =>
    hasPrs(c)
      ? c.prs!.length === 1
        ? prFb(c.vb_l, c.prs![0]!.pr, c.prs![0]!.count, c.prs![0]!.addedMass_g ?? 0, air)
        : prGroupsFb(c.vb_l, c.prs!, air)
      : ventedFb(c.vb_l, c.port!, c.portCount ?? 1, ec, air);
  const ventOf = (c: BandpassChamber, fRef: number, outside = true): Vent =>
    hasPrs(c)
      ? { kind: "pr", groups: c.prs!.map((g) => ({ m: passiveRadiatorModel(g.pr, g.addedMass_g ?? 0, air), count: g.count })) }
      : { kind: "port", port: portOf(c.port!, c.portCount ?? 1, fRef, finiteOr(c.qp, DEFAULT_LOSSES.qp), outside) };
  const chamberOf = (c: BandpassChamber, fRef: number): ChamberElements => {
    const cab = boxCompliance(c.vb_l, air);
    const w = 2 * Math.PI * fRef;
    const ql = finiteOr(c.ql, DEFAULT_LOSSES.ql);
    const qa = finiteOr(c.qa, DEFAULT_LOSSES.qa);
    return {
      cab,
      rab: Number.isFinite(qa) ? 1 / (qa * w * cab) : 0,
      ral: Number.isFinite(ql) ? ql / (w * cab) : Infinity,
    };
  };

  if (!box.front.port && !hasPrs(box.front)) throw new Error("A bandpass front chamber needs a port or passive radiators");

  // Tunings: each chamber with its own opening. A closed rear chamber is referred to
  // the driver's resonance in that volume (like a sealed box's fc).
  const fFront = tuningOf(box.front);
  summary.fb = fFront;
  const rearOpen = !!box.rear.port || hasPrs(box.rear);
  let fRear: number;
  if (rearOpen) {
    fRear = tuningOf(box.rear);
    summary.fbRear = fRear;
  } else {
    const alpha = (d.cms * d.sd * d.sd) / boxCompliance(box.rear.vb_l, air);
    fRear = (1 / (2 * Math.PI * Math.sqrt(d.mms * d.cms))) * Math.sqrt(1 + n * alpha);
    summary.fc = fRear;
  }

  const F = chamberOf(box.front, fFront);
  const R = chamberOf(box.rear, fRear);
  const frontVent = ventOf(box.front, fFront);
  if (box.front.port) {
    const ends = portFlare(box.front.port).ends === 2;
    summary.portVelocityAt = ends ? "ends" : "throat";
    if (ends) summary.portThroatRatio = portMouthArea(box.front.port) / portArea(box.front.port);
  }
  const rearVent = rearOpen ? ventOf(box.rear, fRear, !series) : null;

  // Leakage between the chambers, referred to the driver like WinISD's Qiclfr:
  // R = Q / (ωs·Cas), with ωs the free-air resonance and Cas = Cms·Sd².
  const qicl = finiteOr(box.qicl, 100);
  const ricl = Number.isFinite(qicl) ? (qicl * Math.sqrt(d.mms * d.cms)) / (d.cms * d.sd * d.sd) : Infinity;
  const yIcl = Number.isFinite(ricl) ? cx(1 / ricl) : cx(0);

  /** Acoustic impedance of one PR (mass, suspension and damping referred to its Sd). */
  const zPrEach = (m: PassiveRadiatorModel, w: number) => {
    const s2 = m.sd * m.sd;
    return cx(m.rmp / s2, (w * m.mmp - 1 / (w * m.cmp)) / s2);
  };
  const zVentTotal = (v: Vent, w: number): Complex =>
    v.kind === "port"
      ? scale(v.port.pipe ? add(cx(v.port.rap), v.port.pipe(w).zIn) : cx(v.port.rap, w * v.port.map), 1 / v.port.count)
      : parallel(...v.groups.map((g) => scale(zPrEach(g.m, w), 1 / g.count)))!;
  const zAirOf = (c: ChamberElements, w: number) => cx(c.rab, -1 / (w * c.cab));
  const yChamber = (c: ChamberElements, w: number) => {
    let y = inv(zAirOf(c, w));
    if (Number.isFinite(c.ral)) y = add(y, cx(1 / c.ral));
    return y;
  };

  /**
   * Per-element flows through a vent for a pressure difference dp: per port (in from the
   * chamber, and out of its far end, which differ for a pipe), or per PR of each group.
   */
  const ventFlows = (v: Vent, dp: Complex, w: number) => {
    if (v.kind === "pr") return { port: cx(0), portOut: cx(0), prs: v.groups.map((g) => div(dp, zPrEach(g.m, w))) };
    const port = scale(div(dp, zVentTotal(v, w)), 1 / v.port.count);
    return { port, portOut: v.port.pipe ? mul(port, v.port.pipe(w).outPerIn) : port, prs: [] as Complex[] };
  };

  /** Nodal admittances of the chambers, their vents and the leak between them (cones not included). */
  const nodal = (w: number) => {
    let aF = add(add(yChamber(F, w), inv(zVentTotal(frontVent, w))), yIcl);
    let aR = add(yChamber(R, w), yIcl);
    let m = scale(yIcl, -1);
    if (rearVent) {
      const between = rearVent.kind === "port" ? rearVent.port.between : undefined;
      if (series && between) {
        const y = between(w);
        const k = rearVent.kind === "port" ? rearVent.port.count : 1;
        aR = add(aR, scale(y.y11, k));
        aF = add(aF, scale(y.y22, k));
        m = add(m, scale(y.y12, k));
      } else if (series) {
        const yI = inv(zVentTotal(rearVent, w));
        aR = add(aR, yI);
        aF = add(aF, yI);
        m = sub(m, yI);
      } else aR = add(aR, inv(zVentTotal(rearVent, w)));
    }
    return { aF, aR, m };
  };

  return {
    /** The port of each chamber (null when that chamber has PRs or is closed). */
    front: frontVent.kind === "port" ? frontVent.port : null,
    rear: rearVent?.kind === "port" ? rearVent.port : null,
    /** PR groups of each chamber (empty when it has a port or is closed). */
    frontPrs: frontVent.kind === "pr" ? frontVent.groups : [],
    rearPrs: rearVent?.kind === "pr" ? rearVent.groups : [],
    /** Chamber pressures for a unit total cone volume velocity (rear → front). */
    solve(w: number) {
      // Nodal equations, a symmetric 2 × 2: [aF m; m aR] [pF; pR] = [1; −1].
      const { aF, aR, m } = nodal(w);
      const det = sub(mul(aF, aR), mul(m, m));
      const pF = div(add(aR, m), det);
      const pR = div(scale(add(aF, m), -1), det);
      return { pF, pR };
    },
    /**
     * Air distortion: radiated volume velocity at w from pressure sources pnlF, pnlR in series
     * with each chamber's air spring, the amplifier silent (zd: all cones as one passive branch
     * between the chambers).
     */
    harmonic(w: number, zd: Complex, pnlF: Complex, pnlR: Complex) {
      const yd = inv(zd);
      const e = nodal(w);
      const aF = add(e.aF, yd);
      const aR = add(e.aR, yd);
      const m = sub(e.m, yd);
      const iF = div(pnlF, zAirOf(F, w));
      const iR = div(pnlR, zAirOf(R, w));
      const det = sub(mul(aF, aR), mul(m, m));
      const pF = div(sub(mul(iF, aR), mul(m, iR)), det);
      const pR = div(sub(mul(aF, iR), mul(m, iF)), det);
      // flows() counts each air spring's flow as p / zAir; the sources take their share back.
      return add(this.flows(w, pF, pR).radiated, add(iF, iR));
    },
    /** Flows (per unit cone volume velocity) given the unit chamber pressures. */
    flows(w: number, pF: Complex, pR: Complex) {
      // Air leaving the system = −(rate of compression of both air springs), plus, for ports
      // as pipes, what the air in the pipe itself takes up or gives back.
      let radiated = scale(add(div(pF, zAirOf(F, w)), div(pR, zAirOf(R, w))), -1);
      const f = ventFlows(frontVent, pF, w);
      const between = rearVent?.kind === "port" ? rearVent.port.between : undefined;
      let r = rearVent ? ventFlows(rearVent, series ? sub(pR, pF) : pR, w) : { port: cx(0), portOut: cx(0), prs: [] as Complex[] };
      if (between) {
        // In from the rear chamber, and out into the front one.
        const y = between(w);
        r = { port: add(mul(y.y11, pR), mul(y.y12, pF)), portOut: scale(add(mul(y.y12, pR), mul(y.y22, pF)), -1), prs: [] };
      }
      // A pipe holds air of its own, so what leaves it differs from what enters (also between chambers).
      if (frontVent.kind === "port") radiated = add(radiated, scale(sub(f.portOut, f.port), frontVent.port.count));
      if (rearVent?.kind === "port") radiated = add(radiated, scale(sub(r.portOut, r.port), rearVent.port.count));
      // Leaks as a pure loss (like Hornresp): what escapes through them isn't heard.
      if (leaksAbsorbed) radiated = sub(sub(radiated, scale(pF, 1 / F.ral)), scale(pR, 1 / R.ral));
      return {
        radiated,
        frontPortEach: f.port,
        rearPortEach: r.port,
        frontPortOutEach: f.portOut,
        rearPortOutEach: r.portOut,
        frontPrEach: f.prs,
        rearPrEach: r.prs,
        /** What leaves the rear chamber to the outside (6th order, parallel), null otherwise. */
        rearOut: rearVent && !series ? (rearVent.kind === "port" ? scale(r.portOut, rearVent.port.count) : r.prs.reduce((a, q, k) => add(a, scale(q, rearVent.groups[k]!.count)), cx(0))) : null,
      };
    },
  };
}

export interface LineProfile {
  f: number;
  /** Points from the closed end (or a horn's throat) to the mouth, then through a port. */
  points: {
    x_cm: number;
    area_cm2: number;
    /** Sound pressure level inside the line (dB re 20 µPa, RMS). */
    spl_db: number;
    /** Peak air speed (m/s): volume velocity over the area. */
    velocity_ms: number;
    port: boolean;
  }[];
  /** Line length (cm), without a port. */
  length_cm: number;
  /** Peak one-way cone excursion at this frequency (mm), as on the excursion chart. */
  excursion_mm: number;
}

/**
 * Pressure and air speed along a transmission line or horn at one frequency, at the drive in
 * `opts` (filters and EQ included): the standing waves inside, where stuffing works hardest
 * (high air speed) and where the pressure peaks.
 */
export function lineProfile(driverIn: DriverInput, line: LineInput, f: number, opts: SimulationOptions = {}): LineProfile {
  const air = opts.air ?? STANDARD_AIR;
  const r = simulate(driverIn, line, { ...opts, fMin: f, fMax: f * 1.0001, points: 2 });
  const base = driverModel(driverIn, air);
  const d = opts.isobaric ? isobaricPair(base, opts.isobaric.coils) : base;
  const n = opts.drivers ?? 1;
  const w = 2 * Math.PI * f;
  const x = r.excursionMm[0]! / 1000; // peak, per driver
  const uPeak = n * d.sd * w * x; // all the cones together
  const net = lineNetwork(line, air);
  const pts = net.profile(w).map((pt) => {
    const pPeak = Math.hypot(pt.p.re, pt.p.im) * uPeak;
    return {
      x_cm: pt.x * 100,
      area_cm2: pt.area * 1e4,
      spl_db: 20 * Math.log10(Math.max(pPeak / Math.SQRT2, 1e-9) / 2e-5),
      velocity_ms: pt.area > 0 ? (Math.hypot(pt.u.re, pt.u.im) * uPeak) / pt.area : 0,
      port: pt.port,
    };
  });
  return { f, points: pts, length_cm: net.length_m * 100, excursion_mm: x * 1000 };
}

/** The impedance's peak near a resonance (fs/3 … 3·fs), Hz: the highest point, refined on a parabola in log f. */
export function impedancePeak(freq: ArrayLike<number>, zmag: ArrayLike<number>, fs: number): number | null {
  let k = -1;
  for (let i = 1; i < freq.length - 1; i++) {
    const f = freq[i]!;
    if (f < fs / 3 || f > 3 * fs || !Number.isFinite(zmag[i]!)) continue;
    if (k < 0 || zmag[i]! > zmag[k]!) k = i;
  }
  if (k < 1 || !(zmag[k]! >= zmag[k - 1]!) || !(zmag[k]! >= zmag[k + 1]!)) return null;
  const x0 = Math.log(freq[k - 1]!), x1 = Math.log(freq[k]!), x2 = Math.log(freq[k + 1]!);
  const y0 = zmag[k - 1]!, y1 = zmag[k]!, y2 = zmag[k + 1]!;
  const den = (x0 - x1) * (x0 - x2) * (x1 - x2);
  const a = (x2 * (y1 - y0) + x1 * (y0 - y2) + x0 * (y2 - y1)) / den;
  const b = (x2 * x2 * (y0 - y1) + x1 * x1 * (y2 - y0) + x0 * x0 * (y1 - y2)) / den;
  return a < 0 ? Math.exp(Math.min(x2, Math.max(x0, -b / (2 * a)))) : freq[k]!;
}
