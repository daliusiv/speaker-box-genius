// #1110: one rule grades a flared port for Checks and the Design assistant: over when the flares
// pass the chuffing line or the throat passes FLARED_THROAT × the line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { retuned } from "../src/chartEdit.ts";
import { limitIssues, type LimitInput } from "../src/checks.ts";
import { portSpeedFor } from "../src/ports.ts";
import { airLimitOf, FLARED_THROAT, limitsOf, portGrade, portLimitOf, runDesigns, solveDriver } from "../src/sim.ts";
import { DEFAULT_STATE, type AppState, type DesignState } from "../src/state.ts";

test("portGrade: plain tube by its speed; a flared port by the worse of its flares and its throat", () => {
  assert.deepEqual(portGrade(20, undefined, 17), { ratio: 20 / 17, at: null, throat: null });
  // 10 cm port, 5 cm flares: the throat runs (20/10)² = 4 × the flares. 16 m/s at the flares is clean there…
  const g = portGrade(16, 4, 17);
  assert.equal(g.at, "throat");
  assert.equal(g.throat, 64);
  assert.ok(Math.abs(g.ratio - 64 / (FLARED_THROAT * 17)) < 1e-12 && g.ratio > 1, "…but 64 m/s in the throat is over 34");
  // Small flares: the mouths decide.
  assert.equal(portGrade(20, 1.2, 17).at, "flares");
});

test("the assistant and Checks give the same verdict for the same port and speed", () => {
  for (const [d, f, vp] of [[10, 5, 16], [10, 2.5, 31.5], [10, 2.5, 15], [15, 2.5, 17.7], [7.5, 2, 9]] as const) {
    const k = ((d + 2 * f) / d) ** 2;
    const assistantOver = portSpeedFor({ kind: "flared", diameter_cm: d, flare_cm: f } as never, vp) > 17;
    const checksOver = portGrade(vp, k, 17).ratio > 1;
    assert.equal(assistantOver, checksOver, `${d} cm port, ${f} cm flares, ${vp} m/s`);
  }
});

/** The default driver in a ported box tuned to 30 Hz at `power`, its port round `d` cm with `flare` cm round-overs. */
function flaredBox(d: number, flare: number, power: number) {
  const v = DEFAULT_STATE.designs.find((x) => x.kind === "vented")! as Extract<DesignState, { kind: "vented" }>;
  const base: AppState = { ...DEFAULT_STATE, power, highPass: { ...DEFAULT_STATE.highPass, on: false }, designs: [{ ...v, vb_l: 60, shape: "round", diameter_cm: d, flare_cm: flare }] };
  const s: AppState = { ...base, designs: [retuned(base, base.designs[0]!, 30)!] };
  const r = runDesigns(s, solveDriver(s))[0]!;
  const input: LimitInput = { way: { id: "w0", label: "Woofer" }, boxes: [{ id: r.design.id, name: "Ported", color: r.color, result: r.result }], state: s, portLimit: portLimitOf(s), airLimit: airLimitOf(s) };
  return { s, r, input };
}

test("Checks: a flared port over only at its throat gets the port row, said to be at the throat", () => {
  // Big flares on a small port, driven until the throat (not the flares) passes its limit.
  for (const power of [5, 10, 20, 40, 80, 160]) {
    const { s, r, input } = flaredBox(5, 2.5, power);
    const l = limitsOf(r.result, s.xmax_mm, false, input.portLimit, input.airLimit);
    if (!(l.vp! < input.portLimit && l.over.includes("port"))) continue;
    assert.ok(l.vpThroat! > FLARED_THROAT * input.portLimit);
    const row = limitIssues(input).find((i) => i.kind === "port")!;
    assert.ok(row, "the port row is there");
    assert.match(row.where!, /^at the throat/);
    assert.match(row.detail, /throat reaches/);
    assert.ok(row.value!.text.startsWith(`${l.vpThroat!.toFixed(1)} m/s`));
    return;
  }
  assert.fail("no drive put the throat, and only the throat, over");
});

test("a plain tube and a slot grade as before", () => {
  const { s, r, input } = flaredBox(5, 0, 40);
  const l = limitsOf(r.result, s.xmax_mm, false, input.portLimit, input.airLimit);
  assert.equal(r.result.summary.portThroatRatio, undefined);
  assert.equal(l.vpThroat, null);
  assert.ok(Math.abs(l.ratios.port - l.vp! / input.portLimit) < 1e-12);
});
