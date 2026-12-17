import { test } from "node:test";
import assert from "node:assert/strict";
import { addSpeakerFile, addWay, canonical, DEFAULT_SOURCE, newWay, setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE, decodeStateAny, encodeStateShort } from "../src/state.ts";
import { packCurve, unpackCurve } from "../src/curveCodec.ts";
import { at283V, dbFileId, fillCurves, outdatedCurves, pendingCurves, userFileIds, usesDbCurves, wantsDbCurves, withDbCurves, type CurvesFile } from "../src/dbCurves.ts";
import { dataIssues } from "../src/checksData.ts";

const curve = (lo: number, hi: number, at: (f: number) => number) => {
  const f: number[] = [];
  const v: number[] = [];
  for (let x = lo; x <= hi; x *= 1.02) {
    f.push(x);
    v.push(at(x));
  }
  return { f, v };
};
const file: CurvesFile = {
  url: "https://example.com/t.pdf",
  page: 1,
  measured_on: "iec-baffle",
  frd: packCurve(curve(300, 20000, (f) => 90 - 12 * Math.log10(1 + (1500 / f) ** 4)), "spl"),
  zma: packCurve(curve(300, 20000, (f) => 4 + 6 / (1 + (Math.log2(f / 900) * 4) ** 2)), "impedance"),
  off: [{ deg: 30, plane: "hor", frd: packCurve(curve(300, 20000, (f) => 89 - 12 * Math.log10(1 + (1500 / f) ** 4)), "spl") }],
};
const ID = "sb-acoustics/sb26stcn-c000-4";
const HASH = "0123456789ab";

/** A woofer (boxed) and a tweeter (no box), the tweeter's driver from the database. */
const twoWay = () => {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  // The tweeter on the front with no box of its own.
  const c = canonical(r.state);
  return { ...c, speaker: { ...c.speaker, others: c.speaker.others.map((w) => ({ ...w, designs: [] })) } };
};

test("a way without a box plays the traced response and impedance; off-axis becomes the maker's angles", () => {
  const s = withDbCurves(twoWay(), 1, ID, "SB26STCN-C000-4", HASH, file);
  const src = canonical(s).speaker.ways[1]!.source;
  assert.equal(src.kind, "datasheet");
  assert.equal(src.db, `${ID}#${HASH}`);
  assert.equal(src.measuredOn, "iec");
  assert.equal(src.frd, dbFileId(`${ID}#${HASH}/frd`));
  assert.equal(src.zma, dbFileId(`${ID}#${HASH}/zma`));
  assert.deepEqual(src.offAxis?.files.map((f) => [f.plane, f.deg]), [["hor", 30]]);
  const f = canonical(s).speaker.files![src.frd!]!;
  assert.equal(f.name, "SB26STCN-C000-4 traced.frd");
  assert.ok(usesDbCurves(s, src));
});

test("a boxed way keeps its simulation and takes the traced response above the splice only", () => {
  const s = withDbCurves(twoWay(), 0, "dayton-audio/rs180-8", "RS180-8", HASH, file);
  const src = canonical(s).speaker.ways[0]!.source;
  assert.equal(src.kind, "sim");
  assert.ok(src.frd);
  assert.equal(src.zma, null);
});

test("links carry the reference only; the curves come back once fetched", async () => {
  const s = withDbCurves(twoWay(), 1, ID, "SB26STCN-C000-4", HASH, file);
  const back = (await decodeStateAny(await encodeStateShort(s)))!;
  const pend = pendingCurves(back);
  assert.deepEqual([...pend], [[ID, HASH]]);
  const filled = fillCurves(back, ID, HASH, file);
  assert.deepEqual(canonical(filled).speaker.files, canonical(s).speaker.files);
  assert.equal(pendingCurves(filled).size, 0);
});

test("never over the user's own files, and not again after they swapped them out", () => {
  const note = { hash: HASH, has: ["frd", "zma"] };
  const s0 = twoWay();
  assert.ok(wantsDbCurves(s0, 1, ID, note));
  assert.ok(!wantsDbCurves(s0, 1, ID, undefined), "no curves in the database");
  // The user's own response file on the tweeter.
  const own = addSpeakerFile(s0, "aaaaaaaaaaaaaaaa", { name: "mine.frd", kind: "frd", curve: curve(300, 20000, () => 90) });
  assert.ok(typeof own !== "string");
  const withOwn = setWayXo(own, 1, { source: { ...DEFAULT_SOURCE, kind: "datasheet", frd: "aaaaaaaaaaaaaaaa" } });
  assert.ok(!wantsDbCurves(withOwn, 1, ID, note));
  // Given once, then the user went back to Simulated with no file: the same driver doesn't bring them back.
  const given = withDbCurves(s0, 1, ID, "M", HASH, file);
  const back = setWayXo(given, 1, { source: { ...DEFAULT_SOURCE, db: `${ID}#${HASH}` } });
  assert.ok(!wantsDbCurves(back, 1, ID, note));
  // Another driver with curves does.
  assert.ok(wantsDbCurves(back, 1, "sb-acoustics/other", note));
});

test("a newer trace in the database: one Checks row on the way, until it's used", () => {
  const s = withDbCurves(twoWay(), 1, ID, "SB26STCN-C000-4", HASH, file);
  const newer = (id: string) => (id === ID ? { hash: "ffffffffffff", has: ["frd"] } : undefined);
  assert.deepEqual([...outdatedCurves(s, newer)], [[1, "ffffffffffff"]]);
  const withOrigin = s;
  // The check names the way's driver; with the current hash there is none.
  assert.ok(dataIssues(withOrigin, newer).some((i) => i.kind === "curves_updated"));
  assert.ok(!dataIssues(withOrigin, () => ({ hash: HASH, has: ["frd"] })).some((i) => i.kind === "curves_updated"));
  const updated = withDbCurves(s, 1, ID, "SB26STCN-C000-4", "ffffffffffff", file);
  assert.equal(outdatedCurves(updated, newer).size, 0);
  // The earlier database files are replaced, not piled up.
  assert.equal(Object.values(canonical(updated).speaker.files!).filter((f) => f.db).length, 3);
});

test("the packed-copies banner counts only the user's own files, never database curves (#1118)", () => {
  const s = withDbCurves(twoWay(), 1, ID, "SB26STCN-C000-4", HASH, file);
  const files = canonical(s).speaker.files!;
  assert.ok(Object.values(files).some((f) => f.db), "the tweeter has database curves");
  assert.deepEqual(userFileIds(files), [], "a new 2-way with traced curves: nothing to load again");
  // A user-loaded FRD beside the database curves still counts.
  const own = addSpeakerFile(s, "aaaaaaaaaaaaaaaa", { name: "mine.frd", kind: "frd", curve: curve(300, 20000, () => 90) });
  assert.ok(typeof own !== "string");
  assert.deepEqual(userFileIds(canonical(own).speaker.files), ["aaaaaaaaaaaaaaaa"]);
  assert.deepEqual(userFileIds(undefined), []);
});

test("a 1 W / 1 m trace plays at 2.83 V: +3 dB for 4 ohms, -3 dB for 16, as it is for 8 or a 2.83 V trace (#1315)", () => {
  const flat: CurvesFile = {
    url: "https://example.com/w.pdf",
    page: 1,
    ref: "1W/1m",
    frd: packCurve(curve(50, 5000, () => 90), "spl"),
    zma: file.zma,
    off: [{ deg: 30, plane: "hor", frd: packCurve(curve(50, 5000, () => 88), "spl") }],
  };
  const level = (packed: string) => unpackCurve(packed).curve.v[10]!;
  const four = at283V(flat, 4);
  assert.ok(Math.abs(level(four.frd!) - 93.01) < 0.06, `4 ohms: ${level(four.frd!)}`);
  assert.ok(Math.abs(level(four.off![0]!.frd) - 91.01) < 0.06);
  assert.equal(four.zma, flat.zma);
  assert.equal(four.ref, "2.83V/1m");
  assert.ok(Math.abs(level(at283V(flat, 16).frd!) - 86.99) < 0.06);
  assert.equal(at283V(flat, 8), flat);
  assert.equal(at283V(flat, undefined), flat);
  assert.equal(at283V({ ...flat, ref: "2.83V/1m" }, 4).frd, flat.frd);
});
