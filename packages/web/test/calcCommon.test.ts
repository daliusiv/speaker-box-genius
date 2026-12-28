// What the calculator pages share for their units switch (#734), on stand-in fields: the pages' own scripts need a browser.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { bothVolumes, convertField, L_PER_FT3, wireUnits } from "../src/calculators/common.ts";

type Field = { value: string; dataset: Record<string, string>; on: Record<string, () => void>; addEventListener(type: string, f: () => void): void };
const field = (value: string): Field => ({ value, dataset: {}, on: {}, addEventListener(type, f) { this.on[type] = f; } });
const page = (fields: Record<string, Field>) => {
  (globalThis as { document?: unknown }).document = { getElementById: (id: string) => fields[id] ?? null };
};
afterEach(() => {
  delete (globalThis as { document?: unknown }).document;
});

test("a field switched to imperial and back is the exact value typed; an edited one is converted", () => {
  const vb = field("40.123");
  page({ vb });
  convertField("vb", 1 / L_PER_FT3);
  assert.equal(vb.value, "1.42");
  convertField("vb", L_PER_FT3);
  assert.equal(vb.value, "40.123");
  convertField("vb", 1 / L_PER_FT3);
  vb.value = "2";
  convertField("vb", L_PER_FT3);
  assert.equal(vb.value, "56.63");
  // Empty stays empty, and a field the page doesn't have is skipped.
  vb.value = "";
  convertField("vb", 1 / L_PER_FT3);
  assert.equal(vb.value, "");
  convertField("none", 2);
});

test("the units switch converts the fields, then works the page out again", () => {
  const [imperial, metric] = [field(""), field("")];
  page({ "sc-imperial": imperial, "sc-metric": metric });
  const calls: string[] = [];
  wireUnits("sc", (to) => calls.push(to ? "to imperial" : "to metric"), () => calls.push("update"));
  imperial.on.change!();
  metric.on.change!();
  assert.deepEqual(calls, ["to imperial", "update", "to metric", "update"]);
});

test("a volume reads in the page's units first", () => {
  assert.equal(bothVolumes(28.3168, false), "28.3 L (1.00 ft³)");
  assert.equal(bothVolumes(28.3168, true), "1.00 ft³ (28.3 L)");
});
