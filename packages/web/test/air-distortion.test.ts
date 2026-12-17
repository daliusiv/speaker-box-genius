import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { simulate } from "@sbg/engine";
import { DEFAULT_STATE, decodeState, encodeState } from "../src/state.ts";
import { AIR_FILL_N, airLimitOf, hasAirDistortion, limitsOf, simOptionsOf } from "../src/sim.ts";

const DRV = { fs: 30, qms: 5.2, qes: 0.4, vas_l: 50, re: 3.4, sd_cm2: 330, xmax_mm: 12, pe_w: 300 };

test("air distortion: always worked out for boxes, skipped in searches unless counted in Max SPL", () => {
  assert.deepEqual(simOptionsOf(DEFAULT_STATE).airDistortion, { threshold: 0.1, limit: false, n: AIR_FILL_N.empty });
  assert.equal(simOptionsOf(DEFAULT_STATE, true).airDistortion, null);
  const counted = { ...DEFAULT_STATE, settings: { ...DEFAULT_STATE.settings, airInMaxSpl: true } };
  assert.deepEqual(simOptionsOf(counted, true).airDistortion, { threshold: 0.1, limit: true, n: AIR_FILL_N.empty });
  assert.ok(!encodeState(DEFAULT_STATE).includes("air"), "defaults are stripped from links");
});

test("air distortion settings survive a link; the limit is clamped to 1–30 %", () => {
  const on = { ...DEFAULT_STATE, settings: { ...DEFAULT_STATE.settings, airLimit_pct: 5, airInMaxSpl: true, airFill: "filled" as const } };
  const back = decodeState(encodeState(on))!;
  assert.equal(back.settings.airLimit_pct, 5);
  assert.equal(back.settings.airInMaxSpl, true);
  assert.equal(back.settings.airFill, "filled");
  assert.deepEqual(simOptionsOf(back).airDistortion, { threshold: 0.05, limit: true, n: AIR_FILL_N.filled });
  const wild = decodeState(encodeState({ ...on, settings: { ...on.settings, airLimit_pct: 500 } }))!;
  assert.equal(wild.settings.airLimit_pct, 30);
});

test("limits: air distortion over its limit is flagged, and only when modelled", () => {
  const box = { kind: "sealed" as const, vb_l: 8 };
  const r = simulate(DRV, box, { power: 200, airDistortion: { threshold: 0.1, limit: false } });
  const peak = Math.max(...r.airHd2!.filter((_, i) => r.freq[i]! >= 20));
  const tight = limitsOf(r, 12, false, 17, peak / 2);
  assert.ok(tight.over.includes("air"));
  assert.ok(Math.abs(tight.hd2! - peak) < 1e-9);
  assert.ok(tight.safeScale <= 0.5 + 1e-9);
  assert.ok(!limitsOf(r, 12, false, 17, peak * 2).over.includes("air"));
  const off = simulate(DRV, box, { power: 200 });
  assert.equal(limitsOf(off, 12, false, 17, 0.001).hd2, null);
  // Callers that don't pass a limit (the calculators) never count it.
  assert.ok(!limitsOf(r, 12, false, 17).over.includes("air"));
  assert.equal(airLimitOf(DEFAULT_STATE), 10);
});

test("air distortion chart: only for designs with box or line air, not No box or open baffle", () => {
  const opts = { power: 1, airDistortion: { threshold: 0.1, limit: false } };
  const sealed = simulate(DRV, { kind: "sealed" as const, vb_l: 8 }, opts);
  const ib = simulate(DRV, { kind: "infinite-baffle" as const }, opts);
  assert.ok(ib.airHd2!.every((v) => v === 0), "the engine gives No box all zeros");
  const d = (kind: string, rear: string | undefined, result: typeof sealed) =>
    ({ design: { kind, rear }, result }) as unknown as Parameters<typeof hasAirDistortion>[0];
  assert.equal(hasAirDistortion(d("sealed", undefined, sealed)), true);
  assert.equal(hasAirDistortion(d("ib", "open", ib)), false);
  const ob = simulate(DRV, { kind: "open-baffle" as const, frame: "flat" as const, w_cm: 45, h_cm: 100, x_cm: 22.5, y_cm: 35, t_cm: 1.8 }, opts);
  assert.ok(ob.airHd2!.every((v) => v === 0), "the engine gives an open baffle all zeros");
  assert.equal(hasAirDistortion(d("ob", undefined, ob)), false);
  assert.equal(hasAirDistortion(d("sealed", undefined, simulate(DRV, { kind: "sealed" as const, vb_l: 8 }, { power: 1 }))), false);
});

test("air distortion: the tab, the desktop chart slot and the summary column all follow hasAirDistortion", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.equal(app.match(/const hasAir = designs\.some\(hasAirDistortion\);/g)?.length, 2, "the charts and the summary table each decide with hasAirDistortion");
  assert.match(app, /\.\.\.\(hasAir \? \[\{ id: "air" as const, label: "Air distortion"/, "the tab");
  assert.match(app, /if \(hasAir\) availableCharts\.add\("air"\);/, "the desktop chart slot");
  assert.match(app, /\{hasAir && <th [^>]*>Air HD2<\/th>\}/, "the summary column");
  assert.doesNotMatch(app, /some\(\(d\) => d\.result\.airHd2\)/, "no other test for air on airHd2 alone");
});
