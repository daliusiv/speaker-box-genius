/**
 * Sizing a bandpass box for a driver: a small search within a volume budget, used by the
 * app's "Size this bandpass box" (and "Size all boxes") and by the design assistant.
 *
 * - 4th order (sealed rear, ported front): the rear chamber as a sealed box of Qtc 0.5–1
 *   (resonance fc), the front chamber 0.3–1.6 × the rear, tuned 0.6–1.35 × fc.
 * - 6th order, parallel (both chambers ported to the outside) or series (the rear ported into
 *   the front): 70 % or all of the budget (with `smaller`, when that finds nothing, 25–50 % of it), split 35/50/65 % between the chambers, the rear tuned
 *   0.65–1 × Fs, the front 1.2–2.5 × Fs; with `wide`, when that finds nothing, the rear
 *   0.5–1.25 × Fs and the front 45–100 Hz; with `smaller`, when all that finds nothing, the
 *   same search in a half, a quarter and an eighth of the budget.
 *
 * Kept: a band (−3 dB from its own peak) up to at least 80 Hz (to cross to the main
 * speakers) and at least 1.8 × its low edge, with under 3 dB of ripple. Of those, the lowest
 * low edge (or the most output at a frequency, for "loud"); among the best few, the first
 * that stays within its limits with a plain, flared or slotted port in each chamber (all the
 * sound leaves through the ports, so their air speed is usually the limit), else the one
 * that stays within them to the most power.
 */
import { sealedVolumeForAlignment, type Air, type AlignmentDriver, type SimulationResult } from "@sbg/engine";
import { portCandidates, portSpeedFor, chamberPortFields, type AssistantPort } from "./ports.ts";
import type { Limits } from "./sim.ts";
import type { BandpassDesign, PortFields } from "./state.ts";

export type BandpassOrder = "4" | "6p" | "6s";

export interface BandpassSearch {
  orders: BandpassOrder[];
  /** Port end correction (× equivalent diameter) the ports are cut for; default 0.732. */
  endCorrection?: number;
  /** Both chambers together (L). */
  maxVolume_l: number;
  drivers: number;
  /** "low": the lowest band edge; "loud": the most output at loudAt_hz. */
  priority: "low" | "loud";
  loudAt_hz?: number;
  /** The band's low edge may not be above this (Hz). */
  maxF3_hz?: number;
  /** The chuffing line, in the same convention as the simulation's port speeds. */
  portLimit: number;
  /** Room or cabin gain in the simulation (dB at f), left out of the ripple. */
  roomDb?: (f: number) => number;
  /** 6th order: when tunings from Fs find no band, try the front chamber tuned 45–100 Hz too (the app's Size this bandpass). */
  wide?: boolean;
  /** When the budget's 70 % and 100 % find nothing, try 25–50 % of it too (sizing a drawn box, #1290). */
  smaller?: boolean;
}

export interface BandpassFound {
  order: BandpassOrder;
  /** `base` with the chambers, ports and tunings found. */
  design: BandpassDesign;
  result: SimulationResult;
  f3: number;
  f3High: number;
  /** The band's peak over a plain cone (dB). */
  gain_db: number;
  ripple_db: number;
  frontPort: AssistantPort;
  rearPort?: AssistantPort;
  /** Within every limit (cone, PR, each port's air speed). */
  within: boolean;
  /** Drive scale (amplitude, ≤ 1) that keeps every limit. */
  safe: number;
  /** How far the drive can go (amplitude, over 1 = room left) before a limit is passed. */
  room: number;
  /** Output at loudAt_hz (dB), limited by the maximum SPL. */
  loud: number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** The value of `y` at frequency `f` (linear in log f). */
function at(freq: Float64Array, y: Float64Array, f: number): number {
  if (f <= freq[0]!) return y[0]!;
  for (let i = 1; i < freq.length; i++) {
    if (freq[i]! >= f) {
      const t = Math.log(f / freq[i - 1]!) / Math.log(freq[i]! / freq[i - 1]!);
      return y[i - 1]! + t * (y[i]! - y[i - 1]!);
    }
  }
  return y[y.length - 1]!;
}

const peakAbove = (a: Float64Array | null | undefined, freq: Float64Array, fMin: number) => {
  if (!a) return 0;
  let m = 0;
  for (let i = 0; i < a.length; i++) if (freq[i]! >= fMin && a[i]! > m) m = a[i]!;
  return m;
};

/** Peak-to-peak ripple (dB) across a band, between its −3 dB edges, a little inside them. */
export function bandRipple(r: SimulationResult, roomDb?: (f: number) => number): number {
  const lo = (r.summary.f3 ?? 10) * 1.15;
  const hi = (r.summary.f3High ?? 300) / 1.15;
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < r.freq.length; i++) {
    if (r.freq[i]! < lo || r.freq[i]! > hi) continue;
    const v = r.spl[i]! - (roomDb ? roomDb(r.freq[i]!) : 0);
    mn = Math.min(mn, v);
    mx = Math.max(mx, v);
  }
  return Number.isFinite(mx) ? mx - mn : 0;
}

/** The search's grids: 4th order's rear Qtc, front share and front tuning (× fc); 6th order's rear share and both tunings (`wide` too). */
const REAR_QTC = [0.5, 0.6, 0.7, 0.85, 1];
const FRONT_K = [0.3, 0.5, 0.75, 1.1, 1.6];
const FRONT_M = [0.6, 0.75, 0.9, 1.1, 1.35];
const REAR_SHARE = [0.35, 0.5, 0.65];
const REAR_FS = { plain: [0.65, 0.8, 1], wide: [0.5, 0.65, 0.8, 1, 1.25] };
const FRONT_FS = [1.2, 1.5, 1.9, 2.5];
const FRONT_WIDE_HZ = [45, 55, 65, 80, 100];
/** 6th order: the shares of the budget tried together, and those tried when they find nothing (#1290). */
const BUDGET_SHARE = [0.7, 1];
const SMALLER = [0.25, 0.35, 0.5];

/** The 6th order search's steps, in order, until one finds a band: the part of the budget, the shares of that tried together, and which tunings. */
const sixthSteps = (search: BandpassSearch) =>
  // Still nothing: the same search in half the budget, down to an eighth of it, so a bigger
  // budget finds what a smaller one did (#1588: a band that only fits in about 20 L of 100 L).
  (search.smaller ? [1, 1 / 2, 1 / 4, 1 / 8] : [1]).flatMap((part) =>
    // A big budget can be too big for a band up to 80 Hz: then smaller boxes within it (#1290).
    (search.smaller ? [BUDGET_SHARE, SMALLER] : [BUDGET_SHARE]).flatMap((shares) => (search.wide ? [false, true] : [false]).map((wide) => ({ part, shares, wide }))),
  );

/** The rear and front tunings (Hz) a 6th order step tries. */
const sixthTunings = (wide: boolean, fs: number): [number[], number[]] => [(wide ? REAR_FS.wide : REAR_FS.plain).map((k) => k * fs), wide ? FRONT_WIDE_HZ : FRONT_FS.map((k) => k * fs)];

const PORT_KINDS = ["straight", "flared", "slot"] as const;

/** A chamber's port as the ones this search tries. */
const portOfFields = (p: PortFields): AssistantPort =>
  p.shape === "slot"
    ? { kind: "slot", slotWidth_cm: p.slotWidth_cm, slotHeight_cm: p.slotHeight_cm, length_cm: p.length_cm, count: p.count }
    : { kind: (p.flare_cm ?? 0) > 0 ? "flared" : "straight", diameter_cm: p.diameter_cm, flare_cm: p.flare_cm ?? 0, length_cm: p.length_cm, count: p.count };

/** A ported bandpass box as this search judges it: its band, its limits and its safe drive. Null when it makes no usable band. */
function judgeBandpass(design: BandpassDesign, search: BandpassSearch, run: (d: BandpassDesign) => SimulationResult, grade: (r: SimulationResult) => Limits): BandpassFound | null {
  const { order } = design;
  const fp = portOfFields(design.front);
  const rp = order !== "4" ? portOfFields(design.rear) : null;
  const r = run(design);
  const { f3, f3High, bandPeakSpl } = r.summary;
  if (f3 === null || f3High === null || f3High === undefined || bandPeakSpl === undefined) return null;
  if (f3High < 80 || f3High < 1.8 * f3 || (search.maxF3_hz !== undefined && f3 > search.maxF3_hz)) return null;
  const ripple = bandRipple(r, search.roomDb);
  if (ripple > 3) return null;
  const lim = grade(r);
  // Each port's air speed as it counts (a flared port's throat may not run too fast either).
  const vFront = portSpeedFor(fp, peakAbove(r.portVelocity, r.freq, 15));
  const vRear = rp ? portSpeedFor(rp, peakAbove(r.rearPortVelocity, r.freq, 15)) : 0;
  const portRatio = Math.max(vFront, vRear) / search.portLimit;
  const others = lim.over.filter((k) => k !== "port");
  const within = others.length === 0 && portRatio <= 1;
  return {
    order,
    design,
    result: r,
    f3,
    f3High,
    gain_db: r1(bandPeakSpl - r.summary.referenceSpl),
    ripple_db: r1(ripple),
    frontPort: fp,
    ...(rp ? { rearPort: rp } : {}),
    within,
    safe: Math.min(lim.safeScale, 1 / Math.max(portRatio, 1e-9), 1),
    room: 1 / Math.max(portRatio, lim.ratios.xmax, lim.ratios.pr, lim.ratios.air, 1e-9),
    loud: search.loudAt_hz ? Math.min(at(r.freq, r.spl, search.loudAt_hz), at(r.freq, r.maxSpl, search.loudAt_hz)) : 0,
  };
}

/**
 * The total volumes (L) a 6th order box with these chambers, each rounded to 0.1 L, can have been
 * split from at `share` to the rear, over `scale`: the budgets it can have been given. A budget is
 * mostly typed to 0.1 L: up to eight of those, the roundest first, else the middle.
 */
function budgetsOf(d: BandpassDesign, share: number, scale: number): number[] {
  const lo = Math.max((d.vb_l - 0.0501) / share, (d.frontVb_l - 0.0501) / (1 - share)) / scale;
  const hi = Math.min((d.vb_l + 0.0501) / share, (d.frontVb_l + 0.0501) / (1 - share)) / scale;
  if (!(hi >= lo)) return [];
  // The coarsest step with a value here first: a typed 45 L before 45.1.
  const out: number[] = [];
  for (const step of [5, 1, 0.5, 0.1]) {
    for (let n = Math.ceil(lo / step - 1e-9); n * step <= hi + 1e-9 && out.length < 8; n++) {
      const v = Math.round(n * step * 10) / 10;
      if (!out.includes(v)) out.push(v);
    }
  }
  return out.length ? out : [(lo + hi) / 2];
}

/** The most simulations spent on recognising a box: about as long as the slowest first sizing. */
const MOST_RUNS = 1500;

/**
 * This box as the 6th order search gives it for this driver, with the ports for the drive now; null
 * when it gives it at no drive, in no budget its chambers can come from. The search stops at the
 * first of its steps (`sixthSteps`) that finds a band. There it takes the first of its best few that
 * keeps every limit, else the one that keeps them to the most power: so it takes a box at some
 * drive when the box is good for more power than each one ranked above it.
 */
function picked(d: BandpassDesign, now: BandpassFound, order: "6p" | "6s", align: AlignmentDriver, air: Air, search: BandpassSearch, run: (d: BandpassDesign) => SimulationResult, grade: (r: SimulationResult) => Limits): BandpassFound | null {
  let left = MOST_RUNS;
  const { tryOne, ranked, best, sixthArgs, sixthTries } = triesOf(d, align, air, search, (x) => (left--, run(x)), grade);
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.0501;
  // Its own ports stay unless another kind is clearly safer at this drive.
  const keeps = (found: BandpassFound) => now.within || found.safe <= 1.02 * now.safe;
  const isIt = (t: Tried) => near(t.design.vb_l, d.vb_l) && near(t.design.frontVb_l, d.frontVb_l) && near(t.design.front.targetFb, d.front.targetFb) && near(t.design.rear.targetFb, d.rear.targetFb);
  const memo = new Map<string, (Tried | null)[]>();
  const triesIn = (wide: boolean, volume: number) => {
    const key = `${wide} ${volume.toFixed(4)}`;
    const tries = memo.get(key) ?? sixthTries(order, wide, volume);
    memo.set(key, tries);
    return tries;
  };
  const bands = new Map<string, boolean>();
  const hasBand = (wide: boolean, volume: number) => {
    const key = `${wide} ${volume.toFixed(4)}`;
    const has = bands.get(key) ?? sixthArgs(order, wide, volume).some((a) => left <= 0 || tryOne(a) !== null);
    bands.set(key, has);
    return has;
  };
  const roomOf = (t: Tried) => Math.max(t.room, ...PORT_KINDS.slice(1).map((k) => tryOne(t.args, k)?.room ?? 0));
  const split = REAR_SHARE.find((k) => budgetsOf(d, k, 1).length > 0);
  if (split === undefined) return null;
  const steps = sixthSteps(search);
  for (const [i, { part, shares, wide }] of steps.entries()) {
    const [rears, fronts] = sixthTunings(wide, align.fs);
    const rf = rears.find((f) => near(f, d.rear.targetFb));
    const ff = fronts.find((f) => near(f, d.front.targetFb));
    if (rf === undefined || ff === undefined) continue;
    for (const k of shares) {
      let other: BandpassFound | null = null;
      for (const budget of budgetsOf(d, split, k * part)) {
        if (left <= 0) return other;
        // The box itself first, one simulation: without a band in this budget it wasn't the search's.
        const total = k * part * budget;
        if (!tryOne([order, split * total, total - split * total, ff, rf])) continue;
        // An earlier step that finds a band ends the search there.
        if (steps.slice(0, i).some((e) => e.shares.some((x) => hasBand(e.wide, x * e.part * budget)))) continue;
        const top = ranked(shares.flatMap((x) => triesIn(wide, x * part * budget)));
        const at = top.findIndex(isIt);
        if (at < 0) continue;
        const room = roomOf(top[at]!);
        if (!top.slice(0, at).every((t) => roomOf(t) <= 1.001 * room)) continue;
        const found = best([top[at]!]);
        // The budget it came from gives these ports too; one a little off can have another kind that only just fits.
        if (found && keeps(found)) return now;
        other ??= found;
      }
      if (other) return other;
    }
  }
  return null;
}

/**
 * A box this search gave for this driver before, to give again; null for any other box (drawn,
 * edited, or sized for another driver). It is known by its sizes: they sit on the search's grid
 * and its ports are the ones cut for them; a 6th order's sizes say little about the driver, so
 * its search must also give the box at some drive (`picked`). Searching again would take what the
 * box uses for the budget, less than it was given, and end on another box, often a worse one
 * (#1965). Over a limit at the drive now, it gets the kind of port that is safe to the most power,
 * as in the search.
 */
export function sizedBefore(
  d: BandpassDesign,
  align: AlignmentDriver,
  air: Air,
  search: BandpassSearch,
  run: (d: BandpassDesign) => SimulationResult,
  grade: (r: SimulationResult) => Limits,
): BandpassFound | null {
  if (d.frontOpening !== "port" || (d.order !== "4" && d.rearOpening !== "port")) return null;
  const near = (a: number, b: number, by = 0.0501) => Math.abs(a - b) <= by;
  const portsAt = (vol: number, fb: number) => portCandidates(vol, fb, air, null, search.endCorrection);
  // The box holds its volume and tuning rounded to 0.1, and its port was cut before that: look half a step either side too.
  const cut = (vol: number, p: PortFields) => {
    const q = portOfFields(p);
    return [0, -0.05, 0.05].some((dv) =>
      [0, -0.05, 0.05].some((df) =>
        portsAt(vol + dv, p.targetFb + df).some(
          (c) =>
            c.kind === q.kind &&
            c.count === q.count &&
            Math.abs(c.length_cm - q.length_cm) <= Math.max(0.3, 0.03 * q.length_cm) &&
            (c.kind === "slot" ? q.kind === "slot" && c.slotHeight_cm === q.slotHeight_cm && near(c.slotWidth_cm, q.slotWidth_cm, 0.5) : q.kind !== "slot" && c.diameter_cm === q.diameter_cm),
        ),
      ),
    );
  };
  const onGrid = () => {
    if (d.order === "4") {
      const qts = (align.qms * align.qes) / (align.qms + align.qes);
      return REAR_QTC.some((qtc) => {
        const rear = qtc < qts * 1.1 ? null : sealedVolumeForAlignment({ ...align, style: "textbook" }, qtc, search.drivers);
        return rear !== null && near(rear, d.vb_l) && FRONT_K.some((k) => near(k * rear, d.frontVb_l)) && FRONT_M.some((m) => near((m * align.fs * qtc) / qts, d.front.targetFb));
      });
    }
    const total = d.vb_l + d.frontVb_l;
    return (
      REAR_SHARE.some((k) => near(k * total, d.vb_l, 0.11)) &&
      REAR_FS.wide.some((k) => near(k * align.fs, d.rear.targetFb)) &&
      (FRONT_FS.some((k) => near(k * align.fs, d.front.targetFb)) || FRONT_WIDE_HZ.some((f) => near(f, d.front.targetFb)))
    );
  };
  if (!onGrid() || !cut(d.frontVb_l, d.front) || (d.order !== "4" && !cut(d.vb_l, d.rear))) return null;
  let best = judgeBandpass(d, search, run, grade);
  if (!best) return null;
  if (d.order !== "4") return picked(d, best, d.order, align, air, search, run, grade);
  if (best.within) return best;
  for (const kind of PORT_KINDS) {
    const front = portsAt(d.frontVb_l, d.front.targetFb).find((c) => c.kind === kind);
    if (!front) continue;
    const v = judgeBandpass(
      { ...d, front: chamberPortFields(front, d.front.targetFb, d.front) },
      search,
      run,
      grade,
    );
    if (v?.within) return v;
    if (v && v.safe > 1.02 * best.safe) best = v;
  }
  return best;
}

type Args = [BandpassOrder, number, number, number, number | undefined];
/** A box the search tried, with what it was made from. */
type Tried = BandpassFound & { args: Args };

/** The parts of the search: one try, a 6th order's tries in one total volume, and the few best of a list. */
function triesOf(base: BandpassDesign, align: AlignmentDriver, air: Air, search: BandpassSearch, run: (d: BandpassDesign) => SimulationResult, grade: (r: SimulationResult) => Limits) {
  /** The port of `kind` for a chamber (else the first that fits). */
  const portFor = (vol: number, fb: number, kind: (typeof PORT_KINDS)[number]) => {
    const c = portCandidates(vol, fb, air, null, search.endCorrection);
    return c.find((p) => p.kind === kind) ?? c[0] ?? null;
  };
  const score = (t: BandpassFound) => (search.priority === "loud" ? -t.loud : t.f3);

  const tryOne = (args: Args, kind: (typeof PORT_KINDS)[number] = "straight"): Tried | null => {
    const [order, rear, front, frontFb, rearFb] = args;
    const fp = portFor(front, frontFb, kind);
    const rp = order !== "4" && rearFb ? portFor(rear, rearFb, kind) : null;
    if (!fp || (order !== "4" && !rp)) return null;
    const design: BandpassDesign = {
      ...base,
      order,
      vb_l: r1(rear),
      frontVb_l: r1(front),
      frontOpening: "port",
      rearOpening: "port",
      front: chamberPortFields(fp, frontFb, base.front),
      rear: rp && rearFb ? chamberPortFields(rp, rearFb, base.rear) : base.rear,
    };
    const found = judgeBandpass(design, search, run, grade);
    return found && { ...found, args };
  };

  /** The best few, best first. */
  const ranked = (all: (Tried | null)[]) =>
    all
      .filter((t): t is Tried => t !== null)
      .sort((a, b) => score(a) - score(b))
      .slice(0, 8);

  /** Of the best few, the first that keeps every limit with one of the port kinds, else the one that keeps them to the most power. */
  const best = (all: (Tried | null)[]) => {
    let safest: BandpassFound | null = null;
    for (const t of ranked(all)) {
      for (const v of [t, ...(t.within ? [] : PORT_KINDS.slice(1).map((k) => tryOne(t.args, k)))]) {
        if (!v) continue;
        if (v.within) return v;
        if (!safest || v.safe > safest.safe) safest = v;
      }
    }
    return safest;
  };

  const sixthArgs = (order: "6p" | "6s", wide: boolean, total: number): Args[] => {
    const [rears, fronts] = sixthTunings(wide, align.fs);
    return REAR_SHARE.flatMap((share) => rears.flatMap((rf) => fronts.map((ff): Args => [order, share * total, total - share * total, ff, rf])));
  };
  const sixthTries = (order: "6p" | "6s", wide: boolean, total: number) => sixthArgs(order, wide, total).map((a) => tryOne(a));
  return { tryOne, ranked, best, sixthArgs, sixthTries };
}

/**
 * The best bandpass box of each order asked for, within the budget; an order is missing when
 * nothing in its search makes a usable band. `run` simulates a design; `grade` returns its
 * limits (as the app shows them).
 */
export function sizeBandpass(
  base: BandpassDesign,
  align: AlignmentDriver,
  air: Air,
  search: BandpassSearch,
  run: (d: BandpassDesign) => SimulationResult,
  grade: (r: SimulationResult) => Limits,
): Partial<Record<BandpassOrder, BandpassFound>> {
  const qts = (align.qms * align.qes) / (align.qms + align.qes);
  const max = search.maxVolume_l;
  const { tryOne, best, sixthTries } = triesOf(base, align, air, search, run, grade);

  const out: Partial<Record<BandpassOrder, BandpassFound>> = {};
  if (search.orders.includes("4")) {
    const tries: (Tried | null)[] = [];
    for (const qtc of REAR_QTC) {
      if (qtc < qts * 1.1) continue;
      // A starting point for the search, not a preset: the textbook rear chamber (fc below follows it).
      const rear = sealedVolumeForAlignment({ ...align, style: "textbook" }, qtc, search.drivers);
      // Room for the smallest front chamber (0.3 × the rear), with 0.1 L for the rounding of a
      // box this search sized before (so sizing a sized box again finds it again).
      if (rear === null || !(rear > 0.3) || 1.3 * rear > max + 0.1) continue;
      const fc = (align.fs * qtc) / qts;
      for (const k of FRONT_K) {
        const front = Math.min(k * rear, max - rear);
        if (front < 0.3) continue;
        for (const m of FRONT_M) tries.push(tryOne(["4", rear, front, m * fc, undefined]));
      }
    }
    const b = best(tries);
    if (b) out["4"] = b;
  }
  // 6th order, parallel or series: the chambers' share of the budget and both tunings. Tuned
  // from Fs first; a driver whose band that leaves under 80 Hz (a low Fs) gets the front chamber
  // tuned across the crossover range instead (`wide`).
  for (const order of ["6p", "6s"] as const) {
    if (!search.orders.includes(order)) continue;
    for (const { part, shares, wide } of sixthSteps(search)) {
      const b = best(shares.flatMap((k) => sixthTries(order, wide, k * part * max)));
      if (!b) continue;
      out[order] = b;
      break;
    }
  }
  return out;
}
