import { test } from "node:test";
import assert from "node:assert/strict";
import { sealedPreset, sealedQtc, SEALED_MAX_VAS, ventedAlignmentFor } from "../src/presets.ts";
import { DEFAULT_STATE, newDesign, type AppState } from "../src/state.ts";
import { alignmentDriver, runDesigns, solveDriver } from "../src/sim.ts";

test("sealed preset: Qtc 0.707 for ordinary drivers, twice Vas and a higher Qtc when Qts is close to 0.707", () => {
  // Qts 0.35: Qtc 0.707 needs Vas / ((0.707/0.35)² − 1) ≈ 0.43 × Vas.
  const low = sealedPreset({ qms: 5, qes: 0.376, vas_l: 50 }, 1)!;
  assert.equal(low.name, "Qtc 0.707");
  assert.ok(low.vb_l > 15 && low.vb_l < 30);
  // Qts 0.68 would need about 13 × Vas.
  const hi = sealedPreset({ qms: 6, qes: 0.767, vas_l: 100 }, 1)!;
  assert.equal(hi.vb_l, SEALED_MAX_VAS * 100);
  assert.equal(hi.name, `Qtc ${(0.68 * Math.sqrt(1.5)).toFixed(2)}`);
  assert.equal(sealedPreset({ qms: 6, qes: 0.767, vas_l: 100 }, 2)!.vb_l, 400);
  // Above 0.707 there's no sealed preset.
  assert.equal(sealedPreset({ qms: 5, qes: 0.9, vas_l: 50 }, 1), null);
});

test("sealed and vented presets count the amplifier's Rg as the simulation does: the box's Qtc is the preset's (#1580)", () => {
  const at = (rg: number, over: Partial<AppState> = {}): AppState => ({
    ...DEFAULT_STATE,
    ts: { fs: 30, qms: 5, qes: 0.45, vas_l: 60, re: 3.4, sd_cm2: 330 },
    settings: { ...DEFAULT_STATE.settings, rg, coilMode: "cold" },
    ...over,
  });
  // One driver: the summary's Rg is the preset's. (Several share it in the simulation; the presets take it per driver, as WinISD's wizard does.)
  for (const [rg, over] of [[0.3, {}], [0.5, {}], [1, {}]] as const) {
    const s0 = at(rg, over);
    const align = alignmentDriver(solveDriver(s0), s0)!;
    const preset = sealedPreset(align, s0.drivers)!;
    assert.equal(preset.name, "Qtc 0.707");
    const s = { ...s0, designs: [{ ...newDesign("sealed", []), vb_l: preset.vb_l }] };
    const q = runDesigns(s, solveDriver(s)).find((d) => !d.compare)!.result.summary.qtc!;
    // The summary also counts the box's absorption (Qa 100), which WinISD's wizard sizes for: a few thousandths.
    assert.ok(Math.abs(q - 0.707) < 0.006, `Rg ${rg} ${JSON.stringify(over)}: Qtc ${q.toFixed(3)}`);
    assert.ok(Math.abs(sealedQtc(align, preset.vb_l, s0.drivers) - q) < 0.01);
  }
  // A bigger Rg wants a bigger box: Qes and Qts rise with it.
  const box = (rg: number) => sealedPreset(alignmentDriver(solveDriver(at(rg)), at(rg))!, 1)!.vb_l;
  assert.ok(box(0.5) > box(0.1) && box(1) > box(0.5));
  // The default Rg (WinISD's 0.1 Ω) sizes the box as before, for any number of drivers.
  const d = alignmentDriver(solveDriver(at(0.1)), at(0.1))!;
  assert.equal(sealedPreset({ ...d, rg: undefined }, 1)!.vb_l, box(0.1));
  const two = at(0.1, { drivers: 2 });
  assert.equal(sealedPreset(alignmentDriver(solveDriver(two), two)!, 2)!.vb_l, sealedPreset({ ...d, rg: undefined }, 2)!.vb_l);
  // Vented: QB3 moves with Rg too (a higher Qts with it).
  const qb3 = (rg: number) => ventedAlignmentFor(alignmentDriver(solveDriver(at(rg)), at(rg))!, 1)!;
  assert.notEqual(qb3(0.5).vb_l, qb3(0.1).vb_l);
  assert.equal(ventedAlignmentFor({ ...d, rg: undefined }, 1)!.vb_l, qb3(0.1).vb_l);
});

test("a capped sealed preset's name: textbook presets stay lossless, WinISD's count the Rg (#1639 review)", () => {
  const d = { qms: 5, qes: 0.75, re: 3.3, vas_l: 50, rg: 0.1 };
  const lossless = (5 * 0.75) / 5.75;
  const withRg = (5 * (0.75 * 3.4) / 3.3) / (5 + (0.75 * 3.4) / 3.3);
  assert.equal(sealedPreset({ ...d, style: "textbook" }, 1)!.name, `Qtc ${(lossless * Math.sqrt(1.5)).toFixed(2)}`);
  assert.equal(sealedPreset({ ...d, style: "winisd" }, 1)!.name, `Qtc ${(withRg * Math.sqrt(1.5)).toFixed(2)}`);
  assert.equal(sealedQtc({ ...d, style: "textbook" }, 100, 1), lossless * Math.sqrt(1.5));
});
