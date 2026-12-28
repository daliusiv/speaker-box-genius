/**
 * Add a way, as Add a way's sheet does it (App calls this; the matrix test too): a second woofer on
 * the main woofer's driver copies it and its box (#1253); otherwise the way's fields are made for the
 * driver. On a tube, sphere, tapered box or wedge a second way makes the cabinet a box (#1493), and a
 * front too small for the drivers now on it grows in the same step (#1132). A new box smaller than its
 * space in the cabinet can be is set to that least (#1311). The way that makes it a speaker with a crossover
 * starts that crossover on the Balanced goal (#1237); a project that has one keeps what it has.
 */
import { cabinetStep, fitFrontForWays, raiseToLeast } from "./cabinet.ts";
import { boxForMultiWay } from "./cabinetLimits.ts";
import type { LoadedDriver } from "./library.ts";
import { copiesMainWoofer, copyOfWay, newWayFields, type WayBox } from "./newWayFields.ts";
import { addWay, setCrossover, type WayRole } from "./speaker.ts";
import type { AppState } from "./state.ts";

export interface NewWay {
  role: WayRole;
  id: string;
  /** "compare": the first way's sealed, ported and PR boxes, each sized for the driver. */
  box: WayBox | "compare";
  drivers: 1 | 2;
}

export interface AddedWay {
  /** The project with the way added, before the cabinet's step. */
  state: AppState;
  index: number;
  /** The cabinet became a box. */
  boxed: boolean;
  /** The way's box raised to the least it can be built at: the project after that, and the two sizes; null when it stays as picked. */
  least: { state: AppState; least_l: number; vb_l: number } | null;
}

/** The project with the way added; or why it can't be added. */
export function addWayStep(s: AppState, w: NewWay, d: LoadedDriver): AddedWay | string {
  const main = w.box === "none" ? -1 : copiesMainWoofer(s, w.role, w.id);
  const r = addWay(s, w.role, main >= 0 ? copyOfWay(s, main, w.drivers) : newWayFields(s, d, w.box === "compare" ? "sealed" : w.box, w.drivers));
  if (typeof r === "string") return r;
  const first = s.speaker.ways.length === 1 && s.speaker.crossover.goal === undefined;
  const box = boxForMultiWay(r.state);
  const state = fitFrontForWays(first ? setCrossover(box, { goal: "balanced" }) : box);
  const out = { state, index: r.index, boxed: box !== r.state, least: null };
  const least = raiseToLeast(cabinetStep(state), r.index);
  if (!least) return out;
  // Less than 0.1 L apart as shown ("2.1 L, not 2.1 L"): part of adding the way, nothing to tell.
  if (least.least_l.toFixed(1) === least.vb_l.toFixed(1)) return { ...out, state: least.state };
  return { ...out, least };
}
