import { test } from "node:test";
import assert from "node:assert/strict";
import { applyBaffle, parseCurve, type Baffle } from "@sbg/engine";
import { baffleOnlyDownload, baffleOnlyFileName, coneFromSd, fitProblem, frdDownload, frdFileName, readFrd, sdFromCone, withCone } from "../src/baffleFrd.ts";
import { baffleGeometry, baffleOf, driverOffBaffle } from "../src/sim.ts";
import { EXPORT_FORMATS } from "../src/formats/registry.ts";
import { GROUPS } from "../src/formats/types.ts";
import { baffleLine } from "../src/formats/baffleFrd.ts";
import { DEFAULT_STATE, decodeState, encodeState, type AppState } from "../src/state.ts";

const B: Baffle = { width: 0.25, height: 0.4, x: 0.125, y: 0.12 };

const frdText = (phase: boolean) => {
  const lines = ["* Freq(Hz) SPL(dB) Phase(degrees)"];
  for (let f = 20; f <= 20000; f *= 1.06) lines.push(phase ? `${f.toFixed(3)}\t${(88 + Math.sin(f / 500)).toFixed(3)}\t${(-f / 100).toFixed(2)}` : `${f.toFixed(3)} ${(88).toFixed(3)}`);
  return lines.join("\r\n");
};

test("cone diameter and Sd convert both ways", () => {
  assert.equal(coneFromSd(137), 132.1);
  assert.ok(Math.abs(sdFromCone(coneFromSd(137)) - 137) < 0.25);
  assert.equal(coneFromSd(undefined), 0);
});

test("readFrd keeps phase when the file has it, and refuses impedance files", () => {
  assert.ok(readFrd("a.frd", frdText(true)).curve.phase);
  assert.equal(readFrd("a.frd", frdText(false)).curve.phase, undefined);
  assert.throws(() => readFrd("a.zma", frdText(true)), /impedance/);
  assert.throws(() => readFrd("a.txt", "* Freq(Hz) Z(Ohm) Phase\n" + frdText(true)), /impedance/);
  assert.throws(() => readFrd("a.frd", "nothing here"), /frequency response/);
});

test("fit check: off the baffle, cone too wide, over the edge, missing size", () => {
  assert.equal(fitProblem(B, 132, false), null);
  assert.match(fitProblem(B, 132, true)!, /off the baffle/);
  assert.match(fitProblem(B, 300, false)!, /wider than the baffle/);
  assert.match(fitProblem({ ...B, x: 0.05 }, 132, false)!, /edge/);
  assert.match(fitProblem(B, 0, false)!, /cone diameter/);
});

test("file names", () => {
  assert.equal(frdFileName("L16RN.frd", B), "L16RN on baffle 25x40.frd");
  assert.equal(baffleOnlyFileName(B, 132.1), "baffle 25x40 132.1 mm.frd");
});

test("Export FRD = the engine's applyBaffle on the file, with the cone typed here", () => {
  const f = readFrd("L16RN.frd", frdText(true));
  const out = frdDownload(B, 132, f);
  assert.equal(out.name, "L16RN on baffle 25x40.frd");
  const back = parseCurve(out.data as string, "spl", 10, { phase: true });
  const ref = applyBaffle(f.curve, withCone(B, 132));
  assert.equal(back.f.length, ref.f.length);
  for (let i = 0; i < ref.f.length; i++) {
    assert.ok(Math.abs(back.v[i]! - ref.v[i]!) <= 5e-5 * Math.abs(ref.v[i]!) + 1e-9);
    assert.ok(Math.abs(back.phase![i]! - ref.phase[i]!) <= 5e-5 * Math.abs(ref.phase[i]!) + 1e-9);
  }
  assert.match(out.data as string, /^\* Baffle 25 x 40 cm/);
  assert.match(out.data as string, /Phase: the file's phase plus the baffle's/);
  assert.match(frdDownload(B, 132, readFrd("x.frd", frdText(false))).data as string, /Phase: diffraction only/);
});

test("Export baffle only: on the file's frequencies, or the 1/48-octave grid with no file", () => {
  const f = readFrd("L16RN.frd", frdText(true));
  const withFile = parseCurve(baffleOnlyDownload(B, 132, f).data as string, "spl", 10, { phase: true });
  assert.equal(withFile.f.length, f.curve.f.length);
  const alone = baffleOnlyDownload(B, 132, null);
  assert.equal(alone.name, "baffle 25x40 132 mm.frd");
  const grid = parseCurve(alone.data as string, "spl", 10, { phase: true });
  assert.equal(grid.f.length, 1 + Math.round(48 * Math.log2(2000)));
  assert.match(alone.data as string, /Baffle only/);
});

/** The driver's place on the front: way 0's (Build → Front), not the baffle's. */
const placed = (s: AppState, x_cm: number, y_cm: number): AppState => ({ ...s, speaker: { ...s.speaker, ways: [{ ...s.speaker.ways[0]!, x_cm, y_cm }] } });
/** A typed baffle only stays for a cabinet that isn't a box (a box's front is the baffle). */
const SPHERE = { ...DEFAULT_STATE.volume, shape: "sphere" as const };

test("the tool adds nothing to links: the baffle state round-trips unchanged", () => {
  const s: AppState = { ...DEFAULT_STATE, volume: SPHERE, baffle: { ...DEFAULT_STATE.baffle, on: true, fromBox: false } };
  const back = decodeState(encodeState(s))!;
  assert.deepEqual(back.baffle, s.baffle);
  assert.ok(baffleOf(back, 137));
});

test("the window's baffle: Baffle step's geometry whether or not the step is on; the sim's baffleOf only when on", () => {
  const off: AppState = placed({ ...DEFAULT_STATE, volume: SPHERE, baffle: { ...DEFAULT_STATE.baffle, on: false, fromBox: false, width_cm: 30, height_cm: 45 } }, 15, 14);
  // A box-shaped cabinet's front is the baffle, whatever size was typed.
  const v = { ...DEFAULT_STATE.volume, width_cm: 30, height_cm: 48 };
  const box = baffleGeometry({ ...off, volume: v }, 137)!;
  assert.deepEqual([box.width, box.height], [v.width_cm / 100, v.height_cm / 100]);
  const on: AppState = { ...off, baffle: { ...off.baffle, on: true } };
  assert.equal(baffleOf(off, 137), null);
  assert.deepEqual(baffleOf(on, 137), baffleGeometry(off, 137));
  assert.deepEqual(baffleGeometry(off, 137), { width: 0.3, height: 0.45, x: 0.15, y: 0.14, sd_cm2: 137, c: baffleGeometry(on, 137)!.c });
  assert.equal(driverOffBaffle(off), false);
  assert.equal(driverOffBaffle(placed(off, 31, 14)), true);
  // With no place typed, the driver sits where Build puts it (centred across).
  assert.equal(baffleGeometry({ ...off, speaker: DEFAULT_STATE.speaker }, 137)!.x, 0.15);
  assert.equal(baffleGeometry({ ...off, baffle: { ...off.baffle, width_cm: 0 } }), null);
});

test("Save & Export: Driver on baffle sits in Crossover tools, picks a file, names the baffle", () => {
  const f = EXPORT_FORMATS.find((x) => x.id === "baffle-frd")!;
  assert.equal(f.group, "crossover");
  assert.equal(GROUPS.crossover, "Crossover tools");
  assert.deepEqual(Object.keys(GROUPS), ["project", "sim", "crossover", "dsp", "build"]);
  assert.ok(f.pick?.accept.includes(".frd"));
  assert.equal(f.action, "Choose a driver curve…");
  const s: AppState = placed({ ...DEFAULT_STATE, volume: SPHERE, baffle: { ...DEFAULT_STATE.baffle, fromBox: false, width_cm: 30, height_cm: 45 } }, 15, 14);
  assert.equal(baffleLine(s), "Baffle: 30 × 45 cm, typed in the window; driver 15 cm from left, 14 cm from top. You can change it in the window.");
  assert.equal(
    baffleLine({ ...s, volume: DEFAULT_STATE.volume }),
    "Baffle: 40 × 50 cm, the box's front; driver 15 cm from left, 14 cm from top. The size follows Build; the place can be changed in the window.",
  );
  // The untouched default box, no driver placed: the cabinet Build would make for the way's box (#1189), not 40 × 50.
  assert.match(baffleLine(DEFAULT_STATE), /^Baffle: 34\.5 × 43\.2 cm, the box's front; /);
  assert.equal(
    baffleLine({ ...s, volume: { ...DEFAULT_STATE.volume, width_cm: 20, height_cm: 32 } }),
    "Baffle: 20 × 32 cm, the box's front; driver 15 cm from left, 14 cm from top. The size follows Build; the place can be changed in the window.",
  );
  const ids = EXPORT_FORMATS.map((x) => x.group);
  assert.ok(ids.indexOf("crossover") > ids.lastIndexOf("sim") && ids.indexOf("crossover") < ids.indexOf("dsp"));
});

test("links keep the baffle size and place with the step off", () => {
  const s: AppState = placed({ ...DEFAULT_STATE, volume: SPHERE, baffle: { on: false, fromBox: false, width_cm: 31, height_cm: 47, x_cm: 12, y_cm: 9 } }, 12, 9);
  const back = decodeState(encodeState(s))!;
  assert.deepEqual(back.baffle, s.baffle);
  assert.deepEqual([back.speaker.ways[0]!.x_cm, back.speaker.ways[0]!.y_cm], [12, 9]);
});

test("open baffles: the Driver curve entry points go when every box on is an open baffle, and stay for a mix", async () => {
  const { importUses } = await import("../src/formats/imports.ts");
  const { newDesign } = await import("../src/state.ts");
  const { hasOpenBaffle, onlyOpenBaffles, OB_BAFFLE_HINT } = await import("../src/sim.ts");
  const frd = EXPORT_FORMATS.find((f) => f.id === "baffle-frd")!;
  const ob = { ...newDesign("ob", []), on: true };
  const sealed = { ...newDesign("sealed", [ob]), on: true };
  const cases: { name: string; designs: AppState["designs"]; any: boolean; only: boolean }[] = [
    { name: "boxed only", designs: [sealed], any: false, only: false },
    { name: "open baffle only", designs: [ob], any: true, only: true },
    { name: "mix", designs: [ob, sealed], any: true, only: false },
    { name: "open baffle + a hidden box", designs: [ob, { ...sealed, on: false }], any: true, only: true },
    { name: "a hidden open baffle", designs: [{ ...ob, on: false }, sealed], any: false, only: false },
  ];
  for (const c of cases) {
    const s: AppState = { ...DEFAULT_STATE, designs: c.designs };
    assert.equal(hasOpenBaffle(s), c.any, c.name);
    assert.equal(onlyOpenBaffles(s), c.only, c.name);
    // Save & Export → Driver on baffle
    assert.equal(frd.shown?.(s) ?? true, !c.only, c.name);
    // Open / Import → Put the driver on my baffle
    assert.equal(importUses("a.frd", !onlyOpenBaffles(s)).includes("driver-on-baffle"), !c.only, c.name);
    assert.equal(importUses("a.txt", !onlyOpenBaffles(s)).includes("driver-on-baffle"), !c.only, c.name);
  }
  assert.deepEqual(importUses("a.frd", false), ["overlay-response"]);
  assert.match(OB_BAFFLE_HINT, /^Open baffle: no baffle step/);
  // Every other format is listed whatever the boxes (Speaker response depends on the ways only; Build's on the build and the crossover).
  for (const f of EXPORT_FORMATS) if (f.id !== "baffle-frd" && f.id !== "speaker-frd" && f.group !== "build") assert.equal(f.shown, undefined, f.id);
});
