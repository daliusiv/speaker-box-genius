import { test } from "node:test";
import assert from "node:assert/strict";
import { browserFormat, projectFormat } from "../src/formats/project.ts";
import { addWay } from "../src/speaker.ts";
import { DEFAULT_STATE, type AppState } from "../src/state.ts";

const one: AppState = { ...DEFAULT_STATE, driverName: "SB Acoustics SB17NRX2C35-8", driverBrand: "SB Acoustics" };
function withWay(s: AppState, role: Parameters<typeof addWay>[1], driverName: string, driverBrand: string): AppState {
  const r = addWay(s, role, { driverName, driverBrand });
  assert.ok(typeof r !== "string", String(r));
  return r.state;
}
const two = withWay(one, "tweeter", "SB Acoustics TW29DN-8", "SB Acoustics");
const three = withWay(two, "mid", "Scan-Speak 12M/4631T00", "Scan-Speak");

const fileName = (s: AppState) => {
  const r = projectFormat.run({ state: s } as never, [], {});
  assert.ok(typeof r === "object" && r && "files" in r && r.files);
  return r.files[0]!.name;
};

test("save name: one way keeps the driver's name (#1123)", () => {
  assert.deepEqual(browserFormat.defaults!(one), { name: "SB Acoustics SB17NRX2C35-8" });
  assert.equal(fileName(one), "SB Acoustics SB17NRX2C35-8.sbgenius");
});

test("save name: two or more ways use the name Recent shows (#1123)", () => {
  assert.deepEqual(browserFormat.defaults!(two), { name: "SB17NRX2C35-8 + TW29DN-8 2-way" });
  assert.deepEqual(browserFormat.defaults!(three), { name: "SB17NRX2C35-8 + 12M/4631T00 + TW29DN-8 3-way" });
});

test("project file name: the multi-way name passes safeName (#1123)", () => {
  assert.equal(fileName(two), "SB17NRX2C35-8 TW29DN-8 2-way.sbgenius");
  assert.equal(fileName(three), "SB17NRX2C35-8 12M 4631T00 TW29DN-8 3-way.sbgenius");
});
