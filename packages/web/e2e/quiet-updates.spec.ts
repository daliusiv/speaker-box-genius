import { expect, test } from "@playwright/test";
import { settled, start } from "./nav.ts";

test("#1815: typing a long box name logs no error (React's \"Maximum update depth\" or any other)", async ({ page }) => {
  // React counts updates made from effects, 50 in a row, in a development build: that one fails on the dev server, not on the built app CI tests.
  const errors: string[] = [];
  let starting = true;
  page.on("console", (m) => {
    // A file the test server doesn't have is logged as an error while the app starts; nothing else is let through.
    if (m.type() === "error" && !(starting && m.text().startsWith("Failed to load resource"))) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  await start(page);
  starting = false;
  await page.getByRole("tab", { name: /^Boxes/ }).locator("visible=true").first().click();
  const name = page.getByLabel("Design name").locator("visible=true").first();
  await name.click();
  await page.keyboard.press("Control+A");
  const text = "A much longer name than before for this box, typed fast, and then some more";
  await page.keyboard.type(text, { delay: 15 });
  await expect(name).toHaveValue(text);
  await settled(page);
  expect(errors).toEqual([]);
});

test("#490: moving the cursor across a chart shifts nothing", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "a phone has no values box at the cursor");
  await start(page);
  const plot = page.locator(".chart-body svg").locator("visible=true").first();
  const b = (await plot.boundingBox())!;
  const at = (x: number) => page.mouse.move(b.x + b.width * x, b.y + b.height * 0.5);
  await at(0.3);
  const tip = page.locator(".chart-tip").locator("visible=true").first();
  await expect(tip).toBeVisible();
  // A click's or key's shifts don't count for 0.5 s: wait past the last one.
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const w = window as unknown as { shifts: number };
    w.shifts = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.shifts += (e as unknown as { value: number }).value;
    }).observe({ type: "layout-shift" });
  });
  const side = async () => (await tip.boundingBox())!.x + (await tip.boundingBox())!.width / 2 > b.x + b.width / 2;
  for (const x of [0.7, 0.3, 0.7, 0.3]) {
    await at(x);
    expect(await side()).toBe(x < 0.5);
    await page.waitForTimeout(100);
  }
  expect(await page.evaluate(() => (window as unknown as { shifts: number }).shifts)).toBeLessThan(0.01);
});
