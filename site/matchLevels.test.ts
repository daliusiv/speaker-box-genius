// #1131: Match levels reads each way through its own network (coils' DCR, a baffle step part, a
// band-pass's gain), with its L-pad taken out, so the ways come out level as the chart shows them.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Complex, Part } from "../packages/engine/src/index.ts";
import { bscPart, bscWay, withLevel, withPart } from "../packages/web/src/crossoverPreset.ts";
import { canonical, setWayXo, setWaysXo } from "../packages/web/src/speaker.ts";
import { simulateSpeaker } from "../packages/web/src/speakerSim.ts";
import { crossoverPoints } from "../packages/web/src/startingPoint.ts";
import { matchedLevels, wayBand, wayLevel } from "../packages/web/src/wayLevel.ts";
import type { AppState } from "../packages/web/src/state.ts";
import { threeWayExample } from "./examples.ts";

const F = Array.from({ length: 200 }, (_, k) => 20 * 1000 ** (k / 199));
const flat = (db: number): Complex[] => F.map(() => ({ re: 10 ** (db / 20), im: 0 }));
const R = (ohm: number): Complex[] => F.map(() => ({ re: ohm, im: 0 }));

test("a low-pass's coil DCR lowers the way's measured level by its insertion loss", () => {
  const coil = (rL: number): Part[] => [{ pos: "series", kind: "L", L: 0.01, rL }];
  const way = { source: flat(90), zBank: R(5.6) };
  const lossy = wayLevel(F, way, coil(2.7), 100, 160);
  const ideal = wayLevel(F, way, coil(0), 100, 160);
  assert.ok(Math.abs(ideal - 90) < 0.01, `ideal ${ideal}`);
  const want = 90 + 20 * Math.log10(5.6 / 8.3);
  assert.ok(Math.abs(lossy - want) < 0.05, `with 2.7 Ω: ${lossy} vs ${want}`);
  // No network: the driver alone.
  assert.ok(Math.abs(wayLevel(F, way, [], 100, 160) - 90) < 1e-9);
});

/** Each way's level as it plays (through its network and pad, plus its trim) over its band. */
function playedLevels(s: AppState): number[] {
  const res = simulateSpeaker(s, { file: () => null });
  const pts = crossoverPoints(s, res);
  const xo = canonical(s).speaker.ways;
  return res.ways.map((w, i) => wayLevel(res.f, w, xo[i]!.network, ...wayBand(i, pts, w.fs)) + xo[i]!.level_db);
}

/** The session's 3-way (#1129): LR4 starting point, then a 4 dB baffle step part on the woofer. */
function withStep(): AppState {
  let s = threeWayExample();
  const res = simulateSpeaker(s, { file: () => null });
  const pts = crossoverPoints(s, res);
  const ways = canonical(s).speaker.ways;
  // A tower's front puts the step near 130 Hz, under the woofer's band (#1129: 131 Hz).
  const step = 131;
  const i = bscWay(step, pts);
  const part = bscPart(step, 4, 8);
  assert.ok(part);
  s = setWayXo(s, i, { network: withPart(ways[i]!.network, part) });
  // Start from no levels set, as after Apply.
  return setWaysXo(s, ways.map(() => ({ level_db: 0 })));
}

function match(s: AppState): AppState {
  const res = simulateSpeaker(s, { file: () => null });
  const pts = crossoverPoints(s, res);
  const xo = canonical(s).speaker.ways;
  const zPass = (i: number) => {
    const z = res.ways[i]!.zBank!;
    const [lo, hi] = wayBand(i, pts, res.ways[i]!.fs);
    const m = res.f.flatMap((f, k) => (f >= lo && f <= hi ? [Math.hypot(z[k]!.re, z[k]!.im)] : [])).sort((a, b) => a - b);
    return m[Math.floor(m.length / 2)]!;
  };
  const patches = matchedLevels(res.f, res.ways, xo, (i) => wayBand(i, pts, res.ways[i]!.fs), zPass);
  assert.ok(patches);
  return setWaysXo(s, patches.map((p) => p ?? {}));
}

test("the session's 3-way with a baffle step part: after Match levels every way plays within 1 dB", () => {
  const before = playedLevels(withStep());
  const after = playedLevels(match(withStep()));
  const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
  assert.ok(spread(after) <= 1, `after: ${after.map((v) => v.toFixed(1)).join(" / ")} dB (before ${before.map((v) => v.toFixed(1)).join(" / ")})`);
});

test("an L-pad into a driver whose impedance isn't flat: the trim takes what the pad leaves (#1699)", () => {
  // 4 Ω low in the band, 16 Ω high in it: the pad, sized for 6 Ω, doesn't cut the same at either.
  const zBank: Complex[] = F.map((f) => ({ re: f < 4000 ? 4 : 16, im: 0 }));
  const ways = [{ source: flat(84), zBank: R(6) }, { source: flat(90), zBank }];
  const band = (i: number): [number, number] => (i === 0 ? [100, 1000] : [2500, 15000]);
  const patches = matchedLevels(F, ways, [{ network: [] }, { network: [] }], band, () => 6);
  const played = patches!.map((p, i) => wayLevel(F, ways[i]!, p!.network, ...band(i)) + p!.level_db);
  assert.ok(Math.abs(played[0]! - played[1]!) <= 0.051, `${played.map((v) => v.toFixed(2)).join(" / ")} dB`);
  // The pad itself is sized as before, for the one impedance.
  assert.deepEqual(patches![1]!.network, withLevel([], -6, 6).network);
  assert.ok(Math.abs(patches![1]!.level_db) >= 0.5, `trim ${patches![1]!.level_db} dB`);
  // Pressed again: the same.
  assert.deepEqual(matchedLevels(F, ways, patches!.map((p) => p!), band, () => 6), patches);
});

test("pressing Match levels twice changes nothing the second time", () => {
  const once = match(withStep());
  const twice = match(once);
  assert.deepEqual(canonical(twice).speaker.ways.map((w) => [w.network, w.level_db]), canonical(once).speaker.ways.map((w) => [w.network, w.level_db]));
});

test("the guides' 3-way example (trim only) plays within 1 dB across its ways", () => {
  const v = playedLevels(threeWayExample());
  assert.ok(Math.max(...v) - Math.min(...v) <= 1, v.map((x) => x.toFixed(1)).join(" / "));
});
