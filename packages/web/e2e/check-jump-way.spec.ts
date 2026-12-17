import { expect, test } from "@playwright/test";
import { openView, pickView, settled } from "./nav.ts";

// #1359: a Checks "Show…" on another way's box switched to that way and its Boxes tab, but the card
// was looked up before the way's screens had drawn (they follow on a deferred render, #739), so the
// panel stayed at its top.
test("a check's Show the port from another way scrolls to that way's box card and flashes it (#1359)", async ({ page }) => {
  const { addWay } = await import("../src/speaker.ts");
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  // The woofer's ported box last, under three others, with flares longer than half its port: one check, below the fold.
  const vented = DEFAULT_STATE.designs.find((d) => d.kind === "vented")!;
  const designs = DEFAULT_STATE.designs.filter((d) => d !== vented);
  designs.push(newDesign("sealed", designs), newDesign("sealed", designs));
  const two = addWay({ ...DEFAULT_STATE, designs: [...designs, { ...vented, flare_cm: 12 }] }, "tweeter");
  if (typeof two === "string") throw new Error(two);
  await page.goto("/app/#" + encodeState(two.state));
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await pickView(page, "Tweeter");
  await settled(page);
  await page.getByRole("button", { name: /^Checks/ }).first().click();
  const row = page.locator(".ck-row", { hasText: "Port shorter than its flares" });
  await row.click();
  await row.getByRole("button", { name: "Show the port" }).click();
  const card = page.locator(`.bx-card[data-design="${vented.id}"]`);
  await expect(card).toHaveClass(/flash/);
  await expect(card).toBeInViewport();
  await expect(openView(page, "Woofer")).toBeVisible();
});
