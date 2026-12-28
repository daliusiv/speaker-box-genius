/** A new way's fields: a database driver, its box (sized for it, or none) and how many drivers. */
import { estimateDriverDisplacement } from "@sbg/engine";
import { withDriver } from "./assistant.ts";
import type { LoadedDriver } from "./library.ts";
import { sizeAllForDriver } from "./presets.ts";
import { builtVbOf, cutoutFromSd, dimensionsFor } from "./sim.ts";
import { canonical, newWay, speakerDesign, viewOf, wayFieldsOf, type WayRole, type WayState } from "./speaker.ts";
import { NO_BOX_ROLES } from "./wayStyle.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "./state.ts";

/** "chamber": a sealed box built inside the lowest way's box (cabinet.ts setChamber, after the way is added). */
export type WayBox = "sealed" | "none" | "chamber";

/**
 * The box a new way starts with in Add a way: none for tweeters (their back is closed), else a sealed
 * box (in a Box cabinet, its space in the one cabinet, sized for it: sections.ts).
 */
export function defaultWayBox(role: WayRole, cabinetShape: AppState["volume"]["shape"]): WayBox {
  if (NO_BOX_ROLES.includes(role)) return "none";
  // One cabinet (#1052): a boxed way gets its space in the cabinet, sized for its box.
  void cabinetShape;
  return "sealed";
}

export function newWayFields(project: AppState, d: LoadedDriver, box: WayBox, drivers: number): WayState {
  // The project's shared fields (air, units) matter for sizing; the way's own start from scratch.
  let v: AppState = withDriver({ ...project, ...newWay() }, d);
  v = { ...v, drivers };
  // Build starts from this driver, not the example project's 40 × 50 × 45 cm box and 1.8 L driver:
  // its displacement (the database's, else estimated from its size) and, below, a box sized for it.
  if (d.displacement_l === undefined && d.ts.sd_cm2 && d.ts.sd_cm2 > 0) {
    const cut = d.cutout_mm ?? cutoutFromSd(d.ts.sd_cm2);
    v = { ...v, volume: { ...v.volume, driverDisp_l: Math.round(estimateDriverDisplacement(cut, 0.6 * cut) * 100) / 100 } };
  }
  // No box: an infinite baffle with nothing behind it, for drivers whose own back chamber is in their T/S.
  if (box === "none") v = { ...v, designs: [{ ...newDesign("ib", []), name: "No box" }] };
  // A files-only tweeter (no Vas): nothing to size; the way plays its files.
  else if (!(d.ts.vas_l! > 0)) v = { ...v, designs: [newDesign("sealed", [])] };
  else {
    v = sizeAllForDriver({ ...v, designs: [newDesign("sealed", [])] }).state;
    const sealed = v.designs[0];
    if (sealed && sealed.kind === "sealed" && sealed.vb_l > 0) {
      const sized = dimensionsFor({ ...v, volume: { ...DEFAULT_STATE.volume, driverDisp_l: v.volume.driverDisp_l, driverCutout_mm: v.volume.driverCutout_mm, driverFrame_mm: v.volume.driverFrame_mm } }, sealed, sealed.vb_l);
      if (sized) v = { ...v, volume: { ...sized, link: "none" } };
    }
  }
  return wayFieldsOf(v);
}

/** The main woofer: the first way that is a woofer (-1: none). */
const mainWoofer = (project: AppState) => canonical(project).speaker.ways.findIndex((w) => w.role === "woofer");

/**
 * The driver Add a way starts on (#1253): a second woofer (2.5-way) starts on the main woofer's
 * driver, so it is added as a copy of it (copyOfWay). Null: nothing picked (other roles, or a
 * woofer whose driver isn't from the database).
 */
export function startingPick(project: AppState, role: WayRole): string | null {
  if (role !== "woofer") return null;
  const k = mainWoofer(project);
  return k < 0 ? null : (viewOf(project, k).driverOrigin ?? null);
}

/** Whether a new way with this driver is the main woofer's copy (a second woofer on its driver). */
export function copiesMainWoofer(project: AppState, role: WayRole, id: string): number {
  const k = mainWoofer(project);
  return role === "woofer" && k >= 0 && viewOf(project, k).driverOrigin === id ? k : -1;
}

/**
 * Way k's copy for a new way (#1253, T-077: a second woofer starts as a copy of the main woofer and
 * its box): its driver, and the box it plays in at the volume it is simulated in, in a box of its
 * own (not linked to the cabinet); no measured overlays or comparison driver.
 */
export function copyOfWay(project: AppState, k: number, drivers: 1 | 2): WayState {
  const v = viewOf(project, k);
  const d = speakerDesign(v, canonical(project).speaker.ways[k]?.inSpeaker);
  let w: AppState = { ...v, drivers, measured: [], compare: null, volume: { ...v.volume, link: "none" } };
  if (d) {
    const box = { ...d, on: true, vb_l: d.kind === "line" ? d.vb_l : builtVbOf(v, d) };
    w = { ...w, designs: [box] };
    const sized = box.vb_l > 0 ? dimensionsFor({ ...w, volume: { ...DEFAULT_STATE.volume, driverDisp_l: v.volume.driverDisp_l, driverCutout_mm: v.volume.driverCutout_mm, driverFrame_mm: v.volume.driverFrame_mm } }, box, box.vb_l) : null;
    if (sized) w = { ...w, volume: { ...sized, link: "none" } };
  }
  return wayFieldsOf(w);
}
