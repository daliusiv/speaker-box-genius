import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { buildView, openBuild, start } from "./nav.ts";

type State = import("../src/state.ts").AppState;

async function driver(path: string) {
  const { driverFromRecord } = await import("../src/library.ts");
  return driverFromRecord(path, JSON.parse(readFileSync(new URL(`../../../drivers/${path}.json`, import.meta.url), "utf8")));
}

/** #1598: an MTM's woofers are drawn at their pair's centre, level with the tweeter: the two depth labels don't overlap. */
test("Build › Side: an MTM's depth labels are drawn apart", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the same drawing on a phone: desktop only");
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  const { newWayFields } = await import("../src/newWayFields.ts");
  const { addWay } = await import("../src/speaker.ts");
  const s = { ...DEFAULT_STATE, ...newWayFields(DEFAULT_STATE, await driver("sb-acoustics/sb17nrx2c35-8"), "sealed", 2) } as State;
  const r = addWay(s, "tweeter", newWayFields(DEFAULT_STATE, await driver("sb-acoustics/sb26adc-c000-4"), "none", 1));
  if (typeof r === "string") throw new Error(r);
  await start(page, "/app/#" + encodeState(r.state));
  await openBuild(page);
  await buildView(page, "Side");
  const dims = page.locator(".build-views svg.build-side text.build-drv-dim").locator("visible=true");
  await expect(dims).toHaveCount(2);
  const [a, b] = [(await dims.nth(0).boundingBox())!, (await dims.nth(1).boundingBox())!];
  // Side by side or a line apart: their boxes (the font's full height and the background stroke) may touch, the digits don't.
  const across = a.x < b.x + b.width && b.x < a.x + a.width;
  const apart = Math.abs(a.y + a.height / 2 - (b.y + b.height / 2));
  expect(!across || apart >= a.height / 2, `labels at ${JSON.stringify(a)} and ${JSON.stringify(b)}`).toBe(true);
});
