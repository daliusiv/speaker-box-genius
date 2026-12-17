import { test } from "node:test";
import assert from "node:assert/strict";
import { isImage, isTraced, newestOnly } from "../src/traceSource.ts";

test("traced files are known by name; pictures by type or extension", () => {
  assert.equal(isTraced("SB Acoustics MW13P-8 traced.frd"), true);
  assert.equal(isTraced("x TRACED.ZMA"), true);
  assert.equal(isTraced("MW13P-8.frd"), false);
  assert.equal(isTraced("traced.txt"), false);
  assert.equal(isTraced(null), false);
  assert.equal(isImage(new Blob([], { type: "image/png" })), true);
  assert.equal(isImage(Object.assign(new Blob([]), { name: "chart.JPG" })), true);
  assert.equal(isImage(Object.assign(new Blob([], { type: "application/pdf" }), { name: "sheet.pdf" })), false);
});

test("a crop of a crop maps back onto the whole page; PDFs are known by type or name", async () => {
  const { inside, isPdf } = await import("../src/traceSource.ts");
  const a = { x: 0.1, y: 0.25, w: 0.8, h: 0.5 };
  assert.deepEqual(inside(a, { x: 0, y: 0, w: 1, h: 1 }), a);
  const r = inside(a, { x: 0.5, y: 0.5, w: 0.25, h: 0.5 });
  for (const [k, v] of Object.entries({ x: 0.5, y: 0.5, w: 0.2, h: 0.25 })) assert.ok(Math.abs(r[k as keyof typeof r] - v) < 1e-12, k);
  assert.equal(isPdf(new Blob([], { type: "application/pdf" })), true);
  assert.equal(isPdf(Object.assign(new Blob([]), { name: "MW13P-8.PDF" })), true);
  assert.equal(isPdf(Object.assign(new Blob([], { type: "image/png" }), { name: "a.png" })), false);
});

test("tracer jobs: a slow page or file that finishes after a newer one is let go", () => {
  const jobs = newestOnly();
  const page2 = jobs.start();
  const page3 = jobs.start();
  // Page 2 rendered slowly and comes back after page 3 was asked for: it must not show.
  assert.equal(page2(), false);
  assert.equal(page3(), true);
  // The sheet closed: nothing in flight lands.
  jobs.drop();
  assert.equal(page3(), false);
  assert.equal(jobs.start()(), true);
});
