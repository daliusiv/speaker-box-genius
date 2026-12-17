import { expect, test } from "@playwright/test";
import { openBuild, openSystem, start, viewCount } from "./nav.ts";

// Three ways; the woofer has a Sealed box (in the speaker) and a Ported 60 L box.
const THREE_WAY = "#z=pZPNjpswFIVfJbprx7WNyUy8y2S66Gb6M4suqgoZcBJrADO2AxlFvHtlSICJqlZqd8b3-Pr4foczNCA4gtzqRtkHK6scBHw8ybIu1GJzzLUBBLVplQVBEaRytysUiDOYCoS3R9UhaExxLPvNVuf-kGQlCE7xCsFB6f3B9xsxQ5Cr-lpe4XsEuZal8srOTnhTfx-bsGHjcTwWUcy60MfpfeVA_DiDDoZzCghedG_eKVmoHBBUMpiC5-G7Q1ctm7SNqvxc-8VY_04bTdraznTSOd2ohZW5lt5YB91PBK5W8iUM6gytfJvZa4M9a8LgoDVmp-x0RRtNtVIHL9lBlqmyn6rh5KRkk9K3Kgyuv9b4g7LDbQPGp8vDHxabzByd15lbPD_QeLvZRmTJ4Rb3XDgWP1u918GCS5fyWv3gUhpnMru08S68dedARAzHCF5LB4LjFUXwqhwIgiOO4NUPS4qgkS4pQDCCGQKrQESYInB5kpUMxD1DUJYu2YOgFEcI0qJv1yEoVFIeQhfKEJxKeUrKkCkEtUpaEDH5t1AgaNJgKMYcQW2VUx4EfPXZguA7cteP93fpputgb5ZuxsNDpnwziu9u8j2ceZfv8Jh3-aY8jHEA8KhdHbwRzKIuhOBPcNn62-Nmu9wS8t-A2drmMltm11YT5BUhF8Ys8LsgXo-EV3wkTDBhhPML5AnxOvzjF8YE83hgzDCfMybxjDHBbMRMyd8463Ri_GQWqTndMLydLaFdEBTaeVXpat9rtPOyylQSQCI49WiqY1EgeBvXXdf9Ag";

test("the box in the speaker is picked on System's way card; Build follows it; one undo step (#749)", async ({ page }, info) => {
  // A three-way's Build and System: over 30 s on a busy runner (#957).
  test.slow();
  await start(page, "/app/" + THREE_WAY);
  await openSystem(page);
  const woofer = page.locator("section.xo-way").first();
  const box = woofer.getByRole("button", { name: /^Box:/ });
  await expect(box).toContainText("Sealed");
  await box.click();
  await page.getByRole("menuitemradio", { name: /Ported/ }).click();
  await expect(box).toContainText("Ported");
  // One undo step back, then picked again.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(box).toContainText("Sealed");
  await box.click();
  await page.getByRole("menuitemradio", { name: /Ported/ }).click();
  await expect(box).toContainText("Ported");

  // Build reads it (no picker there); the cut list follows (on a phone it is on its own Build tab).
  await openBuild(page);
  const wooferRow = page.locator("#panel-build details.ui-section").filter({ has: page.locator("summary", { hasText: "Woofer" }) });
  await wooferRow.locator("summary").click();
  await expect(wooferRow.getByRole("button", { name: /^Open the woofer's box: Ported/ })).toBeVisible();
  // The cut list's summary sentence prints only (#997, D11): it names the ported box.
  if (info.project.name !== "phone") await expect(page.locator(".build-summary").first()).toContainText(/^Ported with/);

  await openSystem(page);
  // A way with one box reads it, with nothing to pick.
  const tweeter = page.locator("section.xo-way").last();
  await expect(tweeter.getByRole("button", { name: /^Box:/ })).toHaveCount(0);
});

test("System's way cards remove a way (2+ ways), with Undo", async ({ page }) => {
  test.slow();
  await start(page, "/app/" + THREE_WAY);
  await openSystem(page);
  await expect(page.locator("section.xo-way")).toHaveCount(3);
  // In the way card's ⋯, last (#1345 item 8).
  await page.locator("section.xo-way").last().getByRole("button", { name: "More for Tweeter" }).click();
  await page.getByRole("menuitem", { name: "Remove the tweeter" }).click();
  await expect.poll(() => viewCount(page, "Tweeter")).toBe(0);
  // One undo step back (the header's Undo: the toast may already have given way to another).
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => viewCount(page, "Tweeter")).toBe(1);
});
