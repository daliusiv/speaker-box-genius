import { test } from "node:test";
import assert from "node:assert/strict";
import { addSpeakerFile, addWay, DEFAULT_SOURCE, newWay, setWayXo } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";
import { linkNotes } from "../src/shareNotes.ts";
import { speakerFrdFiles, speakerFrdFormat } from "../src/formats/speakerFrd.ts";

const twoWay = () => {
  const r = addWay(DEFAULT_STATE, "tweeter", newWay());
  assert.ok(typeof r !== "string");
  return r.state;
};

test("share notes: only for a multi-way speaker; length against forum and Discord limits", () => {
  assert.deepEqual(linkNotes(DEFAULT_STATE, "x".repeat(100)), []);
  const s = twoWay();
  assert.match(linkNotes(s, "x".repeat(1500)).join(" "), /Fine for forums and Discord/);
  assert.match(linkNotes(s, "x".repeat(3000)).join(" "), /too long for a Discord message/);
  assert.match(linkNotes(s, "x".repeat(9000)).join(" "), /^9,000 characters\. Longer than some forums take/);
});

test("speaker response export: the system and each simulated way, listed only for a multi-way speaker", () => {
  assert.equal(speakerFrdFormat.shown!(DEFAULT_STATE), false);
  const s = twoWay();
  assert.equal(speakerFrdFormat.shown!(s), true);
  const files = speakerFrdFiles(s, "https://example.test/#z=1");
  assert.ok(Array.isArray(files), String(files));
  const names = files.map((f) => f.name);
  assert.ok(names.includes("System response.frd") && names.includes("System impedance.zma"), names.join(", "));
  assert.ok(names.some((n) => n.endsWith("before the crossover.frd")));
  const sys = String(files[0]!.data).split("\n").filter((l) => !l.startsWith("*"));
  assert.ok(sys.length > 500, "the full grid");
  assert.match(String(files[0]!.data), /Link: https:\/\/example.test/);
});

test("share table for a multi-way speaker: a row per way with its driver, box, band and peak excursion at the drive", async () => {
  const { speakerTable } = await import("../src/shareNotes.ts");
  const { canonical } = await import("../src/speaker.ts");
  const s = twoWay();
  const ids = canonical(s).speaker.ways.map((w) => w.id);
  const f = Float64Array.from([20, 50, 2500]);
  const share = {
    result: { crossings: [2200] } as unknown as import("../src/speakerSim.ts").SpeakerResult,
    excursion: [
      { id: ids[0]!, f, pctXmax: Float64Array.from([40, 60, 1]) },
      { id: ids[1]!, f, pctXmax: null },
    ],
    xScale: 2,
  };
  const t = speakerTable(s, share);
  assert.deepEqual(t.head, ["Way", "Driver", "Box", "Crossover", "Peak cone"]);
  assert.deepEqual(t.rows.map((r) => r.name), ["Woofer", "Tweeter"]);
  assert.equal(t.rows[0]!.cells[2], "up to 2.2 kHz");
  assert.equal(t.rows[1]!.cells[2], "from 2.2 kHz");
  // Scaled to the level: 60 % × 2 is over Xmax, and flagged.
  assert.equal(t.rows[0]!.cells[3], "120 % Xmax at 50 Hz");
  assert.deepEqual(t.rows[0]!.over, [false, false, false, true]);
  assert.equal(t.rows[1]!.cells[3], "–");
  // Crossings that don't map one per neighbouring pair: no bands rather than wrong ones.
  assert.equal(speakerTable(s, { ...share, result: { crossings: [] } as unknown as typeof share.result }).rows[0]!.cells[2], "–");
});

test("T-085: the share table's bands are the crossover points in use (typed, else suggested), not where the levels cross", async () => {
  const { speakerTable } = await import("../src/shareNotes.ts");
  const { simulateSpeaker } = await import("../src/speakerSim.ts");
  const { setCrossover } = await import("../src/speaker.ts");
  const s = setCrossover(twoWay(), { points: [2132] });
  const result = simulateSpeaker(s, { file: () => null });
  // Unfiltered, the levels cross elsewhere.
  assert.ok(result.crossings.length === 1 && Math.abs(result.crossings[0]! - 2132) > 50, `crossing ${result.crossings[0]}`);
  const t = speakerTable(s, { result, excursion: [], xScale: 1 });
  assert.equal(t.rows[0]!.cells[2], "up to 2.1 kHz");
  assert.equal(t.rows[1]!.cells[2], "from 2.1 kHz");
});

test("share notes: a link's smoothed file copies are flagged only when they move the sum past 0.5 dB", async () => {
  const { sumShift } = await import("../src/shareNotes.ts");
  const f = [50, 100, 1000, 20000, 30000];
  const at = (db: number[]) => db.map((d) => ({ re: 10 ** (d / 20), im: 0 }));
  // Outside 100 Hz – 20 kHz doesn't count.
  assert.equal(sumShift(f, at([0, 0, 0, 0, 0]), at([9, 0.2, -0.3, 0.1, 9]))!.toFixed(1), "0.3");
  assert.equal(sumShift(f, null, at([0, 0, 0, 0, 0])), null);
  const s = twoWay();
  // No measured files: no note whatever the shift.
  assert.doesNotMatch(linkNotes(s, "x".repeat(100), 3).join(" "), /smoothed/);
});

test("share notes: with one measured file, a shift past 0.5 dB shows the smoothed-copy note and one of 0.5 dB or less shows none", () => {
  const curve = { f: [100, 1000, 10000], v: [80, 85, 82] };
  const withFile = addSpeakerFile(twoWay(), "aaaaaaaaaaaaaaaa", { name: "woofer.frd", kind: "frd", curve });
  assert.ok(typeof withFile !== "string");
  const s = setWayXo(withFile as AppState, 0, { source: { ...DEFAULT_SOURCE, kind: "datasheet", frd: "aaaaaaaaaaaaaaaa" } });
  const link = "x".repeat(100);
  assert.match(linkNotes(s, link, 0.6).join(" "), /Its measured file travels as a smoothed copy, which moves the sum by up to 0\.6 dB/);
  assert.doesNotMatch(linkNotes(s, link, 0.5).join(" "), /smoothed/);
  assert.doesNotMatch(linkNotes(s, link, 0.2).join(" "), /smoothed/);
  assert.doesNotMatch(linkNotes(s, link, null).join(" "), /smoothed/);
});
