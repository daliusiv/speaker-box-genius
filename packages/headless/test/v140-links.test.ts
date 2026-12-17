/**
 * Projects made by v1.4.0, the last version before the speaker block: 56 of them (every box kind,
 * the old passive filter in 22 layouts, Baffle step typed and from the box, a linked cabinet,
 * high-pass, EQ, room gain, wiring, a comparison driver), each as that version's short link, long
 * link and project file, with that version's own curves. This version must open them all and
 * draw the same curves, and a link it writes for one must open as the same project.
 *
 * Intended differences: a baffle size typed for a box-shaped cabinet (`typedBaffle`) now
 * follows the cabinet's front, so those are compared with v1.4.0's result for the box's front.
 * PRs or ports that don't fit beside the driver are simulated where Build cuts them (#1065, D6):
 * those boxes are compared with the distance set back to 0, so nothing else may differ.
 * Max SPL of a port flared at both ends with a throat over FLARED_THROAT × narrower than its mouths:
 * its throat now holds the port limit too, as Checks' does (#1227), so that box's max_spl is
 * compared only where v1.4.0's port limit didn't set it (it can only be lower now).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readProjectFile } from "../../web/src/formats/project.ts";
import { decodeState, decodeStateAny, encodeState, encodeStateShort, type AppState } from "../../web/src/state.ts";
import { simulateState } from "../src/index.ts";
import { ventMoveOf } from "../../web/src/preview3d.ts";
import fixture from "./v1.4.0-projects.json" with { type: "json" };
import { FLARED_THROAT } from "@sbg/engine";
import { runDesigns, solveDriver } from "../../web/src/sim.ts";

interface Case {
  name: string;
  typedBaffle?: boolean;
  /** The old passive filter: on, filled in but switched off, or empty. */
  passive: string;
  /** Index of the box Build was linked to, or null. */
  link: number | null;
  long: string;
  short: string;
  designs: { label: string; vb_l: number; curves: Record<string, (number | null)[]> }[];
}
const CASES = fixture.cases as unknown as Case[];
const OUTPUT = fixture.output as Parameters<typeof simulateState>[1];

/** The project file v1.4.0 saved: the long link's body under `state` (checked equal when the fixture was made). */
const fileOf = (c: Case) =>
  JSON.stringify({ app: "speaker-box-genius", saved: "2026-11-25T00:00:00.000Z", state: JSON.parse(Buffer.from(c.long.replace(/^s=/, ""), "base64url").toString()) });

async function sameCurves(c: Case, s: AppState, form: string) {
  const sim = await simulateState(s, OUTPUT);
  assert.equal(sim.designs.length, c.designs.length, `${c.name} (${form}): boxes`);
  // #1227: boxes whose flared throat now holds the port limit.
  const throatHeld = new Set(runDesigns(s, solveDriver(s)).filter((d) => !d.compare && (d.result.summary.portThroatRatio ?? 0) > FLARED_THROAT).map((d) => d.label));
  // #1286 item 10: a line's Vb is its air less the drivers now (v1.4.0 gave the line's whole inside).
  const ran = runDesigns(s, solveDriver(s)).filter((d) => !d.compare);
  const lineLess = s.volume.driverDisp_l * s.drivers * (s.isobaric ? 2 : 1);
  c.designs.forEach((want, i) => {
    const got = sim.designs[i]!;
    assert.equal(got.label, want.label, `${c.name} (${form})`);
    const line = ran.find((d) => d.label === want.label)?.design.kind === "line";
    if (line) assert.ok(Math.abs(got.vb_l - Math.max(0, want.vb_l - lineLess)) < 0.051, `${c.name} (${form}): ${want.label} Vb ${got.vb_l}, v1.4.0 ${want.vb_l} less ${lineLess}`);
    else assert.equal(got.vb_l, want.vb_l, `${c.name} (${form}): ${want.label} Vb`);
    for (const [k, curve] of Object.entries(want.curves)) {
      const mine = got.curves[k as keyof typeof got.curves];
      assert.ok(mine, `${c.name} (${form}): ${want.label} has no ${k}`);
      curve.forEach((v, j) => {
        const w = mine[j] ?? null;
        if (v === null || w === null) assert.equal(w, v, `${c.name} (${form}): ${want.label} ${k} at ${sim.freq_hz[j]} Hz`);
        else if (k === "max_spl" && throatHeld.has(want.label)) assert.ok(w <= v + 0.011, `${c.name} (${form}): ${want.label} ${k} at ${sim.freq_hz[j]} Hz: ${w} over v1.4.0's ${v}`);
        else assert.ok(Math.abs(w - v) <= 0.011, `${c.name} (${form}): ${want.label} ${k} at ${sim.freq_hz[j]} Hz: ${w}, v1.4.0 ${v}`);
      });
    }
  });
}

test("v1.4.0 projects: every short link, long link and project file opens with v1.4.0's curves", async () => {
  assert.equal(CASES.length, 56);
  for (const c of CASES) {
    const short = await decodeStateAny(c.short);
    const long = decodeState(c.long);
    const file = readProjectFile(fileOf(c));
    assert.ok(short && long && file, `${c.name} opens`);
    assert.equal(file.dropped, 0, `${c.name}: no box of the file is reported as left out`);
    assert.deepEqual(long, short, `${c.name}: the long link is the same project`);
    assert.deepEqual(file.state, short, `${c.name}: the project file is the same project`);
    // #1065 D6: a linked box whose holes Build moves is heard from there; with no distance it is v1.4.0's.
    const moved = ventMoveOf(short) ? { ...short, designs: short.designs.map((d) => (d.id === short.volume.link && (d.kind === "pr" || d.kind === "vented") ? { ...d, ventAt: "custom" as const, ventDistance_cm: 0 } : d)) } : short;
    await sameCurves(c, moved, "short link");
  }
});

test("v1.4.0 projects: a link written for an opened one opens as the same project", async () => {
  for (const c of CASES) {
    const first = (await decodeStateAny(c.short))!;
    assert.deepEqual(await decodeStateAny(await encodeStateShort(first)), first, `${c.name}: short link`);
    assert.deepEqual(decodeState(encodeState(first)), first, `${c.name}: long link`);
  }
});

test("v1.4.0 projects: what the conversion does with the baffle, the passive filter and Build's link", async () => {
  for (const c of CASES) {
    const s = (await decodeStateAny(c.short))!;
    const way = s.speaker.ways[0]!;
    assert.equal(s.speaker.ways.length, 1, c.name);
    // A box-shaped cabinet's front is the baffle from the first open on (a typed size stays for other shapes).
    if (s.volume.shape === "box") assert.equal(s.baffle.fromBox, true, `${c.name}: the baffle follows the box`);
    else if (c.name === "baf_wedge") assert.equal(s.baffle.fromBox, false, "a wedge keeps its typed baffle");
    // The old passive filter: the way's crossover parts; a filter that was off stays, switched off.
    if (c.passive === "none") assert.deepEqual(way.network, [], c.name);
    else {
      assert.ok(way.network.length > 0, `${c.name}: the filter's parts are kept`);
      assert.equal(
        way.network.every((p) => p.off === true),
        c.passive === "off",
        `${c.name}: parts are off only when the filter was`,
      );
    }
    // The box Build was linked to is the box in the speaker.
    assert.equal(way.inSpeaker ?? null, c.link === null ? null : s.designs[c.link]!.id, `${c.name}: box in the speaker`);
  }
  assert.ok(CASES.some((c) => c.typedBaffle) && CASES.some((c) => c.passive === "off") && CASES.some((c) => c.link !== null));
});

test("v1.4.0 projects: the driver's place comes along when Baffle step was on or the place was changed", async () => {
  const at = async (name: string) => (await decodeStateAny(CASES.find((c) => c.name === name)!.short))!.speaker.ways[0]!;
  const untouched = await at("default");
  assert.equal(untouched.x_cm, null, "a place nobody set is left to Build's layout");
  assert.equal(untouched.y_cm, null);
  const on = await at("baf_typed");
  assert.deepEqual([on.x_cm, on.y_cm], [11, 20]);
  const off = await at("baf_off_typed");
  assert.deepEqual([off.x_cm, off.y_cm], [11, 20], "a place set with Baffle step off is kept too");
});

test("a link's EQ stage without its numbers is left out (it would break the filter maths)", () => {
  const raw = JSON.parse(Buffer.from(CASES.find((c) => c.name === "default")!.long.replace(/^s=/, ""), "base64url").toString());
  raw.eq = [
    { id: "a", on: true, target: "all", type: "peak", f0: 40, gain_db: 4, q: 1.2 },
    { id: "b", on: true, target: "all", type: "lowshelf", freq: 60, gain_db: -3, q: 0.7 },
    { id: "c", on: true, target: "all", type: "linkwitz", f0: 45, q0: 0.8, fp: 25 },
    { id: "d", on: true, target: "all", type: "peak", freq: 0, gain_db: 1, q: 1 },
    { id: "e", on: true, target: "all", type: "lowshelf1", freq: 80, gain_db: 0 },
  ];
  const s = decodeState("s=" + Buffer.from(JSON.stringify(raw)).toString("base64url"))!;
  assert.deepEqual(
    s.eq.map((e) => e.id),
    ["b", "e"],
  );
});

test("a project file with an infinite baffle and an open baffle reports no box left out; an unknown kind still does", () => {
  const c = CASES.find((x) => x.name === "kind_ob")!;
  const file = JSON.parse(fileOf(c));
  assert.equal(readProjectFile(JSON.stringify(file))!.dropped, 0);
  file.state.designs.push({ ...file.state.designs[0], id: "zz", kind: "from-a-newer-version" });
  const r = readProjectFile(JSON.stringify(file))!;
  assert.equal(r.dropped, 1);
  assert.equal(r.state.designs.length, 1);
});
