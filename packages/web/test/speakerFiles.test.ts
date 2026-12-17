import { test } from "node:test";
import assert from "node:assert/strict";
import { addSpeakerFile, addWay, canonical, DEFAULT_SOURCE, MAX_FILES, newWay, setCrossover, setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE, decodeState, encodeState, encodeStateShort, decodeStateAny } from "../src/state.ts";
import { fileIds, projectJson, readProjectFile } from "../src/formats/project.ts";
import { fileId, getFiles, knownFiles, putFiles } from "../src/fileStore.ts";
import { unpackCurve } from "../src/curveCodec.ts";
import { cabinetDepthCm } from "../src/speakerDirectivity.ts";

const twoWay = () => {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  return r.state;
};
const frd = () => {
  const f: number[] = [];
  const v: number[] = [];
  const phase: number[] = [];
  for (let x = 200; x <= 30000; x *= 1.01) {
    f.push(x);
    v.push(-40 * Math.log10(1 + (1500 / x) ** 2) / 2);
    phase.push(Math.atan2(1500, x) * (360 / Math.PI));
  }
  return { f, v, phase };
};
/** The tweeter uses the file as its datasheet response (links keep only used files). */
const used = (s: ReturnType<typeof twoWay>, id: string) => setWayXo(s, 1, { source: { ...DEFAULT_SOURCE, kind: "datasheet", frd: id } });
const text = (c: ReturnType<typeof frd>) => c.f.map((x, i) => `${x.toFixed(2)} ${c.v[i]!.toFixed(3)} ${c.phase[i]!.toFixed(2)}`).join("\n");

test("files: packed into the speaker, carried by both link forms, checked on the way in", async () => {
  const c = frd();
  const id = await fileId(text(c));
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.equal(await fileId(text(c)), id, "the same text, the same id");
  const s0 = addSpeakerFile(twoWay(), id, { name: "tw.frd", kind: "frd", curve: c });
  assert.ok(typeof s0 !== "string");
  const s = used(s0, id);
  assert.equal(unpackCurve(s.speaker!.files![id]!.packed).kind, "spl");
  for (const back of [decodeState(encodeState(s))!, (await decodeStateAny(await encodeStateShort(s)))!]) {
    assert.deepEqual(canonical(back).speaker!.files, s.speaker!.files);
  }
  // A one-way project holds files too (every project has a speaker block); a full speaker takes no more.
  assert.notEqual(typeof addSpeakerFile(DEFAULT_STATE, id, { name: "x", kind: "frd", curve: c }), "string");
  let full = s;
  for (let i = 1; i < MAX_FILES; i++) full = addSpeakerFile(full, i.toString(16).padStart(16, "0"), { name: "x", kind: "frd", curve: c }) as typeof s;
  assert.equal(Object.keys(full.speaker!.files!).length, MAX_FILES);
  assert.equal(typeof addSpeakerFile(full, "f".repeat(16), { name: "x", kind: "frd", curve: c }), "string");
  // Bad entries in a link are dropped, the rest opens.
  const raw = JSON.parse(JSON.stringify(canonical(s)));
  raw.speaker.files["nothex"] = raw.speaker.files[id];
  raw.speaker.files["0".repeat(16)] = { name: "z.zma", kind: "zma", packed: raw.speaker.files[id].packed };
  raw.speaker.files["1".repeat(16)] = { name: "y.frd", kind: "frd", packed: "f0.9.AAA" };
  const opened = decodeState(encodeState(raw))!;
  assert.deepEqual(Object.keys(canonical(opened).speaker!.files!), [id]);
});

test("project files embed the originals; opening one gives them back; the file store keeps them", async () => {
  const c = frd();
  const t = text(c);
  const id = await fileId(t);
  const s = used(addSpeakerFile(twoWay(), id, { name: "tw.frd", kind: "frd", curve: c }) as ReturnType<typeof twoWay>, id);
  assert.deepEqual(fileIds(s), [id]);
  const json = projectJson(s, new Date(0), { [id]: t, ["9".repeat(16)]: "not in this project" });
  const back = readProjectFile(json)!;
  assert.deepEqual(back.files, { [id]: t });
  assert.deepEqual(canonical(back.state).speaker!.files, s.speaker!.files);
  // Without IndexedDB (here: node) the store keeps them for the visit, and exports see them.
  assert.equal(await putFiles({ [id]: t }), false);
  assert.equal((await getFiles([id, "0".repeat(16)])).get(id), t);
  assert.deepEqual(knownFiles([id]), { [id]: t });
  assert.ok(JSON.parse(projectJson(s)).files[id] === t, "a project file carries what this visit knows by default");
  // A one-way project file is as before.
  assert.equal(JSON.parse(projectJson(DEFAULT_STATE)).files, undefined);
});

test("shared links keep only the files something uses: a way's source or the measured system overlay", async () => {
  const c = frd();
  const a = await fileId(text(c));
  const b = await fileId(text(c) + "\n");
  let s = addSpeakerFile(addSpeakerFile(twoWay(), a, { name: "a.frd", kind: "frd", curve: c }) as ReturnType<typeof twoWay>, b, { name: "sys.frd", kind: "frd", curve: c }) as ReturnType<typeof twoWay>;
  assert.equal(canonical((await decodeStateAny(await encodeStateShort(s)))!).speaker!.files, undefined, "nothing uses them yet");
  s = setCrossover(used(s, a), { systemOverlay: b });
  assert.deepEqual(Object.keys(canonical((await decodeStateAny(await encodeStateShort(s)))!).speaker!.files!).sort(), [a, b].sort());
  s = setCrossover(s, { systemOverlay: undefined });
  assert.deepEqual(Object.keys(canonical((await decodeStateAny(await encodeStateShort(s)))!).speaker!.files!), [a]);
});

test("off-axis data: a polar set's files travel with the way; bad entries dropped; a box cabinet's depth is its own", async () => {
  const c = frd();
  let s = twoWay();
  const ids: string[] = [];
  for (const deg of [0, 30, 60]) {
    const id = await fileId(text(c) + `\n# ${deg}`);
    ids.push(id);
    s = addSpeakerFile(s, id, { name: `tw hor ${deg}.frd`, kind: "frd", curve: c }) as typeof s;
  }
  const offAxis = { kind: "maker" as const, files: ids.map((id, i) => ({ id, plane: "hor" as const, deg: i * 30 })), mirror: true, measuredOn: "half" as const };
  s = setWayXo(s, 1, { source: { ...DEFAULT_SOURCE, offAxis } });
  s = { ...s, baffle: { ...s.baffle, depth_cm: 24 } };
  for (const back of [decodeState(encodeState(s))!, (await decodeStateAny(await encodeStateShort(s)))!]) {
    const b = canonical(back);
    assert.deepEqual(b.speaker!.ways[1]!.source.offAxis, offAxis);
    assert.deepEqual(Object.keys(b.speaker!.files!).sort(), [...ids].sort(), "the polar files count as used");
    // One cabinet (#659): with a Box-shaped cabinet the depth is the cabinet's own, not a second figure.
    assert.equal(b.baffle.depth_cm, undefined);
    assert.equal(cabinetDepthCm(b), b.volume.depth_cm);
  }
  // Bad entries go; a set with nothing left is no set (simulated).
  const raw = JSON.parse(JSON.stringify(canonical(s)));
  raw.speaker.ways[1].source.offAxis.files.push({ id: "nothex", plane: "hor", deg: 10 }, { id: ids[0], plane: "up", deg: 10 }, { id: ids[0], plane: "hor", deg: 400 }, { id: ids[1], plane: "hor", deg: 30.2 });
  raw.baffle.depth_cm = -3;
  const opened = canonical(decodeState(encodeState(raw))!);
  assert.deepEqual(opened.speaker!.ways[1]!.source.offAxis!.files, offAxis.files, "duplicates and bad angles dropped");
  assert.equal(opened.baffle.depth_cm, undefined);
  raw.speaker.ways[1].source.offAxis = { kind: "polar", files: [{ id: "x", plane: "hor", deg: 0 }] };
  assert.equal(canonical(decodeState(encodeState(raw))!).speaker!.ways[1]!.source.offAxis, undefined);
  // A way without off-axis data links exactly as before.
  const plain = setWayXo(twoWay(), 1, { source: { ...DEFAULT_SOURCE } });
  assert.equal(JSON.stringify(canonical(decodeState(encodeState(plain))!).speaker!.ways[1]!.source), JSON.stringify(DEFAULT_SOURCE));
});
