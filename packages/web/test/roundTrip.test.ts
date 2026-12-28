import { test } from "node:test";
import assert from "node:assert/strict";
import { build, designOf } from "./cabinetCases.ts";
import { framesBack } from "./frames.ts";
import { cabinetStep, joinCabinet } from "../src/cabinet.ts";
import { canonical } from "../src/speaker.ts";
import { decodeState, decodeStateAny, encodeState, encodeStateShort, type AppState } from "../src/state.ts";

// #1248: a 3-way whose mid is built inside the woofer's cabinet. Loading it (a saved project, the
// page's own link, a share link) is decode + the cabinet's step, as App does on its first state.
const threeWay = (builtAs: "box" | "section") =>
  build({ name: "3-way", ways: [{ role: "midbass", box: "ported" }, { role: "mid", box: "sealed", builtAs }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } });

// Then the drivers' frame sizes arrive from the database (#1975), as an amended edit.
const open = (hash: string | null, of: AppState): AppState => {
  assert.ok(hash);
  const s = decodeState(hash);
  assert.ok(s, "the link opens");
  return cabinetStep(framesBack(cabinetStep(s), of));
};
const openShort = async (hash: string, of: AppState): Promise<AppState> => {
  const s = await decodeStateAny(hash);
  assert.ok(s, "the short link opens");
  return cabinetStep(framesBack(cabinetStep(s), of));
};
const same = (a: AppState, b: AppState, what: string) => {
  assert.deepEqual(canonical(b), canonical(a), what);
  assert.equal((designOf(b, 0) as { vb_l: number }).vb_l, (designOf(a, 0) as { vb_l: number }).vb_l, `${what}: the woofer's box`);
};

for (const builtAs of ["box", "section"] as const) {
  test(`round trip (${builtAs} inside the cabinet): save → load → load gives the same project`, () => {
    const s = threeWay(builtAs);
    const once = open(encodeState(s), s);
    same(s, once, "first load");
    same(s, open(encodeState(once), s), "second load");
  });

  test(`round trip (${builtAs} inside the cabinet): the short link (share link, the page's own) opens the same project, every time`, async () => {
    const s = threeWay(builtAs);
    const once = await openShort(await encodeStateShort(s), s);
    same(s, once, "share link → open");
    const twice = await openShort(await encodeStateShort(once), s);
    same(s, twice, "open → link again → open");
    same(s, await openShort(await encodeStateShort(twice), s), "a third time");
  });
}

test("a link that lost the cabinet's solve (before #1248) opens at its own woofer box, not the whole cabinet", () => {
  const s = threeWay("box");
  const c = canonical(s);
  const lost = { ...c, speaker: { ...c.speaker, cabinet: {} } } as AppState;
  const joined = joinCabinet(lost);
  assert.equal((designOf(joined, 0) as { vb_l: number }).vb_l, (designOf(s, 0) as { vb_l: number }).vb_l);
});
