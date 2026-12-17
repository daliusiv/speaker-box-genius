import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE } from "../src/state.ts";
import { runDesigns, solveDriver } from "../src/sim.ts";
import { csvCell } from "../src/formats/csvCell.ts";
import { curvesCsv } from "../src/formats/csv.ts";
import { partsCsv, partsList } from "../src/partsList.ts";
import type { SpeakerResult } from "../src/speakerSim.ts";
import { parseCurve } from "@sbg/engine";

// #1217: a name a spreadsheet would read as a formula is written as text.
test("csv cells: = + - @ at the start get a leading ', numbers and normal names don't", () => {
  for (const s of ["=SUM(A1:A9)", "+cmd", "-2+3", "@x"]) assert.equal(csvCell(s), `'${s}`);
  // A tab or carriage return first counts too, a number after it or not.
  assert.equal(csvCell("\t=1+1"), "'\t=1+1");
  assert.equal(csvCell("\t5"), "'\t5");
  assert.equal(csvCell("\r=1+1"), `"'\r=1+1"`);
  assert.equal(csvCell("-3.5"), "-3.5");
  assert.equal(csvCell("Woofer"), "Woofer");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
});

test("parts CSV: the header is one quoted cell and a formula-like way name is escaped", () => {
  const f = Array.from({ length: 50 }, (_, k) => 20 * 1000 ** (k / 49));
  const result = { f, ways: [{ zBank: f.map(() => ({ re: 8, im: 0 })) }] } as unknown as SpeakerResult;
  const csv = partsCsv(partsList(result, [[{ pos: "series", kind: "C", C: 6.8 }]], 100, "exact"), ["=SUM(A1)"], 100, "exact");
  const [head, , row] = csv.split("\n");
  assert.match(head!, /^"# Speaker Box Genius parts list · [^"]*"$/);
  assert.match(row!, /^'=SUM\(A1\),C1,/);
});

test("Spreadsheet CSV: header line quoted as one cell, formula-like design names escaped", () => {
  const state = { ...DEFAULT_STATE, driverName: "=SUM(1,2)" };
  const designs = runDesigns(state, solveDriver(state)).map((d) => ({ ...d, label: "=Box" }));
  const lines = curvesCsv(state, designs).split("\r\n");
  assert.match(lines[0]!, /^"# =SUM\(1,2\), .*"$/);
  assert.ok(!lines[0]!.slice(1, -1).replace(/""/g, "").includes('"'), "one cell");
  assert.match(lines[1]!, /^"Frequency \(Hz\)","'=Box: SPL \(dB\)"/);
});

test("the app reads its own Spreadsheet CSV back: the quoted # line and headings are skipped, the first box's SPL kept", () => {
  // A name of numbers: without the quotes and the #, its heading line could be taken for a row.
  const state = { ...DEFAULT_STATE, driverName: "10, 90" };
  const designs = runDesigns(state, solveDriver(state));
  const { freq, spl } = designs[0]!.result;
  const read = parseCurve(curvesCsv(state, designs), "spl");
  assert.deepEqual(read.f, Array.from(freq, (f) => Number(f.toFixed(3))));
  assert.deepEqual(read.v, Array.from(spl, (v) => Number(v.toPrecision(6))));
});
