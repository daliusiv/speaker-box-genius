/**
 * A box's tuning held through a change of volume, as WinISD does: the port is re-cut (or the
 * PRs' added mass re-set) so Fb stays where it was. When that can't be done (the port would be
 * shorter than MIN_PORT_CM, or the PRs would need less than no added mass), the port or mass
 * stays and the tuning moves; `kept` says which happened.
 */
import { portLengthForFb, prAddedMassForFb, prFb, prGroupsAddedMassForFb, prGroupsFb, ventedFb, type Air } from "@sbg/engine";
import { portOf } from "./sim.ts";
import { MIN_PORT_CM, minPortLength } from "./ports.ts";
import { prTuning } from "./presets.ts";
import type { PortFields, PrDesign, PrGroupState } from "./state.ts";

// Moved to ports.ts (presets.ts needs them, and keepTuning.ts imports presets.ts); re-exported for existing importers.
export { MIN_PORT_CM, minPortLength };


const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * The tuning (and port length or mass) from before a burst of Vb edits: typing "150" passes 1, 15
 * and 150, and each step must aim for the tuning the box had before the first, not the last step's.
 */
export interface Hold {
  fb: number;
  from: number;
}

/**
 * Remembers a box's tuning across one burst of Vb edits (keystrokes or ↑/↓ less than `gap_ms`
 * apart, the same idea as one undo step). `take(fb, from)` returns the hold for this edit.
 */
export function burstHold(gap_ms = 1500) {
  let held: (Hold & { at: number }) | null = null;
  return {
    take(fb: number, from: number, now = Date.now()): Hold {
      if (!held || now - held.at > gap_ms) held = { fb, from, at: now };
      held.at = now;
      return { fb: held.fb, from: held.from };
    },
    /** Another edit: the next Vb edit starts a new burst. */
    clear() {
      held = null;
    },
  };
}

/** What a volume change did to the tuning. `from` / `to`: port length (cm) or added mass (g). */
export type KeptTuning<P> =
  | { kept: true; patch: Partial<P>; fb: number; from: number; to: number; what: "length" | "mass" }
  | { kept: false; patch: Partial<P>; fb: number; now: number; why: "too-short" | "no-mass" | "too-heavy"; what: "length" | "mass" };

/** A port's length for the same tuning in a box of `vbTo` litres (acting volume) instead of `vbFrom`. */
export function keepPortFb(v: PortFields, vbFrom: number, vbTo: number, ec: number, air: Air, hold?: Hold): KeptTuning<PortFields> | null {
  if (!(vbFrom > 0) || !(vbTo > 0) || !(v.length_cm > 0) || vbFrom === vbTo) return null;
  const fb = hold?.fb ?? ventedFb(vbFrom, portOf(v), v.count, ec, air);
  if (!(fb > 0)) return null;
  const len = portLengthForFb(vbTo, portOf(v, 0), fb, v.count, ec, air);
  if (len >= MIN_PORT_CM && Number.isFinite(len)) return { kept: true, patch: { length_cm: r1(len) }, fb, from: hold?.from ?? v.length_cm, to: r1(len), what: "length" };
  return { kept: false, patch: {}, fb, now: ventedFb(vbTo, portOf(v), v.count, ec, air), why: "too-short", what: "length" };
}

/** A PR box's added mass (on group `index`) for the same tuning in `vbTo` litres instead of `vbFrom`. */
export function keepPrFb(d: PrDesign, vbFrom: number, vbTo: number, air: Air, index = 0, hold?: Hold): KeptTuning<PrDesign> | null {
  if (!(vbFrom > 0) || !(vbTo > 0) || vbFrom === vbTo) return null;
  const t = prTuning(d, vbFrom, air);
  const fb = hold?.fb ?? t.fb;
  if (!(fb > 0)) return null;
  const m = t.massFor(fb, vbTo, index);
  const at = Math.min(Math.max(0, index), d.extra.length);
  const from = at === 0 ? d.addedMass_g : d.extra[at - 1]!.addedMass_g;
  if (m >= 0 && Number.isFinite(m)) {
    const mass = Math.round(m);
    const patch: Partial<PrDesign> = at === 0 ? { addedMass_g: mass } : { extra: d.extra.map((g, k) => (k === at - 1 ? { ...g, addedMass_g: mass } : g)) };
    return { kept: true, patch, fb, from: hold?.from ?? from, to: mass, what: "mass" };
  }
  return { kept: false, patch: {}, fb, now: prTuning(d, vbTo, air).fb, why: m === Infinity ? "too-heavy" : "no-mass", what: "mass" };
}

/** A bandpass chamber's PR groups for the same tuning in `vbTo` litres (the added mass on the first group). */
export function keepChamberPrsFb(groups: PrGroupState[], vbFrom: number, vbTo: number, air: Air, hold?: Hold): KeptTuning<{ groups: PrGroupState[] }> | null {
  if (!(vbFrom > 0) || !(vbTo > 0) || vbFrom === vbTo || groups.length === 0) return null;
  const engine = groups.map((g) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g }));
  const mixed = groups.length > 1;
  const g0 = groups[0]!;
  const fbAt = (vb: number) => (mixed ? prGroupsFb(vb, engine, air) : prFb(vb, g0.params, g0.count, g0.addedMass_g, air));
  const fb = hold?.fb ?? fbAt(vbFrom);
  if (!(fb > 0)) return null;
  const m = mixed ? prGroupsAddedMassForFb(vbTo, engine, fb, 0, air) : prAddedMassForFb(vbTo, g0.params, fb, g0.count, air);
  if (m >= 0 && Number.isFinite(m)) {
    const mass = Math.round(m);
    return { kept: true, patch: { groups: groups.map((g, i) => (i === 0 ? { ...g, addedMass_g: mass } : g)) }, fb, from: hold?.from ?? g0.addedMass_g, to: mass, what: "mass" };
  }
  return { kept: false, patch: {}, fb, now: fbAt(vbTo), why: m === Infinity ? "too-heavy" : "no-mass", what: "mass" };
}

/**
 * The hint line under Fb after a volume change: "Port re-cut 68.2 → 81.4 cm to keep 22.0 Hz." or
 * why the tuning moved. `len` formats a length in the reader's units; `shown`: the tuning the box
 * has now, as its Fb field reads (a length or mass is rounded, so it can be 0.1 Hz off the one held).
 */
export function keptText(k: KeptTuning<unknown> | null, len: (cm: number) => string, shown?: number): string {
  if (!k) return "";
  const hz = (f: number) => `${r1(f).toFixed(1)} Hz`;
  if (k.kept) {
    if (k.from === k.to) return "";
    return k.what === "length" ? `Port re-cut ${len(k.from)} → ${len(k.to)} to keep ${hz(shown ?? k.fb)}.` : `Added mass ${k.from} → ${k.to} g to keep ${hz(shown ?? k.fb)}.`;
  }
  const why =
    k.why === "too-short"
      ? `the port would be shorter than ${len(MIN_PORT_CM)}`
      : k.why === "no-mass"
        ? "these PRs would need less than no added mass"
        : "no added mass brings these PRs down that far";
  return `Couldn't keep ${hz(k.fb)}: ${why}. The tuning is now ${hz(shown ?? k.now)}.`;
}

/**
 * The hint line under Fb with the values it was written for (the new Vb, port length, added mass…):
 * shown only while the box still has them, so an undo, or a change made anywhere else, takes it away.
 * `fb`: the tuning it had then; stuffing, the air or the end correction can move it later (#1720).
 * A `text` that names the tuning is written once the box has it (`settleNote`): in a box sized from
 * its dimensions the edit moves the net volume too, so the tuning isn't known before.
 */
export interface KeptNote {
  text: string | ((fb: number) => string);
  fb?: number;
  applied: Record<string, unknown>;
}

const holds = (n: KeptNote, now: object) => {
  const d = now as Record<string, unknown>;
  return Object.entries(n.applied).every(([k, v]) => JSON.stringify(d[k]) === JSON.stringify(v));
};

/** The note with the tuning its edit gave (`fb`, as the Fb field reads) once the box (`now`) has the edit; else as it was. */
export function settleNote(n: KeptNote | null, now: object, fb: number): KeptNote | null {
  return n && typeof n.text === "function" && holds(n, now) ? { ...n, text: n.text(fb), fb } : n;
}

/** The note's text while `now` still has every value it was written for and the box its tuning (`fb`), else "". */
export function keptNoteText(n: KeptNote | null, now: object, fb?: number): string {
  if (!n || typeof n.text === "function") return "";
  if (n.fb !== undefined && fb !== undefined && !(Math.abs(n.fb - fb) < 0.01)) return "";
  return holds(n, now) ? n.text : "";
}

/** Why a typed tuning can't be reached, with the nearest one that can (Hz), when there is one. */
export type TuningMiss = { why: "too-short"; max: number; minLength_cm: number } | { why: "no-mass"; max: number } | { why: "too-heavy" };


/** The port length for a typed tuning (the Fb field), or why it can't be reached. */
export function tunePort(v: PortFields, vb_l: number, fb: number, ec: number, air: Air): { patch: Partial<PortFields> } | { miss: TuningMiss } {
  const len = portLengthForFb(vb_l, portOf(v, 0), fb, v.count, ec, air);
  const min = minPortLength(v);
  if (len >= min && Number.isFinite(len)) return { patch: { length_cm: r1(len), targetFb: fb } };
  return { miss: { why: "too-short", max: ventedFb(vb_l, portOf(v, min), v.count, ec, air), minLength_cm: min } };
}

/** A PR box's added mass (on group `index`) for a typed tuning, or why it can't be reached. */
export function tunePr(d: PrDesign, vb_l: number, fb: number, air: Air, index = 0): { patch: Partial<PrDesign> } | { miss: TuningMiss } {
  const t = prTuning(d, vb_l, air);
  const m = t.massFor(fb, vb_l, index);
  if (m === Infinity || !Number.isFinite(m)) return { miss: { why: "too-heavy" } };
  if (m < 0) return { miss: { why: "no-mass", max: t.bare(vb_l, index) } };
  const mass = Math.round(m);
  const at = Math.min(Math.max(0, index), d.extra.length);
  return { patch: at === 0 ? { addedMass_g: mass, targetFb: fb } : { targetFb: fb, extra: d.extra.map((g, k) => (k === at - 1 ? { ...g, addedMass_g: mass } : g)) } };
}

/** A bandpass chamber's PR groups (mass on group `index`) for a typed tuning, or why it can't be reached. */
export function tuneChamberPrs(groups: PrGroupState[], vb_l: number, fb: number, air: Air, index = 0): { groups: PrGroupState[] } | { miss: TuningMiss } {
  const engine = groups.map((g) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g }));
  const mixed = groups.length > 1;
  const g0 = groups[0]!;
  const at = Math.min(Math.max(0, index), groups.length - 1);
  const m = mixed ? prGroupsAddedMassForFb(vb_l, engine, fb, at, air) : prAddedMassForFb(vb_l, g0.params, fb, g0.count, air);
  if (m === Infinity || !Number.isFinite(m)) return { miss: { why: "too-heavy" } };
  if (m < 0) {
    const bare = mixed ? prGroupsFb(vb_l, engine.map((g, i) => (i === at ? { ...g, addedMass_g: 0 } : g)), air) : prFb(vb_l, g0.params, g0.count, 0, air);
    return { miss: { why: "no-mass", max: bare } };
  }
  return { groups: groups.map((g, i) => (i === at ? { ...g, addedMass_g: Math.round(m) } : g)) };
}

/**
 * Port fields whose change re-cuts the length so the tuning stays (WinISD's way): the port's size,
 * its flare and how many there are. Typing the Length is how the tuning is set by hand, so it moves Fb.
 */
const PORT_SIZE_KEYS = ["diameter_cm", "flare_cm", "slotWidth_cm", "slotHeight_cm", "count"] as const;

/**
 * A hand edit to a port: when it changes the port's size, flare or count, the length re-cut for the
 * tuning the box had before (`hold`: before a burst of keystrokes). `kept` says what happened, for
 * the hint line (null when the edit doesn't touch the tuning, or there's no tuning to keep).
 */
export function keepPortOnEdit<P extends PortFields & { flare_cm?: number }>(
  v: P,
  patch: Partial<P>,
  vb_l: number,
  ec: number,
  air: Air,
  hold?: Hold,
): { patch: Partial<P>; kept: KeptTuning<PortFields> | null } {
  const sized = PORT_SIZE_KEYS.some((k) => k in patch && patch[k] !== v[k]);
  if (!sized || "length_cm" in patch || "shape" in patch || !(vb_l > 0) || !(v.length_cm > 0)) return { patch, kept: null };
  const fb = hold?.fb ?? ventedFb(vb_l, portOf(v), v.count, ec, air);
  if (!(fb > 0)) return { patch, kept: null };
  const next = { ...v, ...patch };
  const r = tunePort(next, vb_l, fb, ec, air);
  const from = hold?.from ?? v.length_cm;
  if ("patch" in r) return { patch: { ...patch, ...r.patch } as Partial<P>, kept: { kept: true, patch: r.patch, fb, from, to: r.patch.length_cm!, what: "length" } };
  return { patch, kept: { kept: false, patch: {}, fb, now: ventedFb(vb_l, portOf(next), next.count, ec, air), why: "too-short", what: "length" } };
}

/** Whether a PR edit changes the model or the count of a PR (group 1, or a group in `extra`), and not an added mass. */
function prModelOrCount(d: PrDesign, patch: Partial<PrDesign>): boolean {
  if ("addedMass_g" in patch && patch.addedMass_g !== d.addedMass_g) return false;
  const swapped = (a: Partial<PrGroupState>, b: PrGroupState) => ("prId" in a && a.prId !== b.prId) || ("prName" in a && a.prName !== b.prName) || ("count" in a && a.count !== b.count);
  if (swapped(patch, d)) return true;
  const ex = patch.extra;
  if (!ex || ex.length !== d.extra.length) return false;
  return ex.some((g, i) => g.addedMass_g === d.extra[i]!.addedMass_g && swapped(g, d.extra[i]!));
}

/**
 * A hand edit to a PR box: a new PR model or count re-sets the added mass (on group `index`) for
 * the tuning the box had before. Added mass and the PR's own parameters typed by hand move Fb.
 */
export function keepPrOnEdit(d: PrDesign, patch: Partial<PrDesign>, vb_l: number, air: Air, index = 0, hold?: Hold): { patch: Partial<PrDesign>; kept: KeptTuning<PrDesign> | null } {
  if (!prModelOrCount(d, patch) || !(vb_l > 0)) return { patch, kept: null };
  const fb = hold?.fb ?? prTuning(d, vb_l, air).fb;
  if (!(fb > 0)) return { patch, kept: null };
  const next: PrDesign = { ...d, ...patch };
  const at = Math.min(Math.max(0, index), next.extra.length);
  const massOf = (x: PrDesign) => (at === 0 ? x.addedMass_g : x.extra[at - 1]!.addedMass_g);
  const r = tunePr(next, vb_l, fb, air, at);
  if ("patch" in r) {
    const out = { ...patch, ...r.patch };
    return { patch: out, kept: { kept: true, patch: r.patch, fb, from: hold?.from ?? massOf(d), to: massOf({ ...next, ...r.patch }), what: "mass" } };
  }
  const now = prTuning(next, vb_l, air).fb;
  return { patch, kept: { kept: false, patch: {}, fb, now, why: r.miss.why === "too-heavy" ? "too-heavy" : "no-mass", what: "mass" } };
}

/** A bandpass chamber's PR groups after a hand edit: a new model or count re-sets the added mass on group `index`. */
export function keepChamberPrsOnEdit(was: PrGroupState[], next: PrGroupState[], vb_l: number, air: Air, index = 0): { groups: PrGroupState[]; kept: KeptTuning<{ groups: PrGroupState[] }> | null } {
  const swapped = next.length === was.length && next.some((g, i) => g.addedMass_g === was[i]!.addedMass_g && (g.prId !== was[i]!.prId || g.prName !== was[i]!.prName || g.count !== was[i]!.count));
  if (!swapped || !(vb_l > 0)) return { groups: next, kept: null };
  const engine = (gs: PrGroupState[]) => gs.map((g) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g }));
  const fbOf = (gs: PrGroupState[]) => (gs.length > 1 ? prGroupsFb(vb_l, engine(gs), air) : prFb(vb_l, gs[0]!.params, gs[0]!.count, gs[0]!.addedMass_g, air));
  const fb = fbOf(was);
  if (!(fb > 0)) return { groups: next, kept: null };
  const at = Math.min(Math.max(0, index), next.length - 1);
  const r = tuneChamberPrs(next, vb_l, fb, air, at);
  if ("groups" in r) return { groups: r.groups, kept: { kept: true, patch: { groups: r.groups }, fb, from: was[at]!.addedMass_g, to: r.groups[at]!.addedMass_g, what: "mass" } };
  return { groups: next, kept: { kept: false, patch: {}, fb, now: fbOf(next), why: r.miss.why === "too-heavy" ? "too-heavy" : "no-mass", what: "mass" } };
}
