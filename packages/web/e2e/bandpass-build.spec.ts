import { expect, test, type Page } from "@playwright/test";
import { openBuild, buildView } from "./nav.ts";

/** A 4th-order bandpass box with the default 12″, its rear chamber the calculator's 40 × 50 × 45 cm box (#840). */
async function bandpass(page: Page) {
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const d = { ...newDesign("bandpass", []), id: "bp", name: "BP", order: "4", vb_l: 60, frontVb_l: 30 };
  const s = { ...DEFAULT_STATE, designs: [d], volume: { ...DEFAULT_STATE.volume, shape: "box", width_cm: 40, height_cm: 50, depth_cm: 45, wall_mm: 18, link: "bp" } };
  await page.goto("/app/#" + encodeState(s as typeof DEFAULT_STATE));
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await openBuild(page);
}

test("bandpass: the front shows the openings and the divider, the side the driver on the divider, the cut list the divider", async ({ page }, info) => {
  // The views card is a desktop column; the phone shows it under its own tab (checked by build.spec).
  test.skip(info.project.name === "phone");
  await bandpass(page);
  await expect(page.locator("svg.build-front .build-divider")).toHaveCount(1);
  await expect(page.locator("svg.build-front .build-hole")).toHaveCount(1);
  await expect(page.getByText("The driver is inside, on the divider")).toBeVisible();
  await buildView(page, "Side");
  await expect(page.locator("svg.build-side .build-drv-part").first()).toBeVisible();
  await expect(page.locator(".views-table").first()).toBeVisible();
  await expect(page.locator("svg.build-side").locator("visible=true").first()).toHaveScreenshot("bandpass-side.png");
  await expect(page.locator(".cut-table:not(.views-table)").locator("visible=true").first()).toContainText("Divider");
  // The summary sentence prints only (D11).
  await expect(page.locator(".build-summary").first()).toContainText("That's the rear chamber, below the divider");
});
