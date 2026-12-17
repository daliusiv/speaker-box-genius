/**
 * Generated one-cabinet speakers for the Build matrix test (#1190): 1 to 5 ways, added in any
 * order, each way with its own kind of box, in cabinets of different sizes. Built the way the app
 * builds them (Add a way, then the cabinet's step), from drivers in the database.
 */
import { readFileSync } from "node:fs";
import { withDriver } from "../src/assistant.ts";
import { cabinetStep, fitFrontForWays, setBuiltAs, type BuiltAs } from "../src/cabinet.ts";
import { driverFromRecord, type LoadedDriver } from "../src/library.ts";
import { newWayFields } from "../src/newWayFields.ts";
import { cutoutFromSd } from "../src/placement.ts";
import { sizeForNewDriver } from "../src/quickStart.ts";
import { cabinetPlan } from "../src/sections.ts";
import { addWay, canonical, setBelow, setRole, setSolve, setWayXo, speakerDesign, viewOf, wayFieldsOf, type WayRole, type WayState } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState, type DesignState, type VentPlace } from "../src/state.ts";

const driver = (file: string): LoadedDriver => driverFromRecord(`sb-acoustics/${file}`, JSON.parse(readFileSync(new URL(`../../../drivers/sb-acoustics/${file}.json`, import.meta.url), "utf8")));

/** One driver per role: a 12" subwoofer, an 8" woofer, a 6" mid-bass, a 4" mid, a dome tweeter. */
export const DRIVERS: Record<"subwoofer" | "woofer" | "midbass" | "mid" | "tweeter", LoadedDriver> = {
  subwoofer: driver("sb34nrx75-6"),
  woofer: driver("sb23nrxs45-8"),
  midbass: driver("sb17nrxc35-8"),
  mid: driver("sb12nrx25-8"),
  tweeter: driver("sb26adc-c000-4"),
};

export type BoxKind = "sealed" | "ported" | "pr" | "none";

export interface WaySpec {
  role: keyof typeof DRIVERS;
  box: BoxKind;
  /** Where its port or passive radiators are cut. */
  wall?: VentPlace["wall"];
  /** Two drivers (MTM, or two woofers). */
  drivers?: 1 | 2;
  builtAs?: BuiltAs;
  /** Its box's Vb (L), instead of the one sized for the driver. */
  vb?: number;
  /** 2.5-way: shares the box of the way below it (same role). */
  shares?: boolean;
  /** Typed place on the front (cm from the top). */
  y_cm?: number;
}

export interface CabinetSpec {
  solve: "depth" | "height" | "none";
  width_cm?: number;
  height_cm?: number;
  depth_cm?: number;
  wall_mm?: number;
  below_cm?: number;
}

export interface Case {
  name: string;
  ways: WaySpec[];
  cabinet: CabinetSpec;
  /** Drivers pinned this close: gaps (cm) between neighbouring cutouts, top down; the rest follow Layout. */
  pinGap_cm?: number;
}

const KIND: Record<Exclude<BoxKind, "none">, DesignState["kind"]> = { sealed: "sealed", ported: "vented", pr: "pr" };

/**
 * A way's fields with its sealed, ported and PR boxes sized for its driver. From the same plain
 * project whatever is in the speaker already, so the order the ways are added in can't change a box.
 */
function fieldsOf(_now: AppState, w: WaySpec): WayState {
  const project = DEFAULT_STATE;
  const d = DRIVERS[w.role];
  if (w.box === "none") return newWayFields(project, d, "none", w.drivers ?? 1);
  const sealed = newWayFields(project, d, "sealed", w.drivers ?? 1);
  if (w.box === "sealed") return sealed;
  const sized = sizeForNewDriver({ ...withDriver({ ...project, ...sealed }, d), drivers: w.drivers ?? 1, designs: DEFAULT_STATE.designs, volume: { ...sealed.volume, link: "none" } }, null).state;
  return { ...wayFieldsOf(sized), volume: sealed.volume };
}

/** The design the way plays in, set up as the spec says. */
function withBox(s: AppState, i: number, w: WaySpec): AppState {
  if (w.box === "none") return s;
  const view = viewOf(s, i);
  const d = view.designs.find((x) => x.kind === KIND[w.box as Exclude<BoxKind, "none">]);
  if (!d) throw new Error(`${w.role}: no ${w.box} box`);
  const patched = { ...d, ...(w.vb && "vb_l" in d ? { vb_l: w.vb } : {}), ...(w.wall && (d.kind === "vented" || d.kind === "pr") ? { vent: { wall: w.wall } } : {}) } as DesignState;
  const next = canonical({ ...view, designs: view.designs.map((x) => (x.id === d.id ? patched : x)) });
  return setWayXo(next, i, { inSpeaker: d.id });
}

const indexOf = (s: AppState, spec: WaySpec, specs: readonly WaySpec[]): number => {
  // The n-th way of that role (a 2.5-way has two woofers).
  const nth = specs.filter((x) => x.role === spec.role).indexOf(spec);
  const hits = canonical(s).speaker.ways.flatMap((x, i) => (x.role === spec.role ? [i] : []));
  return hits[nth] ?? hits[0]!;
};

/**
 * Build the speaker, adding the ways in `order` (indexes into `c.ways`, which is lowest first).
 * Then the cabinet as the spec says, the same for every order.
 */
export function build(c: Case, order: readonly number[] = c.ways.map((_, i) => i)): AppState {
  // A 2.5-way's second woofer goes above the first: only lowest first builds it.
  if (c.ways.some((w) => w.shares)) order = c.ways.map((_, i) => i);
  const first = c.ways[order[0]!]!;
  // The first way: a project of its own, as the start screen makes it.
  let s: AppState = withDriver(DEFAULT_STATE, DRIVERS[first.role]);
  s = { ...s, ...fieldsOf(s, first) };
  const r0 = setRole(s, 0, first.role as WayRole);
  if (typeof r0 === "string") throw new Error(r0);
  s = cabinetStep(withBox(r0, 0, first));
  const added: WaySpec[] = [first];
  for (const k of order.slice(1)) {
    const w = c.ways[k]!;
    const r = addWay(s, w.role as WayRole, fieldsOf(s, w));
    if (typeof r === "string") throw new Error(`${c.name}: ${r}`);
    added.push(w);
    const inOrder = c.ways.filter((x) => added.includes(x));
    s = cabinetStep(fitFrontForWays(withBox(r.state, indexOf(r.state, w, inOrder), w)));
  }
  // What each way is built as, shared boxes and typed places: by role, so every order gets the same.
  for (const w of c.ways) {
    const i = indexOf(s, w, c.ways);
    if (w.builtAs) s = setBuiltAs(s, i, w.builtAs);
    if (w.shares && i > 0) s = setWayXo(s, i, { sharesBoxWith: canonical(s).speaker.ways[i - 1]!.id });
    if (w.y_cm !== undefined) s = setWayXo(s, i, { y_cm: w.y_cm });
  }
  const cab = c.cabinet;
  const v = s.volume;
  s = { ...s, volume: { ...v, width_cm: cab.width_cm ?? v.width_cm, height_cm: cab.height_cm ?? v.height_cm, depth_cm: cab.depth_cm ?? v.depth_cm, wall_mm: cab.wall_mm ?? v.wall_mm } };
  s = setSolve(s, cab.solve);
  if (cab.below_cm) s = setBelow(s, cab.below_cm);
  s = cabinetStep(s);
  if (c.pinGap_cm !== undefined) {
    // Typed places: from the top way down, each cutout this far below the one above it.
    const plan = cabinetPlan(s);
    const n = canonical(s).speaker.ways.length;
    if (plan) {
      let edge: number | null = null;
      for (let i = n - 1; i >= 0; i--) {
        const v = viewOf(s, i);
        const cut = (v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : cutoutFromSd(v.ts.sd_cm2 ?? 50)) / 10;
        const half = cut / 2 + (v.drivers > 1 ? plan.places[i]!.spacing_cm / 2 : 0);
        const y: number = edge === null ? plan.places[i]!.y_cm : edge + c.pinGap_cm + half;
        // A pair keeps the spacing it had (#1278: placed either side of the way above, it's wide).
        s = setWayXo(s, i, { y_cm: Math.round(y * 10) / 10, ...(v.drivers > 1 ? { spacing_cm: plan.places[i]!.spacing_cm } : {}) });
        edge = Math.round(y * 10) / 10 + half;
      }
      s = cabinetStep(s);
    }
  }
  return s;
}

/** The way's role, for messages. */
export const roleOf = (s: AppState, i: number): string => canonical(s).speaker.ways[i]!.role;
export const designOf = (s: AppState, i: number) => speakerDesign(viewOf(s, i), canonical(s).speaker.ways[i]!.inSpeaker);
