/**
 * The app matrix's action sequences (plan tier T2, #1575): from a case's built project, 5 to 20
 * seeded random user actions through the app's own state functions (switch way, a box's Vb, hide and
 * show a box, Add a way, remove a way, Build's shape). After every action the cheap rules: no throw,
 * nothing shown NaN or infinite (rule 2), canonical / cabinetStep / fitCabinet idempotent (36) and an
 * action on one way leaves the others alone (39). The full set runs on the project the sequence ends
 * with (appMatrix.test.ts).
 */
import { addWayStep } from "../../src/addWayStep.ts";
import { cabinetStep, removeWayAt, setSpeakerVb } from "../../src/cabinet.ts";
import { reshape } from "../../src/cabinetLimits.ts";
import { canonical, setWayDesign, viewOf, wayCount } from "../../src/speaker.ts";
import type { AppState } from "../../src/state.ts";
import { rng } from "./cases.ts";
import { driverFor } from "./drivers.ts";
import { finite } from "./rules.ts";
import { idempotent, oneWayAction } from "./rulesState.ts";
import { runCase } from "./run.ts";
import type { AnyRule } from "./known.ts";

export interface Sequence {
  /** The actions taken, in plain words. */
  steps: string[];
  /** The project the sequence ends with. */
  state: AppState;
  /** What the cheap rules found, with the step it happened at. */
  broken: [AnyRule, string][];
}

type Action = (s: AppState, r: () => number) => [string, AppState] | null;

const pick = <T>(xs: readonly T[], r: () => number): T => xs[Math.floor(r() * xs.length)]!;

/** The boxes of way k that carry a volume. */
const boxesOf = (s: AppState, k: number) => viewOf(s, k).designs.filter((d) => "vb_l" in d && d.vb_l > 0);

const ACTIONS: Action[] = [
  // Switch to another way (the view switcher).
  (s, r) => {
    const k = Math.floor(r() * wayCount(s));
    return [`switch to way ${k + 1}`, viewOf(s, k)];
  },
  // A box's Vb, as typed in its field.
  (s, r) => {
    const k = Math.floor(r() * wayCount(s));
    const ds = boxesOf(s, k);
    if (!ds.length) return null;
    const d = pick(ds, r);
    if (!("vb_l" in d)) return null;
    const f = pick([0.8, 1.1, 1.25], r);
    const vb = Math.round(d.vb_l * f * 10) / 10;
    // A box the cabinet is linked to shows its Vb read-only (Designs.tsx VbField): one way's follows
    // Build's dimensions; a speaker's is typed in System or Build (setSpeakerVb).
    if (viewOf(s, k).volume.link === d.id) {
      if (wayCount(s) === 1) return null;
      return [`way ${k + 1}: the speaker's box Vb × ${f} (System)`, cabinetStep(setSpeakerVb(s, k, vb))];
    }
    return [`way ${k + 1}: ${d.id}'s Vb × ${f}`, cabinetStep(setWayDesign(s, k, d.id, { vb_l: vb }))];
  },
  // Hide or show a box (its dot).
  (s, r) => {
    const k = Math.floor(r() * wayCount(s));
    const ds = viewOf(s, k).designs;
    if (!ds.length) return null;
    const d = pick(ds, r);
    const on = !d.on;
    return [`way ${k + 1}: ${on ? "show" : "hide"} ${d.id}`, setWayDesign(s, k, d.id, { on })];
  },
  // Add a way (the Add a way menu), then the step App runs after it.
  (s, r) => {
    if (wayCount(s) >= 5) return null;
    const roles = s.speaker.ways.map((w) => w.role);
    const role = !roles.includes("tweeter") ? "tweeter" : !roles.includes("mid") ? "mid" : !roles.includes("supertweeter") ? "supertweeter" : null;
    if (!role) return null;
    const d = driverFor(role, Math.floor(r() * 4));
    const box = role === "mid" ? pick(["none", "sealed"] as const, r) : "none";
    const added = addWayStep(s, { role, id: d.id, box, drivers: 1 }, d.driver);
    if (typeof added === "string") return null;
    return [`add a ${role} (${d.id}, ${box})`, cabinetStep(added.least?.state ?? added.state)];
  },
  // Remove a way above the lowest.
  (s, r) => {
    const n = wayCount(s);
    if (n < 2) return null;
    const k = 1 + Math.floor(r() * (n - 1));
    return [`remove way ${k + 1}`, cabinetStep(removeWayAt(s, k))];
  },
  // Build's Shape (one way).
  (s, r) => {
    if (wayCount(s) !== 1) return null;
    const k = pick(["box", "wedge", "cylinder", "sphere", "frustum"] as const, r);
    if (k === s.volume.shape) return null;
    return [`Build: shape ${k}`, cabinetStep({ ...s, volume: reshape(s, k) })];
  },
];

/** A sequence of 5 to 20 actions from `start`, the same every run for the same seed. */
export function actionSequence(start: AppState, seed: number): Sequence {
  const r = rng(seed);
  const length = 5 + Math.floor(r() * 16);
  const steps: string[] = [];
  const broken: [AnyRule, string][] = [];
  let s = canonical(start);
  for (let tries = 0; steps.length < length && tries < length * 5; tries++) {
    const act = pick(ACTIONS, r);
    let next: [string, AppState] | null;
    try {
      next = act(s, r);
    } catch (e) {
      broken.push(["throws", `step ${steps.length + 1}: ${(e as Error).message.slice(0, 160)}`]);
      break;
    }
    if (!next) continue;
    const [what, t] = next;
    steps.push(what);
    // App stores every change through cabinetStep (useUndoable's step), hidden boxes too. A way switch
    // stores nothing in App (`wayIdx` is React state); the matrix puts it through cabinetStep all the same.
    s = canonical(cabinetStep(t));
    const at = `after step ${steps.length} (${what})`;
    try {
      for (const [rule, text] of [...finite(runCase(s, { asIs: true })), ...idempotent(s), ...oneWayAction(s)]) broken.push([rule, `${at}: ${text}`]);
    } catch (e) {
      broken.push(["throws", `${at}: ${(e as Error).message.slice(0, 160)}`]);
      break;
    }
    if (broken.length) break;
  }
  return { steps, state: s, broken };
}
