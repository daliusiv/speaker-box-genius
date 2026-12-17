/**
 * The app matrix's rules for the crossover and System (#1573, plan D: rules 15–26). Each takes a
 * case's run and returns what is broken, in plain words. Rule 16 (traced curves' level) and 23 (the
 * presets into resistors) don't need a case: appMatrix.test.ts runs them once.
 */
import { bandLevel, ladder, type Complex } from "@sbg/engine";
import { wayEdges } from "../../src/crossoverPreset.ts";
import { partsList } from "../../src/partsList.ts";
import { checkFromHz, deepSplitOf, limitsOf, runDesigns, solveDriver } from "../../src/sim.ts";
import { canonical, isHighPassPart, isLowPassPart, removeWay, setWaysXo, speakerDesign, viewOf, wayCount } from "../../src/speaker.ts";
import { usableRanges, wayExcursions, type SpeakerResult } from "../../src/speakerSim.ts";
import { crossoverPoints, halfWaysOf, levelPatches } from "../../src/startingPoint.ts";
import { throughNetwork, wayBand, wayLevel } from "../../src/wayLevel.ts";
import { sim, type Ran } from "./run.ts";

export const SYSTEM_RULES = ["system-tab", "band", "dips", "remove-way", "levels", "system", "parts", "checks", "excursion"] as const;
export type SystemRule = (typeof SYSTEM_RULES)[number];
export type SystemBroken = [SystemRule, string][];

const fmt = (x: number, d = 2) => x.toFixed(d);
const mag = (c: Complex) => Math.hypot(c.re, c.im);
const db = (c: Complex) => 20 * Math.log10(mag(c));
const hz = (f: number) => (f >= 1000 ? `${fmt(f / 1000, 1)} kHz` : `${fmt(f, 0)} Hz`);

/**
 * Rule 15: a one-way speaker in System plays as its own tab: the way's response before the network
 * (one driver at 2.83 V, on the speaker's baffle) equals the tab's SPL at 2.83 V per driver, to 0.01 dB,
 * where both are the box model (below the splice). Simulated source, no input filters.
 */
export function systemTab(r: Ran): SystemBroken {
  const s = r.state;
  if (wayCount(canonical(s)) !== 1) return [];
  const v = viewOf(s, 0);
  if (v.highPass.on || v.lowPass.on || v.eq.some((e) => e.on)) return [];
  const res = sim(s);
  const w = res.ways[0];
  if (!w?.source) return [];
  const at = { ...v, drive: "volts" as const, volts: 2.83 };
  const solved = solveDriver(at);
  if (solved.missing.length) return [];
  const d = speakerDesign(at, canonical(s).speaker.ways[0]!.inSpeaker);
  const tab = d && runDesigns(at, solved).find((x) => x.design.id === d.id && !x.compare);
  if (!tab) return [];
  const top = w.noDataAboveHz ?? w.spliceHz ?? 20000;
  const per = 20 * Math.log10(v.drivers);
  for (let k = 0; k < res.f.length; k++) {
    const f = res.f[k]!;
    if (f < 20 || f > top) continue;
    const j = tab.result.freq.findIndex((x) => Math.abs(x / f - 1) < 1e-9);
    if (j < 0) continue;
    const a = db(w.source[k]!);
    const b = tab.result.spl[j]! - per;
    if (Math.abs(a - b) > 0.01) return [["system-tab", `${hz(f)}: System's way ${fmt(a, 3)} dB, the tab ${fmt(b, 3)} dB per driver at 2.83 V`]];
  }
  return [];
}

/**
 * Rule 17: after Apply starting point every way gets at least an octave between its points where its
 * drivers allow it (usable range of an octave or more), and a way that gets less is named in Checks.
 */
export function band(r: Ran): SystemBroken {
  const m = r.match;
  if (!m) return [];
  const out: SystemBroken = [];
  const xo = canonical(m.project).speaker.ways;
  const edges = wayEdges(crossoverPoints(m.project, m.applied), halfWaysOf(m.project));
  const usable = usableRanges(m.applied);
  edges.forEach(([lo, hi], i) => {
    if (lo === null || hi === null) return;
    const oct = Math.log2(hi / lo);
    if (oct >= 1 - 1e-9) return;
    const id = xo[i]!.id;
    const named = r.checks.some((c) => c.id.includes(id) || c.group.id === id || c.group.id.startsWith(`${id}:`));
    if (!named) {
      const [u0, u1] = usable[i]!;
      out.push(["band", `${m.applied.ways[i]!.name} plays ${hz(lo)}–${hz(hi)} (${fmt(oct, 2)} oct; usable ${hz(u0)}–${hz(u1)}) and Checks doesn't name it`]);
    }
  });
  return out;
}

/** Rule 18: every hole in the sum that deepDips finds (System's `dips`, after Match levels) is a line in Checks. */
export function dips(r: Ran): SystemBroken {
  if (!r.after) return [];
  return r.after.dips.filter((d) => !r.checks.some((c) => c.id === `sum_dip:${Math.round(d.hz)}`)).map((d) => ["dips", `the sum dips ${fmt(-d.db, 1)} dB at ${hz(d.hz)} and Checks doesn't say so`] as [SystemRule, string]);
}

/**
 * Rule 19: removing a way takes off only the filter parts that faced it (the way below its low-pass,
 * the way above its high-pass; a new lowest way its high-pass; a lone way both); every other part
 * stays, in order.
 */
export function removeOne(r: Ran): SystemBroken {
  const s = canonical(r.state);
  const n = s.speaker.ways.length;
  if (n < 2) return [];
  const out: SystemBroken = [];
  for (let k = 0; k < n; k++) {
    const t = canonical(removeWay(s, k));
    const left = s.speaker.ways.filter((_, j) => j !== k);
    left.forEach((w, j) => {
      const jo = j >= k ? j + 1 : j;
      const lone = n === 2;
      const lp = lone || jo === k - 1;
      const hp = lone || jo === k + 1 || (k === 0 && j === 0);
      const want = w.network.filter((p) => !((hp && isHighPassPart(p)) || (lp && isLowPassPart(p))));
      const got = t.speaker.ways[j]?.network ?? [];
      if (JSON.stringify(got) !== JSON.stringify(want)) out.push(["remove-way", `removing way ${k + 1} leaves way ${jo + 1} with ${got.length} parts, want ${want.length} (${want.map((p) => `${p.kind} ${p.pos}`).join(", ")})`]);
    });
  }
  return out;
}

/**
 * Rule 21: Match levels sets every way it measured to the same level, to 0.15 dB, read off the simulated
 * ways: all their drivers, through the network with the new pad in it, plus the new trim (#1699, #1713). A second press moves
 * nothing.
 */
export function levels(r: Ran): SystemBroken {
  const m = r.match;
  if (!m?.matched) return [];
  const matched = m.matched;
  const out: SystemBroken = [];
  const points = crossoverPoints(m.project, m.applied);
  const half = halfWaysOf(m.project);
  // A way of several drivers as System's chart draws it, every driver counted (#1713), less what the
  // one amplifier puts in front of all the ways (Rg, the input filters). A single driver is read on its
  // own axis: its few centimetres more or less to the listener (up to 0.3 dB) aren't matched.
  const played = sim(setWaysXo(m.project, matched));
  const at = matched.map((p, i) => {
    const w = played.ways[i]!;
    if (!p || !w.h || !w.filter) return null;
    if (viewOf(m.project, i).drivers === 1) return wayLevel(m.applied.f, m.applied.ways[i]!, p.network, ...wayBand(i, points, m.applied.ways[i]!.fs, half)) + p.level_db;
    const alone = throughNetwork(played.f, played.f.map(() => ({ re: 1, im: 0 })), w.zBank, p.network);
    const g = 10 ** (p.level_db / 20);
    const h = w.h.map((z, k) => ({ re: (z.re * mag(alone[k]!) * g) / Math.max(1e-30, mag(w.filter![k]!)), im: (z.im * mag(alone[k]!) * g) / Math.max(1e-30, mag(w.filter![k]!)) }));
    return bandLevel(played.f, h, ...wayBand(i, points, m.applied.ways[i]!.fs, half));
  });
  const set = at.filter((x): x is number => x !== null);
  if (Math.max(...set) - Math.min(...set) > 0.15) out.push(["levels", `Match levels leaves the ways at ${at.map((x) => (x === null ? "–" : fmt(x))).join(" / ")} dB`]);
  const again = levelPatches(setWaysXo(m.project, matched), m.applied);
  matched.forEach((p, i) => {
    const q = again[i];
    if (p && JSON.stringify([q?.network, q?.level_db]) !== JSON.stringify([p.network, p.level_db])) out.push(["levels", `${m.applied.ways[i]!.name}: Match levels pressed again moves it`]);
  });
  return out;
}

const rel = (a: Complex, b: Complex) => mag({ re: a.re - b.re, im: a.im - b.im }) / Math.max(1e-12, mag(b));

/**
 * Rule 22: what the amplifier sees is every way's input in parallel (1/Z = Σ 1/Zin, muted ways too);
 * inverting every way leaves |sum| as it is; a way played alone (the others muted) is that way.
 */
export function system(r: Ran): SystemBroken {
  if (!r.after) return [];
  const out: SystemBroken = [];
  const s = r.state;
  const res: SpeakerResult = r.silent ? sim(s) : r.after;
  if (res.zin) {
    const k = res.f.findIndex((_, i) => {
      const y = res.ways.reduce((acc, w) => (w.zin ? { re: acc.re + w.zin[i]!.re / mag(w.zin[i]!) ** 2, im: acc.im - w.zin[i]!.im / mag(w.zin[i]!) ** 2 } : acc), { re: 0, im: 0 });
      const z = { re: y.re / mag(y) ** 2, im: -y.im / mag(y) ** 2 };
      return rel(z, res.zin![i]!) > 1e-6;
    });
    if (k >= 0) out.push(["system", `input impedance at ${hz(res.f[k]!)} isn't the ways' in parallel`]);
  }
  if (res.sum) {
    const flipped = sim(
      setWaysXo(
        s,
        canonical(s).speaker.ways.map((w) => ({ invert: !w.invert })),
      ),
    );
    const k = res.f.findIndex((_, i) => Math.abs(mag(flipped.sum![i]!) / mag(res.sum![i]!) - 1) > 1e-9);
    if (k >= 0) out.push(["system", `inverting every way changes |sum| at ${hz(res.f[k]!)} (${fmt(db(res.sum[k]!), 3)} → ${fmt(db(flipped.sum![k]!), 3)} dB)`]);
    const xo = canonical(s).speaker.ways;
    for (const k of new Set([0, xo.length - 1])) {
      const h = res.ways[k]?.h;
      if (!h) continue;
      const solo = sim(s, new Set(xo.filter((_, j) => j !== k).map((w) => w.id)));
      const i = solo.sum ? res.f.findIndex((_, i) => rel(solo.sum![i]!, h[i]!) > 1e-9) : 0;
      if (i >= 0) out.push(["system", `${res.ways[k]!.name} played alone isn't the way at ${hz(res.f[i]!)}`]);
    }
  }
  return out;
}

/**
 * Rule 24: the parts list has every value finite and positive, and its powers add up: what the
 * amplifier puts into each way (pink noise, 100 W into 8 Ω) is what its parts take plus what reaches
 * its drivers (driverShares' share), to 1 %.
 */
export function parts(r: Ran): SystemBroken {
  if (!r.after) return [];
  const out: SystemBroken = [];
  const res = r.after;
  const xo = canonical(r.state).speaker.ways;
  const networks = xo.map((w) => w.network);
  const list = partsList(res, networks, 100, "exact");
  for (const x of list) {
    const p = x.part;
    // An RLC part with C 0 has no capacitor (a baffle step coil is R ∥ L as an RLCp).
    const vals = [p.R, p.L, (p.kind === "RLC" || p.kind === "RLCp") && p.C === 0 ? undefined : p.C, p.rL].filter((v) => v !== undefined) as number[];
    if (!vals.length || vals.some((v) => !(v > 0) || !Number.isFinite(v))) out.push(["parts", `way ${x.way + 1} ${x.ref}: ${x.value}`]);
    if (![x.powerW, x.vPeak, x.iPeak, x.suggested].every((v) => Number.isFinite(v) && v >= 0)) out.push(["parts", `way ${x.way + 1} ${x.ref}: stress ${x.powerW} W ${x.vPeak} V ${x.iPeak} A`]);
  }
  const ks = res.f.map((_, k) => k).filter((k) => k % 4 === 0);
  const lf = ks.map((k) => Math.log(res.f[k]!));
  const widths = lf.map((_, i) => ((i < lf.length - 1 ? lf[i + 1]! : lf[i]!) - (i > 0 ? lf[i - 1]! : lf[i]!)) / 2);
  const total = widths.reduce((a, b) => a + b, 0);
  const v2 = 100 * 8;
  networks.forEach((net, w) => {
    const zb = res.ways[w]?.zBank;
    const on = net.filter((p) => !p.off);
    if (!zb || !on.length) return;
    let pin = 0;
    let pload = 0;
    ks.forEach((k, j) => {
      const z = zb[k]!;
      const l = ladder(on, z, 2 * Math.PI * res.f[k]!);
      pin += (widths[j]! / total) * v2 * (l.zin.re / mag(l.zin) ** 2);
      pload += (widths[j]! / total) * v2 * mag(l.t) ** 2 * (z.re / mag(z) ** 2);
    });
    const lost = list.filter((x) => x.way === w).reduce((a, x) => a + x.powerW, 0);
    if (Math.abs(lost + pload - pin) > 0.01 * pin) out.push(["parts", `way ${w + 1}: ${fmt(pin, 2)} W in, the parts take ${fmt(lost, 2)} W and the drivers ${fmt(pload, 2)} W`]);
  });
  return out;
}

/** Rule 25: Checks has no line twice, and every line about a way or box names one that exists. */
export function checks(r: Ran): SystemBroken {
  const out: SystemBroken = [];
  const seen = new Set<string>();
  const s = canonical(r.state);
  const ways = new Map(s.speaker.ways.map((w, i) => [w.id, new Set(viewOf(s, i).designs.map((d) => d.id))]));
  const designs = new Set([...ways.values()].flatMap((x) => [...x]));
  for (const c of r.checks) {
    if (seen.has(c.id)) out.push(["checks", `"${c.title}" (${c.id}) twice`]);
    seen.add(c.id);
    if (c.group.kind === "way" && !ways.has(c.group.id)) out.push(["checks", `"${c.title}" names way ${c.group.id}, which isn't there`]);
    if (c.group.kind === "box") {
      const [w, d] = c.group.id.split(":");
      if (!ways.get(w!)?.has(d!)) out.push(["checks", `"${c.title}" names box ${c.group.id}, which isn't there`]);
    }
    for (const d of c.designIds ?? []) if (!designs.has(d)) out.push(["checks", `"${c.title}" is about box ${d}, which isn't there`]);
  }
  return out;
}

/**
 * A curve at f between its grid points: a cubic through the four around it, in log frequency. The tab and
 * System run on different grids; a straight line between points was nearly 2 % off beside a steep dip.
 */
function cubicAt(freq: Float64Array, y: Float64Array, f: number): number {
  let j = 1;
  while (j < freq.length - 1 && freq[j]! < f) j++;
  const from = Math.min(Math.max(0, j - 2), freq.length - 4);
  const at = [0, 1, 2, 3].map((k) => from + k);
  return at.reduce((sum, a) => sum + y[a]! * at.reduce((w, b) => (a === b ? w : (w * Math.log(f / freq[b]!)) / Math.log(freq[a]! / freq[b]!)), 1), 0);
}

/**
 * Rule 26: a one-way speaker's excursion is the same in its tab (what limitsOf grades) and in System
 * (wayExcursions), to 1 %, from where limitsOf starts looking; and limitsOf's peak is the tab curve's.
 */
export function excursion(r: Ran): SystemBroken {
  const s = r.state;
  if (wayCount(canonical(s)) !== 1) return [];
  const v = viewOf(s, 0);
  const solved = solveDriver(v);
  if (solved.missing.length || !(v.xmax_mm > 0)) return [];
  const d = speakerDesign(v, canonical(s).speaker.ways[0]!.inSpeaker);
  const tab = d && runDesigns(v, solved).find((x) => x.design.id === d.id && !x.compare);
  const e = wayExcursions(s)[0];
  if (!tab || !e?.pctXmax) return [];
  const lo = deepSplitOf(tab.result, v.highPass.on) ?? checkFromHz(v.highPass.on, tab.result.summary.f3);
  const out: SystemBroken = [];
  const { freq, excursionMm } = tab.result;
  let peak = 0;
  for (let k = 0; k < freq.length; k++) {
    const f = freq[k]!;
    if (f < lo || f > e.f[e.f.length - 1]!) continue;
    peak = Math.max(peak, excursionMm[k]!);
    const sysMm = (cubicAt(e.f, e.pctXmax, f) / 100) * v.xmax_mm;
    // 1 %, or 0.5 % of Xmax (near a port's tuning the curve dips steeply, and the grids differ).
    if (Math.abs(sysMm - excursionMm[k]!) > Math.max(0.01 * excursionMm[k]!, 0.005 * v.xmax_mm) && !out.length) out.push(["excursion", `${hz(f)}: the tab ${fmt(excursionMm[k]!, 3)} mm, System ${fmt(sysMm, 3)} mm`]);
  }
  // The curve at `lo` itself too (between grid points, as limitsOf reads it where the curve falls from there).
  const i = freq.findIndex((f) => f >= lo);
  if (i > 0) peak = Math.max(peak, excursionMm[i - 1]! + (Math.log(lo / freq[i - 1]!) / Math.log(freq[i]! / freq[i - 1]!)) * (excursionMm[i]! - excursionMm[i - 1]!));
  const x = limitsOf(tab.result, v.xmax_mm, v.highPass.on).x;
  // limitsOf reads its peak between grid points: within 0.5 % of the curve's highest point.
  if (x !== null && Math.abs(x / peak - 1) > 0.005) out.push(["excursion", `limitsOf's peak ${fmt(x, 3)} mm, the tab's curve peaks at ${fmt(peak, 3)} mm above ${hz(lo)}`]);
  return out;
}
export const systemRules = (r: Ran): SystemBroken => [...systemTab(r), ...band(r), ...dips(r), ...removeOne(r), ...levels(r), ...system(r), ...parts(r), ...checks(r), ...excursion(r)];
