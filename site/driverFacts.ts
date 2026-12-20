/**
 * The quick facts on a driver page: "At a glance" under the button (the box to start with and six
 * numbers), from the same designs and sizes the sections below show, and the useful range strip above
 * the response charts.
 */
import { C } from "../packages/engine/src/index.ts";
import { unpackCurve } from "../packages/engine/src/curveCodec.ts";
import type { Driver } from "../packages/schema/src/index.ts";
import type { Design } from "../packages/web/src/sim.ts";
import { refFreq, sens283, typeLabel, valueAt, type DriverPage } from "./driverPage.ts";

const r1 = (v: number) => String(Math.round(v * 10) / 10);
const mm = (v: number) => String(Math.round(v * 100) / 100);

const KIND = { vented: "Ported", sealed: "Sealed", pr: "Passive radiator", ib: "Infinite baffle" } as const;
type Kind = keyof typeof KIND;
/** Under this Fs/Qes a driver leans to a sealed box (as the page's own text says). */
const EBP_SEALED = 50;

/** The page's box to start with: sealed first for a driver that leans to one, else ported, PR, sealed, infinite baffle; the first the page has. */
export function startBox(p: DriverPage): Design {
  const order: Kind[] = p.rec.ts.fs / p.rec.ts.qes < EBP_SEALED ? ["sealed", "vented", "pr", "ib"] : ["vented", "pr", "sealed", "ib"];
  for (const k of order) {
    const d = p.designs.find((x) => x.design.kind === k);
    if (d) return d;
  }
  return p.designs[0]!;
}

/** The tiles: label, value, the small line under it. One with nothing published behind it is left out. */
export function glanceTiles(p: DriverPage): [string, string, string][] {
  const d = startBox(p);
  const kind = d.design.kind as Kind;
  const s = d.result.summary;
  const tiles: [string, string, string][] = [];
  if (kind === "ib") tiles.push(["Box to start with", KIND.ib, "free air"]);
  else tiles.push(["Box to start with", `${KIND[kind]}, ${r1(d.vb_l)} L`, kind === "sealed" ? (d.design.preset ?? "") : s.fb ? `tuned to ${r1(s.fb)} Hz` : ""]);
  if (s.f3 !== null) tiles.push(["F3 in that box", `${r1(s.f3)} Hz`, "−3 dB point"]);
  // As in the boxes table: without a published Xmax and rating it would be the app's defaults talking.
  const f = refFreq(p);
  const max = valueAt(d.result.freq, d.result.maxSpl, f);
  if (p.rec.ts.xmax_mm !== undefined && p.rec.ts.pe_w && Number.isFinite(max)) tiles.push(["Max SPL in that box", `${Math.round(max)} dB`, `at ${f} Hz, 1 m`]);
  tiles.push(["Sensitivity", `≈ ${r1(sens283(p.rec))} dB`, "2.83 V / 1 m"]);
  const ph = p.rec.physical;
  if (ph?.cutout_mm !== undefined) tiles.push(["Cutout", `⌀ ${mm(ph.cutout_mm)} mm`, "front mount"]);
  else if (ph?.cutout_w_mm !== undefined && ph.cutout_h_mm !== undefined) tiles.push(["Cutout", `${mm(ph.cutout_w_mm)} × ${mm(ph.cutout_h_mm)} mm`, "front mount"]);
  if (ph?.depth_mm !== undefined) tiles.push(["Mounting depth", `${mm(ph.depth_mm)} mm`, "behind the baffle face"]);
  return tiles;
}

export function glance(p: DriverPage): string {
  return `<div class="glance"><dl>${glanceTiles(p).map(([k, v, small]) => `<div><dt>${k}</dt><dd>${v}${small ? `<small>${small}</small>` : ""}</dd></div>`).join("")}</dl></div>\n`;
}

// ---------------------------------------------------------------------------
// Useful range
// ---------------------------------------------------------------------------

/** A traced response this far over its own average counts as a cone peak (dB). */
const PEAK_DB = 5;
/** The average is taken from here up to where the beam narrows (Hz). */
const AVERAGE_FROM = 200;

/** Where a cone of this area starts to narrow the sound: ka = 1, the app's own usable-range rule (Hz). */
export const beamHz = (sd_cm2: number) => C / (2 * Math.PI * Math.sqrt(sd_cm2 / 1e4 / Math.PI));

/** The first point above `beam` that is PEAK_DB over the average from 200 Hz to `beam`, on the traced response; undefined without one. */
export function firstPeak(curve: { f: readonly number[]; v: readonly number[] }, beam: number): number | undefined {
  const within = curve.v.filter((v, i) => curve.f[i]! >= AVERAGE_FROM && curve.f[i]! <= beam);
  if (!within.length) return undefined;
  const mean = within.reduce((a, b) => a + b, 0) / within.length;
  const i = curve.f.findIndex((f, j) => f > beam && curve.v[j]! >= mean + PEAK_DB);
  return i < 0 ? undefined : curve.f[i];
}

export interface UsefulRange {
  kind: Kind;
  low: number;
  beam: number;
  peak?: number;
}

/** A driver's useful range; null for subwoofers (they have none above their box), and where the beam narrows below the box's F3. */
export function usefulRange(p: DriverPage): UsefulRange | null {
  if (/subwoofer/.test(typeLabel(p.rec))) return null;
  const d = startBox(p);
  const low = d.result.summary.f3;
  const beam = beamHz(p.rec.ts.sd_cm2);
  if (low === null || !(beam > low)) return null;
  const frd = (p.rec as Driver).traced?.frd;
  const peak = frd ? firstPeak(unpackCurve(frd).curve, beam) : undefined;
  return { kind: d.design.kind as Kind, low, beam, ...(peak !== undefined ? { peak } : {}) };
}

/** A frequency to two figures: "32 Hz", "650 Hz", "4.2 kHz". */
function hzText(f: number): string {
  const v = Number(f.toPrecision(2));
  return v >= 1000 ? `${v / 1000} kHz` : `${v} Hz`;
}

function stripSvg(u: UsefulRange, aria: string, narrow: boolean): string {
  const W = narrow ? 340 : 686;
  const L = narrow ? 10 : 20;
  const x = (f: number) => L + (Math.log10(Math.min(20000, Math.max(20, f)) / 20) / 3) * (W - 2 * L);
  const n = (v: number) => v.toFixed(1);
  const tall = narrow ? 42 : 34;
  const ends = [u.low, u.beam, ...(u.peak ? [u.peak] : [])];
  const parts: [string, number, number, string[]][] = [
    ["u0", 20, u.low, []],
    ["u1", u.low, u.beam, ["Wide,", "even spread"]],
    ["u2", u.beam, u.peak ?? 20000, ["Beam", "narrows"]],
    ...(u.peak ? [["u3", u.peak, 20000, ["Cone", "peaks"]] as [string, number, number, string[]]] : []),
  ];
  const wide = (s: string) => s.length * 7;
  let out = "";
  for (const [cls, from, to, words] of parts) {
    const a = x(from) + (from > 20 ? 1 : 0);
    const w = x(to) - (to < 20000 ? 1 : 0) - a;
    if (w <= 0) continue;
    out += `<rect class="${cls}" x="${n(a)}" y="30" width="${n(w)}" height="${tall}" rx="3"/>`;
    // On one line when it fits, on two when that does, else the colour and the caption say it.
    const mid = a + w / 2;
    const one = words.join(" ");
    const y = 30 + tall / 2;
    if (words.length && wide(one) + 8 <= w) out += `<text class="in" x="${n(mid)}" y="${n(y + 4.5)}" text-anchor="middle">${one}</text>`;
    else if (words.length && narrow && Math.max(...words.map(wide)) + 4 <= w) out += words.map((s, i) => `<text class="in" x="${n(mid)}" y="${n(y - 3 + 15 * i)}" text-anchor="middle">${s}</text>`).join("");
  }
  // The frequencies over their lines; two that would touch lean away from each other.
  const at = ends.map((f) => ({ x: x(f), text: hzText(f), anchor: "middle" })).filter((m, i, all) => m.text !== all[i - 1]?.text);
  for (let i = 0; i + 1 < at.length; i++) {
    if (at[i + 1]!.x - at[i]!.x < (wide(at[i]!.text) + wide(at[i + 1]!.text)) / 2 + 6) {
      if (at[i]!.anchor === "middle") at[i]!.anchor = "end";
      at[i + 1]!.anchor = "start";
    }
  }
  for (const m of at) {
    const w = wide(m.text);
    const left = m.anchor === "end" ? m.x - w : m.anchor === "start" ? m.x : m.x - w / 2;
    const anchor = left < 2 ? "start" : left + w > W - 2 ? "end" : m.anchor;
    out += `<path class="um" d="M${n(m.x)} 24V${30 + tall + 6}"/><text x="${n(left < 2 ? 2 : left + w > W - 2 ? W - 2 : m.x)}" y="18" text-anchor="${anchor}">${m.text}</text>`;
  }
  const base = 30 + tall + 22;
  const axis: [number, string, string][] = [[20, "20", "start"], [100, "100", "middle"], [1000, "1k", "middle"], ...(narrow ? [] : [[10000, "10k", "middle"] as [number, string, string]]), [20000, "20k", "end"]];
  out += axis.map(([f, s, a]) => `<text class="v" x="${n(x(f))}" y="${base}" text-anchor="${a}">${s}</text>`).join("");
  return `<svg class="chart ur" viewBox="0 0 ${W} ${base + 6}" role="img" aria-label="${aria}">${out}</svg>`;
}

/** The useful range strip: the box's F3, where the beam narrows and, with a traced response, the first cone peak. */
export function rangeStrip(p: DriverPage): string {
  const u = usefulRange(p);
  if (!u) return "";
  const box = u.kind === "ib" ? "an infinite baffle" : `the ${KIND[u.kind].toLowerCase()} box`;
  const aria = `Useful range: from ${hzText(u.low)} in ${box}, beam narrows from about ${hzText(u.beam)}${u.peak ? `, cone peaks from about ${hzText(u.peak)}` : ""}`;
  const points = [`F3 ${u.kind === "ib" ? "in" : "of"} ${box}`, "where the cone is wide enough to narrow the sound", ...(u.peak ? ["the first peak in the traced response below"] : [])];
  const list = points.length > 2 ? `${points.slice(0, -1).join(", ")}, and ${points.at(-1)}` : points.join(", and ");
  return `<figure class="dimdraw"><div class="ch-wide">${stripSvg(u, aria, false)}</div><div class="ch-narrow">${stripSvg(u, aria, true)}</div><figcaption>Useful range, for choosing a crossover: ${list}.</figcaption></figure>\n`;
}

export const FACTS_STYLE = `
.glance{margin:1.4rem 0 0}
.glance dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1px;margin:0;overflow:hidden;border:1px solid var(--border);border-radius:.7rem;background:var(--border)}
.glance dl>div{padding:.75rem .95rem;background:var(--card)}
.glance dt{color:var(--muted);font-size:.86rem;line-height:1.35}
.glance dd{margin:.15rem 0 0;font-size:1.15rem;font-weight:650;line-height:1.35;color:var(--fg);font-variant-numeric:tabular-nums}
.glance small{display:block;color:var(--muted);font-size:.84rem;font-weight:400}
.how-fold{margin:1rem 0;padding:.2rem 1rem;border:1px solid var(--border);border-radius:.6rem}
.how-fold summary{min-height:44px;display:list-item;padding:.6rem 0;color:var(--fg);font-weight:600;cursor:pointer}
.how-fold p{margin:.2rem 0 .8rem;color:var(--muted);font-size:.92rem}
.ur .u0{fill:#35404e}
.ur .u1{fill:#2f7f8a}
.ur .u2{fill:#a8742f}
.ur .u3{fill:#8f3f3f}
.ur .um{stroke:var(--fg);stroke-width:1.5}
.ur text.in{fill:#fff}
@media (min-width:600.02px){.glance dl>div:last-child:nth-child(3n+1){grid-column:span 3}.glance dl>div:last-child:nth-child(3n+2){grid-column:span 2}}
@media (max-width:600px){.glance dl{grid-template-columns:repeat(2,minmax(0,1fr))}.glance dl>div{padding:.65rem .8rem}.glance dl>div:last-child:nth-child(odd){grid-column:span 2}}
`;
