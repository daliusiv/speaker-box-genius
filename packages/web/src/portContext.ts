/**
 * What the port checks and the box cards need to know about a design (its port speed, the box it sits
 * in, where Build moves its vent), and a port that fits straight. Moved out of App so Checks can be
 * worked out without the app on the page (the app matrix test, #1571).
 */
import { type AppState, type DesignState } from "./state.ts";
import { type Design, airOf, driveLabel, endCorrectionOf, portLimitOf, portPeaks, shapeOf, slotFoldOf, volumeFor } from "./sim.ts";
import { type PortWall, bentStartOf, insideOf } from "./bentPort.ts";
import { type VentMove, ventMoveOf } from "./preview3d.ts";
import { cabinetFor, cabinetIfPicked } from "./cabinet.ts";
import { chuffingFix, portCandidates, portFieldsOf } from "./ports.ts";
import { fmtQ } from "./units.ts";
import { insideLongest_cm, lowestMode_hz } from "@sbg/engine";
import { placedText } from "./ventPlace.ts";
import { wayPortsOf } from "./buildCut.ts";
import { speakerDesign } from "./speaker.ts";

/** A port that fits straight in this box at its tuning (the simplest to build), as the design's fields; null when none does. */
export function refitPort(state: AppState, d: Design): Partial<DesignState> | null {
  const fb = d.result.summary.fb;
  if (d.design.kind !== "vented" || !fb) return null;
  const p = portCandidates(d.vb_l, fb, airOf(state))[0];
  return p ? (portFieldsOf(p) as Partial<DesignState>) : null;
}

// Checks and the box cards ask on every render (a tab switch included); the answer only changes
// with the project (state) or the box's simulation (result). Solving the cabinet for a compared box
// (cabinetIfPicked) was most of a tab switch's time on a multi-way speaker.
const portContexts = new WeakMap<AppState, Map<string, { r: unknown; ctx: ReturnType<typeof portContextOf> }>>();
/** What the port checks need to know about a design: its simulated peak port speed and the box it sits in. */
/** "Port air too fast"'s advice for a box whose port is over the line (#1345 Q1: the chuffing chip's sentence, in Checks). */
export function portFixOf(state: AppState, designs: Design[], d: Design): string | undefined {
  const v = d.design;
  if (v.kind !== "vented" && v.kind !== "bandpass") return undefined;
  const ctx = portContext(state, designs, v.id);
  const limit = portLimitOf(state);
  const len = (cm: number) => fmtQ(cm, "len", state.settings.units);
  const ends = ctx.portVelocityAt === "ends";
  if (v.kind === "vented") return ctx.portVelocity !== null && ctx.portVelocity > limit ? chuffingFix(v, d.vb_l, ctx.portVelocity, limit, endCorrectionOf(state), airOf(state), len, ends) : undefined;
  // A bandpass: the chamber port that is over (front first, as its chip sat).
  if (v.frontOpening === "port" && ctx.portVelocity !== null && ctx.portVelocity > limit) return chuffingFix(v.front, v.frontVb_l, ctx.portVelocity, limit, endCorrectionOf(state), airOf(state), len, ends);
  if (v.rearOpening === "port" && ctx.rearPortVelocity !== null && ctx.rearPortVelocity > limit) return chuffingFix(v.rear, d.vb_l, ctx.rearPortVelocity, limit, endCorrectionOf(state), airOf(state), len);
  return undefined;
}

export function portContext(state: AppState, designs: Design[], id: string, inSpeaker?: string | null) {
  const r = designs.find((x) => x.design.id === id)?.result;
  let per = portContexts.get(state);
  if (!per) portContexts.set(state, (per = new Map()));
  const key = `${id}|${inSpeaker === undefined ? "-" : String(inSpeaker)}`;
  const hit = per.get(key);
  if (hit && hit.r === r) return hit.ctx;
  const ctx = portContextOf(state, r, id, inSpeaker);
  per.set(key, { r, ctx });
  return ctx;
}

/** The lowest of several ways' box in the speaker. */
function inOneCabinet(state: AppState, id: string): boolean {
  const ways = state.speaker?.ways ?? [];
  return ways.length > 1 && (state.speaker?.viewWay ?? 0) === 0 && speakerDesign(state, ways[0]!.inSpeaker)?.id === id;
}

export function portContextOf(state: AppState, r: Design["result"] | undefined, id: string, inSpeaker?: string | null) {
  // The same peaks the summary table and Checks grade (limitsOf), so the chips never disagree with them.
  const { front: peak, rear: rearPeak } = r ? portPeaks(r, state.highPass.on) : { front: null, rear: null };
  const built = cabinetFor(state, id, inSpeaker);
  // A box that's only compared (the lowest way's, not the one in the speaker): the cabinet Build would size for it (#910).
  const own = !built && inSpeaker !== undefined ? cabinetIfPicked(state, id) : null;
  const v = built ?? own;
  // The slot as Build folds it in that cabinet (#776).
  const design = state.designs.find((d) => d.id === id);
  const fold = v ? slotFoldOf({ ...state, volume: v }, design) : null;
  let internalMax_cm: number | null = null;
  let boxMode_hz: number | null = null;
  if (v) {
    internalMax_cm = insideLongest_cm(shapeOf(v), v.wall_mm);
    boxMode_hz = lowestMode_hz(shapeOf(v), v.wall_mm, airOf(state).c);
  }
  return {
    portVelocity: peak,
    rearPortVelocity: rearPeak,
    internalMax_cm,
    boxMode_hz,
    fold,
    portTakes_l: v && design?.kind === "vented" ? (volumeFor({ ...state, volume: v }, design).deductions.find((x) => /port/i.test(x.label))?.litres ?? null) : null,
    own_cm: own ? (own.shape === "box" ? [own.width_cm, own.height_cm, own.depth_cm] : []) : null,
    // Where Build puts the port or PRs when they don't fit the wall asked for (#901).
    ventMove: v ? ventMoveCached(state, v, id) : null,
    // The box in the speaker, built in a Box cabinet: placed in Build (#1065, D5).
    placed: built && built.shape === "box" && design ? placedText(state, design) : null,
    cabinet_cm: v && v.shape === "box" ? [v.width_cm, v.height_cm, v.depth_cm] : null,
    // A bent port's legs (#1113): the cabinet's inside, and the wall the port starts from.
    inside_cm: v && v.shape === "box" ? insideOf(v, 0) : null,
    portWall: (design?.kind === "vented" ? (design.vent?.wall ?? "front") : "front") as PortWall,
    bentStart_cm: design?.kind === "vented" && v ? bentStartOf(design.vent, v.wall_mm) : undefined,
    // One of several ways' lowest: the legs clear the other ways' boxes, as the cut list has them (#1853).
    legs: built && inOneCabinet(state, id) ? (wayPortsOf(state).get(0)?.legs ?? null) : null,
    portVelocityAt: r?.summary.portVelocityAt ?? "throat",
    portCompression: r?.summary.portCompression ?? null,
    portLimit: portLimitOf(state),
    rms: state.settings.velocity === "rms",
    drive: driveLabel(state),
  };
}

// The box cards ask on every render; the cut list behind the answer only changes with the project.
const ventMoves = new WeakMap<AppState, Map<string, VentMove | null>>();
export function ventMoveCached(state: AppState, v: AppState["volume"], id: string): VentMove | null {
  let per = ventMoves.get(state);
  if (!per) ventMoves.set(state, (per = new Map()));
  const key = `${id}|${v.shape}|${v.width_cm}|${v.height_cm}|${v.depth_cm}|${v.wall_mm}`;
  if (!per.has(key)) per.set(key, ventMoveOf({ ...state, volume: { ...v, link: id } }));
  return per.get(key) ?? null;
}

