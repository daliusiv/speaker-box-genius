import { displacedLitres, estimateDriverDisplacement, shapeSections } from "@sbg/engine";
import { cutoutFromSd } from "./placement.ts";
import { canonical, viewOf } from "./speaker.ts";
import type { AppState, DesignState, PrMount } from "./state.ts";
import { shapeOfWay, type Mechanics } from "./driverMechanics.ts";

type Volume = AppState["volume"];

/** One group of passive radiators in the box Build builds (P1, P2…): its name, count and cone area. */
export interface PrGroup {
  name: string;
  count: number;
  sd_cm2: number;
}

/**
 * The passive-radiator groups of a box, in the order `volume.prs` uses (#999): a PR box's first
 * group then its others; a bandpass box's front chamber's groups, then its rear's (each only when
 * that chamber opens through PRs). A group of 0 keeps its place, so the indexes stay put.
 */
export function prGroupsOf(d: DesignState | null | undefined): PrGroup[] {
  if (!d) return [];
  if (d.kind === "pr") return [{ name: d.prName, count: d.count, sd_cm2: d.params.sd_cm2 }, ...d.extra.map((g) => ({ name: g.prName, count: g.count, sd_cm2: g.params.sd_cm2 }))];
  if (d.kind === "bandpass") {
    const front = d.frontOpening === "pr" ? d.frontPrs : [];
    const rear = d.order !== "4" && d.rearOpening === "pr" ? d.rearPrs : [];
    return [...front, ...rear].map((g) => ({ name: g.prName, count: g.count, sd_cm2: g.params.sd_cm2 }));
  }
  return [];
}

/** Group k's mounting as stored: group 1's cutout is `prCutout_mm` when `prs` doesn't give one (older links). */
export function prMountOf(v: Volume, k: number): PrMount {
  const m = v.prs?.[k];
  const cutout_mm = m && m.cutout_mm > 0 ? m.cutout_mm : k === 0 ? v.prCutout_mm : 0;
  return { ...(m ?? {}), cutout_mm };
}

/** Group k's hole (mm): the cutout typed, or one from its cone area (an estimate). */
export function prCutoutOf(v: Volume, k: number, g: Pick<PrGroup, "sd_cm2">): number {
  const typed = prMountOf(v, k).cutout_mm;
  return typed > 0 ? typed : cutoutFromSd(g.sd_cm2);
}

/**
 * The volume with group k's mounting changed. Group 1's cutout is written to `prCutout_mm` too (links
 * stay readable by older versions); entries that say nothing beyond the defaults are dropped, so a
 * project that never sets one keeps its link as it was.
 */
export function setPrMount(v: Volume, k: number, patch: Partial<PrMount>): Volume {
  const list: PrMount[] = [];
  const n = Math.max(k + 1, v.prs?.length ?? 0);
  for (let j = 0; j < n; j++) list.push(prMountOf(v, j));
  const next: PrMount = { ...list[k]!, ...patch };
  if (next.mount === "rear") delete next.flush;
  if (next.mount !== "rear") delete next.mount;
  if (next.flush !== true) delete next.flush;
  if (!(next.flange_mm !== undefined && next.flange_mm > 0)) delete next.flange_mm;
  list[k] = next;
  const out: Volume = { ...v, ...(k === 0 ? { prCutout_mm: next.cutout_mm } : {}) };
  const plain = (m: PrMount, j: number) => !m.mount && !m.flush && !m.flange_mm && (j === 0 || !(m.cutout_mm > 0));
  while (list.length && plain(list[list.length - 1]!, list.length - 1)) list.pop();
  if (list.length) out.prs = list;
  else delete out.prs;
  return out;
}

/**
 * Mount front or rear (#998): a rear-mounted driver's whole body is in the box, so its
 * displacement comes from its shape (decision 8); back to the front, the datasheet's (or one
 * estimated from its cutout and depth). For any way: its own view and driver data.
 */
export function mountPatch(view: AppState, mech: Mechanics | null | undefined, m: "front" | "rear"): Partial<Volume> & { driverMount?: "rear" } {
  const v = view.volume;
  if (m === "rear") {
    const shape = shapeOfWay(view, mech);
    return { driverMount: "rear", driverFlush: undefined, driverDisp_l: Math.round(displacedLitres(shapeSections(shape, { rear: true, baffle_mm: v.wall_mm }), v.wall_mm) * 100) / 100 };
  }
  const physical = mech?.physical;
  const cut = v.driverCutout_mm > 0 ? v.driverCutout_mm : physical?.cutout_mm;
  const depth = v.driverDepth_mm > 0 ? v.driverDepth_mm : (physical?.depth_mm ?? physical?.depth_overall_mm);
  const back = physical?.displacement_l ?? (cut && depth ? estimateDriverDisplacement(cut, depth) : undefined);
  return { driverMount: undefined, ...(back !== undefined ? { driverDisp_l: Math.round(back * 100) / 100 } : {}) };
}

/** A volume patch with `undefined` meaning "remove the field" (the optional mount and flush flags). */
export function patchVolume(v: Volume, patch: Partial<Volume>): Volume {
  const out: Record<string, unknown> = { ...v };
  for (const [k, x] of Object.entries(patch)) {
    if (x === undefined) delete out[k];
    else out[k] = x;
  }
  return out as Volume;
}

/** The project with way i's own volume patched (its cutout, mount, flush…: each way's Build fields are its own). */
export function setWayVolume(s: AppState, i: number, patch: Partial<Volume>): AppState {
  const c = canonical(s);
  const view = viewOf(c, i);
  return canonical({ ...view, volume: patchVolume(view.volume, patch) });
}
