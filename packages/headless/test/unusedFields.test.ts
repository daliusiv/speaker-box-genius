import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, type AppState } from "../../web/src/state.ts";
import { buildState, fromState, type SimRequest } from "../src/index.ts";
import { unusedFields } from "../src/build.ts";
import { repoDatabase } from "./helpers.ts";

// #1209: a field the app's reader doesn't take as given used to be replaced by its default with no
// word, so the result was for another design than asked. Now each one is a note.
const db = repoDatabase();
const DRIVER = { fs: 30, qts: 0.38, vas_l: 50, re: 3.4, sd_cm2: 330, xmax_mm: 12, qes: 0.41 };

test("a design field the app can't read is named in the notes, with what was used (#1209)", async () => {
  const req = { driver: DRIVER, designs: [{ kind: "vented", vb_l: 40, fb_hz: 35, ql: "x" }] } as unknown as SimRequest;
  const { state, notes } = await buildState(req, { db });
  const d = state.designs[0] as { ql?: number };
  const line = notes.find((n) => n.startsWith("`designs[0].ql`"));
  assert.ok(line, notes.join("\n"));
  assert.match(line, /"x" wasn't used; the simulation used /);
  assert.ok(line.includes(d.ql === undefined ? "nothing" : JSON.stringify(d.ql)), line);
});

test("settings: a value out of the app's range is named; ones it takes aren't (#1209)", () => {
  const raw = { power: 1, drive: "watts", settings: { units: "metric", losses: { ql: "lots", qa: 100 } }, designs: [{ kind: "sealed", id: "d1", on: true, vb_l: 20 }] };
  const built = { settings: { units: "metric", losses: { ql: 10, qa: 100 } }, designs: [{ kind: "sealed", id: "d1", on: true, vb_l: 20 }] };
  assert.deepEqual(unusedFields(raw, built), ['`settings.losses.ql`: "lots" wasn\'t used; the simulation used 10.']);
  // Numbers equal but for float noise, lists, and the fields buildState fills in itself: no note.
  assert.deepEqual(unusedFields({ volume: { w: 0.1 + 0.2 }, eq: [1, 2], power: 5 }, { volume: { w: 0.3 }, eq: [2, 1], power: 1 }), []);
});

test("a switch that isn't true or false is named for the low-pass, high-pass and baffle (#1728)", async () => {
  const base = fromState(DEFAULT_STATE);
  const about = async (extra: object) => (await buildState({ ...base, ...extra } as SimRequest, { db })).notes.filter((n) => n.includes(".on`"));
  for (const k of ["lowPass", "highPass", "baffle"]) {
    for (const v of ["yes", 1]) assert.deepEqual(await about({ [k]: { on: v } }), [`\`${k}.on\`: ${JSON.stringify(v)} wasn't used; the simulation used false.`]);
    for (const on of [true, false]) assert.deepEqual(await about({ [k]: { on } }), [], `${k} ${on}`);
  }
  // A box's own switch is still left alone: a request's boxes are always simulated.
  assert.deepEqual(await about({ designs: [{ kind: "sealed", vb_l: 40, on: "yes" }] }), []);
});

test("the app's own projects, sent as requests, give no unused-field notes", async () => {
  // (site/examples.ts draws charts, so it can't be loaded under this package's tsconfig; the app's
  // default project and a few edits of it stand in.)
  const d = DEFAULT_STATE;
  const cases: Record<string, AppState> = {
    default: d,
    "settings changed": { ...d, settings: { ...d.settings, units: "imperial", losses: { ql: 7, qa: 50, qp: 100 } } },
    "high-pass on": { ...d, highPass: { ...d.highPass, on: true, freq: 25 } },
    "baffle on": { ...d, baffle: { ...d.baffle, on: true } },
  };
  for (const [name, s] of Object.entries(cases)) {
    const req = JSON.parse(JSON.stringify(fromState(s))) as SimRequest;
    const { notes } = await buildState(req, { db });
    const unused = notes.filter((n) => n.includes("wasn't used"));
    assert.deepEqual(unused, [], `${name}: ${unused.join(" ")}`);
  }
});
