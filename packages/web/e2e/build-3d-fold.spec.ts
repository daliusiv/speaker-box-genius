import { expect, test } from "@playwright/test";
import { buildView, openBuild, start } from "./nav.ts";

/** A foldable folding shut: Build › 3D opened on the wide inner screen must shrink to the narrow front one. */
test("Build › 3D fits the window again after it narrows (folding a phone)", async ({ page }) => {
  await page.setViewportSize({ width: 924, height: 900 });
  await start(page);
  await openBuild(page);
  await buildView(page, "3D");
  // Drawn at the wide size first (the canvas takes a px width once painted).
  await expect(page.locator(".box3d-canvas")).toHaveAttribute("style", /width: \d+px/);
  await page.setViewportSize({ width: 400, height: 860 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        // Against the card, not innerWidth: a phone zooms out to fit overflow, which widens innerWidth too.
        const box = document.querySelector(".box3d")!;
        const fits = (el: Element) => el.getBoundingClientRect().width <= el.parentElement!.getBoundingClientRect().width + 1;
        return { box: fits(box), stage: fits(box.querySelector(".box3d-stage")!), canvas: fits(box.querySelector(".box3d-canvas")!) };
      }),
    )
    .toEqual({ box: true, stage: true, canvas: true });
});
