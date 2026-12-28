/**
 * The whole speaker: each way's response (its box sim joined to the maker's FRD, or its files),
 * through its passive network, level and polarity, placed on the baffle and summed at the
 * listening point. Also what the amplifier sees, dips near the crossovers, and why a way can't
 * be worked out. The maths is in the engine (sources.ts, circuit/, system.ts); this file picks
 * the inputs from the project.
 */
import {
  baffleStepFrequency,
  baffleTransfer,
  CircuitError,
  deepDips,
  defaultSpliceHz,
  estimatedOffsetMm,
  interpLog,
  excursionPeak,
  ladder,
  ladderNetlist,
  ladderTwoPort,
  simulate,
  minimumPhase,
  simFrdGrid,
  simulatedFrd,
  solveCircuit,
  spliceSource,
  sumWays,
  toHalfSpace,
  joinImpedance,
  zPhaseFromMagnitude,
  type Complex,
  type Curve,
  type EnclosureInput,
  type FileResponse,
  type Listening,
  type MeasuredOn,
  type PlacedDriver,
  type WayInput,
  type Part,
  eqResponse,
  highPassResponse,
  lowPassResponse,
} from "@sbg/engine";
import { dspFiltersFor } from "./dspExport.ts";
import { actingFactor, baffleGeometry, builtVbOf, driverInputOf, dvcFactors, enclosureOf, enclosureOptsOf, heatedCoilOpts, lossesFor, peakFloorOf, simOptionsOf, solveDriver } from "./sim.ts";
import { allWays, canonical, speakerDesign, wayName, type WayRole, type WayXo } from "./speaker.ts";
import { placements, type Placement } from "./placement.ts";

export { placements, type Placement };
import type { AppState } from "./state.ts";

/** The drive the System charts use (as the files makers publish): 2.83 V. */
export const SYSTEM_VOLTS = 2.83;

const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;
const polar = (db: number, phDeg: number): Complex => {
  const m = 10 ** (db / 20);
  return { re: m * Math.cos(rad(phDeg)), im: m * Math.sin(rad(phDeg)) };
};
const mul = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const scale = (a: Complex, k: number): Complex => ({ re: a.re * k, im: a.im * k });
const inv = (a: Complex): Complex => {
  const d = a.re * a.re + a.im * a.im;
  return { re: a.re / d, im: -a.im / d };
};

export interface WayResult {
  id: string;
  role: WayRole;
  name: string;
  /** The way at the listening point (network, level, polarity, placement), or null when it couldn't be worked out. */
  h: Complex[] | null;
  /** One driver's response before the network (2.83 V across the bank), on the speaker's baffle: the "before the crossover" curve. */
  source: Complex[] | null;
  /** How much louder the way plays at the listening point than one of its drivers (×, per frequency): two or more drivers only. */
  bankGain?: number[];
  /** What the way's network presents to the amplifier. */
  zin: Complex[] | null;
  /** The network's voltage transfer to the driver(s), from the amplifier's open-circuit voltage (Rg included). */
  transfer: Complex[] | null;
  /** What the driver(s) get from the amplifier input: the input filters, the network, level and polarity (System's Filter chart). */
  filter: Complex[] | null;
  /** Above this the way runs on the box model alone (no FRD loaded): "no data" band. */
  noDataAboveHz: number | null;
  /** Below this a file-only way has no data (its file starts there). */
  noDataBelowHz: number | null;
  spliceHz: number | null;
  /** Why the way can't be simulated, if it can't. */
  problem: string | null;
  /** The acoustic offset used (mm) and whether it's estimated. */
  offset_mm: number;
  offsetEstimated: boolean;
  placement: Placement;
  /** The driver bank's impedance before the network (for sizing a starting network). */
  zBank: Complex[] | null;
  /** The driver's Fs (Hz) and cone area (cm²), when known. */
  fs: number | null;
  sd_cm2: number;
  /** Left out of the sum (System's mute). */
  muted?: boolean;
}

export interface SpeakerResult {
  f: number[];
  /** The summed response at the listening point (2.83 V), or null with no usable way. */
  sum: Complex[] | null;
  ways: WayResult[];
  /** What the amplifier sees: every way's network in parallel. */
  zin: Complex[] | null;
  /** Sums at vertical angles (degrees, + = above), when asked for. */
  angles: { deg: number; sum: Complex[] }[];
  /** Where neighbouring ways cross (Hz), lowest first. */
  crossings: number[];
  /** Dips within an octave of a crossing: > 10 dB under the louder way, or > 6 dB under the sum around it. */
  dips: { hz: number; db: number }[];
  listening: Listening;
  /** The baffle the ways sit on (cm): the woofer box's front, or as typed. */
  baffle: { width_cm: number; height_cm: number };
  /** What was summed: each usable way's input (its response on axis before the path to the listener) and its index in `ways`. */
  inputs: { input: WayInput; way: number }[];
  /**
   * The baffle step of the lowest way where it sits on the front (Hz), as Listening shows it; null
   * when it can't be worked out. Worked out here so it runs with the sum (in Checks' worker, #1304).
   */
  stepHz: number | null;
}

export interface SpeakerSimOptions {
  /** A file's curve by id (its original text parsed, or its packed copy). */
  file: (id: string) => Curve | null;
  /** Ways left out of the sum (Mute/Solo): their ids. */
  silent?: ReadonlySet<string>;
  /** Vertical angles to sum too (degrees). */
  angles?: number[];
}

/**
 * A file's curve onto the grid: magnitude interpolated, and beyond its ends continued at the file's own
 * slope there, as VituixCAD 3 does (a least-squares fit over the last third of an octave at the bottom
 * and the last octave at the top, which reproduces its extrapolation within 0.4 dB/octave on Dayton's
 * ND25FA-4 and DS90-8 files). The slope never makes the level rise away from the file: 0 to 48 dB/octave.
 */
function fileOnGrid(c: FileResponse, grid: readonly number[]): { db: number[]; phaseDeg: number[] | null; lo: number; hi: number } {
  const lo = c.f[0]!;
  const hi = c.f[c.f.length - 1]!;
  const inside = Array.from(interpLog(c.f, c.db, grid));
  const sLo = Math.min(48, Math.max(0, endSlope(c, lo, lo * 2 ** (1 / 3))));
  const sHi = Math.min(48, Math.max(0, -endSlope(c, hi / 2, hi)));
  const db = grid.map((f, i) => (f < lo ? c.db[0]! - sLo * Math.log2(lo / f) : f > hi ? c.db[c.db.length - 1]! - sHi * Math.log2(f / hi) : inside[i]!));
  const phaseDeg = c.phaseDeg ? Array.from(interpLog(c.f, unwrapDeg(c.phaseDeg), grid)) : null;
  return { db, phaseDeg, lo, hi };
}

/** The file's slope (dB/octave) between two frequencies: a least-squares line through its points there (at least two). */
export function endSlope(c: Pick<FileResponse, "f" | "db">, from: number, to: number): number {
  let idx = c.f.map((_, i) => i).filter((i) => c.f[i]! >= from * 0.9999 && c.f[i]! <= to * 1.0001);
  if (idx.length < 2) idx = from <= c.f[0]! ? [0, 1] : [c.f.length - 2, c.f.length - 1];
  const x = idx.map((i) => Math.log2(c.f[i]!));
  const y = idx.map((i) => c.db[i]!);
  const mx = x.reduce((a, b) => a + b, 0) / x.length;
  const my = y.reduce((a, b) => a + b, 0) / y.length;
  let num = 0;
  let den = 0;
  x.forEach((v, k) => {
    num += (v - mx) * (y[k]! - my);
    den += (v - mx) ** 2;
  });
  return den > 0 ? num / den : 0;
}

function unwrapDeg(p: readonly number[]): number[] {
  const out: number[] = [];
  let off = 0;
  p.forEach((d, i) => {
    if (i > 0) {
      const step = d + off - out[i - 1]!;
      off -= 360 * Math.round(step / 360);
    }
    out.push(d + off);
  });
  return out;
}

const measuredOnOf = (m: WayXo["source"]["measuredOn"]): MeasuredOn => m;

/**
 * The share of a shared box (2.5-way) each way's drivers act in: cone area × driver count over the
 * box's total. Both woofers below the ".5" low-pass move together, so each sees its share of the air,
 * not the whole box (two equal woofers in 20 L each act as if in 10 L). Above the ".5" low-pass the
 * coupling isn't solved (V1.1); against a coupled two-woofer model this is within 0.06 dB, excursion
 * within 4 % of its peak and impedance within 1 %. 1 for a way with a box of its own.
 */
export function sharedBoxShares(s: AppState): number[] {
  const xo = s.speaker.ways ?? [];
  const views = allWays(s);
  const hostOf = xo.map((w, i) => {
    const h = w.sharesBoxWith ? xo.findIndex((x) => x.id === w.sharesBoxWith) : -1;
    return h >= 0 ? h : i;
  });
  const weight = views.map((v, i) => {
    const solved = solveDriver(v);
    const sd = solved.missing.length ? 0 : driverInputOf(v, solved).sd_cm2;
    return hostOf.some((h, j) => h !== j && (h === i || h === hostOf[i])) ? sd * Math.max(1, v.drivers) : 0;
  });
  return views.map((_, i) => {
    const total = weight.reduce((a, w, j) => (hostOf[j] === hostOf[i] ? a + w : a), 0);
    return total > 0 && weight[i]! > 0 ? weight[i]! / total : 1;
  });
}

/** A way's share of a shared box: its part of the air and of the ports or passive radiators, so the tuning stays the box's. */
function shareOf(e: EnclosureInput, k: number): EnclosureInput {
  if (k === 1) return e;
  switch (e.kind) {
    case "sealed":
      return { ...e, vb_l: e.vb_l * k };
    case "infinite-baffle":
      return e.rear_l === undefined ? e : { ...e, rear_l: e.rear_l * k };
    case "vented":
      return { ...e, vb_l: e.vb_l * k, portCount: (e.portCount ?? 1) * k };
    case "passive-radiator":
      return { ...e, vb_l: e.vb_l * k, prCount: (e.prCount ?? 1) * k, ...(e.extraPrs ? { extraPrs: e.extraPrs.map((g) => ({ ...g, count: g.count * k })) } : {}) };
    default:
      return e;
  }
}

/** The high-pass and EQ in front of the amplifier for one way (its box in the speaker's EQ), on the grid; null with none. */
export function inputFilter(v: AppState, designId: string, f: readonly number[]): Complex[] | null {
  const { hp, eq, lp } = dspFiltersFor(v, designId);
  if (!hp && !lp && eq.length === 0) return null;
  return f.map((fr) => {
    const h = hp ? highPassResponse(hp, fr) : { re: 1, im: 0 };
    const z = lp ? mul(h, lowPassResponse(lp, fr)) : h;
    return eq.length ? mul(z, eqResponse(eq, fr)) : z;
  });
}

/** Simulate every way and the sum. */
export function simulateSpeaker(s0: AppState, opts: SpeakerSimOptions): SpeakerResult {
  const s = canonical(s0);
  const f = simFrdGrid();
  const xo = s.speaker.ways ?? [];
  const views = allWays(s);
  const solved = views.map((v) => solveDriver(v));
  const sd = views.map((v, i) => (solved[i]!.missing.length ? 50 : driverInputOf(v, solved[i]!).sd_cm2));
  const shares = sharedBoxShares(s);
  // The speaker's front: the woofer box's front when the baffle follows the box (as the Baffle step does), else as typed.
  const g = baffleGeometry(views[0]!);
  const baffleCm = g ? { width_cm: Math.round(g.width * 1000) / 10, height_cm: Math.round(g.height * 1000) / 10 } : { width_cm: s.baffle.width_cm, height_cm: Math.round(s.baffle.height_cm * 100) / 100 };
  const places = placements(s, sd, baffleCm);
  const top = places.reduce((a, p, i) => (i === 0 || p.y_cm < a.y_cm ? p : a), places[0]!);
  const highest = places[places.length - 1] ?? top;
  const listening: Listening = {
    distance_m: s.speaker.listening.distance_m ?? 2,
    x_cm: s.speaker.listening.x_cm ?? baffleCm.width_cm / 2,
    // Default listening axis: on the highest way (the tweeter), as most designs are measured.
    y_cm: s.speaker.listening.y_cm ?? highest.y_cm,
  };

  const ways: WayResult[] = views.map((v, i) => {
    const x = xo[i]!;
    const base: WayResult = {
      id: x.id,
      role: x.role,
      name: wayName(s, i),
      h: null,
      source: null,
      zin: null,
      transfer: null,
      filter: null,
      noDataAboveHz: null,
      noDataBelowHz: null,
      spliceHz: null,
      problem: null,
      offset_mm: x.offset_mm ?? 0,
      offsetEstimated: x.offset_mm === null,
      placement: places[i]!,
      zBank: null,
      fs: v.ts.fs ?? null,
      sd_cm2: sd[i]!,
    };
    const n = v.drivers;
    const parallel = v.wiring !== "series";
    const canSim = solved[i]!.missing.length === 0;
    const frd = x.source.frd ? opts.file(x.source.frd) : null;
    const zma = x.source.zma ? opts.file(x.source.zma) : null;
    const sdHere = sd[i]!;

    // 1. One driver's response (dB and phase at 2.83 V across the bank, divided between its drivers), and the bank's impedance.
    let db: number[];
    let ph: number[];
    let zBank: Complex[] | null = null;
    let sim: ReturnType<typeof simulatedFrd> | null = null;
    // The same with the coil heated by the drive, or at a fixed temperature (#1662, #1850): what the heat changes is added to the way's
    // level and impedance, whether they are simulated or from a file (files are measured cold).
    let hot: ReturnType<typeof simulatedFrd> | null = null;
    let horn = false;
    if (canSim) {
      const hostIdx = x.sharesBoxWith ? xo.findIndex((w) => w.id === x.sharesBoxWith) : -1;
      const boxView = hostIdx >= 0 ? views[hostIdx]! : v;
      const d = speakerDesign(boxView, hostIdx >= 0 ? xo[hostIdx]!.inSpeaker : x.inSpeaker);
      if (d) {
        horn = d.kind === "line" && (d.end === "horn" || d.end === "tapped");
        const vb = builtVbOf(boxView, d) * actingFactor(boxView, d);
        try {
          const drv = driverInputOf(v, solved[i]!);
          const box = shareOf(enclosureOf(d, vb, lossesFor(boxView, d), boxView.volume.wall_mm, boxView.volume, enclosureOptsOf(boxView)), shares[i]!);
          const { eq } = dspFiltersFor(v, speakerDesign(v, x.inSpeaker)?.id ?? "");
          // A fixed hot coil is treated as a heated one (#1850): the cold way first, then what the heat changes.
          const { coilTemp_C: fixed_C, ...simOpts } = simOptionsOf(v, true);
          sim = simulatedFrd(drv, box, simOpts, null, "asSet");
          const heat = fixed_C !== undefined ? { coilTemp_C: fixed_C } : heatedCoilOpts(v, drv, box, eq, 10 ** (x.level_db / 20));
          if (heat.coilTemp_C !== undefined) hot = simulatedFrd(drv, box, { ...simOpts, ...heat }, null, "asSet");
        } catch {
          sim = null;
          hot = null;
        }
      }
    }
    const perDriverDb = -20 * Math.log10(n);
    if (x.source.kind === "sim") {
      if (!sim) return { ...base, problem: canSim ? "No box is on for this way." : "Enter enough driver parameters to simulate this way." };
      const splice = x.source.splice_hz ?? Math.round(defaultSpliceHz(sdHere));
      base.spliceHz = splice;
      if (frd) {
        const sheet = toHalfSpace({ f: frd.f, db: frd.v, ...(frd.phase ? { phaseDeg: frd.phase } : {}) }, measuredOnOf(x.source.measuredOn), sdHere);
        const j = spliceSource({ sim: { f, db: sim.response.v, phaseDeg: sim.response.phase }, sheet, spliceHz: splice, simPhase: !horn });
        db = j.db;
        ph = j.phaseDeg;
      } else {
        db = sim.response.v;
        ph = sim.response.phase;
        base.noDataAboveHz = splice;
      }
      db = db.map((x) => x + perDriverDb);
    } else {
      if (!frd) return { ...base, problem: "Load the way's FRD." };
      const c = fileOnGrid(toHalfSpace({ f: frd.f, db: frd.v, ...(frd.phase ? { phaseDeg: frd.phase } : {}) }, measuredOnOf(x.source.measuredOn), sdHere), f);
      // A file is one driver at its drive: per driver per volt across the bank, series banks share the volts.
      db = c.db.map((v) => v + (parallel ? 0 : perDriverDb));
      ph = x.source.phase !== "minimum" && c.phaseDeg ? c.phaseDeg : Array.from(minimumPhase(f, db, f), deg);
      if (c.lo > f[0]! * 1.01) base.noDataBelowHz = c.lo;
      if (c.hi < f[f.length - 1]! / 1.01) base.noDataAboveHz = c.hi;
    }
    if (sim) zBank = sim.impedance.v.map((m, k) => scale(polar(0, sim!.impedance.phase[k]!), m));
    if (zma) {
      // The file is one driver's coil(s) as its T/S were entered: wire it as the simulation does
      // (the DVC wiring, an isobaric pair's coils), then the bank (#1590).
      const coils = dvcFactors(v).re * (v.isobaric ? (v.isoCoils === "series" ? 2 : 0.5) : 1);
      const bankOhm = (o: number) => (parallel ? (o * coils) / n : o * coils * n);
      const file = { f: zma.f, ohm: zma.v.map(bankOhm), ...(zma.phase ? { phaseDeg: zma.phase } : {}) };
      if (zBank && canSim) {
        const fs = v.ts.fs ?? 50;
        const simZ = { f, ohm: zBank.map((z) => Math.hypot(z.re, z.im)), phaseDeg: zBank.map((z) => deg(Math.atan2(z.im, z.re))) };
        const j = joinImpedance(simZ, file, 3 * fs);
        zBank = j.ohm.map((m, k) => scale(polar(0, j.phaseDeg[k]!), m));
      } else {
        const m = Array.from(interpLog(file.f, file.ohm, f));
        // A ZMA with no phase column: its minimum phase, as joinImpedance gives it above the join (#1130).
        const p = file.phaseDeg ? Array.from(interpLog(file.f, file.phaseDeg, f)) : zPhaseFromMagnitude(file.f, file.ohm, f);
        zBank = m.map((o, k) => scale(polar(0, p[k]!), o));
      }
    }
    if (!zBank) {
      // Neither a simulation nor a ZMA: a resistive load at the nominal impedance (said on the way's card).
      const r = v.ts.re ?? 6;
      zBank = f.map(() => ({ re: parallel ? r / n : r * n, im: 0 }));
      base.problem = "No impedance (load the ZMA): the network is worked out into a plain resistor.";
    }

    if (sim && hot) {
      const zOf = (r: NonNullable<typeof sim>, k: number) => scale(polar(0, r.impedance.phase![k]!), r.impedance.v[k]!);
      const zHot = zBank.map((z, k) => {
        const a = zOf(sim!, k), b = zOf(hot!, k);
        return { re: z.re + b.re - a.re, im: z.im + b.im - a.im };
      });
      // At the same volts the sound follows the current: the cold impedance over the hot one.
      const lost = zBank.map((z, k) => mul(z, inv(zHot[k]!)));
      db = db.map((y, k) => y + 20 * Math.log10(Math.hypot(lost[k]!.re, lost[k]!.im)));
      ph = ph.map((y, k) => y + deg(Math.atan2(lost[k]!.im, lost[k]!.re)));
      zBank = zHot;
    }

    // 2. On the speaker's baffle (unless the file was measured on this speaker).
    let src = f.map((_, k) => polar(db[k]!, ph[k]!));
    if (s.baffle.on && x.source.measuredOn !== "speaker") {
      const h = baffleTransfer(f, { width: baffleCm.width_cm / 100, height: baffleCm.height_cm / 100, x: places[i]!.x_cm / 100, y: places[i]!.y_cm / 100, sd_cm2: sdHere });
      src = src.map((z, k) => mul(z, { re: h.re[k]!, im: h.im[k]! }));
    }

    // 3. Through the network into the bank.
    const parts = x.network.filter((p) => !p.off);
    let transfer: Complex[];
    let zin: Complex[];
    if (parts.length === 0) {
      transfer = f.map(() => ({ re: 1, im: 0 }));
      zin = zBank;
    } else {
      // The ladder walk is the same circuit as the MNA solver (tested equal) and many times faster;
      // when it can't give a finite answer the MNA solver says why.
      const fast = f.map((fr, k) => ladder(parts, zBank![k]!, 2 * Math.PI * fr));
      const finite = fast.every((r) => Number.isFinite(r.t.re + r.t.im + r.zin.re + r.zin.im));
      try {
        if (finite) {
          transfer = fast.map((r) => r.t);
          zin = fast.map((r) => r.zin);
        } else {
          const net = ladderNetlist(parts);
          const sol = f.map((fr, k) => solveCircuit(net, 2 * Math.PI * fr, zBank![k]!, 0));
          transfer = sol.map((x) => x.vLoad);
          zin = sol.map((x) => x.zin);
        }
      } catch (e) {
        return { ...base, source: src, problem: e instanceof CircuitError ? e.message : "The network can't be solved." };
      }
    }
    const g = 10 ** (x.level_db / 20) * (x.invert ? -1 : 1);
    // 4. The input filters in front of the amplifier (Input: high-pass, and EQ for every design or
    // this way's box in the speaker), as the way's charts and DSP export have them.
    const input = inputFilter(v, speakerDesign(v, x.inSpeaker)?.id ?? "", f);
    const filter = transfer.map((t, k) => {
      const o = scale(t, g);
      return input ? mul(o, input[k]!) : o;
    });
    const h = src.map((z, k) => mul(z, filter[k]!));
    const kind = x.role === "tweeter" || x.role === "supertweeter" ? "dome" : "cone";
    // A file's own phase already places the cone (makers reference it to the mounting plane): no estimated offset on top.
    const offset = x.offset_mm ?? (x.source.kind !== "sim" && x.source.phase !== "minimum" ? 0 : estimatedOffsetMm(kind, sdHere));
    return { ...base, h, source: src, zin, transfer, filter, offset_mm: offset, zBank };
  });

  // The amplifier's output and cable resistance (Settings' Rg, #1228) in front of the networks: one
  // amplifier drives every way in parallel (muted ones too), so each network gets Z ÷ (Z + Rg) of its
  // volts, Z being what the amplifier sees. With one way that is the way's own tab exactly.
  const rg = s.settings.rg > 0 ? s.settings.rg : 0;
  // A way whose network can't be solved (returned early with a problem) has no zin and isn't counted.
  const loads = ways.filter((w) => w.zin).map((w) => w.zin!);
  if (rg > 0 && loads.length) {
    const divider = f.map((_, k) => {
      const z = inv(loads.reduce((acc, zz) => ({ re: acc.re + inv(zz[k]!).re, im: acc.im + inv(zz[k]!).im }), { re: 0, im: 0 }));
      return mul(z, inv({ re: z.re + rg, im: z.im }));
    });
    const by = (c: Complex[] | null) => c && c.map((x, k) => mul(x, divider[k]!));
    for (const w of ways) if (w.h) Object.assign(w, { h: by(w.h), transfer: by(w.transfer), filter: by(w.filter) });
  }

  // 4. The sum at the listening point (and at vertical angles).
  const usable = ways.map((w, i) => ({ w, i })).filter(({ w }) => w.h !== null);
  const inputs: WayInput[] = usable.map(({ w, i }) => {
    const p = w.placement;
    const n = views[i]!.drivers;
    // A bank is placed as at most two stacked sources: past two, each carries its share of the drivers
    // (w.h is one driver's), so three or more drivers aren't summed as two.
    const perLeg = n > 2 ? n / 2 : 1;
    const drivers: PlacedDriver[] =
      n > 1
        ? [
            { x_cm: p.x_cm, y_cm: p.y_cm - p.spacing_cm / 2, offset_mm: w.offset_mm },
            { x_cm: p.x_cm, y_cm: p.y_cm + p.spacing_cm / 2, offset_mm: w.offset_mm },
          ]
        : [{ x_cm: p.x_cm, y_cm: p.y_cm, offset_mm: w.offset_mm }];
    const x = xo[i]!;
    return { h: perLeg === 1 ? w.h! : w.h!.map((z) => scale(z, perLeg)), drivers, muted: opts.silent?.has(w.id) ?? false, includesTiming: x.source.kind !== "sim" && x.source.phase === "timed" };
  });
  let sum: Complex[] | null = null;
  const angles: { deg: number; sum: Complex[] }[] = [];
  let crossings: number[] = [];
  let dips: { hz: number; db: number }[] = [];
  if (inputs.length) {
    const r = sumWays(f, inputs, listening, 0);
    sum = r.sum;
    usable.forEach(({ w, i }, j) => {
      if (views[i]!.drivers > 1) {
        const one = w.h!;
        w.bankGain = r.ways[j]!.map((z, k) => Math.hypot(z.re, z.im) / Math.max(1e-30, Math.hypot(one[k]!.re, one[k]!.im)));
      }
      w.h = r.ways[j]!;
      if (inputs[j]!.muted) w.muted = true;
    });
    for (const a of opts.angles ?? []) angles.push({ deg: a, sum: sumWays(f, inputs, listening, a).sum });
    // Where neighbouring ways' levels cross.
    const mag = (z: Complex) => Math.hypot(z.re, z.im);
    for (let j = 0; j + 1 < r.ways.length; j++) {
      const lo = r.ways[j]!;
      const hi = r.ways[j + 1]!;
      const k = f.findIndex((_, i) => i > 0 && mag(hi[i]!) >= mag(lo[i]!) && f[i]! > 50);
      if (k > 0) crossings.push(f[k]!);
    }
    crossings = crossings.sort((a, b) => a - b);
    const audible = r.ways.filter((_, j) => !inputs[j]!.muted);
    dips = audible.length > 1 ? deepDips(f, sum, audible, crossings) : [];
  }
  // 5. What the amplifier sees.
  const zs = ways.filter((w) => w.zin).map((w) => w.zin!);
  const zin = zs.length ? f.map((_, k) => inv(zs.reduce((acc, z) => ({ re: acc.re + inv(z[k]!).re, im: acc.im + inv(z[k]!).im }), { re: 0, im: 0 }))) : null;
  const low = ways[0];
  let stepHz: number | null = null;
  try {
    if (low) stepHz = baffleStepFrequency({ width: baffleCm.width_cm / 100, height: baffleCm.height_cm / 100, x: low.placement.x_cm / 100, y: low.placement.y_cm / 100, sd_cm2: low.sd_cm2 });
  } catch {
    stepHz = null;
  }
  return { f, sum, ways, zin, angles, crossings, dips, listening, baffle: baffleCm, inputs: inputs.map((input, j) => ({ input, way: usable[j]!.i })), stepHz };
}

/**
 * The way whose polarity, flipped, takes the sum's dip near `hz` away without leaving a deeper one
 * (a 2-way's two flips sum the same, so the higher way, as usually wired), or null when no flip does.
 */
export function invertFixOf(r: SpeakerResult, hz: number): number | null {
  if (!r.sum) return null;
  const sum = r.sum;
  const audible = r.ways.map((w, i) => ({ w, i })).filter(({ w }) => w.h && !w.muted);
  if (audible.length < 2) return null;
  const worst = (d: { db: number }[]) => Math.min(0, ...d.map((x) => x.db));
  const now = worst(r.dips);
  let best: { i: number; db: number } | null = null;
  for (const { w, i } of audible) {
    const flipped = sum.map((z, k) => ({ re: z.re - 2 * w.h![k]!.re, im: z.im - 2 * w.h![k]!.im }));
    const dips = deepDips(r.f, flipped, audible.map((x) => x.w.h!), r.crossings);
    if (dips.some((d) => Math.abs(Math.log2(d.hz / hz)) < 1 / 3)) continue;
    const db = worst(dips);
    if (db < now) continue;
    if (!best || db >= best.db) best = { i, db };
  }
  return best ? best.i : null;
}

/**
 * The ways' polarity that gives the flattest sum (#1175): `r` was simulated with the ways' polarity
 * `base`; each way not `fixed` may be flipped (its curve negated in the sum, which is exact). A sum's
 * flatness is its worst step near a crossing: a drop below the louder way or the line an octave either
 * side (`deepDips` with no threshold), or a rise above that line, counted the same (#1583: a flip that
 * fills a dip with a bigger hump isn't flatter). `base` stays unless another choice is flatter by more
 * than 0.5 dB; between equals, the one that flips fewer ways wins.
 */
export function flatterPolarity(r: SpeakerResult, base: readonly boolean[], fixed: readonly boolean[]): boolean[] {
  const out = base.slice();
  if (!r.sum || !r.crossings.length) return out;
  const audible = r.ways.map((w, i) => ({ h: w.h, i })).filter((x): x is { h: Complex[]; i: number } => !!x.h && !r.ways[x.i]!.muted);
  if (audible.length < 2) return out;
  const free = audible.filter(({ i }) => !fixed[i]).slice(0, 4);
  const hs = audible.map((x) => x.h);
  const flatness = (sum: readonly Complex[]) => Math.min(0, ...deepDips(r.f, sum, hs, r.crossings, 0, 0).map((d) => d.db), ...humps(r.f, sum, r.crossings).map((db) => -db));
  let best = { mask: 0, db: flatness(r.sum) };
  // Fewer flips first, so a later choice replaces an earlier one only when it is flatter.
  const masks = Array.from({ length: 2 ** free.length }, (_, m) => m).sort((a, b) => bits(a) - bits(b) || a - b);
  for (const mask of masks.slice(1)) {
    const sum = r.sum.map((z, k) => free.reduce((acc, { h }, j) => (mask & (1 << j) ? { re: acc.re - 2 * h[k]!.re, im: acc.im - 2 * h[k]!.im } : acc), z));
    const db = flatness(sum);
    if (db > best.db + (best.mask === 0 ? 0.5 : 0)) best = { mask, db };
  }
  free.forEach(({ i }, j) => {
    if (best.mask & (1 << j)) out[i] = !out[i];
  });
  return out;
}
const bits = (m: number) => m.toString(2).replace(/0/g, "").length;

/** The sum's highest rise (dB, ≥ 0) above the line an octave either side of each crossing, as `deepDips` draws that line. */
function humps(freqs: readonly number[], sum: readonly Complex[], crossovers: readonly number[]): number[] {
  const dbAt = (k: number) => 20 * Math.log10(Math.hypot(sum[k]!.re, sum[k]!.im) || 1e-12);
  const at = (f: number) => {
    const k = freqs.findIndex((x) => x >= f);
    return dbAt(k < 0 ? freqs.length - 1 : k);
  };
  return crossovers.map((fc) => {
    const lo = at(fc / 2);
    const hi = at(fc * 2);
    let top = 0;
    freqs.forEach((f, k) => {
      if (f < fc / 2 || f > fc * 2) return;
      top = Math.max(top, dbAt(k) - (lo + ((hi - lo) * Math.log(f / (fc / 2))) / Math.log(4)));
    });
    return top;
  });
}

/**
 * Where each way can play (Hz), for suggested crossover points: a tweeter from 2.5 × Fs; others
 * from 1.5 × Fs (the lowest way from 20 Hz). Tweeters to 20 kHz. Other ways (cones) on the box
 * model alone up to where the model stops (ka ≈ 1); with a curve (datasheet or measured), up to
 * the lower of the curve's end and where the cone starts to beam (ka = 3).
 */
export function usableRanges(r: SpeakerResult): [number, number][] {
  return r.ways.map((w, i) => {
    const tweeter = w.role === "tweeter" || w.role === "supertweeter";
    const fs = w.fs ?? (tweeter ? 800 : 50);
    const lo = i === 0 ? 20 : (tweeter ? 2.5 : 1.5) * fs;
    const modelOnly = w.spliceHz !== null && w.noDataAboveHz !== null;
    const beams = w.sd_cm2 > 0 ? 3 * defaultSpliceHz(w.sd_cm2) : 20000;
    const hi = tweeter ? 20000 : modelOnly ? w.noDataAboveHz! : Math.min(w.noDataAboveHz ?? 20000, beams);
    return [lo, Math.max(hi, lo * 1.5)];
  });
}

/**
 * Each way's cone excursion through its network, at the project's drive (one amplifier for every
 * way), as a share of its Xmax; and whether the network makes a peak just below the crossover
 * (a series high-pass capacitor ringing with the driver's impedance peak).
 */
const aloneCache = new Map<string, ReturnType<typeof simulate>>();

/**
 * Why a network makes the cone move more than the driver alone, from its parts: a capacitor in
 * line rings with the driver's resonance; otherwise the network's resistance in line (coil DCR,
 * series resistors) raises the driver's Qts.
 */
export function excursionPeakText(name: string, ratio: number, hz: number, network: Part[]): string {
  const parts = network.filter((p) => !p.off);
  const at = hz >= 1000 ? `${Number((hz / 1000).toPrecision(2))} kHz` : `${Math.round(hz)} Hz`;
  const capInLine = parts.some((p) => p.pos === "series" && (p.kind === "C" || p.kind === "RC"));
  const head = `${name}: the network makes the cone move ${ratio.toFixed(1)} × more at ${at} than without it`;
  return capInLine
    ? `${head} (a series capacitor ringing with the driver's resonance). A larger capacitor, or a resistor across the driver, calms it.`
    : `${head} (the resistance in line, such as coil DCR, raises the driver's Qts). Coils with a lower DCR calm it.`;
}

export function wayExcursions(s0: AppState): { id: string; f: Float64Array; pctXmax: Float64Array | null; peak: { hz: number; ratio: number } | null; xmax_mm: number; peakFrom?: number }[] {
  const s = canonical(s0);
  const xo = s.speaker.ways ?? [];
  const shares = sharedBoxShares(s);
  return allWays(s).map((v, i) => {
    const x = xo[i]!;
    const empty = { id: x.id, f: new Float64Array(), pctXmax: null, peak: null, xmax_mm: 0 };
    const solved = solveDriver(v);
    const xmax = v.xmax_mm;
    if (solved.missing.length || !(xmax > 0)) return empty;
    const hostIdx = x.sharesBoxWith ? xo.findIndex((w) => w.id === x.sharesBoxWith) : -1;
    const boxView = hostIdx >= 0 ? allWays(s)[hostIdx]! : v;
    const d = speakerDesign(boxView, hostIdx >= 0 ? xo[hostIdx]!.inSpeaker : x.inSpeaker);
    if (!d) return empty;
    const vb = builtVbOf(boxView, d) * actingFactor(boxView, d);
    const parts = x.network.filter((p) => !p.off);
    try {
      const drv = driverInputOf(v, solved);
      const box = shareOf(enclosureOf(d, vb, lossesFor(boxView, d), boxView.volume.wall_mm, boxView.volume, enclosureOptsOf(boxView)), shares[i]!);
      // The way's EQ in front of the amplifier, as System's response has it (inputFilter).
      const { eq } = dspFiltersFor(v, speakerDesign(v, x.inSpeaker)?.id ?? "");
      // The way's level trim scales its drive (the model is linear), as it does its response.
      const trim = 10 ** (x.level_db / 20);
      const base = { ...simOptionsOf(v), ...heatedCoilOpts(v, drv, box, eq, trim), fMin: 10, fMax: 20000, points: 400, powerBreakdown: false, passive: null, eq };
      const withNet = simulate(drv, box, { ...base, network: parts.length ? ladderTwoPort(parts) : null });
      const pct = withNet.excursionMm.map((mm) => (100 * mm * trim) / xmax);
      let peak: { hz: number; ratio: number } | null = null;
      if (parts.length) {
        // Without the network it only changes with the way's driver or box, not while parts are typed.
        const key = JSON.stringify([drv, box, base]);
        let alone = aloneCache.get(key);
        if (!alone) {
          alone = simulate(drv, box, base);
          if (aloneCache.size > 16) aloneCache.delete(aloneCache.keys().next().value!);
          aloneCache.set(key, alone);
        }
        const p = excursionPeak(withNet.freq, withNet.excursionMm, alone.excursionMm, xmax);
        peak = p ? { hz: p.hz, ratio: p.ratio } : null;
      }
      return { id: x.id, f: withNet.freq, pctXmax: pct, peak, xmax_mm: xmax, peakFrom: peakFloorOf(withNet, v.highPass.on) };
    } catch {
      return empty;
    }
  });
}

/**
 * Where to cross in a gap between ways `i` and `i + 1`: the lowest point the upper way plays safely
 * from (a tweeter's 2.5 × Fs). Past the lower way's data the sum is the model's: a data gap, not a
 * danger to a driver, so never cross lower than the upper way allows.
 */
export const gapPoint = (ranges: readonly (readonly [number, number])[], i: number) => Math.round(Math.max(ranges[i]![1], ranges[i + 1]![0]));

/** Two neighbouring ways whose usable ranges don't meet: the suggested point lies in the gap between them. */
export function gapText(lower: string, upper: string, hi: number, lo: number, i: number, n: number): string {
  const f = (hz: number) => (hz >= 1000 ? `${Number((hz / 1000).toPrecision(2))} kHz` : `${Math.round(hz)} Hz`);
  const which = n > 1 ? `point ${i + 1}` : "the crossover point";
  return `The ${lower}'s response is only reliable up to ${f(hi)} and the ${upper}'s from ${f(lo)}: ${which} falls in the gap between them.`;
}
