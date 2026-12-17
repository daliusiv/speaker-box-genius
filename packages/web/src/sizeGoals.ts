/**
 * Size all with a goal: Balanced (the presets, as Size all always did), Compact or Deep (the
 * subwoofer calculator's three picks, so the app and the calculator agree), or a tuning you
 * type (each ported and PR box gets the biggest box that stays flat at it).
 */
import { setPrMount } from "./prMounting.ts";
import { findPassiveRadiators } from "@sbg/engine";
import { newDesign, type AppState, type DesignState, type PrDesign, type VentedDesign } from "./state.ts";
import { airOf, alignmentDriver, checkFromHz, driverInputOf, endCorrectionOf, runDesigns, simOptionsOf, solveDriver } from "./sim.ts";
import { FLAT_PEAK_DB, sealedPreset, sizeAllWith, ventedAlignmentFor, type SizeTargets } from "./presets.ts";
import type { QuickPr } from "./quickStart.ts";
import { alignOf, sealedPlans, ventedPlans, PICK_NAMES, type PickKey } from "./calculators/subwooferMath.ts";
import { portCandidates, portFieldsOf } from "./ports.ts";

export type SizeGoal = PickKey | { fb: number };

/** The goals in the Size all menu, with what each does. */
export const SIZE_GOALS: { key: PickKey; label: string; description: string }[] = [
  { key: "balanced", label: PICK_NAMES.balanced, description: "Flat: QB3 for ported and PR boxes, Qtc 0.707 sealed." },
  { key: "compact", label: PICK_NAMES.compact, description: "Smaller boxes, a little less deep: BB4, Qtc 0.9 sealed." },
  { key: "deep", label: PICK_NAMES.deep, description: "Home theatre: about 1.5 × the box, tuned lower (QB3 × 1.5), Qtc 0.577 sealed." },
];
export const TO_A_TUNING = "Pick an Fb (e.g. 20–24 Hz): every ported and PR box is sized and tuned for it, with a port that keeps air speed in check at the rated power.";

/** The response's highest point over its passband reference (dB) for a vented box of vb_l tuned to fb. */
function peakOf(s: AppState, solved: ReturnType<typeof solveDriver>, vb_l: number, fb: number): number | null {
  const port = portCandidates(vb_l, fb, airOf(s), null, endCorrectionOf(s))[0];
  if (!port) return null;
  const d = { ...(newDesign("vented", []) as VentedDesign), vb_l, targetFb: fb, ...portFieldsOf(port) };
  const [run] = runDesigns({ ...s, designs: [d] }, solved);
  if (!run) return null;
  let peak = -Infinity;
  for (const v of run.result.spl) if (Number.isFinite(v) && v - run.result.summary.f3RefSpl > peak) peak = v - run.result.summary.f3RefSpl;
  return peak;
}

/**
 * The biggest vented box tuned to fb whose response stays flat (within FLAT_PEAK_DB of its
 * passband): bigger than that it peaks before rolling off. Searched over 0.1–20 × Vas, then
 * narrowed to 0.5 %. Null when no size stays flat at that tuning.
 */
export function flatVolumeAt(s: AppState, fb: number): number | null {
  const a = alignOf(s);
  if (!a || !(fb > 0)) return null;
  const solved = solveDriver(s);
  const vas = a.vas_l * s.drivers;
  const flat = (vb: number) => {
    const p = peakOf(s, solved, vb, fb);
    return p !== null && p <= FLAT_PEAK_DB;
  };
  // Log grid, largest flat size followed by one that isn't.
  const n = 40;
  const grid = Array.from({ length: n + 1 }, (_, i) => 0.1 * vas * 200 ** (i / n));
  let k = -1;
  for (let i = grid.length - 1; i >= 0; i--) {
    if (flat(grid[i]!)) {
      k = i;
      break;
    }
  }
  if (k < 0) return null;
  if (k === grid.length - 1) return grid[k]!;
  let lo = grid[k]!, hi = grid[k + 1]!;
  while (hi / lo > 1.005) {
    const mid = Math.sqrt(lo * hi);
    if (flat(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** The sealed and vented targets for a goal, or why there are none (no driver yet). */
export function goalTargets(s: AppState, goal: SizeGoal): SizeTargets | string {
  if (goal === "balanced") {
    const align = alignmentDriver(solveDriver(s), s);
    if (!align) return "Enter the driver's parameters first.";
    const sealed = sealedPreset(align, s.drivers);
    const qb3 = ventedAlignmentFor(align, s.drivers);
    return {
      sealed: sealed ?? "the driver's Qts is already above 0.707",
      vented: qb3 ? { vb_l: qb3.vb_l, fb: qb3.fb, name: qb3.name } : "the driver's Qts is too high for a flat vented alignment (above about 0.6)",
    };
  }
  const a = alignOf(s);
  if (!a) return "Enter the driver's parameters first.";
  let t: SizeTargets;
  if (typeof goal === "object") {
    const vb = flatVolumeAt(s, goal.fb);
    t = {
      sealed: "a sealed box has no tuning",
      vented: vb === null ? `no box stays flat tuned to ${goal.fb} Hz` : { vb_l: vb, fb: goal.fb, name: `Fb ${goal.fb} Hz` },
    };
  } else {
    const sealed = sealedPlans(a, s.drivers).find((p) => p.key === goal)!;
    const vented = ventedPlans(s, a, s.drivers).find((p) => p.key === goal)!;
    t = {
      sealed: "box" in sealed ? { vb_l: sealed.box.vb_l, name: sealed.box.tuning } : lower(sealed.why),
      vented: "box" in vented && vented.box.fb !== undefined ? { vb_l: vented.box.vb_l, fb: vented.box.fb, name: vented.box.tuning } : lower("why" in vented ? vented.why : "no tuning"),
    };
  }
  return t;
}

/** A PR box (or group) still holding the fictional example PR: a start-up placeholder, not a choice. */
export const isExamplePr = (g: { prId?: string; prName: string }) => !g.prId && /\(fictional\)/.test(g.prName);

/**
 * How much air a box's PRs can move against its drivers: Vd (Sd × Xmax) of all the PRs over all
 * the drivers'. Null when a travel isn't known. Under 1, the PRs run out of travel first.
 */
export function prVdRatio(s: AppState, d: PrDesign): number | null {
  const driver = driverInputOf(s, solveDriver(s));
  const dVd = (driver.sd_cm2 ?? 0) * (driver.xmax_mm ?? 0) * s.drivers;
  const groups = [d, ...d.extra];
  if (!(dVd > 0) || groups.some((g) => !(g.params.xmax_mm > 0))) return null;
  return groups.reduce((sum, g) => sum + g.params.sd_cm2 * g.params.xmax_mm * g.count, 0) / dVd;
}

/**
 * Every design sized for a goal (see the module note); Balanced is Size all as it always was.
 * `notes`: the PRs picked and PRs too small, for the report (not counted as boxes sized).
 * With the database's PRs (`prs`), a PR box that still holds the example PR first gets the PR
 * finder's top pick for the goal's box (#774); a PR picked by hand is kept, with a line when it
 * moves less air than the drivers.
 */
export function sizeAllForGoal(s: AppState, goal: SizeGoal, prs: QuickPr[] | null = null): { state: AppState; changed: string[]; skipped: string[]; notes: string[] } {
  const t = goalTargets(s, goal);
  if (typeof t === "string") return { state: s, changed: [], skipped: [t], notes: [] };
  const notes: string[] = [];
  let state = s;
  const target = typeof t.vented === "string" ? null : t.vented;
  if (target) {
    const picked = pickExamplePrs(s, prs, target);
    state = picked.state;
    notes.push(...picked.changed);
  }
  const r = sizeAllWith(state, t, { bandpass: goal === "balanced" });
  for (const d of r.state.designs) {
    if (d.kind !== "pr" || isExamplePr(d) || state.volume.link === d.id) continue;
    const k = prVdRatio(r.state, d);
    if (k !== null && k < 1) notes.push(`${d.name}: its PRs move ${Math.round(k * 100)} % of the drivers' air, so they run out of travel first. Find a PR (✦ beside the PR) for a better match.`);
  }
  return { ...r, notes };
}

/** The PR boxes that still hold the example PR, each given the PR finder's top pick for the box `target`. */
export function pickExamplePrs(s: AppState, prs: QuickPr[] | null, target: { vb_l: number; fb: number }): { state: AppState; changed: string[] } {
  const want = s.designs.filter((d): d is PrDesign => d.kind === "pr" && isExamplePr(d) && s.volume.link !== d.id);
  if (!prs?.length || !want.length) return { state: s, changed: [] };
  const solved = solveDriver(s);
  const driver = driverInputOf(s, solved);
  if (driver.xmax_mm === undefined) return { state: s, changed: [] };
  const best = findPassiveRadiators(driver, prs, {
    vb_l: target.vb_l,
    targetFb: target.fb,
    losses: { ql: s.settings.losses.ql, qa: s.settings.losses.qa },
    sim: simOptionsOf(s, true),
    fMin: checkFromHz(s.highPass.on),
  }).find((r) => r.ok);
  const pr = best && prs.find((c) => c.id === best.id);
  if (!best || !pr) return { state: s, changed: [] };
  const changed: string[] = [];
  const designs = s.designs.map((d): DesignState => {
    if (!want.includes(d as PrDesign)) return d;
    changed.push(`${d.name}: ${best.count} × ${pr.name} (the best match in the database for this box)`);
    return { ...(d as PrDesign), prName: pr.name, prId: pr.id, params: pr.params, count: best.count, addedMass_g: Math.round(best.addedMass_g), extra: [] };
  });
  const volume = setPrMount({ ...s.volume, ...(pr.displacement_l !== undefined ? { prDisp_l: pr.displacement_l } : {}) }, 0, { cutout_mm: pr.cutout_mm ?? 0 });
  return { state: { ...s, designs, volume }, changed };
}

const lower = (why: string) => why.charAt(0).toLowerCase() + why.slice(1).replace(/\.$/, "");
