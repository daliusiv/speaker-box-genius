import { expect, test } from "@playwright/test";
import { start, pickView } from "./nav.ts";

// #899: on desktop the Speaker bar stays at the top of the window; the drive bar and the side panel stick under it.
test("desktop: the way tabs, System, Build and Checks stay in reach when the charts are scrolled", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "phones keep their own strip and bottom tabs");
  await start(page);
  await page.mouse.wheel(0, 1600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(800);
  const bar = page.locator("nav.speaker-bar");
  await expect(bar.getByRole("tab", { name: "System" })).toBeInViewport();
  await expect(bar.getByRole("tab", { name: "Build" })).toBeInViewport();
  await expect(page.getByRole("button", { name: /Checks/ }).first()).toBeInViewport();
  // The drive bar sits under the Speaker bar, not over it; the side panel under both edges.
  const [b, d, p] = await Promise.all([bar.boundingBox(), page.locator(".drive-bar").boundingBox(), page.locator(".layout > .panel").boundingBox()]);
  expect(b!.y).toBeLessThanOrEqual(1);
  expect(d!.y).toBeGreaterThanOrEqual(b!.y + b!.height - 1);
  expect(p!.y).toBeGreaterThanOrEqual(b!.y + b!.height - 1);
  if (process.env.SHOTS) await page.screenshot({ path: `/tmp/shots/899-scrolled-${info.project.name}.png` });
  // Build is one click away from the bottom of the page.
  await pickView(page, "Build");
  await expect(page.locator("#panel-build")).toBeVisible();
  
});
