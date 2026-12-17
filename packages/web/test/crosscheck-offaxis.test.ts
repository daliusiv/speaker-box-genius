/**
 * A 2-way with full polar sets against VituixCAD 3 (27 Nov 2026): the sum in all 70 directions of
 * the CTA-2034 grid, and the spinorama from them. The drivers are the engine's synthetic woofer
 * and dome; each has a polar set every 10° in both planes (−170…180°) with phase: a piston of its
 * cone's size (a little wider vertically below 90°, past the first null upside down, falling 6 dB
 * more to 180°) and its acoustic centre in front of the turntable's axis (woofer 15 mm, dome 5 mm),
 * so the phase off axis turns with the angle. Written to VituixCAD as files, read back here from
 * the same text. VituixCAD's project and exports: engine fixtures/crosscheck/vituixcad-spin
 * (woofer at 0, dome 150 mm above, inverted; reference distance 100 m so both programs hear the
 * same far field).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { besselJ1, parseCurve, polarGrid, polarKey, simulatedFrd, spinorama, writeFrd, writeZma, type Curve } from "@sbg/engine";
import { addWay, DEFAULT_SOURCE, newWay, setListening, setWayXo, type OffAxisSource } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { directivityFrom, fieldJob } from "../src/speakerDirectivity.ts";
import { fieldsFor } from "../src/directivityRun.ts";

const FX = JSON.parse(readFileSync(join(import.meta.dirname, "../../engine/test/fixtures/crosscheck/vituixcad-spin/spin2way.json"), "utf8")) as { f: number[]; curves: Record<string, number[]>; cta: Record<string, number[]> };

const C = 343.2;
const DRV = {
  synw: { ts: { fs: 38, qms: 3.2, qes: 0.42, vas_l: 28, re: 5.6, sd_cm2: 132, le_mh: 0.45 }, box: { kind: "sealed", vb_l: 14 }, lvl: null, z0: 0.015 },
  synt: { ts: { fs: 750, qms: 2.2, qes: 1.1, vas_l: 0.015, re: 4.7, sd_cm2: 7.1, le_mh: 0.05 }, box: { kind: "infinite-baffle" }, lvl: 90, z0: 0.005 },
} as const;
const jinc = (x: number) => (Math.abs(x) < 1e-6 ? 1 : (2 * besselJ1(x)) / x);
/** A driver's response off axis relative to on axis, as written to VituixCAD. */
function rel(name: keyof typeof DRV, plane: "hor" | "ver", deg: number, f: number) {
  const d = DRV[name];
  const a = (Math.sqrt(d.ts.sd_cm2 / Math.PI) / 100) * (plane === "ver" && Math.abs(deg) < 90 ? 1.15 : 1);
  const k = (2 * Math.PI * f) / C;
  const t = (Math.abs(deg) * Math.PI) / 180;
  let g = jinc(k * a * Math.sin(Math.min(t, Math.PI / 2)));
  if (Math.abs(g) < 1e-3) g = g < 0 ? -1e-3 : 1e-3;
  if (Math.abs(deg) > 90) g *= 10 ** ((-6 * (Math.abs(deg) - 90)) / 90 / 20);
  const ph = -k * d.z0 * (1 - Math.cos(t));
  return { re: g * Math.cos(ph), im: g * Math.sin(ph) };
}

const files = new Map<string, Curve>();
let n = 0;
const put = (text: string, kind: "spl" | "impedance") => {
  const id = (++n).toString(16).padStart(16, "a");
  files.set(id, parseCurve(text, kind, 10, { phase: true }) as Curve);
  return id;
};
/** One driver's polar set (VituixCAD loads 71: its ver 0 is hor 0) and impedance. */
function driverFiles(name: keyof typeof DRV): { on: string; zma: string; set: OffAxisSource["files"] } {
  const d = DRV[name];
  const r = simulatedFrd(d.ts as never, d.box as never, {}, null);
  if (d.lvl !== null) {
    const l = d.lvl - r.response.v[r.response.f.findIndex((f) => f > 5000)]!;
    r.response.v = r.response.v.map((v) => v + l);
  }
  const { f, v, phase } = r.response;
  const set: OffAxisSource["files"] = [];
  for (const plane of ["hor", "ver"] as const)
    for (let deg = -170; deg <= 180; deg += 10) {
      if (plane === "ver" && deg === 0) continue;
      const vv: number[] = [];
      const pp: number[] = [];
      f.forEach((fq, i) => {
        const z = rel(name, plane, deg, fq);
        vv.push(v[i]! + 20 * Math.log10(Math.hypot(z.re, z.im)));
        const p = phase[i]! + (Math.atan2(z.im, z.re) * 180) / Math.PI;
        pp.push(((((p + 180) % 360) + 360) % 360) - 180);
      });
      set.push({ id: put(writeFrd({ f, v: vv, phase: pp }, ["synthetic polar"]), "spl"), plane, deg });
    }
  return { on: set.find((x) => x.plane === "hor" && x.deg === 0)!.id, zma: put(writeZma(r.impedance, ["synthetic"]), "impedance"), set };
}

function project(): AppState {
  const noDriver = { ts: { ...DEFAULT_STATE.ts, fs: null, qms: null, qes: null, vas_l: null } } as never;
  // VituixCAD's generator has no source resistance: Rg 0 (#1228).
  let s = { ...DEFAULT_STATE, ...newWay(noDriver), settings: { ...DEFAULT_STATE.settings, rg: 0 } } as AppState;
  const r = addWay(s, "tweeter", newWay(noDriver));
  assert.ok(typeof r !== "string", String(r));
  s = { ...r.state, baffle: { ...r.state.baffle, on: false } };
  const TOP = 40; // cm: VituixCAD's Y (mm, up) → the app's y (cm, down from the top)
  const way = (i: number, name: keyof typeof DRV, y_mm: number, network: unknown[], invert: boolean) => {
    const d = driverFiles(name);
    s = setWayXo(s, i, {
      source: { ...DEFAULT_SOURCE, kind: "datasheet", frd: d.on, zma: d.zma, measuredOn: "speaker", offAxis: { kind: "polar", files: d.set, mirror: false, measuredOn: "speaker" } },
      network: network as never,
      invert,
      x_cm: 30,
      y_cm: TOP - y_mm / 10,
      offset_mm: 0,
    });
  };
  way(0, "synw", 0, [{ pos: "series", kind: "L", L: 1, rL: 0.01 }, { pos: "shunt", kind: "C", C: 10 }], false);
  way(1, "synt", 150, [{ pos: "series", kind: "C", C: 6.8 }, { pos: "shunt", kind: "L", L: 0.33, rL: 0.01 }], true);
  return setListening(s, { distance_m: 100, x_cm: 30, y_cm: TOP });
}

test("2-way with polar sets vs VituixCAD: all 70 directions within 0.2 dB from 400 Hz, outside nulls", async () => {
  const s = project();
  const file = (id: string) => files.get(id) ?? null;
  const r = simulateSpeaker(s, { file });
  for (const w of r.ways) assert.equal(w.problem, null, `${w.name}: ${w.problem}`);
  const job = fieldJob(s, r)!;
  const d = directivityFrom(r, job, await fieldsFor(job), { s, file });
  let sum = 0;
  let count = 0;
  for (const g of polarGrid()) {
    const key = polarKey(g.plane, g.deg);
    const ref = FX.curves[key]!;
    const top = Math.max(...ref);
    d.f.forEach((f, k) => {
      // Below ~300 Hz the app uses its cabinet model under the files (VituixCAD has no cabinet).
      if (f < 400) return;
      const j = FX.f.findIndex((x) => Math.abs(x / f - 1) < 1e-3);
      if (j < 0 || ref[j]! < top - 15) return; // a null well under the curve's top
      const e = d.curves[key]![k]! - ref[j]!;
      sum += Math.abs(e);
      count++;
      assert.ok(Math.abs(e) < 0.2, `${key} ${f.toFixed(0)} Hz: ${e.toFixed(3)} dB`);
    });
  }
  assert.ok(count > 15000, `${count} points`);
  assert.ok(sum / count < 0.02, `mean ${(sum / count).toFixed(4)} dB`);
  // The spinorama of the app's own curves against VituixCAD's, from 400 Hz.
  const ours = spinorama(Object.fromEntries(Object.entries(d.curves).map(([k, v]) => [k, Array.from(v)])));
  for (const [name, mine] of [["Listening Window", ours.listeningWindow], ["Sound Power", ours.soundPower], ["Predicted In-room", ours.predictedInRoom], ["Sound Power DI", ours.soundPowerDI]] as const) {
    d.f.forEach((f, k) => {
      if (f < 400) return;
      const j = FX.f.findIndex((x) => Math.abs(x / f - 1) < 1e-3);
      if (j >= 0) assert.ok(Math.abs(mine[k]! - FX.cta[name]![j]!) < 0.1, `${name} ${f.toFixed(0)} Hz: ${(mine[k]! - FX.cta[name]![j]!).toFixed(3)} dB`);
    });
  }
});
