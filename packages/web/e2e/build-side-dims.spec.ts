import { expect, test } from "@playwright/test";
import { buildView, openBuild, start } from "./nav.ts";

/** #1381: a length drawn over a box or a driver keeps a background, so its digits stay readable. */
test("Build › Side: the lengths behind the drivers are drawn on a background", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the same drawing on a phone: desktop only");
  const { encodeState } = await import("../src/state.ts");
  const { threeWayMidBox } = await import("../test/smokeFiveWay.ts");
  await start(page, "/app/#" + encodeState(threeWayMidBox()));
  await openBuild(page);
  await buildView(page, "Side");
  const dims = page.locator(".build-views svg.build-side text.build-drv-dim");
  await expect(dims).toHaveCount(3);
  for (const d of await dims.all()) await expect(d).toHaveCSS("paint-order", "stroke");
});
