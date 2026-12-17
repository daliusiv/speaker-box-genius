import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readProjectFile } from "../src/formats/project.ts";
import { passageHz, passageTunedIssues, passageTunings } from "../src/checksBuild.ts";
import { setBuiltAs } from "../src/cabinet.ts";
import { cabinetPlan } from "../src/sections.ts";
import { boxF3Of, wayPassbands } from "../src/checksSystem.ts";
import type { SpeakerResult } from "../src/speakerSim.ts";

const fiveWay = () => readProjectFile(readFileSync(new URL("./fixtures/cabinet-5way-braces.sbgenius", import.meta.url), "utf8"))!.state;

test("#1191: passage tuning against a hand calculation", () => {
  // 210 cm², 31.3 cm long, 42.576 L beyond: r = √(0.021 / π) = 0.08176 m, L_eff = 0.313 + 1.7 r = 0.4520 m,
  // f = 343 / 2π · √(0.021 / (0.042576 · 0.4520)) = 54.59 · 1.0446 = 57.0 Hz.
  const { hz, lengthEff_cm } = passageHz(210, 31.3, 42.576);
  assert.ok(Math.abs(lengthEff_cm - 45.20) < 0.01, `L_eff ${lengthEff_cm}`);
  assert.ok(Math.abs(hz - 57.03) < 0.05, `f ${hz}`);
  assert.ok(Number.isNaN(passageHz(0, 30, 40).hz));
});

test("#1191: the 7 Dec 5-way's woofer box leaves the subwoofer a passage tuned to about 57 Hz", () => {
  const s = fiveWay();
  const woofer = s.speaker.ways.findIndex((w) => w.role === "woofer");
  const t = passageTunings(s).find((x) => x.way === woofer)!;
  assert.equal(t.host, s.speaker.ways.findIndex((w) => w.role === "subwoofer"));
  assert.equal(t.area_cm2, 210);
  assert.ok(t.hz > 50 && t.hz < 60, `${t.hz} Hz`);
  // In the subwoofer's band (up to 80 Hz): one row, warn, the same actions as cabinet_passage.
  const rows = passageTunedIssues(s, (k) => (k === t.host ? [25, 80] : null));
  const row = rows.find((r) => r.id === `passage_tuned:${s.speaker.ways[woofer]!.id}`)!;
  assert.equal(row.tone, "warn");
  assert.equal(row.title, "The passage behind the woofer's box is tuned to 57 Hz, in the subwoofer's band");
  assert.deepEqual(row.actions.map((a) => a.id), ["make_section", "show_build"]);
  // Above the band (a 50 Hz low-pass) or with no band: no row.
  assert.deepEqual(passageTunedIssues(s, () => [25, 50]).filter((r) => r.id === row.id), []);
  assert.deepEqual(passageTunedIssues(s, () => null), []);
});

test("#1191: a section with a box in it, beyond the passage, takes all its space", () => {
  // The mid-bass as a Section fills the cabinet down to the woofer's box, with the mid's box in it: no
  // air is left there, so nothing resonates (counting only the mid's box gave 86 L and a 74 Hz row).
  const s0 = fiveWay();
  const at = (role: string) => s0.speaker.ways.findIndex((w) => w.role === role);
  const s = setBuiltAs(s0, at("midbass"), "section");
  const section = cabinetPlan(s)!.spaces.find((x) => x.way === at("midbass"))!;
  assert.equal(section.shape, "section");
  assert.deepEqual(section.within, [at("mid")]);
  assert.ok(cabinetPlan(s)!.spaces.find((x) => x.way === at("woofer"))!.passage, "the woofer's box still has a passage");
  assert.deepEqual(passageTunings(s), []);
  assert.deepEqual(passageTunedIssues(s, () => [48, 100]), []);
});

test("#1191: a box against one side of the cabinet leaves a passage round it, not behind it", () => {
  // 40 cm wide: the woofer's box uses one side wall only (#1190's neck), so the row says "round".
  const s0 = fiveWay();
  const s = { ...s0, volume: { ...s0.volume, width_cm: 40 } };
  const woofer = s.speaker.ways.findIndex((w) => w.role === "woofer");
  const open = cabinetPlan(s)!.spaces.find((x) => x.way === woofer)!.open;
  assert.notEqual(open.left, open.right);
  assert.equal(passageTunings(s).find((x) => x.way === woofer)!.behind, false);
  const row = passageTunedIssues(s, (k) => (k === 0 ? [25, 80] : null)).find((r) => r.id === `passage_tuned:${s.speaker.ways[woofer]!.id}`)!;
  assert.match(row.title, /^The passage round the woofer's box is tuned to \d+ Hz, in the subwoofer's band$/);
});

test("#1191: with the host's drivers above and below the box there is no air beyond it: no passage tuning", () => {
  const s0 = fiveWay();
  // Two subwoofer drivers, 11 and 99 cm from the top; the woofer's and mid-bass's boxes stand between them.
  const ways = s0.speaker.ways.map((w) => (w.role === "subwoofer" ? { ...w, y_cm: 55, spacing_cm: 88 } : w));
  const s = { ...s0, drivers: 2, speaker: { ...s0.speaker, ways } } as typeof s0;
  const spaces = cabinetPlan(s)!.spaces;
  const woofer = spaces.find((x) => x.way === s.speaker.ways.findIndex((w) => w.role === "woofer"))!;
  const ys = spaces[0]!.centres.map((c) => c.y);
  assert.ok(ys.length === 2 && ys[0]! < woofer.outer.y && ys[1]! > woofer.outer.y + woofer.outer.h, `drivers at ${ys.join(" and ")} mm`);
  assert.ok(woofer.passage, "the box still has a passage");
  assert.deepEqual(passageTunings(s), []);
});

test("#1191: way passbands: between the crossover points; the lowest way from its box's F3", () => {
  const s = fiveWay();
  const two = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.slice(0, 2), crossover: { points: [300] } } } as typeof s;
  const r = { f: [20, 20000], ways: [{ role: "subwoofer" }, { role: "woofer" }] } as unknown as SpeakerResult;
  assert.deepEqual(wayPassbands(two, r, (k) => (k === 0 ? 48 : null)), [[48, 300], [300, 20000]]);
  // No F3 for the lowest way (no box run): no band, so no row.
  assert.deepEqual(wayPassbands(two, r, () => null)[0], null);
  // Checks' runs: the box in the speaker, else the one the way's view links, else its only box.
  const run = (k: number, link: string, ids: [string, number][]) => ({ k, view: { volume: { link } }, designs: ids.map(([id, f3]) => ({ design: { id }, result: { summary: { f3 } } })) });
  assert.equal(boxF3Of([run(0, "d1", [["d0", 30], ["d1", 41]])], two, 0), 41);
  assert.equal(boxF3Of([run(0, "none", [["d0", 30]])], two, 0), 30);
  assert.equal(boxF3Of([run(0, "none", [["d0", 30], ["d2", 50]])], two, 0), null);
});
