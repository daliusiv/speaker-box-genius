import { expect, test } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

/** System › Ways way card on the kit (#941; Less clutter #1345 items 5, 7, 8, 23): Driver and Response rows, Crossover and Alignment folds, Baffle FRD… in Add part…, Round to E12 and Remove in ⋯. */
test("way card: Driver and Response rows on the control edge, Crossover and Alignment folds, Baffle FRD in Add part…, the rest in ⋯", async ({ page }) => {
  const panel = await SURFACES["system-ways"]!.open(page);
  const card = panel.locator(".xo-way").first();
  await expect(card.locator(":scope .ui-card-body > .ui-field .ui-field-label, :scope .ui-card-body > .ui-value-row .ui-field-label")).toHaveText(["Driver", "Box", "Response"]);
  await expect(card.locator("details.ui-section > summary .ui-section-title")).toHaveText(["Crossover", "Alignment"]);
  await expect(card.locator("details.ui-section").first()).toHaveAttribute("open", "");
  await expect(card.locator("details.ui-section").nth(1)).not.toHaveAttribute("open", "");
  await expect(card.getByRole("button", { name: "Baffle FRD…" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Round to E12" })).toHaveCount(0);

  await card.getByRole("button", { name: "Add part…" }).click();
  await expect(page.getByRole("menuitem", { name: "Baffle FRD…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await card.getByRole("button", { name: /^More for / }).click();
  await expect(page.getByRole("menu", { name: /^More for / }).getByRole("menuitem")).toHaveText(["Round to E12", "Help", /^Remove the /]);
});
