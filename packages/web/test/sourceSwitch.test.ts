// #1660: Datasheet → Measured → Datasheet brought the curves back but left "Measured on" at
// "This speaker", so the baffle step wasn't added to them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { switchSource, type KeptSource } from "../src/sourceSwitch.ts";
import { DEFAULT_SOURCE, type WaySource } from "../src/speaker.ts";

const isDb = (id: string | null) => !!id?.startsWith("db");
const sheet = (over: Partial<WaySource> = {}): WaySource => ({ ...DEFAULT_SOURCE, kind: "datasheet", frd: "dbF", zma: "dbZ", measuredOn: "iec", ...over });
/** Through each kind in turn, editing the source under Measured with `edit`. */
function go(s: WaySource, kinds: WaySource["kind"][], edit?: (s: WaySource) => WaySource): WaySource {
  let kept: KeptSource | null = null;
  for (const k of kinds) {
    const r = switchSource(s, k, kept, isDb);
    s = k === "measured" && edit ? edit(r.source) : r.source;
    kept = r.kept;
  }
  return s;
}

test("Measured starts empty, on this speaker; back on Datasheet its curves and what they were measured on return", () => {
  const m = go(sheet(), ["measured"]);
  assert.deepEqual([m.frd, m.zma, m.measuredOn], [null, null, "speaker"]);
  assert.deepEqual(go(sheet(), ["measured", "datasheet"]), sheet());
  assert.deepEqual(go(sheet(), ["measured", "sim"]), sheet({ kind: "sim" }));
  // A test box's size too, and there and back twice.
  const box = sheet({ measuredOn: { box_w_cm: 25, box_h_cm: 40 } });
  assert.deepEqual(go(box, ["measured", "datasheet", "measured", "datasheet"]), box);
});

test("the maker's own file stays in its slot, and gets its own back too", () => {
  const own = sheet({ frd: "makerF", zma: null, measuredOn: "half" });
  assert.equal(go(own, ["measured"]).frd, "makerF");
  assert.deepEqual(go(own, ["measured", "datasheet"]), own);
});

test("with no file either side, Measured on goes back to the datasheet's baffle (#1831)", () => {
  const none = sheet({ frd: null, zma: null });
  assert.deepEqual(go(none, ["measured", "datasheet"]), none);
  assert.deepEqual(go(sheet({ kind: "sim", frd: null, zma: null, measuredOn: "half" }), ["measured", "datasheet"]).measuredOn, "half");
  // A response loaded under Measured keeps "This speaker".
  assert.equal(go(none, ["measured", "datasheet"], (s) => ({ ...s, frd: "mine" })).measuredOn, "speaker");
});

test("a response loaded under Measured keeps what it was measured on, as does one picked by hand", () => {
  const loaded = go(sheet(), ["measured", "datasheet"], (s) => ({ ...s, frd: "mine" }));
  assert.deepEqual([loaded.frd, loaded.zma, loaded.measuredOn], ["mine", "dbZ", "speaker"]);
  const picked = go(sheet({ frd: "makerF" }), ["measured", "datasheet"], (s) => ({ ...s, measuredOn: "half" }));
  assert.equal(picked.measuredOn, "half");
});

test("a way already saved as Measured keeps its own on switching to Datasheet", () => {
  const saved = sheet({ kind: "measured", frd: "mine", zma: null, measuredOn: "speaker" });
  assert.deepEqual(go(saved, ["datasheet"]), { ...saved, kind: "datasheet" });
});
