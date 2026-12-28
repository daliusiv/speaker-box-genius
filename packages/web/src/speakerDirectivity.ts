/**
 * System → Directivity: the speaker off axis. Each driver's directivity on the cabinet (piston on
 * the cabinet's front, edges, sides and back: engine cabinetDiffraction.ts, slow, so worked out
 * in a worker) times its way's on-axis response, summed in every direction of the CTA-2034 grid
 * (horizontal and vertical, every 10°), and the spinorama from those.
 */
import { besselJ1, cabinetDirection, fillOffAxis, interpLog, minimumPhase, neighbours, polarGrid, polarKey, spinorama, sumWaysToward, type Complex, type Curve, type Dir3, type Listening, type Spinorama, type WayInput } from "@sbg/engine";
import { canonical, type OffAxisSource } from "./speaker.ts";
import { buildKind, obPlaces } from "./buildKind.ts";
import { systemCabinet } from "./sim.ts";
import type { SpeakerResult, WayResult } from "./speakerSim.ts";
import type { AppState } from "./state.ts";

/** The 70 directions of the CTA-2034 grid. */
export const DIR_GRID = polarGrid();
const DIRS: Dir3[] = DIR_GRID.map((g) => cabinetDirection(g.deg, g.plane));

/** The cabinet's outside depth (cm): as typed in Layout, else a box-shaped cabinet's own (the one Build would make while one way's box is the untouched default, #1189), else 30. */
export function cabinetDepthCm(s0: AppState): number {
  const s = canonical(s0);
  if (s.baffle.depth_cm) return s.baffle.depth_cm;
  const v = systemCabinet(s);
  if (v.shape === "box" && v.depth_cm > 0) return v.depth_cm;
  return 30;
}

/** What the worker works out: every placed driver's field on the cabinet, against its own on-axis. */
export interface FieldJob {
  cab: { w: number; h: number; d: number };
  srcs: { x: number; y: number; a: number }[];
  freqs: number[];
  dirs: Dir3[];
  /**
   * An open baffle: the highest way's place on its board (cm from the left and top), as `srcs` aren't where the System
   * chart has them. The listening point isn't kept here: a job outlives a change of it.
   */
  board?: { x_cm: number; y_cm: number };
}

/**
 * A way's cone area (cm²), as simulated. A driver the project has no T/S for counts there as 50 cm² (an
 * imported crossover brings files only): as a tweeter that's a 3-inch dome, so a 1-inch one stands in.
 */
export const coneOf = (w: WayResult): number => ((w.role === "tweeter" || w.role === "supertweeter") && w.sd_cm2 === 50 ? 7 : w.sd_cm2);
const radiusOf = (w: WayResult): number => Math.sqrt(coneOf(w) / Math.PI) / 100;

/**
 * The least depth (cm) an open baffle's board is worked out at, the shallowest the diffraction is checked at. Its edge
 * nodes sit a sixth of the depth apart, so a real 18 mm board takes minutes.
 */
const BOARD_DEPTH_CM = 15;

/**
 * An open baffle (#1978): the drivers sit where Build has them on its board, not on another box's front. The board
 * is a closed one here: its back wave isn't in these charts yet (#599).
 */
function boardJob(s: AppState, r: SpeakerResult): Pick<FieldJob, "cab" | "srcs" | "board"> | null {
  const k = buildKind(s);
  if (k.kind !== "ob") return null;
  const { ob } = k;
  const at = obPlaces(s, ob);
  const srcs = r.inputs.flatMap(({ input, way }) => {
    const p = r.ways[way]!.placement;
    const a = radiusOf(r.ways[way]!);
    return input.drivers.map((d) => ({ x: (at[way]!.x + d.x_cm - p.x_cm) / 100, y: (ob.h_cm - (at[way]!.y + d.y_cm - p.y_cm)) / 100, a }));
  });
  const top = at[r.ways.length - 1]!;
  const board = { x_cm: top.x, y_cm: top.y };
  return { board, cab: { w: ob.w_cm / 100, h: ob.h_cm / 100, d: Math.max(BOARD_DEPTH_CM, ob.frame === "flat" ? ob.t_cm : ob.depth_cm) / 100 }, srcs };
}

/** The job for a speaker: its cabinet and every summed driver (cm → m, y from the bottom), 20 Hz–20 kHz. */
export function fieldJob(s: AppState, r: SpeakerResult): FieldJob | null {
  if (!r.inputs.length) return null;
  const freqs = r.f.filter((f) => f >= 20 && f <= 20000);
  const board = boardJob(s, r);
  if (board) return { ...board, freqs, dirs: DIRS };
  const W = r.baffle.width_cm;
  const H = r.baffle.height_cm;
  const srcs = r.inputs.flatMap(({ input, way }) => {
    const a = radiusOf(r.ways[way]!);
    return input.drivers.map((d) => ({ x: d.x_cm / 100, y: (H - d.y_cm) / 100, a }));
  });
  return { cab: { w: W / 100, h: H / 100, d: cabinetDepthCm(s) / 100 }, srcs, freqs, dirs: DIRS };
}

export const jobKey = (j: FieldJob) => JSON.stringify([j.cab, j.srcs, j.freqs.length, j.freqs[0], j.freqs[j.freqs.length - 1], ...(j.board ? [j.board] : [])]);

export interface DirectivityResult {
  f: number[];
  /** SPL (dB, 2.83 V, scaled to 1 m) per direction, keyed by polarKey ("hor 30", "ver -20"). */
  curves: Record<string, Float64Array>;
  spin: Spinorama;
}

/** The listening point on the open baffle's board: as far from the highest way, the one it starts on, as in the System chart. */
function boardListening(r: SpeakerResult, board: { x_cm: number; y_cm: number }): Listening {
  const was = r.ways[r.ways.length - 1]!.placement;
  return { ...r.listening, x_cm: r.listening.x_cm + board.x_cm - was.x_cm, y_cm: r.listening.y_cm + board.y_cm - was.y_cm };
}

/**
 * Each driver as a way of its own, where an open baffle's board has it. At 0° it arrives as in the System chart, so
 * the sum there is that chart's; off axis its path changes by the board's distances (`includesTiming`'s rule).
 */
function onBoard(ways: readonly WayInput[], job: FieldJob, f: readonly number[], l: Listening): WayInput[] {
  let q = 0;
  return ways.flatMap((w) =>
    w.drivers.map((d) => {
      const at = job.srcs[q++]!;
      const h = sumWaysToward(f, [{ ...w, muted: false, drivers: [d] }], l, [0, 0, 1]).sum;
      return { h, muted: w.muted, includesTiming: true, drivers: [{ x_cm: at.x * 100, y_cm: (job.cab.h - at.y) * 100, offset_mm: d.offset_mm }] };
    }),
  );
}

/**
 * The speaker in every direction: each way's on-axis input times its drivers' directivity
 * (`fields[src][dir][freq]`, in the job's source order), summed with the path to a listener in
 * that direction.
 */
export function directivityFrom(r: SpeakerResult, job: FieldJob, given: Complex[][][], files?: { s: AppState; file: (id: string) => Curve | null }): DirectivityResult {
  // Ways with files replace their drivers' entries: on a copy, as `given` is the worker cache's (#1326).
  const fields = given.slice();
  const k0 = r.f.findIndex((f) => f >= 20);
  const n = job.freqs.length;
  const f = r.f.slice(k0, k0 + n);
  let q = 0;
  const ways = r.inputs.map(({ input }) => ({ ...input, h: input.h.slice(k0, k0 + n) }));
  const perDriver = r.inputs.map(({ input }) => input.drivers.map(() => q++));
  // Ways with the maker's angles or a polar set: their files take over from the simulated piston.
  if (files) {
    const xo = canonical(files.s).speaker.ways ?? [];
    r.inputs.forEach(({ way }, j) => {
      const oa = xo[way]?.source.offAxis;
      if (!oa) return;
      const w = r.ways[way]!;
      const fx = w.spliceHz ?? (xo[way]!.source.kind === "sim" ? null : 300);
      const rel = offAxisFromFiles(f, oa, files.file, radiusOf(w));
      if (!rel) return;
      for (const src of perDriver[j]!) fields[src] = blendFiles(f, fields[src]!, rel, oa.kind === "polar" && oa.measuredOn === "speaker", radiusOf(w), fx ?? 300);
    });
  }
  const curves: Record<string, Float64Array> = {};
  const raw: Record<string, number[]> = {};
  const placed = job.board ? onBoard(ways, job, f, r.listening) : ways;
  const listening = job.board ? boardListening(r, job.board) : r.listening;
  const legs = job.board ? perDriver.flat().map((s) => [s]) : perDriver;
  DIR_GRID.forEach((g, di) => {
    const directivity = legs.map((idx) => idx.map((s) => fields[s]![di]!));
    const sum = sumWaysToward(f, placed, listening, job.dirs[di]!, directivity).sum;
    const db = sum.map((z) => 20 * Math.log10(Math.hypot(z.re, z.im) + 1e-12));
    raw[polarKey(g.plane, g.deg)] = db;
    curves[polarKey(g.plane, g.deg)] = Float64Array.from(db);
  });
  return { f, curves, spin: spinorama(raw) };
}

const C = 343.2;
const jinc = (x: number) => (Math.abs(x) < 1e-6 ? 1 : (2 * besselJ1(x)) / x);
/** A piston's level off axis (relative), held at its 90° value behind. */
const pistonRel = (fq: number, a: number, deg: number) => Math.max(1e-3, Math.abs(pistonSigned(fq, a, deg)));
/** The same with its sign (past the first null a lobe is upside down), at least 1e-3 in size. */
const pistonSigned = (fq: number, a: number, deg: number) => {
  const j = jinc(((2 * Math.PI * fq) / C) * a * Math.sin((Math.min(Math.abs(deg), 90) * Math.PI) / 180));
  return Math.abs(j) < 1e-3 ? (j < 0 ? -1e-3 : 1e-3) : j;
};

/** A way's response in one direction relative to on axis: level (dB) and phase (radians). */
interface Rel {
  db: number[];
  ph: number[];
}

/**
 * A way's off-axis files relative to on axis (level and phase), for every direction of the grid:
 * the file at that plane and angle, its mirror (the other side), or — missing — from a piston
 * fitted to the plane's files (the maker's few angles serve both planes). Null without an
 * on-axis reference.
 *
 * Phase, as VituixCAD sums polar sets: where the file and the on-axis file both carry phase, the
 * difference of the two (the files are taken as measured with the driver on the turntable's
 * axis, VituixCAD's convention; its place on the baffle adds the path). Otherwise the difference
 * of the two levels' minimum phase, so a curve that falls off axis also turns as it would.
 */
function offAxisFromFiles(f: number[], oa: OffAxisSource, file: (id: string) => Curve | null, a: number): Map<string, Rel> | null {
  const onGrid = (id: string) => {
    const c = file(id);
    return c ? { db: Array.from(interpLog(c.f, c.v, f)), ph: c.phase && c.phase.length === c.f.length ? Array.from(interpLog(c.f, unwrapRad(c.phase.map((d) => (d * Math.PI) / 180)), f)) : null } : null;
  };
  const byPlane = { hor: new Map<number, { db: number[]; ph: number[] | null }>(), ver: new Map<number, { db: number[]; ph: number[] | null }>() };
  for (const x of oa.files) {
    const c = onGrid(x.id);
    if (c) byPlane[x.plane].set(x.deg, c);
  }
  const ref = byPlane.hor.get(0) ?? byPlane.ver.get(0);
  if (!ref) return null;
  const refMp = Array.from(minimumPhase(f, ref.db, f));
  const minPhaseRel = (rel: number[]) => {
    const mp = minimumPhase(f, rel.map((v, k) => v + ref.db[k]!), f);
    return refMp.map((p, k) => mp[k]! - p);
  };
  const want: number[] = [];
  for (let d = -180; d <= 180; d += 10) want.push(d);
  const out = new Map<string, Rel>();
  for (const plane of ["hor", "ver"] as const) {
    const own = byPlane[plane].size > 1 || oa.kind === "polar" ? byPlane[plane] : byPlane.hor;
    const given: { deg: number; db: number[]; ph: number[] | null }[] = [];
    for (const [deg, c] of own) given.push({ deg, db: c.db.map((v, k) => v - ref.db[k]!), ph: c.ph && ref.ph ? unwrapRad(c.ph.map((p, k) => p - ref.ph![k]!)) : null });
    if (oa.mirror || oa.kind === "maker") for (const g of [...given]) if (!own.has(-g.deg)) given.push({ ...g, deg: -g.deg });
    const filled = fillOffAxis(f, given, want, C);
    for (const d of want) {
      // Past 90° the maker's angles say nothing: the piston at 90°, the cabinet does the rest.
      const exact = given.find((g) => g.deg === d);
      const db = exact ? exact.db : oa.kind === "maker" && Math.abs(d) > 90 ? f.map((fq) => 20 * Math.log10(pistonRel(fq, a, 90))) : filled.get(d)!;
      // Between two given angles with phase, the phase interpolated as the level is; otherwise minimum phase.
      const nb = exact ? null : neighbours(given, d);
      const ph = exact?.ph ?? (nb && nb[0].ph && nb[1].ph ? nb[0].ph.map((p, k) => p + nb[2] * (nb[1].ph![k]! - p)) : null);
      out.set(polarKey(plane, d), { db, ph: ph ?? minPhaseRel(db) });
    }
  }
  return out;
}

/**
 * A way's spread from its files alone, as a factor on its on-axis response per direction and frequency
 * (`f`): what the crossover tuner sums with. Null without an on-axis reference.
 */
export function spreadFromFiles(f: number[], oa: OffAxisSource, file: (id: string) => Curve | null, a: number, dirs: readonly { plane: "hor" | "ver"; deg: number }[]): Complex[][] | null {
  const rel = offAxisFromFiles(f, oa, file, a);
  if (!rel) return null;
  return dirs.map((g) => {
    // Between two of the grid's 10° steps: halfway between them.
    const a = rel.get(polarKey(g.plane, Math.floor(g.deg / 10) * 10))!;
    const b = rel.get(polarKey(g.plane, Math.ceil(g.deg / 10) * 10))!;
    return f.map((_, k) => {
      const m = 10 ** ((a.db[k]! + b.db[k]!) / 40);
      const ph = (a.ph[k]! + b.ph[k]!) / 2;
      return { re: m * Math.cos(ph), im: m * Math.sin(ph) };
    });
  });
}

/** Phase steps of more than half a turn taken out (radians). */
function unwrapRad(p: readonly number[]): number[] {
  const out: number[] = [];
  let off = 0;
  p.forEach((v, i) => {
    if (i > 0) off -= 2 * Math.PI * Math.round((v + off - out[i - 1]!) / (2 * Math.PI));
    out.push(v + off);
  });
  return out;
}

/**
 * One driver's directivity with the files over the simulated piston, crossfaded over ⅓ octave at
 * fx (below it the box simulation's piston is used at every angle). Measured on this speaker:
 * the files are the whole story; otherwise they replace the piston (level and phase) and the
 * cabinet stays.
 */
function blendFiles(f: number[], sim: Complex[][], rel: Map<string, Rel>, own: boolean, a: number, fx: number): Complex[][] {
  return DIR_GRID.map((g, di) => {
    const r = rel.get(polarKey(g.plane, g.deg))!;
    return f.map((fq, k) => {
      const z = sim[di]![k]!;
      const m = 10 ** (r.db[k]! / 20);
      const F = { re: m * Math.cos(r.ph[k]!), im: m * Math.sin(r.ph[k]!) };
      const p = pistonSigned(fq, a, g.deg);
      const fileZ = own ? F : { re: (z.re * F.re - z.im * F.im) / p, im: (z.re * F.im + z.im * F.re) / p };
      const w = Math.min(1, Math.max(0, Math.log2(fq / fx) * 3 + 0.5));
      return { re: (1 - w) * z.re + w * fileZ.re, im: (1 - w) * z.im + w * fileZ.im };
    });
  });
}

/** −6 dB beamwidth (±degrees) in a plane at a frequency: the first angle where the level falls 6 dB under on axis. */
export function beamwidth(d: DirectivityResult, plane: "hor" | "ver", hz: number): number {
  const k = d.f.reduce((b, f, i) => (Math.abs(Math.log(f / hz)) < Math.abs(Math.log(d.f[b]! / hz)) ? i : b), 0);
  const on = d.curves[polarKey("hor", 0)]![k]!;
  for (let a = 10; a <= 180; a += 10) {
    const both = [d.curves[polarKey(plane, a)]![k]!, d.curves[polarKey(plane, -a)]![k]!];
    if (Math.max(...both) - on < -6) return a - 10;
  }
  return 180;
}
