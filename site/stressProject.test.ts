import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { runDesigns, solveDriver } from "../packages/web/src/sim.ts";
import { wayCount } from "../packages/web/src/speaker.ts";
import { compactState, decodeStateAny, DESIGN_KINDS, MAX_DESIGNS, MAX_MEASURED, savedOnly } from "../packages/web/src/state.ts";
import { stressPage, stressProject } from "./stressProject.ts";

const s = stressProject();

test("the stress project is a 3-way with every box type on the woofer, all of them on", () => {
  assert.equal(wayCount(s), 3);
  assert.equal(s.designs.length, MAX_DESIGNS);
  assert.deepEqual(new Set(s.designs.map((d) => d.kind)), new Set(DESIGN_KINDS));
  assert.ok(s.designs.every((d) => d.on));
  assert.equal(s.measured.length, MAX_MEASURED);
  // Every way has its driver's curves, off-axis angles included, and a crossover.
  for (const w of s.speaker.ways) {
    assert.ok(w.source.frd && w.source.offAxis?.files.length, w.role);
    assert.ok(w.network.length > 0, w.role);
  }
});

test("every box simulates, with the main driver and the comparison one", () => {
  // The H-frame's model takes seconds: a flat board stands in for it here.
  const flat = { ...s, designs: s.designs.map((d) => (d.kind === "ob" ? { ...d, frame: "flat" as const } : d)) };
  const runs = runDesigns(flat, solveDriver(flat));
  for (const compare of [false, true]) assert.deepEqual(runs.filter((r) => !!r.compare === compare).map((r) => r.design.id), s.designs.map((d) => d.id));
});

test("the page goes straight to the app with the project, out of search and out of the usage stats", async () => {
  const html = await stressPage(s);
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  let to = "";
  runInNewContext(/<script>([\s\S]*)<\/script>/.exec(html)![1]!, { location: { replace: (x: string) => (to = x) } });
  assert.match(to, /^\/app\/\?internal=1#z=/);
  const opened = await decodeStateAny(to.slice(to.indexOf("#")));
  assert.ok(opened);
  const plain = (x: typeof s) => JSON.parse(JSON.stringify(compactState(x), savedOnly));
  assert.deepEqual(plain(opened), plain(s));
});
