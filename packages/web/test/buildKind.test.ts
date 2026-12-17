// #874: Build builds what the woofer's box is — the calculator's box, or its folded line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, newDesign, type AppState, type LineDesign } from "../src/state.ts";
import { buildKind, builtSizeText, foldOf } from "../src/buildKind.ts";

function withWoofer(d: AppState["designs"][number]): AppState {
  const s = { ...DEFAULT_STATE, designs: [d] };
  return { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } };
}
const line = (patch: Partial<LineDesign> = {}) => ({ ...(newDesign("line", []) as LineDesign), id: "tl", fold: { width_cm: 30, folds: 2 }, ...patch });

test("a box (sealed, ported, PR, bandpass) builds the calculator's box; a line builds its fold", () => {
  assert.equal(buildKind(DEFAULT_STATE).kind, "box");
  for (const k of ["sealed", "vented", "bandpass"] as const) assert.equal(buildKind(withWoofer({ ...newDesign(k, []), id: "x" })).kind, "box");
  const s = withWoofer(line());
  const b = buildKind(s);
  assert.equal(b.kind, "line");
  assert.equal(b.kind === "line" && b.line.id, "tl");
});

test("the fold and Build's size line come from the line, not the calculator's box", () => {
  const s = withWoofer(line());
  const f = foldOf(s, line())!;
  assert.ok(f.outside.width > 300 && f.outside.height > 0 && f.outside.depth > 0, JSON.stringify(f.outside));
  assert.equal(builtSizeText(s), `Folded line ${Math.round(f.outside.width / 10)} × ${Math.round(f.outside.height / 10)} × ${Math.round(f.outside.depth / 10)} cm`);
  assert.equal(builtSizeText(DEFAULT_STATE), null);
});

test("a line that can't be built: no fold (the Views' empty state)", () => {
  const bad = line({ fold: { width_cm: 0.2, folds: 2 } });
  assert.equal(foldOf(withWoofer(bad), bad), null);
  assert.equal(builtSizeText(withWoofer(bad)), "Folded line");
});

test("a line, infinite or open baffle in the speaker draws no bandpass, even with the calculator still linked to one", async () => {
  const { bandpassOfBox } = await import("../src/bandpassBuild.ts");
  const bp = { ...newDesign("bandpass", []), id: "bp" };
  for (const d of [line(), { ...newDesign("ib", []), id: "ib" }, { ...newDesign("ob", []), id: "ob" }]) {
    const s = withWoofer(d);
    const stale: AppState = { ...s, designs: [bp, d], volume: { ...s.volume, shape: "box", link: "bp" } };
    assert.equal(bandpassOfBox(stale), null, d.kind);
  }
  // The bandpass itself in the speaker still builds as one.
  const s = withWoofer(bp);
  assert.ok(bandpassOfBox({ ...s, volume: { ...s.volume, shape: "box", link: "bp" } }));
});
