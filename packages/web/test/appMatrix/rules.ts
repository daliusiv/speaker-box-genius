/**
 * The app matrix's rules (#1570, approved 13 Dec 2026): each takes a case's run and returns what
 * is broken, in plain words. Numbers are the plan's (`plan-app-matrix.md`).
 */
import { COIL_ALPHA, passiveRadiatorModel, simulate, ventedFb } from "@sbg/engine";
import { minPortLength } from "../../src/ports.ts";
import { bestVentedPort, sealedQtc, sizeBandpassDesign, ventedAlignmentFor, ventedPresetPatch } from "../../src/presets.ts";
import { actingFactor, airOf, enclosureOf, enclosureOptsOf, lossesFor, alignmentDriver, driveOhms, driverInputOf, endCorrectionOf, portOf, runDesigns, simOptionsOf, solveDriver, systemVoltsOf, vbOf, volumeFor, type Design } from "../../src/sim.ts";
import { lineTuning, tuneLine } from "../../src/lineopt.ts";
import { portContextOf } from "../../src/portContext.ts";
import { newDesign, type DesignState } from "../../src/state.ts";
import { canonical, viewOf } from "../../src/speaker.ts";
import type { AppState, BandpassDesign } from "../../src/state.ts";
import type { Ran } from "./run.ts";

export const RULES = ["throws", "finite", "same", "fb-as-cut", "own-limits", "budget", "as-shown", "qtc", "slope", "huge-sealed", "watts-volts", "volts-linear", "pair", "impedance", "low-z", "units"] as const;
export type Rule = (typeof RULES)[number];
export type Broken = [Rule, string][];

const bad = (x: number) => !Number.isFinite(x);
const fmt = (x: number, d = 2) => x.toFixed(d);

/** Rule 2: no NaN, Infinity or undefined in what the app shows (box summaries and curves, System's sum, Checks). */
export function finite(r: Ran): Broken {
  const out: Broken = [];
  for (const w of r.ways)
    for (const d of w.designs) {
      const sm = d.result.summary;
      for (const [k, v] of Object.entries(sm)) if (typeof v === "number" && bad(v)) out.push(["finite", `way ${w.k} ${d.label}: summary.${k} = ${v}`]);
      if (bad(d.vb_l)) out.push(["finite", `way ${w.k} ${d.label}: Vb ${d.vb_l}`]);
      for (const [name, arr] of [
        ["SPL", d.result.spl],
        ["impedance", d.result.impedanceOhm],
        ["excursion", d.result.excursionMm],
        ["port speed", d.result.portVelocity],
      ] as const) {
        if (!arr) continue;
        const i = arr.findIndex((v) => bad(v));
        if (i >= 0) out.push(["finite", `way ${w.k} ${d.label}: ${name} at ${fmt(d.result.freq[i]!, 0)} Hz = ${arr[i]}`]);
      }
    }
  for (const sr of [r.before, r.after]) {
    if (!sr?.sum) continue;
    const i = sr.sum.findIndex((c) => bad(c.re) || bad(c.im));
    if (i >= 0) out.push(["finite", `System sum at ${fmt(sr.f[i]!, 0)} Hz`]);
  }
  for (const c of r.checks) {
    const text = `${c.title} ${c.detail} ${c.where ?? ""}`;
    if (/\bNaN\b|Infinity|undefined/.test(text)) out.push(["finite", `Checks: "${text.slice(0, 120)}"`]);
  }
  return out;
}

/** Rule 4: a vented box tunes where its port, as built, tunes it (to the 0.1 Hz shown). */
export function fbAsCut(r: Ran): Broken {
  const out: Broken = [];
  for (const w of r.ways)
    for (const d of w.designs) {
      const v = d.design;
      if (v.kind !== "vented" || !d.result.summary.fb) continue;
      const fb = ventedFb(d.acting_l ?? d.vb_l, portOf(v), v.count, endCorrectionOf(w.view), airOf(w.view));
      if (Math.abs(fb - d.result.summary.fb) > 0.1) out.push(["fb-as-cut", `way ${w.k} ${d.label}: shows Fb ${fmt(d.result.summary.fb)} Hz, its port in ${fmt(d.acting_l ?? d.vb_l, 1)} L tunes to ${fmt(fb)} Hz`]);
    }
  return out;
}

/** Rule 5: every box stays inside its own limits (Vb > 0, net ≤ gross, a port at least its flares' minimum). */
export function ownLimits(r: Ran): Broken {
  const out: Broken = [];
  for (const w of r.ways)
    for (const d of w.designs) {
      const v = d.design;
      if (v.kind !== "ob" && !(d.vb_l > 0)) out.push(["own-limits", `way ${w.k} ${d.label}: Vb ${d.vb_l} L`]);
      if (v.kind === "vented") {
        if (v.length_cm < minPortLength(v) - 1e-9) out.push(["own-limits", `way ${w.k} ${d.label}: port ${fmt(v.length_cm, 1)} cm, shorter than its minimum ${fmt(minPortLength(v), 1)} cm`]);
        const vol = volumeFor(w.view, v);
        if (vol.net_l > vol.gross_l + 1e-6) out.push(["own-limits", `way ${w.k} ${d.label}: net ${fmt(vol.net_l, 1)} L over gross ${fmt(vol.gross_l, 1)} L`]);
      }
    }
  return out;
}

/**
 * Rule 6: a bigger box budget never fails where a smaller one worked; rule 7: a sized box gives the
 * band its report shows. Bandpass sizing (Size this bandpass), the lowest way's box, at 40 to 150 L, without
 * the EQ or the heat of the drive: the sizing leaves them out on purpose (it sizes the box, whatever is
 * put in front of it; a coil at a set temperature does count). The box is unlinked from the cabinet, as
 * the app asks for first: the button is off on a linked box, whose rear chamber takes Build's volume.
 */
export function bandpassSizing(built: AppState): Broken {
  const out: Broken = [];
  const v = viewOf(built, 0);
  const s: AppState = {
    ...v,
    volume: { ...v.volume, link: "none" },
    settings: { ...v.settings, coilMode: v.settings.coilMode === "heated" ? "cold" : v.settings.coilMode },
  };
  const d0 = s.designs.find((d) => d.kind === "bandpass" && d.id === (canonical(built).speaker.ways[0]?.inSpeaker ?? d.id)) as BandpassDesign | undefined;
  if (!d0) return out;
  let worked: number | null = null;
  for (const total of [40, 60, 100, 150]) {
    const d = { ...d0, vb_l: total / 2, frontVb_l: total / 2 };
    const r = sizeBandpassDesign(s, d);
    if (typeof r === "string") {
      if (worked !== null) out.push(["budget", `${d0.name} (${d0.order}): sized in ${worked} L, not in ${total} L ("${r}")`]);
      continue;
    }
    worked ??= total;
    const m = /band (\d+)–(\d+) Hz/.exec(r.text);
    const ran = runOne({
      ...s,
      eq: [],
      designs: s.designs.map((x) => (x.id === d0.id ? r.design : x)),
    }).find((x) => x.design.id === d0.id);
    if (!m || !ran) continue;
    const f3 = ran.result.summary.f3;
    const hi = ran.result.summary.f3High;
    if (f3 === null || hi === null || hi === undefined || Math.abs(f3 - Number(m[1])) > 1 || Math.abs(hi - Number(m[2])) > 1)
      out.push(["as-shown", `${d0.name} (${d0.order}) in ${total} L: the report says band ${m[1]}–${m[2]} Hz, the box gives ${f3 === null ? "no F3" : fmt(f3, 0)}–${hi == null ? "?" : fmt(hi, 0)} Hz`]);
  }
  return out;
}

/**
 * Rule 8: a sealed box's Qtc is the same in the preset's sum and the simulation's summary (to 0.01),
 * at any Rg for one driver (both count it, #1580; the WinISD-style presets only, the textbook ones are
 * lossless), a cold coil and no stuffing. The summary also counts a hot
 * coil's Re and the box's own absorption (Qa); the presets don't (they size the box, not the drive, and
 * their name is the alignment's Qtc without box loss: #1657). So Qa's share is taken out of the summary's.
 */
export function qtc(r: Ran): Broken {
  const out: Broken = [];
  for (const w of r.ways) {
    // Several drivers (or an isobaric pair's two coils) share Rg in the simulation; the presets take it per driver coil.
    if (w.view.settings.coilMode !== "cold" || (w.view.settings.rg > 0 && (w.view.drivers > 1 || w.view.isobaric))) continue;
    const solved = solveDriver(w.view);
    const align = solved.missing.length ? null : alignmentDriver(solved, w.view);
    if (!align) continue;
    for (const d of w.designs) {
      if (d.design.kind !== "sealed" || d.result.summary.qtc === undefined || d.design.stuffing) continue;
      const q = sealedQtc(align, d.acting_l ?? d.vb_l, w.view.drivers);
      const { qa } = lossesFor(w.view, d.design);
      const shown = 1 / (1 / d.result.summary.qtc - (Number.isFinite(qa) ? 1 / qa : 0));
      if (Math.abs(q - shown) > 0.01) out.push(["qtc", `way ${w.k} ${d.label}: summary Qtc ${fmt(shown, 3)} without box loss, preset sum ${fmt(q, 3)}`]);
    }
  }
  return out;
}

const runOne = (s: AppState) => {
  const solved = solveDriver(s);
  return solved.missing.length ? [] : runDesigns(s, solved).filter((d) => !d.compare);
};

/**
 * Rule 9: well below its lowest resonance, a sealed box falls 12 dB/oct and a vented box 24. A passive
 * radiator box falls 24 only down to the PR's own resonance (its notch); below that the PR's suspension
 * holds it and the box falls as a sealed one, 12 (with no leak: a leak would let the pressure out).
 * The box alone: the lowest way with no baffle step, network, EQ or high-pass (box physics are the same
 * in a speaker of more ways, where the crossover and baffle shape the way's curve). Through the engine,
 * because this is below where the charts start. For a passive radiator box this hardly tests the radiator's
 * own output (10 % weaker breaks none): `packages/engine/test/textbook.test.ts` holds that to Small's circuit.
 */
export function slope(built: AppState): Broken {
  const out: Broken = [];
  const v = viewOf(built, 0);
  if ((v.speaker?.ways.length ?? 1) > 1) return out;
  // The port heard at the driver's place: one heard later doesn't cancel it fully below the tuning.
  const s = { ...v, baffle: { ...v.baffle, on: false }, settings: { ...v.settings, ventPlacement: "own" as const } };
  const solved = solveDriver(s);
  if (solved.missing.length) return out;
  for (const d of runOne(s)) {
    const x = d.design;
    if (x.kind !== "sealed" && x.kind !== "vented" && x.kind !== "pr") continue;
    const tuned = x.kind === "sealed" ? d.result.summary.fc : d.result.summary.fb;
    if (!tuned) continue;
    const notches = x.kind === "pr" ? [x, ...x.extra].map((g) => passiveRadiatorModel(g.params, g.addedMass_g, airOf(s))).map((m) => 1 / (2 * Math.PI * Math.sqrt(m.mmp * m.cmp))) : [];
    // The slope settles below the lower of a vented box's two resonances: fL² + fH² = Fs²(1 + Vas/Vb) + Fb², fL·fH = Fs·Fb.
    const fs = solved.values.fs!;
    const sum = fs ** 2 * (1 + (solved.values.vas_l! * s.drivers) / d.vb_l) + tuned ** 2;
    const lower = Math.sqrt((sum - Math.sqrt(sum ** 2 - 4 * (fs * tuned) ** 2)) / 2);
    const ref = x.kind === "sealed" ? tuned : Math.min(lower, ...notches);
    const losses = lossesFor(s, x);
    const box = enclosureOf(x, d.vb_l, x.kind === "pr" ? { ...losses, ql: Infinity } : losses, s.volume.wall_mm, s.volume, enclosureOptsOf(s));
    const { spl } = simulate(driverInputOf(s, solved), box, { ...simOptionsOf(s, true), frequencies: [ref / 8, ref / 4], highPass: null, lowPass: null, eq: [] });
    const want = x.kind === "vented" ? 24 : 12;
    const got = spl[1]! - spl[0]!;
    if (!(Math.abs(got - want) <= want / 8)) out.push(["slope", `${d.label}: ${fmt(got, 1)} dB/oct from ${fmt(ref / 8, 1)} to ${fmt(ref / 4, 1)} Hz (want ${want})`]);
  }
  return out;
}

const sameKind = (a: Design[], b: Design[]) => a.map((d) => [d, b.find((x) => x.design.id === d.design.id)] as const).filter(([, x]) => x) as [Design, Design][];

/** Rule 10: watts mode drives the volts V = √(P·R) that System and the tab both use, and volts mode at those volts plays the same. */
export function wattsVolts(built: AppState): Broken {
  const out: Broken = [];
  const s = viewOf(built, 0);
  if (s.drive !== "watts") return out;
  const r = driveOhms(s);
  const ds = runOne(s);
  if (r === null || !ds.length) return out;
  const v = Math.sqrt(s.power * r);
  const sys = systemVoltsOf(canonical(built));
  for (const d of ds) if (Math.abs(d.result.summary.volts / v - 1) > 1e-6) out.push(["watts-volts", `${d.label}: tab at ${fmt(d.result.summary.volts, 4)} V, √(P·R) = ${fmt(v, 4)} V`]);
  if (Math.abs(sys / v - 1) > 1e-6) out.push(["watts-volts", `System at ${fmt(sys, 4)} V, √(P·R) = ${fmt(v, 4)} V`]);
  for (const [a, b] of sameKind(ds, runOne({ ...s, drive: "volts", volts: v }))) {
    const k = a.result.spl.findIndex((x, i) => Math.abs(x - b.result.spl[i]!) > 0.001);
    if (k >= 0) out.push(["watts-volts", `${a.label}: watts and volts at ${fmt(v, 3)} V differ at ${fmt(a.result.freq[k]!, 0)} Hz (${fmt(a.result.spl[k]!, 3)} vs ${fmt(b.result.spl[k]!, 3)} dB)`]);
  }
  return out;
}

/** Rule 11: twice the volts plays 6.02 dB louder, with twice the excursion and port speed. */
export function voltsLinear(built: AppState): Broken {
  const out: Broken = [];
  const s = { ...viewOf(built, 0), drive: "volts" as const, volts: 2 };
  // A coil the drive heats is meant to compress (its Re rises with the power).
  if (s.settings.coilMode === "heated") return out;
  const pairs = sameKind(runOne(s), runOne({ ...s, volts: 4 }));
  for (const [a, b] of pairs) {
    const k = a.result.spl.findIndex((x, i) => Math.abs(b.result.spl[i]! - x - 20 * Math.log10(2)) > 0.01);
    if (k >= 0) out.push(["volts-linear", `${a.label}: 2 V → 4 V adds ${fmt(b.result.spl[k]! - a.result.spl[k]!, 3)} dB at ${fmt(a.result.freq[k]!, 0)} Hz`]);
    const x = a.result.excursionMm.findIndex((v, i) => v > 1e-6 && Math.abs(b.result.excursionMm[i]! / v - 2) > 0.002);
    if (x >= 0) out.push(["volts-linear", `${a.label}: 2 V → 4 V excursion × ${fmt(b.result.excursionMm[x]! / a.result.excursionMm[x]!, 3)} at ${fmt(a.result.freq[x]!, 0)} Hz`]);
    const pv = a.result.portVelocity;
    const p = pv ? pv.findIndex((v, i) => v > 1e-6 && Math.abs(b.result.portVelocity![i]! / v - 2) > 0.002) : -1;
    if (p >= 0) out.push(["volts-linear", `${a.label}: 2 V → 4 V port speed × ${fmt(b.result.portVelocity![p]! / pv![p]!, 3)} at ${fmt(a.result.freq[p]!, 0)} Hz`]);
  }
  return out;
}

/** Rule 12: two drivers in parallel in twice the box play 6 dB louder at half the impedance; in series, as loud at twice it (at Rg 0: a cable's resistance doesn't scale with them). */
export function pair(built: AppState): Broken {
  const out: Broken = [];
  const s = viewOf(built, 0);
  if (s.drivers !== 1 || (s.speaker?.ways.length ?? 1) > 1) return out;
  // A heated coil compresses; SPL from radiated power counts the two cones as one bigger piston, which beams sooner.
  if (s.settings.coilMode === "heated" || s.settings.lineSpl === "power") return out;
  // Free field: on a baffle two cones sit in other places than one, so its step and diffraction move.
  const one = {
    ...s,
    drive: "volts" as const,
    volts: 2.83,
    settings: { ...s.settings, rg: 0 },
    baffle: { ...s.baffle, on: false },
  };
  const twice = (w: "parallel" | "series") => ({
    ...one,
    drivers: 2,
    wiring: w,
    designs: one.designs.map((d) => (d.kind === "sealed" ? { ...d, vb_l: d.vb_l * 2 } : d)),
    volume: { ...one.volume, link: "none" as const },
  });
  const base = runOne({
    ...one,
    volume: { ...one.volume, link: "none" as const },
  }).filter((d) => d.design.kind === "sealed");
  for (const [w, gain, z] of [
    ["parallel", 20 * Math.log10(2), 0.5],
    ["series", 0, 2],
  ] as const) {
    for (const [a, b] of sameKind(base, runOne(twice(w)))) {
      const k = a.result.spl.findIndex((x, i) => Math.abs(b.result.spl[i]! - x - gain) > 0.05);
      if (k >= 0) out.push(["pair", `${a.label}, two in ${w}: ${fmt(b.result.spl[k]! - a.result.spl[k]!, 2)} dB at ${fmt(a.result.freq[k]!, 0)} Hz (want ${fmt(gain, 2)})`]);
      const j = a.result.impedanceOhm.findIndex((x, i) => Math.abs(b.result.impedanceOhm[i]! / x - z) > 0.01);
      if (j >= 0) out.push(["pair", `${a.label}, two in ${w}: impedance × ${fmt(b.result.impedanceOhm[j]! / a.result.impedanceOhm[j]!, 3)} at ${fmt(a.result.freq[j]!, 0)} Hz (want × ${z})`]);
    }
  }
  return out;
}

/** Rule 13: the impedance is a real load: positive, finite, its phase within ±90°. */
export function impedance(r: Ran): Broken {
  const out: Broken = [];
  for (const w of r.ways)
    for (const d of w.designs) {
      const i = d.result.impedanceOhm.findIndex((z, k) => !(z > 0) || Math.abs(d.result.impedancePhaseDeg[k]!) > 90 + 1e-6);
      if (i >= 0) out.push(["impedance", `way ${w.k} ${d.label}: ${fmt(d.result.impedanceOhm[i]!, 3)} Ω at ${fmt(d.result.impedancePhaseDeg[i]!, 1)}°, ${fmt(d.result.freq[i]!, 0)} Hz`]);
    }
  for (const sr of [r.after]) {
    if (!sr?.zin) continue;
    const i = sr.zin.findIndex((z) => !(z.re > -1e-9));
    if (i >= 0) out.push(["impedance", `System input: Re(Z) ${fmt(sr.zin[i]!.re, 3)} Ω at ${fmt(sr.f[i]!, 0)} Hz`]);
  }
  return out;
}

/** Rule 14: metric or imperial changes no result. */
export function units(built: AppState): Broken {
  const s = viewOf(built, 0);
  const other = {
    ...s,
    settings: {
      ...s.settings,
      units: s.settings.units === "metric" ? ("imperial" as const) : ("metric" as const),
    },
  };
  const a = runOne(s);
  const b = runOne(other);
  const key = (ds: Design[]) => JSON.stringify(ds.map((d) => [d.design.id, d.vb_l, d.result.summary]));
  return key(a) === key(b) ? [] : [["units", `switching to ${other.settings.units} changes the boxes' results`]];
}

/**
 * Rule 7, the rest: an applied suggestion gives the numbers it showed. The flat vented preset (its
 * Vb and Fb), Fit a port for this tuning (the box tunes to the tuning it was fitted for) and a
 * line's Tune (the line tunes to its target). The lowest way's boxes.
 */
export function suggestions(built: AppState): Broken {
  const out: Broken = [];
  const s = viewOf(built, 0);
  const solved = solveDriver(s);
  if (solved.missing.length) return out;
  const align = alignmentDriver(solved, s);
  const designs = runOne(s);
  const air = airOf(s);
  const ec = endCorrectionOf(s);
  // A port is cut to 0.1 cm: what half of that moves the tuning, plus the 0.1 Hz shown.
  const cutTolerance = (r: Design) => {
    const v = r.design;
    if (v.kind !== "vented") return 0.25;
    const vb = r.acting_l ?? r.vb_l;
    return Math.abs(ventedFb(vb, portOf({ ...v, length_cm: v.length_cm + 0.05 }), v.count, ec, air) - ventedFb(vb, portOf(v), v.count, ec, air)) + 0.15;
  };
  const runWith = (d: DesignState) =>
    runOne({
      ...s,
      designs: s.designs.map((x) => (x.id === d.id ? d : x)),
    }).find((x) => x.design.id === d.id);
  for (const d of s.designs) {
    if (d.kind === "vented") {
      const fill = actingFactor(s, d);
      // A box the cabinet is linked to offers no presets (Designs.tsx: its Vb is Build's).
      const a = align && s.volume.link !== d.id ? ventedAlignmentFor(align, s.drivers) : null;
      if (a) {
        const ctx = portContextOf(s, designs.find((x) => x.design.id === d.id)?.result, d.id);
        const { patch } = ventedPresetPatch(d, a, fill, air, ctx.internalMax_cm, (x, vb, fb) => bestVentedPort(s, x, vb, fb), ec);
        const ran = patch && runWith({ ...d, ...patch } as DesignState);
        if (ran) {
          if (Math.abs((ran.result.summary.fb ?? 0) - a.fb) > cutTolerance(ran)) out.push(["as-shown", `${d.name}: ${a.name} shows Fb ${fmt(a.fb, 1)} Hz, the applied box tunes to ${fmt(ran.result.summary.fb ?? NaN, 2)} Hz`]);
          if (Math.abs(ran.vb_l * fill - a.vb_l) > 0.1) out.push(["as-shown", `${d.name}: ${a.name} shows ${fmt(a.vb_l, 1)} L, the applied box acts as ${fmt(ran.vb_l * fill, 2)} L`]);
        }
      }
      const vb = vbOf(s, d);
      const fit = bestVentedPort(s, d, vb, d.targetFb);
      const ran = fit && runWith({ ...d, ...fit.fields } as DesignState);
      if (ran && Math.abs((ran.result.summary.fb ?? 0) - d.targetFb) > cutTolerance(ran)) out.push(["as-shown", `${d.name}: Fit a port for ${fmt(d.targetFb, 1)} Hz gives ${fit!.text}, which tunes to ${fmt(ran.result.summary.fb ?? NaN, 2)} Hz`]);
    }
    if (d.kind === "line" && d.targetFb > 0) {
      const t = tuneLine(driverInputOf(s, solved), d, d.targetFb, simOptionsOf(s, true), s.volume.wall_mm);
      if (typeof t === "string") continue;
      const got = lineTuning(driverInputOf(s, solved), t, simOptionsOf(s, true), s.volume.wall_mm);
      if (got === null || Math.abs(got / d.targetFb - 1) > 0.02) out.push(["as-shown", `${d.name}: Tune to ${fmt(d.targetFb, 1)} Hz gives a line that tunes to ${got === null ? "no clear tuning" : `${fmt(got, 2)} Hz`}`]);
    }
  }
  return out;
}

/**
 * Rule 9, the rest: a sealed box far bigger than the driver's Vas plays as an infinite baffle with an
 * open rear (one way, no baffle step, no losses' difference: Ql and Qa off), within 0.2 dB from Fs/4 to 10·Fs.
 */
export function hugeSealed(built: AppState): Broken {
  const v = viewOf(built, 0);
  if ((v.speaker?.ways.length ?? 1) > 1 || v.settings.lineSpl === "power" || v.settings.ventPlacement !== "own") return [];
  const solved = solveDriver(v);
  if (solved.missing.length || !(solved.values.vas_l! > 0) || !(solved.values.fs! > 0)) return [];
  const sealed: DesignState = {
    ...newDesign("sealed", []),
    id: "big",
    vb_l: solved.values.vas_l! * v.drivers * 2000,
  } as DesignState;
  const ib: DesignState = {
    ...newDesign("ib", []),
    id: "ib",
    rear: "open",
  } as DesignState;
  const s = {
    ...v,
    designs: [sealed, ib],
    volume: { ...v.volume, link: "none" as const },
    baffle: { ...v.baffle, on: false },
    settings: {
      ...v.settings,
      losses: { ...v.settings.losses, ql: Infinity, qa: Infinity },
    },
  };
  const [a, b] = runOne(s);
  if (!a || !b) return [];
  const fs = solved.values.fs!;
  const k = a.result.freq.findIndex((f, i) => f >= fs / 4 && f <= fs * 10 && Math.abs(a.result.spl[i]! - b.result.spl[i]!) > 0.2);
  return k < 0 ? [] : [["huge-sealed", `a ${fmt(sealed.kind === "sealed" ? sealed.vb_l : 0, 0)} L sealed box plays ${fmt(a.result.spl[k]!, 2)} dB, an infinite baffle ${fmt(b.result.spl[k]!, 2)} dB at ${fmt(a.result.freq[k]!, 0)} Hz`]];
}

/**
 * Rule 13, the rest: far below its resonance a box's impedance tends to the bank's Re (the coil's Re as
 * simulated, × the drivers' wiring): within 2 % at 0.05 Hz (below the charts' range, through the engine).
 */
export function lowZ(built: AppState): Broken {
  const out: Broken = [];
  const s = viewOf(built, 0);
  const solved = solveDriver(s);
  if (solved.missing.length) return out;
  if (s.settings.coilMode === "heated") return out;
  const drv = driverInputOf(s, solved);
  // The coil at its set temperature; an isobaric pair's two coils as wired.
  const hot = s.settings.coilMode === "fixed" ? 1 + COIL_ALPHA * (s.settings.coilTemp_C - 20) : 1;
  const iso = !s.isobaric ? 1 : s.isoCoils === "series" ? 2 : 0.5;
  const re = drv.re * hot * iso;
  const bank = s.wiring === "series" ? re * s.drivers : re / s.drivers;
  const opts = {
    ...simOptionsOf(s, true),
    fMin: 0.05,
    fMax: 0.2,
    points: 4,
    highPass: null,
    lowPass: null,
    eq: [],
  };
  for (const d of s.designs) {
    if (d.kind === "ob" || d.kind === "line" || d.kind === "bandpass") continue;
    let z: number;
    try {
      z = simulate(drv, enclosureOf(d, vbOf(s, d), lossesFor(s, d), s.volume.wall_mm, s.volume, enclosureOptsOf(s)), opts).impedanceOhm[0]!;
    } catch {
      continue;
    }
    if (Math.abs(z / bank - 1) > 0.02) out.push(["low-z", `${d.name}: ${fmt(z, 3)} Ω at 0.05 Hz, the bank's Re is ${fmt(bank, 3)} Ω`]);
  }
  return out;
}
