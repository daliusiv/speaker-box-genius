/**
 * F3 against box size for a driver page's chart: how deep a sealed and a ported box go at each
 * size round the suggested ones.
 *
 * Sealed is one simulation a size. Ported is, at each size, the tuning presets.ts `flatTuning`
 * looks for (lowest F3 with no peak over FLAT_PEAK_DB, with the simplest port that fits), found with
 * far fewer simulations: each size starts from its neighbour's tuning and narrows in, on a coarser
 * frequency grid. Many suggested QB3 boxes peak a little more than FLAT_PEAK_DB; the line then
 * allows what that box does, so it compares like with like. At the suggested size the line is that box,
 * and the sizes next to it lean to its tuning, so the line passes through its dot. The result is
 * kept between builds, keyed by the driver's designs and the source that works them out, so a build
 * only sweeps drivers that changed.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { simulate } from "../packages/engine/src/index.ts";
import { portCandidates, portFieldsOf } from "../packages/web/src/ports.ts";
import { FLAT_PEAK_DB } from "../packages/web/src/presets.ts";
import { actingFactor, airOf, driverInputOf, enclosureOf, enclosureOptsOf, endCorrectionOf, lossesFor, simOptionsOf, solveDriver } from "../packages/web/src/sim.ts";
import type { DesignState } from "../packages/web/src/state.ts";
import type { DriverPage } from "./driverPage.ts";

/** [net volume (L), F3 (Hz)], smallest box first. */
export type SweepLine = [number, number][];
export interface BoxSweep {
  sealed: SweepLine;
  ported: SweepLine;
  /** A smaller size has a tuning as flat as the line allows too, but the line leaves it out (`f3Off`): it starts above it. */
  startsLate?: true;
}

/** The sizes run from this share of the smallest suggested box to this many times the biggest. */
const FROM = 1 / 3;
const TO = 2;
/** Sizes tried, evenly spaced by ratio; the suggested boxes' own sizes are added, so their dots sit on the grid. */
const SIZES = 12;
/** Points per simulation: F3 within about 0.1 Hz of the page's 300. */
const POINTS = 64;
/** The tuning search's steps (ratio), coarse to fine, and how low it goes (× Fs, as the page's Compact box). */
const STEPS = [0.08, 0.02, 0.005];
const FLOOR = 0.5;
/** How far (ratio) the deepest flat tuning's F3 may be from the suggested box's before the line follows the box's own tuning. */
const ON_LINE = 0.01;
/** How far from the suggested box (ratio of volumes) its own tuning still counts. */
const BLEND = 1.5;

const r1 = (v: number) => Math.round(v * 10) / 10;

type Kind = "sealed" | "vented";
type Of<K extends Kind> = Extract<DesignState, { kind: K }>;
const boxOf = <K extends Kind>(p: DriverPage, kind: K): Of<K> | undefined => p.designs.find((d) => d.design.kind === kind)?.design as Of<K> | undefined;

/** The volumes swept for a page (L), or none when it suggests neither a sealed nor a ported box. */
export function sweepSizes(p: DriverPage): number[] {
  const own = [boxOf(p, "sealed")?.vb_l, boxOf(p, "vented")?.vb_l].filter((v): v is number => v !== undefined);
  if (!own.length) return [];
  const lo = Math.min(...own) * FROM;
  const hi = Math.max(...own) * TO;
  const grid = Array.from({ length: SIZES }, (_, i) => Number((lo * (hi / lo) ** (i / (SIZES - 1))).toPrecision(3)));
  // A grid size next to a suggested box gives way to it.
  const kept = grid.filter((v, i) => i === 0 || i === SIZES - 1 || own.every((o) => Math.abs(Math.log(v / o)) > 0.03));
  return [...new Set([...kept, ...own])].sort((a, b) => a - b);
}

/** Works a page's sweep out, with no cache. */
export function computeSweep(p: DriverPage): BoxSweep {
  const s = p.state;
  const solved = solveDriver(s);
  const drv = driverInputOf(s, solved);
  const opts = { ...simOptionsOf(s), points: POINTS, powerBreakdown: false };
  const run = (d: DesignState) => simulate(drv, enclosureOf(d, d.vb_l * actingFactor(s, d), lossesFor(s, d), s.volume.wall_mm, s.volume, enclosureOptsOf(s)), opts);
  const sizes = sweepSizes(p);
  const sealedBox = boxOf(p, "sealed");
  const portedBox = boxOf(p, "vented");
  const sealed: SweepLine = [];
  if (sealedBox)
    for (const vb_l of sizes) {
      const f3 = run({ ...sealedBox, vb_l }).summary.f3;
      if (f3 !== null) sealed.push([vb_l, r1(f3)]);
    }

  const ported: SweepLine = [];
  let startsLate = false;
  if (portedBox) {
    const floor = FLOOR * p.rec.ts.fs;
    const peakOf = (x: ReturnType<typeof run>) => x.spl.reduce((a, v) => (v > a ? v : a), -Infinity) - x.summary.f3RefSpl;
    const allowed = Math.max(FLAT_PEAK_DB, peakOf(run(portedBox)) + 0.02);
    /** F3 of a tuning, or null when it peaks, no port fits or the response never gets there. */
    const f3At = (vb_l: number, fb: number): number | null => {
      if (fb < floor) return null;
      const port = portCandidates(vb_l * actingFactor(s, portedBox), fb, airOf(s), null, endCorrectionOf(s))[0];
      if (!port) return null;
      const r = run({ ...portedBox, flare_cm: 0, ...portFieldsOf(port), vb_l, targetFb: fb } as DesignState);
      if (r.summary.f3 === null) return null;
      return peakOf(r) > allowed ? null : r.summary.f3;
    };
    const search = (vb_l: number, guess: number): { fb: number; f3: number } | null => {
      let best: { fb: number; f3: number } | null = null;
      const seen = new Map<number, number | null>();
      const look = (fb: number) => {
        const key = Math.round(fb * 100) / 100;
        let f3 = seen.get(key);
        if (f3 === undefined) seen.set(key, (f3 = f3At(vb_l, key)));
        if (f3 === null || (best && f3 >= best.f3 - 1e-6)) return false;
        best = { fb: key, f3 };
        return true;
      };
      look(guess);
      // Nothing flat right there: look further out, both ways.
      for (let k = 1; !best && k <= 6; k++) if (!look(guess * (1 - STEPS[0]!) ** k)) look(guess * (1 + STEPS[0]!) ** k);
      if (!best) return null;
      for (const step of STEPS) {
        const at = () => best!.fb;
        while (look(at() * (1 - step)));
        while (look(at() * (1 + step)));
      }
      return best;
    };
    // The suggested box itself. A QB3 box is often tuned a little off the deepest flat tuning: the sizes
    // round it are then tuned off theirs too, less with distance, so the line passes through the box (#1797).
    const i0 = sizes.indexOf(portedBox.vb_l);
    const found = new Map<number, number>();
    let start = portedBox.targetFb;
    const own = run(portedBox).summary.f3;
    const first = search(sizes[i0]!, start);
    if (first) start = first.fb;
    const off = first && own !== null && Math.abs(own / first.f3 - 1) > ON_LINE ? portedBox.targetFb / first.fb : 1;
    /**
     * F3 at a size, tuned off its deepest by the share of the box's ratio its distance gives (all at the box, none
     * from BLEND × its size on), or as much of it as stays flat and keeps the line falling. Null for a smaller size
     * that goes deeper than the box however it is tuned: the line leaves it out.
     */
    const f3Off = (vb_l: number, best: { fb: number; f3: number }, next: number, dir: number): number | null => {
      const falls = (f3: number) => (dir > 0 ? f3 <= next : f3 >= next);
      for (let k = 1 - Math.abs(Math.log(vb_l / portedBox.vb_l)) / Math.log(BLEND); off !== 1 && k > 0.05; k -= 0.1) {
        const f3 = f3At(vb_l, best.fb * off ** k);
        if (f3 !== null && falls(f3)) return f3;
      }
      return off === 1 || falls(best.f3) ? best.f3 : null;
    };
    if (own !== null) found.set(sizes[i0]!, own);
    let any = !!first;
    /** The smallest size left out, though a flat tuning exists there. */
    let left = Infinity;
    for (const dir of [-1, 1]) {
      let fb = start;
      let next = own ?? first?.f3 ?? NaN;
      for (let i = i0 + dir; i >= 0 && i < sizes.length; i += dir) {
        const r = search(sizes[i]!, fb);
        // Past the last size a flat tuning exists for; before the first one, keep looking.
        if (!r && any) break;
        if (!r) continue;
        any = true;
        fb = r.fb;
        const f3 = f3Off(sizes[i]!, r, next, dir);
        if (f3 === null) {
          left = Math.min(left, sizes[i]!);
          continue;
        }
        found.set(sizes[i]!, f3);
        next = f3;
      }
    }
    for (const v of sizes) if (found.has(v)) ported.push([v, r1(found.get(v)!)]);
    startsLate = !!ported.length && left < ported[0]![0];
  }
  return { sealed, ported, ...(startsLate ? { startsLate } : {}) };
}

/** The source files a sweep's numbers come from: a change to any of them works every sweep out again. */
function sourceHash(): string {
  const root = join(import.meta.dirname, "..");
  const engine = join(root, "packages/engine/src");
  const files = [
    ...readdirSync(engine, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).sort().map((f) => join(engine, f)),
    ...["ports.ts", "presets.ts", "sim.ts", "state.ts", "stuffing.ts"].map((f) => join(root, "packages/web/src", f)),
    import.meta.filename,
  ];
  const h = createHash("sha256");
  for (const f of files) h.update(readFileSync(f)).update("\0");
  return h.digest("hex");
}

/**
 * Sweeps kept between builds in one JSON file, by driver and a hash of what decides them: the
 * driver's parameters and designs, and the source above. Drivers a build doesn't ask for drop out.
 */
export class SweepCache {
  private readonly file: string;
  private readonly salt: string;
  private readonly old: Record<string, { key: string; sweep: BoxSweep }>;
  private readonly next: Record<string, { key: string; sweep: BoxSweep }> = {};
  hits = 0;
  misses = 0;

  constructor(file: string, salt = sourceHash()) {
    this.file = file;
    this.salt = salt;
    let old: typeof this.old = {};
    try {
      if (existsSync(file)) old = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      old = {}; // a broken file only costs the time to work them out again
    }
    this.old = old;
  }

  sweep(p: DriverPage, compute: (p: DriverPage) => BoxSweep = computeSweep): BoxSweep {
    const key = createHash("sha256").update(this.salt).update("\0").update(JSON.stringify([p.state, p.rec.ts.fs])).digest("hex").slice(0, 32);
    const prev = this.old[p.id];
    const hit = prev?.key === key;
    const sweep = hit ? prev.sweep : compute(p);
    if (hit) this.hits++;
    else this.misses++;
    this.next[p.id] = { key, sweep };
    return sweep;
  }

  /** Writes this build's sweeps, in one go (another build may be reading the file). */
  save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(this.next));
    renameSync(tmp, this.file);
  }
}
