import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addWay,
  canonical,
  changedWays,
  DEFAULT_SOURCE,
  MAX_WAYS,
  removeWay,
  setRole,
  setWayDesign,
  SHARED_KEYS,
  sourceLabel, sourceShort,
  viewOf,
  WAY_KEYS,
  wayCount,
  type WayRole,
} from "../src/speaker.ts";
import { compactState, DEFAULT_STATE, decodeState, decodeStateAny, encodeState, encodeStateShort, newDesign, type AppState } from "../src/state.ts";
import { projectJson, readProjectFile } from "../src/formats/project.ts";
import { fromState } from "../../headless/src/fromState.ts";

const ok = <T>(r: T | string): T => {
  if (typeof r === "string") throw new Error(r);
  return r;
};

/** A 3-way speaker: the example woofer, a mid with its own sealed box and a tweeter with no box. */
function threeWay(): AppState {
  let s = ok(addWay(DEFAULT_STATE, "tweeter", { driverName: "Tweeter T1", designs: [] })).state;
  s = ok(addWay(s, "mid", { driverName: "Mid M5", ts: { fs: 62, qms: 3, qes: 0.4, vas_l: 6, re: 5.8, sd_cm2: 86 }, designs: [{ ...newDesign("sealed", []), vb_l: 2 }] })).state;
  return s;
}

test("every project field is either per way or shared, never both", () => {
  // The speaker block itself is neither: it holds the ways.
  const all = new Set([...Object.keys(DEFAULT_STATE).filter((k) => k !== "speaker"), "driverOrigin", "semi", "fdd"]);
  const way = new Set<string>(WAY_KEYS);
  const shared = new Set<string>(SHARED_KEYS);
  for (const k of all) assert.ok(way.has(k) !== shared.has(k), `${k}: ${way.has(k) ? "both" : "neither"}`);
  for (const k of [...way, ...shared]) assert.ok(all.has(k), `${k} isn't a project field`);
});

test("one way: a one-way block, written short", () => {
  assert.equal(wayCount(DEFAULT_STATE), 1);
  assert.equal(canonical(DEFAULT_STATE), DEFAULT_STATE);
  assert.equal(viewOf(DEFAULT_STATE, 3), DEFAULT_STATE);
  assert.deepEqual(compactState(DEFAULT_STATE).speaker, { ways: [{ id: "w1", role: "woofer" }] });
});

test("adding ways keeps them low to high; limits and roles", () => {
  const s = threeWay();
  assert.equal(wayCount(s), 3);
  assert.deepEqual(s.speaker!.ways.map((w) => w.role), ["woofer", "mid", "tweeter"]);
  assert.equal(s.speaker!.others[0]!.driverName, "Mid M5");
  assert.equal(s.speaker!.others[1]!.driverName, "Tweeter T1");
  // The top level stays the woofer.
  assert.equal(s.driverName, DEFAULT_STATE.driverName);
  assert.equal(typeof addWay(s, "mid"), "string"); // a second mid
  const roles: WayRole[] = ["midbass", "supertweeter"];
  let five = s;
  for (const r of roles) five = ok(addWay(five, r)).state;
  assert.equal(wayCount(five), MAX_WAYS);
  assert.equal(typeof addWay(five, "woofer"), "string");
  // 2.5-way: a second woofer.
  const twoFive = ok(addWay(DEFAULT_STATE, "woofer")).state;
  assert.deepEqual(twoFive.speaker!.ways.map((w) => w.role), ["woofer", "woofer"]);
  assert.equal(typeof setRole(s, 1, "supertweeter"), "string"); // above the tweeter
  assert.deepEqual((setRole(s, 1, "midbass") as AppState).speaker!.ways.map((w) => w.role), ["woofer", "midbass", "tweeter"]);
});

test("views: each way on top, shared fields shared, and back to the same project", () => {
  const s = threeWay();
  for (let k = 0; k < 3; k++) assert.deepEqual(canonical(viewOf(s, k)), s);
  const mid = viewOf(s, 1);
  assert.equal(mid.driverName, "Mid M5");
  assert.equal(mid.designs.length, 1);
  assert.equal(mid.power, s.power);
  // A way field edited in the mid's view changes the mid only.
  const edited = canonical({ ...mid, xmax_mm: 4.2 });
  assert.equal(edited.speaker!.others[0]!.xmax_mm, 4.2);
  assert.equal(edited.xmax_mm, s.xmax_mm);
  assert.deepEqual(changedWays(s, edited), [1]);
  // A shared field edited there changes it for every way.
  const louder = canonical({ ...mid, power: 50 });
  assert.equal(louder.power, 50);
  assert.equal(viewOf(louder, 2).power, 50);
  assert.deepEqual(changedWays(s, louder), []);
  // An optional field the woofer has and the tweeter hasn't doesn't leak across.
  const semi = { ...s, semi: { leb_mh: 0.1, le_mh: 0.5, ke: 0.02, rss_ohm: 10 } };
  assert.equal(viewOf(semi, 2).semi, undefined);
  assert.deepEqual(canonical(viewOf(semi, 2)), semi);
});

test("removing ways; back to one way the block stays", () => {
  const s = threeWay();
  const two = removeWay(s, 2);
  assert.deepEqual(two.speaker!.ways.map((w) => w.role), ["woofer", "mid"]);
  const one = removeWay(two, 1);
  assert.deepEqual(one.speaker.ways.map((w) => w.role), ["woofer"]);
  assert.deepEqual(one.speaker.others, []);
  // Adding the second way turned edge diffraction on; back to one way it stays as the user left it.
  const { speaker: _a, ...rest } = one;
  const { speaker: _b, ...def } = DEFAULT_STATE;
  assert.deepEqual(rest, { ...def, baffle: { ...DEFAULT_STATE.baffle, on: true } });
  // Removing the woofer moves the mid to the top.
  const noWoofer = removeWay(s, 0);
  assert.equal(noWoofer.driverName, "Mid M5");
  assert.deepEqual(noWoofer.speaker!.ways.map((w) => w.role), ["mid", "tweeter"]);
});

test("2-, 3- and 5-way projects round-trip through links, saves and project files", async () => {
  let five = threeWay();
  for (const r of ["midbass", "supertweeter"] as const) five = ok(addWay(five, r)).state;
  const cases = [ok(addWay(DEFAULT_STATE, "tweeter")).state, threeWay(), five];
  for (const s of cases) {
    assert.deepEqual(decodeState(encodeState(s)), s, "long link");
    assert.deepEqual(await decodeStateAny(await encodeStateShort(s)), s, "short link");
    assert.deepEqual(readProjectFile(projectJson(s))?.state, s, "project file");
    // A view stores and links as its project.
    assert.deepEqual(decodeState(encodeState(viewOf(s, 1))), s, "view link");
    assert.deepEqual(readProjectFile(projectJson(viewOf(s, 1)))?.state, s, "view file");
  }
});

test("an older app (no block) opens a multi-way link as its woofer", () => {
  const s = threeWay();
  const { speaker: _sp, ...compact } = compactState(s);
  const json = JSON.stringify(compact);
  const asOld = decodeState("s=" + Buffer.from(json).toString("base64url"));
  // It opens the woofer as a one-way speaker.
  const { speaker: _x, ...woofer } = s;
  const { speaker: oneBlock, ...rest } = asOld!;
  assert.deepEqual(rest, woofer);
  assert.equal(oneBlock.ways.length, 1);
});

test("a broken block is dropped and the project opens as its way 0", () => {
  const s = threeWay();
  const c = compactState(s);
  const link = (sp: unknown) => "s=" + Buffer.from(JSON.stringify({ ...c, speaker: sp })).toString("base64url");
  const sp = c.speaker as { ways: { role: string }[]; others: unknown[] };
  const bad = [
    { ...sp, ways: [...sp.ways, ...sp.ways] }, // too many, ids repeat
    { ...sp, ways: sp.ways.map((w, i) => (i === 1 ? { ...w, role: "subwoofer" } : w)) },
    { ...sp, ways: [sp.ways[0], sp.ways[2], sp.ways[1]] }, // out of order
    { ...sp, others: sp.others.slice(1) },
    { ...sp, others: [null, ...sp.others.slice(1)] },
    "nonsense",
  ];
  for (const b of bad) {
    const d = decodeState(link(b));
    assert.ok(d, JSON.stringify(b).slice(0, 60));
    assert.equal(wayCount(d), 1);
    assert.equal(d.driverName, s.driverName);
  }
  // A way's own values go through the same fixers as the top level.
  const fixed = decodeState(link({ ...sp, others: [{ driverName: "Odd", designs: [{ kind: "nope" }] }, sp.others[1]] }));
  assert.equal(fixed!.speaker!.others[0]!.driverName, "Odd");
  assert.deepEqual(fixed!.speaker!.others[0]!.ts, DEFAULT_STATE.ts);
  assert.deepEqual(fixed!.speaker!.others[0]!.designs, []);
});

test("a 3-way link without files adds under 1,000 characters", async () => {
  const one = await encodeStateShort(DEFAULT_STATE);
  const three = await encodeStateShort(threeWay());
  assert.ok(three.length - one.length < 1000, `${three.length - one.length}`);
});

test("the MCP / headless request is the woofer's and ignores the other ways", () => {
  const s = threeWay();
  const { speaker: _sp, ...woofer } = s;
  assert.deepEqual(fromState(s), fromState({ ...woofer, speaker: DEFAULT_STATE.speaker } as AppState));
});

test("sourceLabel: the Response chip's text, shared by System's way card and the Driver card (#1126)", () => {
  assert.equal(sourceLabel(DEFAULT_SOURCE), "Simulated");
  assert.equal(sourceLabel({ ...DEFAULT_SOURCE, frd: "f1" }), "Simulated + datasheet");
  assert.equal(sourceShort({ ...DEFAULT_SOURCE, frd: "f1" }), "Sim + data");
  assert.equal(sourceShort(DEFAULT_SOURCE), sourceLabel(DEFAULT_SOURCE));
  assert.equal(sourceLabel({ ...DEFAULT_SOURCE, kind: "datasheet", frd: "f1" }), "Datasheet");
  assert.equal(sourceLabel({ ...DEFAULT_SOURCE, kind: "measured", frd: "f1" }), "Measured");
});

test("setWayDesign changes way k's box whichever way is shown, never the shown way's (#1380)", () => {
  const s = canonical(threeWay());
  const mid = s.speaker!.ways.findIndex((w) => w.role === "mid");
  assert.ok(mid > 0);
  const midBox = viewOf(s, mid).designs[0]!;
  const wooferBox = viewOf(s, 0).designs[0]!;
  // Boxes of different ways may share an id; give the woofer's the mid's id to prove only way k changes.
  const same = canonical({ ...viewOf(s, 0), designs: [{ ...wooferBox, id: midBox.id }, ...viewOf(s, 0).designs.slice(1)] });
  for (const shown of [same, viewOf(same, mid), viewOf(same, 2)]) {
    const out = setWayDesign(shown, mid, midBox.id, { vb_l: 3.3 });
    assert.equal(out.speaker?.viewWay, undefined, "stored canonical");
    assert.equal(viewOf(out, mid).designs[0]!.vb_l, 3.3);
    assert.equal(viewOf(out, 0).designs[0]!.vb_l, wooferBox.vb_l, "the woofer's box is untouched");
  }
  assert.equal(setWayDesign(same, mid, "nope", { vb_l: 1 }), canonical(same), "an unknown box changes nothing");
});
