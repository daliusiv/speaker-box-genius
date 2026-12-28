import { test } from "node:test";
import assert from "node:assert/strict";
import { CHEAP_DB, cleanScaleOf, compareClean, fixCardOf, hpLossDb, otherOverCount, pickFixInput, planFix, type FixBox, type FixCardContext, type FixInput } from "../src/checksFix.ts";
import type { CheckedIssue } from "../src/checks.ts";
import { runWithHighPass, withHighPass } from "../src/checksRun.ts";
import { airLimitOf, ampScaleOf, limitsOf, portLimitOf, runDesigns, solveDriver, subsonicCandidates, subsonicHz, type Limits } from "../src/sim.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const limits = (r: Partial<Limits["ratios"]>, below_mm: number | null = null): Limits => ({
  x: null,
  xpr: null,
  vp: null,
  vpThroat: null,
  hd2: null,
  over: [],
  deep: null,
  below: below_mm === null ? null : { mm: below_mm, at_hz: 10, floor_hz: 20, red: below_mm > 20 },
  safeScale: 1,
  ratios: { xmax: 0, pr: 0, port: 0, air: 0, ...r },
});
const box = (key: string, now: Limits, hp: Limits | null = null, hpLoss_db = 0, ignore: string[] = []): FixBox => ({ key, name: key, xmax_mm: 10, now, hp, hpLoss_db, ignore: new Set(ignore) });

test("clean scale: the worst limit sets it; the cone's travel below the range counts at twice Xmax", () => {
  assert.equal(cleanScaleOf(limits({ xmax: 1.25, port: 0.5 }), 10), 0.8);
  assert.equal(cleanScaleOf(limits({ xmax: 0.5 }), 10), 2);
  assert.equal(cleanScaleOf(limits({}), 10), Infinity);
  assert.equal(cleanScaleOf(limits({ xmax: 0.5 }, 40), 10), 0.5);
  // An accepted limit no longer holds the drive down.
  assert.equal(cleanScaleOf(limits({ xmax: 1.25, port: 0.5 }), 10, new Set(["xmax"])), 2);
  assert.equal(cleanScaleOf(limits({ xmax: 0.5 }, 40), 10, new Set(["xmax_below"])), 2);
});

test("nothing over: clear, with the headroom", () => {
  const p = planFix({ boxes: [box("w0:a", limits({ xmax: 0.8 }))], hp_hz: 20, ready: false })!;
  assert.equal(p.kind, "clear");
  assert.equal(p.best, null);
  assert.equal(p.cleanScale, 1.25);
  assert.equal(planFix({ boxes: [], hp_hz: null, ready: true }), null);
});

test("a high-pass that clears it for little is the one-tap fix; lowering the drive alone stays on offer", () => {
  // Over below the tuning: 2 × Xmax now, within it with the filter, which costs 0.5 dB at F3.
  const p = planFix({ boxes: [box("w0:a", limits({ xmax: 2 }), limits({ xmax: 0.9 }), 0.5)], hp_hz: 25, ready: true })!;
  assert.equal(p.kind, "fix");
  assert.deepEqual(p.best!.steps, ["highpass"]);
  assert.equal(p.best!.hp_hz, 25);
  assert.equal(p.best!.scale, 1);
  assert.equal(p.best!.cost_db, 0.5);
  assert.deepEqual(p.driveOnly!.steps, ["drive"]);
  assert.equal(p.driveOnly!.scale, 0.5);
  // The filter and a little less drive.
  const q = planFix({ boxes: [box("w0:a", limits({ xmax: 2 }), limits({ xmax: 1.1 }), 0.5)], hp_hz: 25, ready: true })!;
  assert.deepEqual(q.best!.steps, ["highpass", "drive"]);
  assert.ok(Math.abs(q.best!.scale - 1 / 1.1) < 1e-9);
  assert.equal(q.kind, "fix");
});

test("a high-pass that doesn't help isn't offered; a small cut in drive is the fix", () => {
  const p = planFix({ boxes: [box("w0:a", limits({ xmax: 1.2 }), limits({ xmax: 1.2 }), 0.4)], hp_hz: 25, ready: true })!;
  assert.deepEqual(p.best!.steps, ["drive"]);
  assert.equal(p.driveOnly, null);
  assert.equal(p.kind, "fix");
  assert.ok(p.best!.cost_db < CHEAP_DB);
});

test("a fix that costs more than 3 dB: the box is the limit", () => {
  const p = planFix({ boxes: [box("w0:pr", limits({ pr: 2.04, xmax: 1.83 }), limits({ pr: 2.04, xmax: 1.5 }), 0.3)], hp_hz: 25, ready: true })!;
  assert.equal(p.kind, "limit");
  assert.deepEqual(p.best!.steps, ["drive"]);
  assert.ok(Math.abs(p.best!.cost_db - 6.19) < 0.01);
  assert.equal(p.worst!.key, "w0:pr");
});

test("several ways share the amplifier: the box that holds the drive down most sets it", () => {
  const p = planFix({ boxes: [box("w0:a", limits({ xmax: 1.1 })), box("w1:b", limits({ xmax: 1.3 }))], hp_hz: null, ready: true })!;
  assert.ok(Math.abs(p.best!.scale - 1 / 1.3) < 1e-9);
  assert.equal(p.worst!.key, "w1:b");
  assert.equal(p.ready, true);
});

test("before the high-pass runs are in: the drive option, marked not ready", () => {
  const p = planFix({ boxes: [box("w0:a", limits({ xmax: 2 }))], hp_hz: 25, ready: false })!;
  assert.deepEqual(p.best!.steps, ["drive"]);
  assert.equal(p.ready, false);
});

test("comparing boxes: each one's clean drive, now and with the high-pass", () => {
  const rows = compareClean({ boxes: [box("w0:a", limits({ xmax: 2 }), limits({ xmax: 1 })), box("w0:b", limits({ pr: 2 }), limits({ pr: 2 }))], hp_hz: 25, ready: true });
  assert.deepEqual(rows.map((r) => [r.box.key, r.now, r.hp]), [["w0:a", 0.5, 1], ["w0:b", 0.5, 0.5]]);
});

test("the high-pass's cost: what it takes off at F3", () => {
  assert.equal(hpLossDb([10, 20, 40], [80, 85, 90], [60, 84, 90], 21), 1);
  assert.equal(hpLossDb([10, 20, 40], [80, 85, 90], [60, 86, 90], 21), 0);
  assert.equal(hpLossDb([10, 20, 40], [80, 85, 90], [60, 84, 90], null), 0);
});

test("a real ported box driven hard: the high-pass run lowers what's below the tuning, and the plan never costs more than the drive alone", () => {
  const s: AppState = { ...DEFAULT_STATE, power: 400, drive: "watts", highPass: { ...DEFAULT_STATE.highPass, on: false } };
  const d = runDesigns(s, solveDriver(s)).find((x) => x.design.kind === "vented" && !x.compare)!;
  const hp_hz = subsonicHz([d.result]);
  const key = `w0:${d.design.id}`;
  const again = runWithHighPass(s, { wayIdx: 0, wayId: "w0", ids: [d.design.id] }, hp_hz);
  assert.deepEqual([...again.keys()], [key]);
  const now = limitsOf(d.result, s.xmax_mm, false, portLimitOf(s), airLimitOf(s));
  const hp = limitsOf(again.get(key)!, s.xmax_mm, true, portLimitOf(s), airLimitOf(s));
  // At 12 Hz, well under the tuning, the filter holds the cone back.
  const at = (r: typeof d.result, f: number) => r.excursionMm[r.freq.findIndex((x) => x >= f)]!;
  assert.ok(at(again.get(key)!, 12) < at(d.result, 12) / 2);
  const b: FixBox = { key, name: "Ported", xmax_mm: s.xmax_mm, now, hp, hpLoss_db: hpLossDb(d.result.freq, d.result.spl, again.get(key)!.spl, d.result.summary.f3) };
  const plan = planFix({ boxes: [b], hp_hz, ready: true })!;
  if (plan.best) assert.ok(plan.best.cost_db <= -20 * Math.log10(cleanScaleOf(now, s.xmax_mm)) + 1e-9);
});

const ctx = (input: FixInput, over: Partial<FixCardContext> = {}): FixCardContext => ({
  input,
  comparing: false,
  drive: (scale) => `${Math.round(250 * scale * scale)} W`,
  driveNow: "250 W",
  hpOn: false,
  overCount: 2,
  ways: 1,
  ...over,
});

test("the card: a cheap fix is one Apply, with its cost and what F3 does", () => {
  const input = { boxes: [box("w0:a", limits({ xmax: 2 }), limits({ xmax: 1.1 }), 0.5)], hp_hz: 25, ready: true };
  const card = fixCardOf(ctx(input, { f3: [38.2, 38.9] }))!;
  assert.equal(card.kind, "fix");
  assert.equal(card.head, "Add a 25 Hz high-pass and drive at 207 W");
  assert.deepEqual(card.lines, ["Costs 1.3 dB. F3 38 → 39 Hz."]);
  assert.equal(card.note, "Clears all 2 over at 250 W");
  assert.deepEqual(card.actions.map((a) => [a.id, a.label, !!a.primary]), [["fix_first", "Apply", true], ["fix_drive", "Only lower to 63 W · −6.0 dB", false]]);
  assert.equal(card.busy, false);
  // A high-pass that's on is raised, not added; an unchanged F3 says so.
  const raised = fixCardOf(ctx({ ...input, boxes: [box("w0:a", limits({ xmax: 2 }), limits({ xmax: 0.9 }), 0.2)] }, { hpOn: true, f3: [38.2, 38.4], overCount: 1 }))!;
  assert.equal(raised.head, "Raise the high-pass to 25 Hz");
  assert.deepEqual(raised.lines, ["Costs 0.2 dB. F3 stays 38 Hz."]);
  assert.equal(raised.note, "Clears the one over at 250 W");
});

test("the card: on a multi-way (passive) speaker, an added high-pass says it goes before the amplifier (#1081)", () => {
  const input = { boxes: [box("w0:a", limits({ xmax: 2 }), limits({ xmax: 1.1 }), 0.5)], hp_hz: 25, ready: true };
  const card = fixCardOf(ctx(input, { f3: [38.2, 38.9], passive: true }))!;
  assert.equal(card.head, "Add a 25 Hz high-pass and drive at 207 W");
  assert.equal(card.lines.length, 2);
  assert.match(card.lines[1]!, /before the amplifier/);
  // One way, or a high-pass already on: no such line.
  assert.equal(fixCardOf(ctx(input, { f3: [38.2, 38.9] }))!.lines.length, 1);
  assert.equal(fixCardOf(ctx(input, { f3: [38.2, 38.9], passive: true, hpOn: true }))!.lines.length, 1);
});

test("the card: a dear fix says the box is the limit, with a design route before the drive", () => {
  const input = { boxes: [box("w0:pr", limits({ pr: 2.04 }), limits({ pr: 2.04 }), 0.3)], hp_hz: 25, ready: true };
  const card = fixCardOf(ctx(input, { worst: { title: "PR past its Xmax", where: "at 31 Hz", fix: "Show the PR box" } }))!;
  assert.equal(card.kind, "limit");
  assert.equal(card.head, "This box is clean up to 60 W");
  assert.deepEqual(card.lines, ["That is 6.2 dB below 250 W. A high-pass doesn't help: the limit is inside the band."]);
  assert.equal(card.note, "What holds it down: PR past its Xmax (w0:pr, at 31 Hz).");
  assert.deepEqual(card.actions.map((a) => [a.id, a.label]), [["fix_design", "Show the PR box"], ["fix_drive", "Set the drive to 60 W"]]);
  assert.equal(card.actions.some((a) => a.primary), false);
  assert.match(fixCardOf(ctx(input, { ways: 3 }))!.head, /^The speaker is clean up to/);
});

test("the card: boxes compared side by side, the high-pass offered when it helps one", () => {
  const input = { boxes: [box("w0:a", limits({ xmax: 2 }), limits({ xmax: 1 })), box("w0:b", limits({ pr: 2 }), limits({ pr: 2 }))], hp_hz: 25, ready: true };
  const card = fixCardOf(ctx(input, { comparing: true }))!;
  assert.equal(card.kind, "compare");
  assert.equal(card.head, "No box is clean at 250 W yet");
  assert.equal(card.hpHead, "with a 25 Hz high-pass");
  assert.deepEqual(card.rows!.map((r) => [r.name, r.now, r.hp]), [["w0:a", "63 W", "250 W"], ["w0:b", "63 W", "63 W"]]);
  assert.deepEqual(card.actions.map((a) => [a.id, a.label, a.option!.steps]), [["fix_first", "Add the 25 Hz high-pass", ["highpass"]]]);
  // Before the runs are in: the drives now, marked busy, nothing to apply yet.
  const early = fixCardOf(ctx({ ...input, ready: false }, { comparing: true }))!;
  assert.equal(early.busy, true);
  assert.equal(early.hpHead, undefined);
  assert.deepEqual(early.actions, []);
});

test("the card: nothing over says how far the drive can go", () => {
  const card = fixCardOf(ctx({ boxes: [box("w0:a", limits({ xmax: 0.8 }))], hp_hz: null, ready: true }))!;
  assert.equal(card.kind, "clear");
  assert.deepEqual(card.lines, ["Clean up to 391 W (1.9 dB above the 250 W drive)."]);
  // No limit known, or far away: no figure.
  assert.deepEqual(fixCardOf(ctx({ boxes: [box("w0:a", limits({}))], hp_hz: null, ready: true }))!.lines, []);
  assert.equal(fixCardOf(ctx({ boxes: [], hp_hz: null, ready: true })), null);
});

// #914: more than one high-pass frequency is tried; the one that gives up least is offered.
test("#914: the candidates are 0.8, 0.9 and 1 × the lowest tuning, the old one first", () => {
  const r = (fb: number) => ({ summary: { fb } }) as Parameters<typeof subsonicCandidates>[0][number];
  assert.deepEqual(subsonicCandidates([r(20.6), r(30)]), [16, 19, 21]);
  assert.equal(subsonicCandidates([r(20.6)])[0], subsonicHz([r(20.6)]));
  // Low tunings never go under 10 Hz, and equal candidates are listed once.
  assert.deepEqual(subsonicCandidates([r(11)]), [10, 11]);
});

test("#914: a higher high-pass that keeps the whole drive beats a lower one that needs the drive turned down", () => {
  const now = limits({ xmax: 0.9, port: 1.12 }, 54);
  // 16 Hz: still 20 % over, so the drive drops too (1.6 dB) on top of 0.8 dB at F3. 18 Hz: clean at full drive, 1.5 dB at F3.
  const low: FixInput = { hp_hz: 16, ready: true, boxes: [box("w0:a", now, limits({ xmax: 1.2, port: 0.9 }), 0.8)] };
  const high: FixInput = { hp_hz: 18, ready: true, boxes: [box("w0:a", now, limits({ xmax: 0.95, port: 0.8 }), 1.5)] };
  const pick = pickFixInput([low, high])!;
  assert.equal(pick.hp_hz, 18);
  const best = planFix(pick)!.best!;
  assert.deepEqual(best.steps, ["highpass"]);
  assert.equal(best.scale, 1);
  // Order doesn't matter.
  assert.equal(pickFixInput([high, low])!.hp_hz, 18);
});

test("#914: equal cost keeps the drive; otherwise the cheapest; the lowest filter while runs are coming or when none helps", () => {
  const now = limits({ xmax: 2 });
  const a: FixInput = { hp_hz: 16, ready: true, boxes: [box("w0:a", now, limits({ xmax: 1 / 0.9 }), 0.58)] };
  const b: FixInput = { hp_hz: 18, ready: true, boxes: [box("w0:a", now, limits({ xmax: 0.9 }), 1.5)] };
  assert.ok(Math.abs(planFix(a)!.best!.cost_db - planFix(b)!.best!.cost_db) < 0.1);
  assert.equal(pickFixInput([a, b])!.hp_hz, 18);
  // A lower filter that is clearly cheaper wins.
  const cheap: FixInput = { hp_hz: 16, ready: true, boxes: [box("w0:a", now, limits({ xmax: 0.9 }), 0.4)] };
  assert.equal(pickFixInput([cheap, b])!.hp_hz, 16);
  // Runs not in yet: the first candidate holds the card's place.
  assert.equal(pickFixInput([{ ...a, ready: false }, { ...b, ready: false }])!.hp_hz, 16);
  // No high-pass beats lowering the drive: the first, whose plan is then the drive alone.
  const useless = (hz: number): FixInput => ({ hp_hz: hz, ready: true, boxes: [box("w0:a", now, limits({ xmax: 2 }), 1)] });
  const none = pickFixInput([useless(16), useless(18)])!;
  assert.equal(none.hp_hz, 16);
  assert.deepEqual(planFix(none)!.best!.steps, ["drive"]);
  assert.equal(pickFixInput([]), null);
});

test("#1109: Clean up to never passes the driver's rated power silently", () => {
  // 800 W drive, rated 400 W (amplitude scale √½), the cone and port clean to 1642 W.
  const drive = (scale: number) => `${Math.round(800 * scale * scale)} W`;
  const clean = Math.sqrt(1642 / 800);
  const input = { boxes: [box("w0:a", limits({ xmax: 1 / clean }))], hp_hz: null, ready: true };
  const card = fixCardOf(ctx(input, { drive, driveNow: "800 W", ratedScale: Math.SQRT1_2 }))!;
  assert.equal(card.kind, "clear");
  assert.equal(card.head, "Nothing over a limit");
  assert.deepEqual(card.lines, ["Clean up to 400 W, the driver's rated power. The cone, port and PRs have room to 1642 W."]);
  // At 300 W the headroom runs to the rating.
  const at300 = (scale: number) => `${Math.round(300 * scale * scale)} W`;
  const c300 = fixCardOf(ctx({ ...input, boxes: [box("w0:a", limits({ xmax: Math.sqrt(300 / 1642) }))] }, { drive: at300, driveNow: "300 W", ratedScale: Math.sqrt(400 / 300) }))!;
  assert.deepEqual(c300.lines, ["Clean up to 400 W, the driver's rated power. The cone, port and PRs have room to 1642 W."]);
  // A figure under the rating, or no rating: as before.
  const under = fixCardOf(ctx({ ...input, boxes: [box("w0:a", limits({ xmax: Math.sqrt(800 / 1000) }))] }, { drive, driveNow: "800 W", ratedScale: Math.sqrt(1200 / 800) }))!;
  assert.deepEqual(under.lines, ["Clean up to 1000 W (1.0 dB above the 800 W drive)."]);
  assert.deepEqual(fixCardOf(ctx(input, { drive, driveNow: "800 W" }))!.lines, ["Clean up to 1642 W (3.1 dB above the 800 W drive)."]);
});

test("#1109: comparing, a cell past the rating reads \"400 W (rated)\"", () => {
  const drive = (scale: number) => `${Math.round(800 * scale * scale)} W`;
  const input = { boxes: [box("w0:a", limits({ port: 2 })), box("w0:b", limits({ xmax: Math.sqrt(800 / 1642) }))], hp_hz: null, ready: true };
  const card = fixCardOf(ctx(input, { comparing: true, drive, driveNow: "800 W", ratedScale: Math.SQRT1_2 }))!;
  assert.equal(card.kind, "compare");
  assert.deepEqual(card.rows!.map((r) => r.now), ["200 W", "400 W (rated)"]);
});

test("#1128: with another red row open the clear card speaks for the drive only", () => {
  const row = (id: string, kind: string, tone: CheckedIssue["tone"], more: Partial<CheckedIssue> = {}) =>
    ({ id, kind, tone, group: { kind: "box", id: "w0:a" }, title: id, actions: [], state: "open", ...more }) as unknown as CheckedIssue;
  const portFit = row("port_fit:w0:a", "port_fit", "over");
  // Only red rows that aren't drive limits count; accepted, other boxes' and amber ones don't.
  assert.equal(otherOverCount([portFit, row("xmax:w0:a", "xmax", "over"), row("port_flare:w0:a", "port_flare", "warn")]), 1);
  assert.equal(otherOverCount([row("xmax:w0:a", "xmax", "over"), row("port:w0:a", "port", "over")]), 0);
  assert.equal(otherOverCount([{ ...portFit, state: "accepted" } as CheckedIssue, { ...portFit, id: "port_fit:w0:b", alt: true }]), 0);
  const input = { boxes: [box("w0:a", limits({ xmax: 0.8 }))], hp_hz: null, ready: true };
  const drive = fixCardOf(ctx(input, { otherOver: otherOverCount([portFit]) }))!;
  assert.equal(drive.kind, "clear");
  assert.equal(drive.label, "Drive");
  assert.equal(drive.head, "No drive limit is passed");
  assert.deepEqual(drive.lines, ["Clean up to 391 W (1.9 dB above the 250 W drive)."]);
  // No red rows anywhere: as before.
  const clear = fixCardOf(ctx(input, { otherOver: 0 }))!;
  assert.equal(clear.label, "All clear");
  assert.equal(clear.head, "Nothing over a limit");
});

test("the amplifier's limit in Settings holds Clean up to: an EQ boost asks for more volts than the drive says", () => {
  // 5.2 V drive on an amplifier that gives 5.2 V, with +6 dB: it runs out at half the drive.
  const peak = { id: "e1", on: true, target: "all", type: "peak" as const, freq: 75, gain_db: 6, q: 1 };
  const base: AppState = { ...DEFAULT_STATE, drive: "volts", volts: 5.2, designs: [DEFAULT_STATE.designs.find((d) => d.kind === "sealed")!] };
  const result = (s: AppState) => runDesigns(s, solveDriver(s))[0]!.result;
  const run = (s: AppState) => ampScaleOf(s, result(s), s.designs[0]!.id);
  const amp = (ampVolts: number) => ({ ...base.settings, ampVolts });
  assert.equal(run(base), undefined, "no limit set");
  assert.ok(Math.abs(run({ ...base, settings: amp(5.2) })! - 1) < 1e-6);
  assert.ok(Math.abs(run({ ...base, settings: amp(5.2), eq: [peak] })! - 1 / 10 ** (6 / 20)) < 1e-3);
  // Watts drive, the same volts: the same answer whatever the drive's unit.
  const re = solveDriver(base).values.re!;
  const watts: AppState = { ...base, drive: "watts", power: 5.2 ** 2 / re, settings: amp(5.2), eq: [peak] };
  assert.ok(Math.abs(run(watts)! - run({ ...base, settings: amp(5.2), eq: [peak] })!) < 1e-3);
  // Amps and watts: what the drive puts into the impedance now, where it asks for most.
  const quiet: AppState = { ...base, settings: { ...base.settings, rg: 0 }, highPass: { ...base.highPass, on: false } };
  const r = result(quiet);
  const z = [...r.impedanceOhm].filter((_, i) => r.freq[i]! >= (r.summary.f3 ?? 0));
  const amps = run({ ...quiet, settings: { ...quiet.settings, ampAmps: 1 } })!;
  assert.ok(Math.abs(amps / (Math.min(...z) / 5.2) - 1) < 0.01, `amps ${amps}`);
  const w1 = run({ ...quiet, settings: { ...quiet.settings, ampWatts: 1 } })!, w4 = run({ ...quiet, settings: { ...quiet.settings, ampWatts: 4 } })!;
  assert.ok(Math.abs(w4 / w1 - 2) < 1e-9 && w1 >= Math.sqrt(Math.min(...z)) / 5.2 - 1e-9, "watts grow with the drive squared");
});

test("the amplifier's limit is its own: a hot coil's lost output isn't counted, and a high-pass that cuts the boost gives it back", () => {
  const sealed: AppState = { ...DEFAULT_STATE, drive: "volts", volts: 20, designs: [DEFAULT_STATE.designs.find((d) => d.kind === "sealed")!] };
  const id = sealed.designs[0]!.id;
  const run = (s: AppState) => ampScaleOf(s, runDesigns(s, solveDriver(s))[0]!.result, id)!;
  for (const set of [{ thermalLimit: "nominal" }, { thermalLimit: "real" }, { thermalLimit: "coil" }, { thermalLimit: "coil", coilMode: "heated" }, { coilMode: "heated" }] as const)
    for (const volts of [5.2, 20, 30]) {
      const k = run({ ...sealed, volts, settings: { ...sealed.settings, ...set, ampVolts: volts } });
      assert.ok(Math.abs(k - 1) < 1e-6, `${JSON.stringify(set)} ${volts} V: ${k}`);
    }
  const boost: AppState = { ...sealed, settings: { ...sealed.settings, ampVolts: 20 }, eq: [{ id: "e1", on: true, target: "all", type: "peak", freq: 20, gain_db: 8, q: 1 }] };
  assert.ok(run(boost) < 0.45 && run(withHighPass(boost, 38)) > 0.8, "the filter takes the boost away");
  // An EQ filter on another box isn't this one's.
  assert.ok(Math.abs(run({ ...boost, eq: [{ ...boost.eq[0]!, target: "other" }] }) - 1) < 1e-6);
});

test("the plan compares its options after the amplifier's limit", () => {
  const over = { ...box("w0:a", limits({ xmax: 1 / 0.766 })), hp: limits({ xmax: 0.9 }), hpLoss_db: 1.2 };
  const plan = (amp?: number, hpAmp?: number) => planFix({ boxes: [{ ...over, ...(amp ? { amp } : {}), ...(hpAmp ? { hpAmp } : {}) }], hp_hz: 24, ready: true })!;
  assert.deepEqual(plan().best!.steps, ["highpass"]);
  // The amplifier holds the filtered drive too: the filter costs more than it gives.
  assert.deepEqual(plan(0.85, 0.85).best!.steps, ["drive"]);
  assert.equal(plan(0.85, 0.85).best!.amp, undefined, "the cone sets that drive");
  assert.deepEqual([plan(0.6, 0.6).best!.steps, plan(0.6, 0.6).best!.scale, plan(0.6, 0.6).best!.amp], [["drive"], 0.6, true]);
  // The amplifier has room again with the filter on.
  assert.deepEqual([plan(0.4, 0.95).best!.steps, plan(0.4, 0.95).best!.scale], [["highpass", "drive"], 0.95]);
});

test("the card: the amplifier runs out before the cone, when something is over and when nothing is", () => {
  const ctx = (now: number, amp?: number): FixCardContext => ({
    input: { boxes: [{ ...box("w0:a", limits({ xmax: now })), ...(amp !== undefined ? { amp } : {}) }], hp_hz: null, ready: true },
    comparing: false, drive: (k) => `${(5.2 * k).toPrecision(2)} V`, driveNow: "5.2 V", hpOn: true, overCount: 1, worst: { title: "Cone past Xmax", fix: "Show the box" }, ways: 1,
  });
  const over = fixCardOf(ctx(1.77, 0.5))!;
  assert.equal(over.label, "The amplifier is the limit");
  assert.equal(over.head, "This box is clean up to 2.6 V");
  assert.match(over.lines[0]!, /^That is 6\.0 dB below 5\.2 V\.$/);
  assert.match(over.note!, /amplifier/);
  assert.equal(over.actions.find((a) => a.id === "fix_drive")!.option!.scale, 0.5);
  // The cone runs out first: as before.
  assert.equal(fixCardOf(ctx(1.77, 0.7))!.label, "The box is the limit");
  assert.deepEqual(fixCardOf(ctx(1.77, 0.7)), fixCardOf(ctx(1.77)));
  // A cheap cut that the amplifier makes dear isn't one tap any more.
  assert.equal(fixCardOf(ctx(1.2))!.kind, "fix");
  assert.equal(fixCardOf(ctx(1.2, 0.5))!.kind, "limit");
  // Nothing over: the room the cone has isn't what the amplifier can give.
  assert.deepEqual(fixCardOf(ctx(0.98, 1))!.lines, ["Clean up to 5.2 V, the amplifier's limit. The cone, port and PRs have room to 5.3 V."]);
  assert.equal(fixCardOf(ctx(0.98, 1))!.head, "Nothing over a limit");
  assert.equal(fixCardOf(ctx(0.9, 0.5))!.head, "Past the amplifier's limit");
  // Boxes compared: each cell stops at the amplifier.
  const cmp = ctx(1, 1);
  const card = fixCardOf({ ...cmp, comparing: true, input: { ...cmp.input, boxes: [{ ...box("w0:a", limits({ xmax: 1.1 })), amp: 1 }, { ...box("w0:b", limits({ xmax: 0.98 })), amp: 1 }] } })!;
  assert.equal(card.head, "Clean at 5.2 V: w0:b"); // as clean as the drive asked for, whatever stops it there
  assert.deepEqual(card.rows!.map((r) => r.now), ["4.7 V", "5.2 V (amplifier)"]);
});

test("boxes compared: no high-pass offered when the amplifier stops them at the same drive with it and without it (#1927)", () => {
  const card = (amp?: number, hpAmp = amp, ratedScale?: number) =>
    fixCardOf({
      ...(ratedScale !== undefined ? { ratedScale } : {}),
      input: { boxes: [{ ...box("w0:a", limits({ xmax: 2 }), limits({ xmax: 1 })), ...(amp !== undefined ? { amp, hpAmp } : {}) }, { ...box("w0:b", limits({ pr: 2 }), limits({ pr: 2 })), ...(amp !== undefined ? { amp, hpAmp } : {}) }], hp_hz: 25, ready: true },
      comparing: true, drive: (k) => `${(5.2 * k).toPrecision(2)} V`, driveNow: "5.2 V", hpOn: false, overCount: 2, ways: 1,
    })!;
  const both = card(0.4);
  assert.deepEqual(both.rows!.map((r) => [r.now, r.hp]), [["2.1 V (amplifier)", "2.1 V (amplifier)"], ["2.1 V (amplifier)", "2.1 V (amplifier)"]]);
  assert.deepEqual(both.actions, []);
  // The driver's rated power, under the amplifier's limit, holds every figure the same way.
  const rated = card(0.8, 0.8, 0.45);
  assert.deepEqual(rated.rows!.map((r) => [r.now, r.hp]), Array(2).fill(["2.3 V (rated)", "2.3 V (rated)"]));
  assert.deepEqual(rated.actions, []);
  // It raises one box's figure: up to the amplifier's limit, or because the filter gives the amplifier room.
  for (const c of [card(), card(0.8), card(0.4, 0.5), card(0.51), card(0.8, 0.8, 0.6)]) assert.deepEqual(c.actions.map((a) => a.label), ["Add the 25 Hz high-pass"]);
});
