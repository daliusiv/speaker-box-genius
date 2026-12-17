/**
 * The app matrix's Build rules (#1574, plan E: rules 27–33; 34 is cabinetChecks.ts, which runs on
 * every case too). Each takes the built project and its Checks and returns what is broken, in plain
 * words. The cabinet matrix (cabinetMatrix.test.ts: Built as, cabinets, walls, pinned drivers) runs
 * them on its cases as well.
 */
import { buildCutOf } from "../../src/buildCut.ts";
import type { CheckedIssue } from "../../src/checks.ts";
import { frontOf } from "../../src/frontGeometry.ts";
import { EDGE_MM, cutoutFromSd } from "../../src/placement.ts";
import { asBuilt, linkCabinet, volumeFor } from "../../src/sim.ts";
import { cabinetPlan } from "../../src/sections.ts";
import { allWays, canonical, speakerDesign, viewOf } from "../../src/speaker.ts";
import type { AppState } from "../../src/state.ts";

export const BUILD_RULES = ["on-front", "front-size", "frames-boxes", "mtm", "one-way-vb", "cutout", "linked"] as const;
export type BuildRule = (typeof BUILD_RULES)[number];
export type BuildBroken = [BuildRule, string][];

const fmt = (x: number, d = 1) => x.toFixed(d);
/** A Checks row about way `id` of one of these kinds. */
const flagged = (checks: readonly { id: string; kind: string }[], id: string, kinds: readonly string[]) => checks.some((c) => kinds.includes(c.kind) && c.id.includes(id));
const FRONT_KINDS = ["frame_overlap", "cutout_off", "front_short", "box_overlap"] as const;

/** Each driver's frame on the front: circles (cm) by way. */
function frames(s: AppState) {
  const { W, H, ways } = frontOf(s);
  const circles = ways.flatMap((w, i) => {
    const p = w.placement;
    const dy = w.drivers > 1 ? p.spacing_cm / 2 : 0;
    return (w.drivers > 1 ? [p.y_cm - dy, p.y_cm + dy] : [p.y_cm]).map((y) => ({ way: i, x: p.x_cm, y, r: w.frame_cm }));
  });
  return { W, H, ways, circles };
}

/** Rule 27: every driver's frame is on its front, or Checks says it isn't. */
export function onFront(s: AppState, checks: readonly CheckedIssue[]): BuildBroken {
  const c = canonical(s);
  if (c.speaker.ways.length < 2) return [];
  const { W, H, circles } = frames(c);
  const out: BuildBroken = [];
  for (const k of circles) {
    const by = Math.max(k.r - k.x, k.x + k.r - W, k.r - k.y, k.y + k.r - H);
    if (by > 0.05 && !flagged(checks, c.speaker.ways[k.way]!.id, FRONT_KINDS)) out.push(["on-front", `way ${k.way + 1}'s frame (${fmt(k.r * 2)} cm) runs ${fmt(by)} cm off the ${fmt(W)} × ${fmt(H)} cm front with no Checks row`]);
  }
  return out;
}

/**
 * Rule 28: a front the app sized for the ways is at least as wide as the widest frame, and as the
 * widest cutout with the edge margin (EDGE_MM) either side. (The frame sits on the front to its edge:
 * EDGE_MM is the cutout's margin, as frontMinimum and the cut list have it.)
 */
export function frontSize(s: AppState): BuildBroken {
  const c = canonical(s);
  if (c.speaker.ways.length < 2 || c.volume.shape !== "box" || c.speaker.ways.some((w) => typeof w.x_cm === "number" || typeof w.y_cm === "number")) return [];
  const { W, ways } = frames(c);
  const frame = Math.max(...ways.map((w) => 2 * w.frame_cm));
  const cut = Math.max(...cutoutsOf(c)) / 10 + (2 * EDGE_MM) / 10;
  const need = Math.max(frame, cut);
  return W + 0.05 < need ? [["front-size", `the front is ${fmt(W)} cm wide; the widest frame needs ${fmt(frame)} cm, the widest cutout and its margins ${fmt(cut)} cm`]] : [];
}

/** Each way's cutout (mm): the typed one, else the cone's estimate (tweeters: none until typed). */
function cutoutsOf(c: AppState): number[] {
  return allWays(c).map((v, i) => {
    const role = c.speaker.ways[i]!.role;
    const typed = v.volume.driverCutout_mm;
    return typed > 0 ? typed : role === "tweeter" || role === "supertweeter" ? 0 : cutoutFromSd(v.ts.sd_cm2 ?? 50);
  });
}

/** Rule 29: no box or section on the front covers another way's driver frame, unless Checks says so. */
export function framesBoxes(s: AppState, checks: readonly CheckedIssue[]): BuildBroken {
  const c = canonical(s);
  const plan = cabinetPlan(c);
  if (!plan) return [];
  const { circles } = frames(c);
  const out: BuildBroken = [];
  for (const sp of plan.spaces) {
    if (sp.shape === "main") continue;
    const x0 = sp.outer.x / 10,
      x1 = (sp.outer.x + sp.outer.w) / 10,
      y0 = sp.outer.y / 10,
      y1 = (sp.outer.y + sp.outer.h) / 10;
    for (const k of circles) {
      if (k.way === sp.way || sp.holds.includes(k.way) || (sp.within ?? []).includes(k.way)) continue;
      const dx = Math.max(x0 - k.x, 0, k.x - x1);
      const dy = Math.max(y0 - k.y, 0, k.y - y1);
      const into = k.r - Math.hypot(dx, dy);
      // A frame overlapping a box's wall a little is fine (it sits on the front board); its cutout reaching in is cabinetChecks' own-air.
      if (into > 0.3 * k.r && !flagged(checks, c.speaker.ways[k.way]!.id, FRONT_KINDS) && !flagged(checks, c.speaker.ways[sp.way]!.id, FRONT_KINDS))
        out.push(["frames-boxes", `the way ${sp.way + 1} ${sp.shape} covers ${fmt(into)} cm of way ${k.way + 1}'s frame, with no Checks row`]);
    }
  }
  return out;
}

/** Rule 30: a way of two drivers under a way sits either side of it (an MTM), unless placed by hand. */
export function mtm(s: AppState): BuildBroken {
  const c = canonical(s);
  const xo = c.speaker.ways;
  const { ways } = frames(c);
  const out: BuildBroken = [];
  // As placement.ts mtmAround (#1278): not when an open baffle or a line places its own drivers, a
  // way sits in a chamber, the pair's spacing is typed or the way above has two drivers too.
  const low = speakerDesign(viewOf(c, 0), xo[0]?.inSpeaker);
  if (low && (low.kind === "ob" || low.kind === "line" || low.kind === "ib")) return [];
  ways.forEach((w, i) => {
    const above = ways[i + 1];
    if (w.drivers !== 2 || !above || above.drivers !== 1 || typeof xo[i]!.y_cm === "number" || typeof xo[i + 1]!.y_cm === "number") return;
    if (typeof xo[i]!.spacing_cm === "number" || xo[i]!.chamberIn || xo[i + 1]!.chamberIn) return;
    const lo = w.placement.y_cm - w.placement.spacing_cm / 2;
    const hi = w.placement.y_cm + w.placement.spacing_cm / 2;
    if (!(lo < above.placement.y_cm && above.placement.y_cm < hi)) out.push(["mtm", `way ${i + 1}'s two drivers at ${fmt(lo)} and ${fmt(hi)} cm, way ${i + 2} at ${fmt(above.placement.y_cm)} cm: not either side of it`]);
  });
  return out;
}

/** Rule 31, one way: the box Build makes holds its Vb within 3 %, or Checks says it doesn't. */
export function oneWayVb(s: AppState, checks: readonly CheckedIssue[]): BuildBroken {
  const c = canonical(s);
  if (c.speaker.ways.length !== 1 || c.volume.shape !== "box") return [];
  const d = speakerDesign(c, c.speaker.ways[0]!.inSpeaker);
  if (!d || (d.kind !== "sealed" && d.kind !== "vented" && d.kind !== "pr") || !(d.vb_l > 0)) return [];
  const net = volumeFor(asBuilt(c), d).net_l;
  if (Math.abs(net / d.vb_l - 1) <= 0.03) return [];
  return checks.some((x) => /^(cabinet_short|cabinet_spare|box|build)/.test(x.kind)) ? [] : [["one-way-vb", `the box Build makes holds ${fmt(net, 2)} L for ${fmt(d.vb_l, 2)} L, with no Checks row`]];
}

/**
 * Rule 32: one cutout per driver everywhere: the typed one, else the cone's estimate (tweeters: none),
 * in the cabinet plan and in the cut list.
 */
export function cutout(s: AppState): BuildBroken {
  const c = canonical(s);
  const out: BuildBroken = [];
  const want = cutoutsOf(c);
  const plan = cabinetPlan(c);
  for (const sp of plan?.spaces ?? []) if (want[sp.way]! > 0 && Math.abs(sp.cutout_mm - want[sp.way]!) > 0.5) out.push(["cutout", `the plan cuts way ${sp.way + 1} at ${fmt(sp.cutout_mm, 0)} mm, its cutout is ${fmt(want[sp.way]!, 0)} mm`]);
  if (c.volume.shape === "box") {
    let cut: ReturnType<typeof buildCutOf> | null = null;
    try {
      cut = buildCutOf(c.speaker.ways.length > 1 ? c : asBuilt(c), "box", new Map(), new Map(), c.ts.sd_cm2);
    } catch {
      return out;
    }
    if (cut?.kind === "cut") {
      const sizes = new Set(want.filter((x) => x > 0).map((x) => Math.round(x)));
      for (const h of cut.c.holes)
        if (/cutout/i.test(h.name) && !/passive/i.test(h.name) && (h.diameter ?? 0) > 0 && !sizes.has(Math.round(h.diameter!)))
          out.push(["cutout", `the cut list's "${h.name}" is ${fmt(h.diameter!, 0)} mm; the drivers' cutouts are ${[...sizes].join(", ")} mm`]);
    }
  }
  return out;
}

/** Rule 33: what Build shows linked is the project's link: two ways up linkCabinet changes nothing; one way Build links its box (asBuilt). */
export function linked(s: AppState): BuildBroken {
  const c = canonical(s);
  const d = speakerDesign(c, c.speaker.ways[0]!.inSpeaker);
  if (!d || d.kind === "line" || d.kind === "ib" || d.kind === "ob") return [];
  if (c.speaker.ways.length > 1) return linkCabinet(s) === s ? [] : [["linked", "linkCabinet changes a project the cabinet step already linked"]];
  if (d.kind === "bandpass") return [];
  return asBuilt(s).volume.link === d.id ? [] : [["linked", `Build would show box ${asBuilt(s).volume.link}, the speaker plays ${d.id}`]];
}

export const buildRules = (s: AppState, checks: readonly CheckedIssue[]): BuildBroken => [...onFront(s, checks), ...frontSize(s), ...framesBoxes(s, checks), ...mtm(s), ...oneWayVb(s, checks), ...cutout(s), ...linked(s)];
