import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCurve } from "@sbg/engine";
import { EXPORT_FORMATS } from "../src/formats/registry.ts";
import { approxLine, baffleChoice, simFrdFormat } from "../src/formats/simFrd.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";

const run = (s: AppState, space?: string) =>
  simFrdFormat.run({ state: s, designs: [], shareUrl: "https://example.org/#z=abc" }, s.designs.map((d) => d.id), space ? { space } : {});

const text = (d: string | Uint8Array) => (typeof d === "string" ? d : new TextDecoder().decode(d));

test("Save & Export: Box response sits in Crossover tools after Driver on baffle, two files per box", () => {
  const ids = EXPORT_FORMATS.map((f) => f.id);
  assert.equal(ids.indexOf("sim-frd"), ids.indexOf("baffle-frd") + 1);
  assert.equal(simFrdFormat.group, "crossover");
  assert.equal(simFrdFormat.scope, "designs");
  assert.equal(simFrdFormat.filesPerDesign, 2);
  assert.equal(simFrdFormat.ext, ".frd + .zma");
});

test("every box on gives a response .frd and an impedance .zma, named after driver and box", () => {
  const s: AppState = { ...DEFAULT_STATE, designs: DEFAULT_STATE.designs.map((d) => ({ ...d, on: true })) };
  const r = run(s, "half");
  assert.ok(typeof r === "object" && "files" in r);
  assert.equal(r.files.length, 2 * s.designs.length);
  for (const [i, d] of s.designs.entries()) {
    const [frd, zma] = [r.files[2 * i]!, r.files[2 * i + 1]!];
    assert.match(frd.name, new RegExp(`${d.name.replace(/[^\w.-]+/g, " ").trim()} response\\.frd$`));
    assert.match(zma.name, / impedance\.zma$/);
    const c = parseCurve(text(frd.data), "spl", 10, { phase: true });
    assert.equal(c.f[0], 5);
    assert.equal(c.f.at(-1), 40000);
    assert.ok(c.phase && c.phase.length === c.f.length);
    assert.ok(text(zma.data).includes("* Freq(Hz)\tZ(Ohm)\tPhase(degrees)"));
    assert.ok(text(frd.data).includes("* Half space (2 pi), no baffle"));
    assert.ok(text(frd.data).includes("* Link: https://example.org/#z=abc"));
  }
});

test("Response: default follows Baffle step; the baffle choice names its size; the baffle file differs from half space", () => {
  const off: AppState = { ...DEFAULT_STATE, volume: { ...DEFAULT_STATE.volume, shape: "sphere" }, baffle: { ...DEFAULT_STATE.baffle, on: false, fromBox: false, width_cm: 25, height_cm: 40, x_cm: 12.5, y_cm: 12 } };
  const on: AppState = { ...off, baffle: { ...off.baffle, on: true } };
  assert.deepEqual(simFrdFormat.defaults!(off), { space: "half" });
  assert.deepEqual(simFrdFormat.defaults!(on), { space: "baffle" });
  assert.equal(baffleChoice(on), "On this baffle (25 × 40 cm)");
  const shown = simFrdFormat.optionsFor!(on)[0]!;
  assert.equal(shown.kind === "select" && shown.choices[0]!.text, "On this baffle (25 × 40 cm)");
  const half = run(on, "half");
  const baf = run(on, "baffle");
  assert.ok(typeof half === "object" && "files" in half && typeof baf === "object" && "files" in baf);
  const h = parseCurve(text(half.files[0]!.data), "spl", 10, { phase: true });
  const b = parseCurve(text(baf.files[0]!.data), "spl", 10, { phase: true });
  // Low down the baffle takes half space to full space: about −6 dB.
  assert.ok(Math.abs(b.v[0]! - h.v[0]! + 6) < 0.3);
  assert.ok(text(baf.files[0]!.data).includes("* On a baffle 25 x 40 cm"));
  // The impedance doesn't depend on the baffle.
  assert.equal(text(baf.files[1]!.data).split("\r\n").filter((l) => !l.startsWith("*")).join(), text(half.files[1]!.data).split("\r\n").filter((l) => !l.startsWith("*")).join());
});

test("open baffles: no Response field when every box on is one; the file says it's the board's own model", () => {
  const ob = { ...newDesign("ob", []), on: true };
  const s: AppState = { ...DEFAULT_STATE, designs: [ob] };
  assert.deepEqual(simFrdFormat.optionsFor!(s), []);
  const r = run(s, "baffle");
  assert.ok(typeof r === "object" && "files" in r);
  const t = text(r.files[0]!.data);
  assert.ok(t.includes("* Open baffle: the board's own dipole model (full space)"));
  assert.ok(!t.includes("On a baffle"));
});

test("approximate-above line: ka = 1 of this driver's cone", () => {
  assert.match(approxLine(DEFAULT_STATE), /^Approximate above about \d+ Hz for this driver \(ka = 1\)/);
});

test("an incomplete driver says so instead of writing files", () => {
  const s: AppState = { ...DEFAULT_STATE, ts: {} as AppState["ts"] };
  assert.equal(run(s), "Enter enough driver parameters to simulate first.");
});
