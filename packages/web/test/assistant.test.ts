import { test } from "node:test";
import assert from "node:assert/strict";
import { TS_PARAMS, type TsParam, type TsValues } from "@sbg/engine";
import { loadDatabase } from "../../db-tools/src/load.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { speakerDesign } from "../src/speaker.ts";
import { bentLegs } from "../src/bentPort.ts";
import type { LoadedDriver } from "../src/library.ts";
import { needsSpace } from "../src/ports.ts";
import { PORT_LIMIT, lineFoldOf, limitsOf, volumeFor, portLimitOf, portRoom_cm, runDesigns, solveDriver } from "../src/sim.ts";
import { assistantRole, firstPassGoal, GD_CYCLES, carCabinOf, cyclesText, mountsFit, dividerFor, portDisplacement_l, decodeShared, decodeSharedAny, driverFits, encodeShared, encodeSharedShort, insideOf, prShortlist, spaceGross_l, LINE_FOLD_MAX, LINE_MAX_CM, LINE_MIN_AREA, bandpassShortlist, evaluateDriver, goalFor, lineShortlist, portCandidates, loadOptions, openResults, prefilter, rankResults, type AssistantGoal, type AssistantResult, type IndexRow } from "../src/assistant.ts";

// The database as the app loads it: index rows, and full records by id.
const db = loadDatabase();
const rows: IndexRow[] = db.drivers.map(({ id, data: d, flags }) => ({
  id,
  brand: d.brand,
  model: d.model,
  type: d.type,
  ohms: d.nominal_ohms,
  coil_ohms: d.voice_coils === 2 ? (d.ts_wiring === "series" ? d.nominal_ohms / 2 : d.nominal_ohms * 2) : undefined,
  size_in: d.size_in,
  fs: d.ts.fs,
  qts: d.ts.qts ?? (d.ts.qms * d.ts.qes) / (d.ts.qms + d.ts.qes),
  vas_l: d.ts.vas_l,
  xmax_mm: d.ts.xmax_mm,
  pe_w: d.ts.pe_w,
  sd_cm2: d.ts.sd_cm2,
  flags: flags.length ? flags.map((f) => f.code) : undefined,
}));
const recs = new Map(db.drivers.map((e) => [e.id, e.data]));
function loaded(id: string): LoadedDriver {
  const rec = recs.get(id)!;
  const ts: TsValues = {};
  for (const k of Object.keys(TS_PARAMS) as TsParam[]) {
    const v = (rec.ts as unknown as Record<string, number | undefined>)[k];
    if (typeof v === "number") ts[k] = v;
  }
  return {
    name: `${rec.brand} ${rec.model}`,
    brand: rec.brand,
    nominal_ohms: rec.nominal_ohms,
    ts,
    le_mh: rec.ts.le_mh,
    xmax_mm: rec.ts.xmax_mm,
    pe_w: rec.ts.pe_w,
    dvcWiring: rec.voice_coils === 2 ? (rec.ts_wiring ?? "parallel") : undefined,
    cutout_mm: rec.physical?.cutout_mm,
    depth_mm: rec.physical?.depth_mm,
  };
}
function runAll(goal: AssistantGoal): { results: AssistantResult[]; tried: number; ms: number } {
  const t = performance.now();
  const cands = prefilter(rows, goal);
  const results = cands.flatMap((r) => evaluateDriver(DEFAULT_STATE, r, loaded(r.id), goal));
  return { results: rankResults(results, goal), tried: cands.length, ms: performance.now() - t };
}

test("drivers whose Xmax looks wrong for the cone are left out; other flags aren't", () => {
  const goal = { ...goalFor("home", "balanced"), sizeMin_in: 0, sizeMax_in: 30 };
  const base = rows.find((r) => prefilter([r], goal).length === 1)!;
  assert.ok(base, "a driver the prefilter keeps");
  assert.equal(prefilter([{ ...base, flags: ["xmax-high"] }], goal).length, 0);
  assert.equal(prefilter([{ ...base, flags: ["xmax-low"] }], goal).length, 0);
  assert.equal(prefilter([{ ...base, flags: ["size-sd"] }], goal).length, 1);
});

test("loads: DVC coils and two drivers are wired for the amplifier's minimum load", () => {
  // Dual 4 Ω coils: parallel 2 Ω or series 8 Ω.
  assert.deepEqual(
    loadOptions({ ohms: 2, coil_ohms: 4 }, { drivers: 1, minLoad_ohm: 2 }).map((o) => [o.load, o.dvc]),
    [[2, "parallel"], [8, "series"]],
  );
  assert.deepEqual(loadOptions({ ohms: 4 }, { drivers: 2, minLoad_ohm: 4 }).map((o) => [o.load, o.wiring]), [[8, "series"]]);
  assert.equal(loadOptions({ ohms: 4 }, { drivers: 1, minLoad_ohm: 8 }).length, 0);
});

for (const use of ["car", "home", "hifi"] as const) {
  for (const priority of ["balanced", "deep", "loud", "small"] as const) {
    test(`${use} / ${priority}: results within the limits, ranked by the priority`, () => {
      const goal = goalFor(use, priority);
      const { results, tried, ms } = runAll(goal);
      assert.ok(tried > 10, `tried ${tried}`);
      assert.ok(results.length > 5, `${results.length} results`);
      for (const r of results) {
        assert.ok(r.vb_l <= goal.maxVolume_l + 0.05, `${r.name} ${r.vb_l} L`);
        assert.ok(r.load_ohm >= goal.minLoad_ohm, `${r.name} ${r.load_ohm} Ω`);
      }
      const top = results.slice(0, 10).filter((r) => r.over.length === 0);
      const f3 = (r: AssistantResult) => r.f3;
      if (priority === "deep") for (let i = 1; i < top.length; i++) assert.ok(f3(top[i - 1]!) <= f3(top[i]!));
      if (priority === "loud") for (let i = 1; i < top.length; i++) assert.ok(top[i - 1]!.loud_db >= top[i]!.loud_db);
      if (priority === "small") for (const r of results) assert.ok(f3(r) <= goal.targetF3_hz + 0.5, `${r.name} ${r.box} F3 ${r.f3}`);
      console.log(`${use}/${priority}: ${tried} drivers, ${results.length} designs, ${Math.round(ms)} ms; top: ${results[0]!.name} ${results[0]!.box} ${results[0]!.vb_l} L F3 ${results[0]!.f3.toFixed(1)} ${results[0]!.loud_db} dB`);
    });
  }
}

test("opening results starts a project with that driver and its boxes, simulated as scored", () => {
  const goal = goalFor("car", "balanced");
  const all = runAll(goal).results;
  const r = all.find((x) => x.box === "vented")!;
  const both = all.filter((x) => x.driverId === r.driverId);
  assert.equal(both.length, 2);
  const s = openResults(DEFAULT_STATE, loaded(r.driverId), both, goal);
  assert.deepEqual(s.designs.map((d) => d.kind).sort(), ["sealed", "vented"]);
  assert.equal(s.power, goal.power_w);
  assert.equal(s.roomGain.mode, "car");
  for (const x of both) {
    const d = runDesigns(s, solveDriver(s)).find((y) => y.design.kind === x.box)!;
    assert.equal(d.vb_l, x.vb_l);
    assert.ok(Math.abs(d.result.summary.f3! - x.f3) < 1.5, `${x.box}: ${d.result.summary.f3} vs ${x.f3}`);
  }
});

/** A port the assistant offers fits: straight, or (#1113) bent once in a cube of the volume. */
function portFitsAsOffered(p: import("../src/ports.ts").AssistantPort, vb_l: number): boolean {
  if (p.kind !== "slot" && p.bend === 1) {
    const c = Math.cbrt(vb_l * 1000);
    return bentLegs({ w: c, h: c, d: c }, "back", p.diameter_cm, p.length_cm, { height: p.holeFromTop_cm }) !== null;
  }
  return p.length_cm <= portRoom_cm(vb_l, p.kind === "slot" ? p.slotHeight_cm : p.diameter_cm);
}

test("#1107: with two boxes, the clicked card's box is the one in the speaker, whatever the order", () => {
  const goal = goalFor("car", "balanced");
  const all = runAll(goal).results;
  const vented = all.find((x) => x.box === "vented")!;
  const sealed = all.find((x) => x.driverId === vented.driverId && x.box === "sealed")!;
  const inSpeaker = (s: AppState) => speakerDesign(s, s.speaker.ways[0]!.inSpeaker)!.kind;
  // "Open with sealed + ported" on either card: the sealed box comes first in the list.
  assert.equal(inSpeaker(openResults(DEFAULT_STATE, loaded(vented.driverId), [sealed, vented], goal, sealed)), "sealed");
  assert.equal(inSpeaker(openResults(DEFAULT_STATE, loaded(vented.driverId), [sealed, vented], goal, vented)), "vented");
  // One box: nothing picked, as before.
  assert.equal(openResults(DEFAULT_STATE, loaded(vented.driverId), [vented], goal, vented).speaker.ways[0]!.inSpeaker, null);
});

test("what a result promises is what the app shows: same grade, and the port fits", () => {
  for (const use of ["hifi", "car"] as const) {
    const goal = goalFor(use, "balanced");
    const results = runAll(goal).results;
    for (const r of results.slice(0, 25)) {
      const s = openResults(DEFAULT_STATE, loaded(r.driverId), [r], goal);
      assert.equal(s.highPass.on, false);
      const d = runDesigns(s, solveDriver(s))[0]!;
      // The app samples more finely: a peak right at a limit may land either side of it.
      const app = limitsOf(d.result, s.xmax_mm!, false);
      if (!r.over.includes("xmax")) assert.ok(app.x! <= s.xmax_mm! * 1.02, `${use}: ${r.name} ${r.box} ${app.x} mm`);
      if (!r.over.includes("port") && app.vp !== null) assert.ok(app.vp <= PORT_LIMIT * 1.02, `${use}: ${r.name} port ${app.vp} m/s`);
      assert.equal(!!app.deep, !!r.deep, `${use}: ${r.name} ${r.box} deep bass`);
      if (r.port) assert.ok(portFitsAsOffered(r.port, r.vb_l), `${r.name}: port ${r.port.length_cm} cm`);
    }
    // Graded, not hidden: within limits first, and deep-bass results carry their safe power.
    const firstOver = results.findIndex((r) => r.over.length > 0);
    if (firstOver >= 0) assert.ok(results.slice(firstOver).every((r) => r.over.length > 0), `${use}: a result within limits after one over`);
    for (const r of results) if (r.deep) assert.ok(r.deep.safe_w < goal.power_w && r.deep.below_hz > 20);
  }
});

test("ports: flared and slot ports when a plain tube can't fit or would chuff, and they open as built", () => {
  // 20 L at 45 Hz: a plain tube that fits is narrow; a slot along a wall and a flared tube are offered too.
  const c = portCandidates(20, 45, { rho: 1.204, c: 343.2 });
  assert.deepEqual(c.map((p) => p.kind), ["straight", "flared", "slot"]);
  for (const p of c) {
    const clear = p.kind === "slot" ? p.slotHeight_cm : p.diameter_cm;
    assert.ok(p.length_cm <= portRoom_cm(20, clear), `${p.kind} ${p.length_cm} cm`);
  }
  const goal = goalFor("hifi", "balanced");
  const results = runAll(goal).results;
  const kinds = new Set(results.filter((r) => r.port).map((r) => r.port!.kind));
  assert.ok(kinds.has("flared") || kinds.has("slot"), [...kinds].join());
  // Every ported result within the port-speed line used the simplest port that does it.
  const flaredOrSlot = results.find((r) => r.port && r.port.kind !== "straight" && !r.over.includes("port"))!;
  assert.ok(flaredOrSlot, "a flared or slot port within the chuffing line");
  const s = openResults(DEFAULT_STATE, loaded(flaredOrSlot.driverId), [flaredOrSlot], goal);
  const v = s.designs[0] as import("../src/state.ts").VentedDesign;
  assert.equal(v.shape, flaredOrSlot.port!.kind === "slot" ? "slot" : "round");
  assert.ok(Math.abs(runDesigns(s, solveDriver(s))[0]!.result.summary.fb! - flaredOrSlot.fb!) < 1, "opens at the tuning scored");
});

test("transmission lines: for towers, sized to the box limit, foldable, and they open as scored", () => {
  const goal = goalFor("tower", "balanced");
  assert.ok(goal.boxes.includes("line"));
  const boxes = runAll(goal).results;
  const cands = prefilter(rows, goal);
  const short = lineShortlist(boxes, cands, 6);
  assert.ok(short.length === 6 && short.every((r) => r.qts! >= 0.25 && r.qts! <= 0.55));
  // Half from the boxes' ranking, half by suiting a line (the lowest Fs) even if they ranked low.
  const lowFs = cands.filter((r) => r.qts! >= 0.25 && r.qts! <= 0.55).sort((a, b) => a.fs! - b.fs!)[0]!;
  assert.ok(short.includes(lowFs), "the lowest-Fs line candidate is tried");
  const lines = short.flatMap((r) => evaluateDriver(DEFAULT_STATE, r, loaded(r.id), goal, "lines"));
  assert.ok(lines.length >= 2, `${lines.length} lines`);
  for (const r of lines) {
    assert.equal(r.box, "line");
    assert.ok(r.vb_l <= goal.maxVolume_l * 1.02, `${r.name} ${r.line!.label} ${r.vb_l} L`);
    assert.ok(r.line!.length_cm <= LINE_MAX_CM, `${r.name} ${r.line!.length_cm} cm`);
    // Folds into a cabinet you'd build, and opens folded that way.
    const fo = r.line!.fold;
    assert.ok(fo.height_cm <= LINE_FOLD_MAX.height_cm && fo.depth_cm <= LINE_FOLD_MAX.depth_cm && fo.width_cm <= LINE_FOLD_MAX.width_cm && fo.height_cm >= fo.depth_cm, JSON.stringify(fo));
    const folded = lineFoldOf(r.line!.design, DEFAULT_STATE.volume.wall_mm, (rows.find((x) => x.id === r.driverId)!.size_in ?? 8) * 25.4 * 0.92);
    assert.ok(folded.warnings.every((x) => /cleaner bends|port is longer/.test(x)), folded.warnings.join("; "));
    // The same height to the centimetre (rounding each side apart could split a .5).
    assert.ok(Math.abs(folded.outside.height / 10 - fo.height_cm) < 1, `${folded.outside.height / 10} vs ${fo.height_cm}`);
    const des = r.line!.design;
    const areas = [des.closedArea_cm2, ...des.sections.map((x) => x.endArea_cm2)];
    const sd = rows.find((x) => x.id === r.driverId)!.sd_cm2!;
    assert.ok(areas.reduce((a, b) => a + b, 0) / areas.length >= LINE_MIN_AREA * sd * 0.99, `${r.name} ${r.line!.label} too thin`);
    const s = openResults(DEFAULT_STATE, loaded(r.driverId), [r], goal);
    assert.equal(s.designs[0]!.kind, "line");
    const d = runDesigns(s, solveDriver(s))[0]!;
    assert.ok(Math.abs(d.result.summary.f3! - r.f3) < 0.05 * r.f3, `${r.name} F3 ${d.result.summary.f3} vs ${r.f3}`);
    const app = limitsOf(d.result, s.xmax_mm!, false);
    if (!r.over.includes("xmax")) assert.ok(app.x! <= s.xmax_mm! * 1.02, `${r.name} line ${app.x} mm`);
  }
  // Ranked with the boxes, by the same rules.
  const all = rankResults([...boxes, ...lines], goal);
  const firstOver = all.findIndex((r) => r.over.length > 0);
  if (firstOver >= 0) assert.ok(all.slice(firstOver).every((r) => r.over.length > 0));
  // Not offered for a car (no room to fold one), even if asked for.
  const car = { ...goalFor("car", "balanced"), boxes: ["sealed", "vented", "line"] as AssistantGoal["boxes"] };
  assert.deepEqual(evaluateDriver(DEFAULT_STATE, short[0]!, loaded(short[0]!.id), car, "lines"), []);
});

test("bandpass: 4th and 6th order for subwoofers, within the box limit, a band up to 80 Hz, and they open as scored", () => {
  for (const use of ["home", "car"] as const) {
    const goal = { ...goalFor(use, "balanced"), boxes: ["sealed", "vented", "bandpass"] as AssistantGoal["boxes"] };
    const boxes = runAll(goal).results;
    const short = bandpassShortlist(boxes, prefilter(rows, goal), 12);
    const bps = short.flatMap((r) => evaluateDriver(DEFAULT_STATE, r, loaded(r.id), goal, "bandpass"));
    assert.ok(bps.some((r) => r.bandpass!.order === "4") && bps.some((r) => r.bandpass!.order === "6p"), `${use}: both orders`);
    for (const r of bps) {
      const b = r.bandpass!;
      assert.ok(b.rear_l + b.front_l <= goal.maxVolume_l * 1.02 && Math.abs(r.vb_l - (b.rear_l + b.front_l)) < 0.2, `${r.name} ${r.vb_l} L`);
      assert.ok(b.f3High >= 80 && r.f3 <= 1.6 * goal.targetF3_hz, `${r.name} band ${r.f3}–${b.f3High}`);
      assert.ok(r.peak_db <= 3.05, `${r.name} ripple ${r.peak_db}`);
      const fits = (p: typeof b.frontPort, vol: number) => p.length_cm <= portRoom_cm(vol, p.kind === "slot" ? p.slotHeight_cm : p.diameter_cm);
      assert.ok(fits(b.frontPort, b.front_l) && (!b.rearPort || fits(b.rearPort, b.rear_l)), `${r.name} ports fit`);
      const s = openResults(DEFAULT_STATE, loaded(r.driverId), [r], goal);
      const des = s.designs[0] as import("../src/state.ts").BandpassDesign;
      assert.equal(des.kind, "bandpass");
      assert.equal(des.order, b.order);
      const res = runDesigns(s, solveDriver(s))[0]!.result;
      assert.ok(Math.abs(res.summary.f3! - r.f3) < 0.05 * r.f3, `${r.name} F3 ${res.summary.f3} vs ${r.f3}`);
      assert.ok(Math.abs(res.summary.fb! - b.frontFb) < 0.1 * b.frontFb, `${r.name} front Fb ${res.summary.fb} vs ${b.frontFb}`);
      const app = limitsOf(res, s.xmax_mm!, false);
      if (!r.over.includes("port") && app.vp !== null) assert.ok(app.vp <= PORT_LIMIT * 1.02, `${r.name} port ${app.vp}`);
    }
  }
  // Not offered for a speaker: a bandpass box lets nothing out above its band.
  const hifi = { ...goalFor("hifi", "balanced"), boxes: ["bandpass"] as AssistantGoal["boxes"] };
  const row = rows.find((r) => r.size_in === 8 && r.qts! < 0.5)!;
  assert.deepEqual(evaluateDriver(DEFAULT_STATE, row, loaded(row.id), hifi, "bandpass"), []);
});

test("the chuffing line is the app's setting: raised, more ports pass, and the app agrees", () => {
  const goal = goalFor("car", "balanced");
  const loose = { ...DEFAULT_STATE, settings: { ...DEFAULT_STATE.settings, portLimit_ms: 30 } };
  const vented = (base: typeof DEFAULT_STATE) =>
    prefilter(rows, goal)
      .slice(0, 80)
      .flatMap((r) => evaluateDriver(base, r, loaded(r.id), goal))
      .filter((r) => r.box === "vented");
  const strict = vented(DEFAULT_STATE).filter((r) => r.over.includes("port")).length;
  const relaxed = vented(loose);
  assert.ok(relaxed.filter((r) => r.over.includes("port")).length < strict, "fewer over the port line at 30 m/s");
  for (const r of relaxed.filter((x) => !x.over.includes("port")).slice(0, 10)) {
    const s = openResults(loose, loaded(r.driverId), [r], goal);
    const app = limitsOf(runDesigns(s, solveDriver(s))[0]!.result, s.xmax_mm!, false, portLimitOf(s));
    assert.ok(!app.over.includes("port") || app.vp! <= 30 * 1.02, `${r.name}: app ${app.vp} m/s`);
  }
});

test("slow bass is noted: group delay over a cycle of the note, in the band", () => {
  const goal = goalFor("tower", "balanced");
  const results = runAll(goal).results;
  for (const r of results.filter((x) => x.gd)) {
    assert.ok(r.gd!.cycles > GD_CYCLES && r.gd!.hz >= 0.8 * r.f3, `${r.name} ${JSON.stringify(r.gd)}`);
    assert.ok(Math.abs((r.gd!.ms / 1000) * r.gd!.hz - r.gd!.cycles) < 0.05);
  }
});

test("passive radiator boxes: the ported box's size and tuning with the database's PRs, and they open as scored", async () => {
  const { prCandidate } = await import("../../../site/drivers.ts");
  const prs = db.passiveRadiators.map(prCandidate);
  for (const use of ["home", "hifi"] as const) {
    const goal = goalFor(use, "balanced");
    assert.ok(goal.boxes.includes("pr"), `${use} tries PRs by default`);
    const boxes = runAll(goal).results;
    const short = prShortlist(boxes, prefilter(rows, goal), 10);
    assert.ok(short.every((r) => boxes.some((b) => b.driverId === r.id && b.box === "vented")), "only drivers with a ported box");
    const res = short.flatMap((r) => evaluateDriver(DEFAULT_STATE, r, loaded(r.id), goal, "pr", prs));
    assert.ok(res.length >= 5, `${use}: ${res.length} PR boxes`);
    for (const r of res) {
      const vented = boxes.find((b) => b.driverId === r.driverId && b.box === "vented")!;
      assert.ok(Math.abs(r.vb_l - vented.vb_l) < 0.2 && Math.abs(r.fb! - vented.fb!) < 0.2, `${r.name}: same box as the ported one`);
      assert.ok(r.pr!.prUse <= 1 && r.pr!.count >= 1, `${r.name}: ${JSON.stringify(r.pr)}`);
      const s = openResults(DEFAULT_STATE, loaded(r.driverId), [r], goal);
      const des = s.designs[0]!;
      assert.equal(des.kind, "pr");
      assert.equal(des.name, "PR", "named as the app names a new one");
      // #1107: "Open with ported too" on the PR card: the ported box is listed first, the PR box is in the speaker.
      const two = openResults(DEFAULT_STATE, loaded(r.driverId), [vented, r], goal, r);
      assert.deepEqual(two.designs.map((x) => x.kind), ["vented", "pr"]);
      assert.equal(speakerDesign(two, two.speaker.ways[0]!.inSpeaker)!.kind, "pr");
      const res2 = runDesigns(s, solveDriver(s))[0]!.result;
      assert.ok(Math.abs(res2.summary.f3! - r.f3) < 0.05 * r.f3, `${r.name} F3 ${res2.summary.f3} vs ${r.f3}`);
      assert.ok(Math.abs(res2.summary.fb! - r.fb!) < 0.05 * r.fb!, `${r.name} Fb ${res2.summary.fb} vs ${r.fb}`);
      const app = limitsOf(res2, s.xmax_mm!, false);
      if (!r.over.includes("xmax")) assert.ok(app.x! <= s.xmax_mm! * 1.02);
    }
  }
  // Without PRs to try, nothing.
  const goal = goalFor("home", "balanced");
  const row = prShortlist(runAll(goal).results, prefilter(rows, goal), 1)[0]!;
  assert.deepEqual(evaluateDriver(DEFAULT_STATE, row, loaded(row.id), goal, "pr", []), []);
});

test("passive radiators without Ported: the same PR boxes as with it (#1704)", async () => {
  const { prCandidate } = await import("../../../site/drivers.ts");
  const prs = db.passiveRadiators.map(prCandidate);
  const both = { ...goalFor("home", "balanced"), boxes: ["vented", "pr"] as AssistantGoal["boxes"] };
  const cands = prefilter(rows, both);
  const prBoxes = (goal: AssistantGoal) => {
    const first = runAll(firstPassGoal(goal)).results;
    return prShortlist(first, cands, 6).flatMap((r) => evaluateDriver(DEFAULT_STATE, r, loaded(r.id), goal, "pr", prs)).map((r) => [r.key, r.vb_l, r.fb, r.f3]);
  };
  const alone = prBoxes({ ...both, boxes: ["pr"] });
  assert.ok(alone.length >= 3, `${alone.length} PR boxes`);
  assert.deepEqual(alone, prBoxes(both));
  // Any other choice runs as it is.
  for (const boxes of [["sealed"], ["sealed", "vented"], ["vented", "pr"]] as AssistantGoal["boxes"][]) assert.deepEqual(firstPassGoal({ ...both, boxes }).boxes, boxes);
});

test("fit my space: each result gets what the space holds with its own driver and ports, and opens with the calculator set to it", async () => {
  const { prCandidate } = await import("../../../site/drivers.ts");
  const prs = db.passiveRadiators.map(prCandidate);
  const space = { width_cm: 45, height_cm: 40, depth_cm: 40, wall_mm: 18 };
  const goal = { ...goalFor("home", "balanced"), space };
  const gross = spaceGross_l(DEFAULT_STATE, space);
  assert.ok(Math.abs(gross - 0.97 * 41.4 * 36.4 * 36.4 / 1000) < 1, `inside ${gross} L`);
  const cands = prefilter(rows, goal);
  // Only drivers whose frame fits a face of the space.
  assert.ok(cands.every((r) => r.size_in! * 2.54 <= insideOf(space)[1]!) && cands.length < prefilter(rows, goalFor("home", "balanced")).length);
  const boxes = runAll(goal).results;
  const withPr = [...boxes, ...prShortlist(boxes, cands, 6).flatMap((r) => evaluateDriver(DEFAULT_STATE, r, loaded(r.id), goal, "pr", prs))];
  let linked = 0;
  for (const r of withPr.filter((x) => x.box !== "line" && x.box !== "bandpass")) {
    assert.ok(r.space && r.vb_l <= r.space.holds_l + 0.15 && r.space.holds_l < gross, `${r.name} ${r.box}: ${r.vb_l} L in ${JSON.stringify(r.space)}`);
    const s = openResults(DEFAULT_STATE, loaded(r.driverId), [r], goal);
    assert.equal(s.volume.shape, "box");
    assert.deepEqual([s.volume.width_cm, s.volume.height_cm, s.volume.depth_cm, s.volume.wall_mm], [45, 40, 40, 18]);
    if (r.space.fills) {
      linked++;
      assert.equal(s.volume.link, s.designs[0]!.id, `${r.name} ${r.box} linked`);
      const net = volumeFor(s, s.designs[0]!).net_l;
      assert.ok(Math.abs(net - r.vb_l) < 0.2, `${r.name} ${r.box}: calculator ${net} L vs ${r.vb_l} L`);
    } else assert.equal(s.volume.link, "none");
  }
  assert.ok(linked >= 3, `${linked} boxes fill the space`);
});

test("shared results: the goal, chuffing line and box type round-trip; anything odd falls back", () => {
  const goal = { ...goalFor("car", "loud"), boxes: ["sealed", "bandpass"] as AssistantGoal["boxes"], brands: ["Dayton Audio"], power_w: 800, space: { width_cm: 90, height_cm: 40, depth_cm: 45, wall_mm: 18 } };
  const text = encodeShared({ goal, portLimit_ms: 25, only: "bandpass" });
  assert.match(text, /^[\w-]+$/, "URL-safe");
  assert.deepEqual(decodeShared(text), { goal, portLimit_ms: 25, only: "bandpass" });
  // A hand-edited link: bad values fall back to the use's defaults; unknown box types are dropped.
  const raw = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const odd = decodeShared(raw({ v: 1, g: { use: "home", priority: "nope", power_w: -5, boxes: ["sealed", "horn"], brands: [1, "SB Acoustics"], space: { width_cm: "x" } }, pl: 1000, o: "x" }))!;
  assert.equal(odd.goal.priority, "balanced");
  assert.equal(odd.goal.power_w, goalFor("home").power_w);
  assert.deepEqual(odd.goal.boxes, ["sealed"]);
  assert.deepEqual(odd.goal.brands, ["SB Acoustics"]);
  assert.equal(odd.goal.space, undefined);
  assert.equal(odd.portLimit_ms, undefined);
  assert.equal(odd.only, undefined);
  assert.equal(decodeShared(raw({ g: { use: "spaceship" } })), null);
  assert.equal(decodeShared("not-base64!"), null);
});

test("fit my space: a driver fits by its real frame and depth; ports use the space's real inside", () => {
  const sp = { width_cm: 30, height_cm: 30, depth_cm: 14, wall_mm: 18 }; // inside 26.4 × 26.4 × 10.4
  // An 8" frame (cutout 185 mm → about 21 cm) fits the big face, but not 12 cm deep.
  assert.ok(driverFits({ cutout_mm: 185, depth_mm: 90 }, { size_in: 8 }, sp));
  assert.ok(!driverFits({ cutout_mm: 185, depth_mm: 120 }, { size_in: 8 }, sp));
  // A frame wider than its nominal size: judged by the cutout.
  assert.ok(!driverFits({ cutout_mm: 250 }, { size_in: 8 }, sp));
  assert.ok(driverFits({}, { size_in: 8 }, sp));
  // A long, thin box: the cube rule says the port is too long, the real inside has room.
  const air = { c: 343, rho: 1.2 };
  const cube = portCandidates(40, 25, air as never);
  const long = portCandidates(40, 25, air as never, { long_cm: 90, wide_cm: 30 });
  const slot = long.find((p) => p.kind === "slot");
  assert.ok(slot && slot.kind === "slot" && slot.slotWidth_cm === 30, JSON.stringify(long));
  const widest = (ps: typeof cube) => Math.max(...ps.filter((p) => p.kind !== "slot").map((p) => p.diameter_cm));
  assert.ok(widest(long) >= widest(cube), `${JSON.stringify(cube)} vs ${JSON.stringify(long)}`);
  assert.ok(long.some((p) => needsSpace(p, 40)) && !cube.some((p) => needsSpace(p, 40)));
});

test("fit my space: a second sealed box that fills the space when Qtc 0.707 leaves room; links follow a port that needs the space", () => {
  const space = { width_cm: 60, height_cm: 50, depth_cm: 50, wall_mm: 18 };
  const goal = { ...goalFor("home", "balanced"), space, boxes: ["sealed", "vented"] as AssistantGoal["boxes"] };
  const cands = prefilter(rows, goal).slice(0, 40);
  let full = 0;
  for (const r of cands) {
    const d = loaded(r.id);
    const rs = evaluateDriver(DEFAULT_STATE, r, d, goal);
    const sealed = rs.filter((x) => x.box === "sealed");
    if (sealed.length === 2) {
      full++;
      const [a, b] = sealed as [AssistantResult, AssistantResult];
      assert.ok(b.key.endsWith(":full") && b.space?.fills && !a.space?.fills && b.vb_l > a.vb_l && b.f3 < a.f3, `${r.id}: ${JSON.stringify([a.key, a.vb_l, a.f3, a.space, b.key, b.vb_l, b.f3, b.space])}`);
      assert.match(b.notes.join(), /fills your space \(Qtc 0\.\d+\)/);
    }
    for (const x of rs) if (x.space?.portUsesSpace) {
      const s = openResults(DEFAULT_STATE, d, [rs.find((y) => y.box === "sealed") ?? x, x].filter((y, i, a) => a.indexOf(y) === i), goal);
      assert.equal(s.volume.link, s.designs.find((y) => y.kind === "vented")!.id, `${r.id}: the vented box with the long port is linked`);
    }
  }
  assert.ok(full > 0, "some driver's 0.707 box is well under the space");
  // A long, low space (under a seat, along a boot): the ported boxes' ports can run its length.
  const long = { ...goalFor("car", "balanced"), space: { width_cm: 100, height_cm: 30, depth_cm: 30, wall_mm: 18 }, boxes: ["vented"] as AssistantGoal["boxes"] };
  let n = 0;
  for (const r of prefilter(rows, long).slice(0, 40)) {
    const d = loaded(r.id);
    for (const x of evaluateDriver(DEFAULT_STATE, r, d, long)) {
      if (!x.space?.portUsesSpace) continue;
      n++;
      assert.ok(x.space.fills && x.port!.length_cm > portRoom_cm(x.vb_l, x.port!.kind === "slot" ? x.port!.slotHeight_cm : x.port!.diameter_cm));
      assert.ok(x.port!.length_cm <= insideOf(long.space)[0]!);
      const s = openResults(DEFAULT_STATE, d, [x], long);
      assert.equal(s.volume.link, s.designs[0]!.id);
    }
  }
  assert.ok(n > 0, "a port that runs the long space's length");
  // "Smallest box" never gets one.
  const small = { ...goal, priority: "small" as const };
  for (const r of cands.slice(0, 10)) assert.ok(evaluateDriver(DEFAULT_STATE, r, loaded(r.id), small).filter((x) => x.box === "sealed").length <= 1);
});

test("fit my space: passive radiators too wide for the space's faces are left out", async () => {
  const { prCandidate } = await import("../../../site/drivers.ts");
  const prs = db.passiveRadiators.map(prCandidate);
  const space = { width_cm: 30, height_cm: 22, depth_cm: 30, wall_mm: 18 };
  const goal = { ...goalFor("hifi", "balanced"), space, boxes: ["pr"] as AssistantGoal["boxes"] };
  const face = insideOf(space)[1]!;
  for (const r of prefilter(rows, goal).slice(0, 15)) {
    const d = loaded(r.id);
    for (const x of evaluateDriver(DEFAULT_STATE, r, d, goal, "pr", prs)) {
      const c = prs.find((p) => p.name === x.pr!.name)!;
      assert.ok((c.od_cm ?? 0) <= face, `${x.pr!.name}: ${c.od_cm} cm on a ${face} cm face`);
      // The driver and all the PRs together.
      const pr = { d_cm: c.od_cm ?? 1.3 * 2 * Math.sqrt(c.pr.sd_cm2 / Math.PI), depth_cm: 0 };
      const drv = { d_cm: d.cutout_mm ? d.cutout_mm / 10 + 2.5 : r.size_in! * 2.54, depth_cm: (d.depth_mm ?? 0) / 10 };
      assert.ok(mountsFit([drv, ...Array.from({ length: x.pr!.count }, () => pr)], space), `${r.id} + ${x.pr!.count} × ${x.pr!.name}`);
    }
  }
});

test("shared results: the short (deflated) link round-trips with the database stamp, and is shorter", async () => {
  const goal = { ...goalFor("hifi", "deep"), brands: ["SB Acoustics", "Dayton Audio", "Scan-Speak"], space: { width_cm: 30, height_cm: 45, depth_cm: 32, wall_mm: 18 } };
  const x = { goal, portLimit_ms: 20, only: "pr" as const, db: "2026-11-05T12:00:00Z" };
  const long = encodeShared(x);
  const short = await encodeSharedShort(x);
  assert.match(short, /^z[\w-]+$/);
  assert.ok(short.length < 0.75 * long.length, `${short.length} vs ${long.length}`);
  assert.deepEqual(await decodeSharedAny(short), x);
  assert.deepEqual(await decodeSharedAny(long), x);
  assert.equal(await decodeSharedAny("zzzz"), null);
});

test("fit my space: drivers and passive radiators have to go on the faces together", () => {
  const sp = { width_cm: 30, height_cm: 30, depth_cm: 30, wall_mm: 18 }; // inside 26.4 cm each way
  const m = (d_cm: number, depth_cm = 0) => ({ d_cm, depth_cm });
  assert.ok(mountsFit([m(21, 10)], sp));
  // Six faces, one row each: twelve 12 cm parts, not thirteen.
  assert.ok(mountsFit(Array.from({ length: 12 }, () => m(12)), sp));
  assert.ok(!mountsFit(Array.from({ length: 13 }, () => m(12)), sp));
  // A deep driver needs room behind its face.
  assert.ok(!mountsFit([m(21, 27)], sp));
  // Two 8" drivers in a long, low space: side by side along its length.
  const low = { width_cm: 60, height_cm: 26, depth_cm: 30, wall_mm: 18 };
  assert.ok(mountsFit([m(21, 9), m(21, 9)], low));
});

test("fit my space: a second ported box that fills the space when the alignment leaves room", () => {
  const space = { width_cm: 70, height_cm: 55, depth_cm: 55, wall_mm: 18 };
  const goal = { ...goalFor("home", "balanced"), space, boxes: ["vented"] as AssistantGoal["boxes"] };
  let full = 0;
  for (const r of prefilter(rows, goal).slice(0, 60)) {
    const d = loaded(r.id);
    const rs = evaluateDriver(DEFAULT_STATE, r, d, goal);
    if (rs.length < 2) continue;
    full++;
    const [a, b] = rs as [AssistantResult, AssistantResult];
    assert.ok(b.key.endsWith(":full") && b.space?.fills && b.vb_l > a.vb_l && b.f3 < 0.97 * a.f3 && b.vb_l <= b.space.holds_l + 0.15, `${r.id}: ${JSON.stringify([a.vb_l, a.f3, b.vb_l, b.f3, b.space])}`);
    const s = openResults(DEFAULT_STATE, d, [a, b], goal);
    assert.deepEqual(s.designs.map((x) => x.name.endsWith("(fills space)")), [false, true]);
    assert.equal(s.volume.link, s.designs[1]!.id);
  }
  assert.ok(full > 0, "some driver's ported box is well under the space");
});

test("fit my space: a bandpass box's chambers share the space with its divider, driver and ports", () => {
  // The divider: the smallest cross panel that takes the drivers.
  const sp = { width_cm: 90, height_cm: 40, depth_cm: 45, wall_mm: 18 }; // inside 86.4 × 41.4 × 36.4
  const d1 = dividerFor(sp, { d_cm: 30, depth_cm: 15 }, 1)!;
  assert.ok(Math.abs(d1.area_cm2 - 41.4 * 36.4) < 0.1 && Math.abs(d1.divider_l - (41.4 * 36.4 * 1.8) / 1000) < 0.01);
  // Two 12" drivers don't fit across it side by side: a bigger panel.
  assert.ok(dividerFor(sp, { d_cm: 30, depth_cm: 15 }, 2)!.area_cm2 > d1.area_cm2);
  assert.equal(dividerFor(sp, { d_cm: 45, depth_cm: 15 }, 1), null);

  const goal = { ...goalFor("car", "balanced"), boxes: ["sealed", "vented", "bandpass"] as AssistantGoal["boxes"], space: sp };
  const boxes = runAll(goal).results;
  const cands = bandpassShortlist(boxes, prefilter(rows, goal), 8);
  let n = 0;
  for (const r of cands) {
    const d = loaded(r.id);
    for (const x of evaluateDriver(DEFAULT_STATE, r, d, goal, "bandpass")) {
      n++;
      const b = x.bandpass!;
      const ports = portDisplacement_l(b.frontPort, DEFAULT_STATE.volume.portWall_mm) + (b.rearPort ? portDisplacement_l(b.rearPort, DEFAULT_STATE.volume.portWall_mm) : 0);
      const frame = d.cutout_mm ? d.cutout_mm / 10 + 2.5 : r.size_in! * 2.54;
      const div = dividerFor(sp, { d_cm: frame, depth_cm: (d.depth_mm ?? 0) / 10 }, 1)!;
      // What the space holds for both chambers: its net with this driver, less the divider and ports.
      const s = evaluateDriver(DEFAULT_STATE, r, d, { ...goal, boxes: ["sealed"] })[0];
      const msg = `${r.id} ${b.order}: ${b.rear_l} + ${b.front_l} + ports ${ports.toFixed(1)} + divider ${div.divider_l.toFixed(1)} in ${JSON.stringify(x.space)}`;
      assert.ok(x.space && x.vb_l <= x.space.holds_l + 0.06, msg);
      assert.ok(s?.space && Math.abs(x.space.holds_l + ports + div.divider_l - s.space.holds_l) < 0.2, msg);
      assert.ok((b.rear_l * 1000) / div.area_cm2 >= (d.depth_mm ?? 0) / 10, msg);
    }
  }
  assert.ok(n > 0, "some bandpass boxes in the space");
});

test("a car design is tried in the user's own cabin when they set one up, else a typical 2.5 m one", () => {
  const room = DEFAULT_STATE.roomGain;
  // Off (or a room): the typical car cabin.
  assert.deepEqual(carCabinOf({ ...room, mode: "off" }), { ...room, mode: "car", length_cm: 250, slope: 12, max_db: 18 });
  assert.equal(carCabinOf({ ...room, mode: "room", length_cm: 500, slope: 6, max_db: 10 }).length_cm, 250);
  // A hatchback's 180 cm cabin, or a curve measured in the car, is kept.
  const hatch = { ...room, mode: "car" as const, length_cm: 180, slope: 12 as const, max_db: 15 };
  assert.deepEqual(carCabinOf(hatch), hatch);
  const curve = { ...room, mode: "curve" as const, curve: { name: "my car", f: [20, 40, 80], v: [14, 8, 0] } };
  assert.deepEqual(carCabinOf(curve), curve);
  // A curve chosen but not loaded yet falls back to the typical cabin.
  assert.equal(carCabinOf({ ...room, mode: "curve" }).mode, "car");
  // And opening a car result keeps it.
  const goal = goalFor("car", "balanced");
  const r = runAll(goal).results.find((x) => x.box === "sealed")!;
  const s = openResults({ ...DEFAULT_STATE, roomGain: hatch }, loaded(r.driverId), [r], goal);
  assert.deepEqual(s.roomGain, hatch);
});

test("a PR box with no space given notes when the driver and PRs won't fit the panels of a cube-shaped box of its volume", async () => {
  const { prCandidate } = await import("../../../site/drivers.ts");
  const prs = db.passiveRadiators.map(prCandidate);
  const goal = { ...goalFor("home", "balanced"), boxes: ["pr"] as AssistantGoal["boxes"] };
  const row = rows.find((r) => r.id === "dayton-audio/rss460ho-4")!;
  const [r] = evaluateDriver(DEFAULT_STATE, row, loaded(row.id), goal, "pr", prs);
  assert.ok(r, "an 18″ in 80 L gets a PR box");
  const side = Math.cbrt(r.vb_l * 1000);
  const note = r.notes.find((n) => n.includes("cube-shaped"));
  // Every 18″ driver is wider than a face of an 80 L cube (43 cm inside), so it's flagged; and the result stays.
  assert.ok(side < 45, `${side}`);
  assert.ok(note, r.notes.join(" | "));
  assert.match(note!, /use My space to check it/);
  // A 12″ driver in a 43.5 L box (WinISD's QB3) with small PRs on the other faces is not flagged.
  const twelve = rows.find((x) => x.id === "dayton-audio/rss315ho-44")!;
  const [t] = evaluateDriver(DEFAULT_STATE, twelve, loaded(twelve.id), goalFor("home", "balanced"), "pr", prs);
  assert.ok(t && t.vb_l < 45, `${t?.vb_l}`);
  assert.ok(!t.notes.some((n) => n.includes("cube-shaped")), t.notes.join(" | "));
});

test("a slow-bass note never reads as exactly one cycle when it's over one", () => {
  assert.equal(cyclesText(1.02), "1.02");
  assert.equal(cyclesText(1.0999), "1.10");
  assert.equal(cyclesText(1.46), "1.5");
  assert.ok(Number(cyclesText(GD_CYCLES + 0.01)) > GD_CYCLES);
});

test("a result within its limits says when its cone passes Xmax below where limits are checked", () => {
  const row = rows.find((r) => r.id === "dayton-audio/rss315ho-44")!;
  const goal = goalFor("home", "balanced");
  const res = evaluateDriver(DEFAULT_STATE, row, loaded(row.id), goal);
  const ported = res.find((r) => r.box === "vented")!;
  const sealed = res.find((r) => r.box === "sealed")!;
  // Ported at 22 Hz: the cone unloads below 20 Hz and passes its 14 mm Xmax.
  assert.equal(ported.subsonic?.below_hz, 20);
  assert.ok(ported.subsonic!.safe_w < goal.power_w);
  // Sealed: the air holds the cone, under Xmax all the way down at 300 W.
  assert.deepEqual([sealed.over, sealed.subsonic], [[], undefined]);
});

test("the second pass as a search job: one tick per driver, the same results as evaluateDriver, and data a worker can take", async () => {
  const { searchTicks } = await import("../src/search.ts");
  const { checkTicks } = await import("./ticks.ts");
  const goal = { ...goalFor("hifi", "balanced"), boxes: ["sealed", "vented", "bandpass"] as AssistantGoal["boxes"] };
  const boxes = runAll(goal).results;
  const short = bandpassShortlist(boxes, prefilter(rows, goal)).slice(0, 3);
  const tasks = short.map((row) => ({ row, driver: loaded(row.id), stage: "bandpass" as const }));
  const job = { kind: "assistant" as const, base: DEFAULT_STATE, goal, tasks };
  assert.deepEqual(structuredClone(job), job);
  const ticks = [...searchTicks(job)];
  checkTicks(ticks);
  assert.equal(ticks.at(-1)!.total, tasks.length);
  const got = ticks.flatMap((t) => (t.step?.kind === "assistant" ? t.step.results : []));
  assert.deepEqual(got, tasks.flatMap((t) => evaluateDriver(DEFAULT_STATE, t.row, t.driver, goal, "bandpass")));
});

test("#1108: Balanced, Deepest and Loudest only order the designs; Smallest is a search of its own", async () => {
  const { searchKeyOf, shortlistAllOrders } = await import("../src/assistant.ts");
  const goal = goalFor("home", "balanced");
  assert.equal(searchKeyOf({ ...goal, priority: "deep" }), searchKeyOf(goal));
  assert.equal(searchKeyOf({ ...goal, priority: "loud" }), searchKeyOf(goal));
  assert.notEqual(searchKeyOf({ ...goal, priority: "small" }), searchKeyOf(goal));
  assert.notEqual(searchKeyOf({ ...goal, power_w: goal.power_w * 2 }), searchKeyOf(goal));
  // The second pass's shortlist holds every order's, whichever sort is picked.
  const { results } = runAll(goal);
  const cands = prefilter(rows, goal);
  const all = shortlistAllOrders(results, goal, (ranked) => prShortlist(ranked, cands)).map((r) => r.id).sort();
  for (const priority of ["balanced", "deep", "loud"] as const) {
    assert.deepEqual(shortlistAllOrders(results, { ...goal, priority }, (ranked) => prShortlist(ranked, cands)).map((r) => r.id).sort(), all);
    for (const row of prShortlist(rankResults(results, { ...goal, priority }), cands)) assert.ok(all.includes(row.id), `${priority}: ${row.id}`);
  }
});

test("#1113: portCandidates can offer a flared port bent once when a bigger one only fits that way; it opens bent", () => {
  // 110 L at 24 Hz (the 5 Dec session's ported box): straight, a 10 cm flared port is the most that fits.
  const air = { rho: 1.204, c: 343.2 };
  const plain = portCandidates(110, 24.3, air);
  const withBend = portCandidates(110, 24.3, air, null, undefined, { bend: true });
  assert.ok(plain.every((p) => p.kind === "slot" || p.bend === undefined), "bends only when asked");
  const bent = withBend.find((p) => p.kind !== "slot" && p.bend === 1);
  assert.ok(bent && bent.kind !== "slot");
  const straightFlared = plain.find((p) => p.kind === "flared");
  if (straightFlared && straightFlared.kind !== "slot") assert.ok(bent.diameter_cm > straightFlared.diameter_cm);
  assert.ok(portFitsAsOffered(bent, 110));
});

test("a driver that can't fit in a box of the volume asked for is left out (#1254 T-051)", () => {
  const id = "gladen/sigma-sswx08";
  const row = rows.find((r) => r.id === id)!;
  const home = (maxVolume_l: number): AssistantGoal => ({ ...goalFor("home", "balanced"), maxVolume_l });
  // 8″, 185 mm cutout, 146 mm deep: a box around it holds well over 1 L of air.
  assert.deepEqual(evaluateDriver(DEFAULT_STATE, row, loaded(id), home(1)), []);
  assert.ok(evaluateDriver(DEFAULT_STATE, row, loaded(id), home(20)).length > 0);
});

test("#1970 item 7: the two subwoofer goals call the way Subwoofer, whatever the driver's type", () => {
  for (const use of ["car", "home"] as const) for (const type of ["car-audio", "woofer", "subwoofer", undefined]) assert.equal(assistantRole(use, type), "subwoofer");
  assert.equal(assistantRole("hifi", "woofer"), "woofer");
  assert.equal(assistantRole("other", "car-audio"), "driver");
  assert.equal(assistantRole("tower", "full-range"), "fullrange");
});
