/**
 * Multi-way speakers through the app (simulateSpeaker) against VituixCAD 3's crossover simulation
 * (26 Nov 2026): a 3-way, an MTM with its woofers in series and a 5-way, each with its networks,
 * polarities and drivers' places, all on one 2.83 V generator. The drivers are the engine's
 * synthetic ones (re-made here exactly as written to VituixCAD, through the FRD/ZMA text); the
 * projects are in fixtures/vituixcad-multiway/cases.json (VituixCAD's mm, Y up). VituixCAD has no
 * baffle here, so the app's baffle step is off and the files count as measured on the speaker.
 * Both use the files' own phase, as VituixCAD reads it from them (minimum phase is checked against
 * VituixCAD's own in the engine's minphase.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCurve, simulatedFrd, writeFrd, writeZma, type Curve } from "@sbg/engine";
import { addWay, newWay, setListening, setWayXo, type WayRole } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const DIR = join(import.meta.dirname, "fixtures", "vituixcad-multiway");
const CASES = JSON.parse(readFileSync(join(DIR, "cases.json"), "utf8")) as Record<string, { defs: [string, string, string][]; ways: { parts: unknown[]; drivers: [string, number, number, number][]; wiring?: string; invert?: boolean }[] }>;

// The synthetic drivers (2.83 V / 1 m half space), with the level lifts the files were written with.
const DRIVERS: Record<string, [Record<string, number>, Record<string, unknown>, number | null]> = {
  "syn-sub": [{ fs: 24, qms: 4, qes: 0.38, vas_l: 120, re: 3.4, sd_cm2: 480, le_mh: 1.2 }, { kind: "sealed", vb_l: 50 }, null],
  "syn-w": [{ fs: 38, qms: 3.2, qes: 0.42, vas_l: 28, re: 5.6, sd_cm2: 132, le_mh: 0.45 }, { kind: "sealed", vb_l: 14 }, null],
  "syn-m": [{ fs: 70, qms: 3, qes: 0.5, vas_l: 3.5, re: 5.8, sd_cm2: 55, le_mh: 0.15 }, { kind: "sealed", vb_l: 2 }, null],
  "syn-t": [{ fs: 750, qms: 2.2, qes: 1.1, vas_l: 0.015, re: 4.7, sd_cm2: 7.1, le_mh: 0.05 }, { kind: "infinite-baffle" }, 90],
  "syn-st": [{ fs: 2600, qms: 2, qes: 1.4, vas_l: 0.002, re: 5.2, sd_cm2: 3.1, le_mh: 0.02 }, { kind: "infinite-baffle" }, 92],
};
const files = new Map<string, Curve>();
const ids = new Map<string, string>();
function fileId(file: string): string {
  if (ids.has(file)) return ids.get(file)!;
  const [name, ext] = file.split(".") as [string, string];
  const [ts, box, lvl] = DRIVERS[name]!;
  const r = simulatedFrd(ts as never, box as never, {}, null);
  if (lvl !== null) {
    const l = lvl - r.response.v[r.response.f.findIndex((f) => f > 5000)]!;
    r.response.v = r.response.v.map((v) => v + l);
  }
  const text = ext === "frd" ? writeFrd(r.response, ["synthetic"]) : writeZma(r.impedance, ["synthetic"]);
  const id = (name + ext).padEnd(16, "0").replace(/[^0-9a-z]/g, "0").slice(0, 16);
  files.set(id, parseCurve(text, ext === "frd" ? "spl" : "impedance", 10, { phase: true }) as Curve);
  ids.set(file, id);
  return id;
}

const ROLES: Record<number, WayRole[]> = { 2: ["woofer", "tweeter"], 3: ["woofer", "mid", "tweeter"], 5: ["woofer", "midbass", "mid", "tweeter", "supertweeter"] };
const TOP_MM = 400; // the app's y (cm, down from the baffle's top) = (TOP − VituixCAD's Y) / 10

function project(name: string): AppState {
  const c = CASES[name]!;
  const noDriver = { ts: { ...DEFAULT_STATE.ts, fs: null, qms: null, qes: null, vas_l: null } } as never;
  // VituixCAD's generator has no source resistance: Rg 0 (#1228).
  let s = { ...DEFAULT_STATE, ...newWay(noDriver), settings: { ...DEFAULT_STATE.settings, rg: 0 } } as AppState;
  c.ways.forEach((w, i) => {
    const wiring = (w.wiring ?? "parallel") as never;
    if (i === 0) {
      s = { ...s, drivers: w.drivers.length as never, wiring };
      return;
    }
    const r = addWay(s, ROLES[c.ways.length]![i]!, newWay({ ...(noDriver as object), drivers: w.drivers.length as never, wiring }));
    assert.ok(typeof r !== "string", String(r));
    s = r.state;
  });
  s = { ...s, baffle: { ...s.baffle, on: false } };
  c.ways.forEach((w, i) => {
    const [, frd, zma] = c.defs.find((d) => d[0] === w.drivers[0]![0])!;
    const ys = w.drivers.map((d) => d[2]);
    const mid = (Math.max(...ys) + Math.min(...ys)) / 2;
    s = setWayXo(s, i, {
      source: { kind: "datasheet", splice_hz: null, frd: fileId(frd), zma: fileId(zma), measuredOn: "speaker", includesTiming: false, phase: "file" } as never,
      network: w.parts as never,
      invert: !!w.invert,
      x_cm: 30,
      y_cm: (TOP_MM - mid) / 10,
      offset_mm: 0,
      ...(w.drivers.length > 1 ? { spacing_cm: (Math.max(...ys) - Math.min(...ys)) / 10 } : {}),
    } as never);
  });
  return setListening(s, { distance_m: 2, x_cm: 30, y_cm: TOP_MM / 10 });
}

const rows = (file: string) => parseCurve(readFileSync(join(DIR, file), "latin1"), file.includes("zin") ? "impedance" : "spl", 10, { phase: true });
const dB = (z: { re: number; im: number }) => 20 * Math.log10(Math.hypot(z.re, z.im));

for (const [name, label] of [["r3way", "3-way"], ["rmtm", "MTM, woofers in series"], ["r5way", "5-way"]] as const) {
  test(`${label} vs VituixCAD: sum within 0.03 dB, impedance 0.1 %, angles to ±30° within 0.5 dB outside nulls`, () => {
    const angles = [10, -10, 20, -20, 30, -30, 60, -60];
    const r = simulateSpeaker(project(name), { file: (id) => files.get(id) ?? null, angles });
    for (const w of r.ways) assert.equal(w.problem, null, `${w.name}: ${w.problem}`);
    const check = (file: string, ours: number[], tol: number, kind: "dB" | "%") => {
      const v = rows(file);
      const top = Math.max(...v.v);
      let n = 0;
      r.f.forEach((f, k) => {
        if (f < 20 || f > 20000) return;
        const j = v.f.findIndex((x) => Math.abs(x / f - 1) < 1e-3);
        if (j < 0) return;
        n++;
        const d = kind === "dB" ? ours[k]! - v.v[j]! : 100 * (ours[k]! / v.v[j]! - 1);
        // In a null well under the curve's top, a hair's difference in phase moves the depth a lot.
        const t = kind === "dB" && v.v[j]! < top - 15 ? 2 : tol;
        assert.ok(Math.abs(d) < t, `${file} ${f.toFixed(0)} Hz: ${d.toFixed(3)} ${kind}`);
      });
      assert.ok(n > 400, `${file}: ${n} points`);
    };
    check(`${name}-axial.txt`, r.sum!.map(dB), 0.03, "dB");
    check(`${name}-zin.txt`, r.zin!.map((z) => Math.hypot(z.re, z.im)), 0.1, "%");
    for (const a of r.angles) {
      const file = `${name}-ver${a.deg}.txt`;
      try {
        readFileSync(join(DIR, file));
      } catch {
        continue;
      }
      // At 60° VituixCAD and the app part by up to 0.5 dB on the 5-way's top octave (path geometry at wide angles).
      check(file, a.sum.map(dB), Math.abs(a.deg) > 30 ? 1 : 0.5, "dB");
    }
  });
}
