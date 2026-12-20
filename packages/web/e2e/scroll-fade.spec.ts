import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openSystem, start } from "./nav.ts";
import { SURFACES, TWO_WAY } from "./surfaces.ts";

const fade = (page: Page) => page.locator("dialog[open] > .ui-scroll-fade, dialog[open] > .lib-inner > .ui-scroll-fade").last();

/** How far the fade's bottom edge is from `y` (px). */
const gap = async (page: Page, y: number) => {
  const b = (await fade(page).boundingBox())!;
  return Math.abs(b.y + b.height - y);
};

const phoneOnly = (info: TestInfo) => test.skip(info.project.name !== "phone", "a phone's screen");

test("a window fades above its footer until it is scrolled to the end", async ({ page }, info) => {
  phoneOnly(info);
  const sheet = await SURFACES["way-source"]!.open(page);
  await page.setViewportSize({ width: 353, height: 624 });
  await expect(fade(page)).toHaveAttribute("data-more");
  const foot = (await sheet.locator(".ui-sheet-foot").boundingBox())!;
  await expect.poll(() => gap(page, foot.y)).toBeLessThanOrEqual(1);
  const body = sheet.locator(".ui-sheet-body");
  await body.evaluate((b) => b.scrollTo(0, b.scrollHeight));
  await expect(fade(page)).not.toHaveAttribute("data-more");
  await body.evaluate((b) => b.scrollTo(0, 0));
  await expect(fade(page)).toHaveAttribute("data-more");
  // Everything fits: no fade.
  await page.setViewportSize({ width: 353, height: 2000 });
  await expect(fade(page)).not.toHaveAttribute("data-more");
});

test("Share's fade stays off the Copy link bar", async ({ page }, info) => {
  phoneOnly(info);
  const sheet = await SURFACES["share"]!.open(page);
  await page.setViewportSize({ width: 353, height: 624 });
  await expect(fade(page)).toHaveAttribute("data-more");
  const bar = (await sheet.locator(".share-copy-bar").boundingBox())!;
  await expect.poll(() => gap(page, bar.y)).toBeLessThanOrEqual(1);
});

for (const name of ["library", "pr-finder", "assistant-results"]) {
  test(`${name} fades while there is more below`, async ({ page }, info) => {
    phoneOnly(info);
    await SURFACES[name]!.open(page);
    await page.setViewportSize({ width: 353, height: 624 });
    await expect(fade(page)).toHaveAttribute("data-more");
  });
}

test("a desktop window fades above its footer too", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "a desktop's screen");
  const sheet = await SURFACES["way-source"]!.open(page);
  await page.setViewportSize({ width: 1280, height: 420 });
  await expect(fade(page)).toHaveAttribute("data-more");
  const foot = (await sheet.locator(".ui-sheet-foot").boundingBox())!;
  await expect.poll(() => gap(page, foot.y)).toBeLessThanOrEqual(1);
  await sheet.locator(".ui-sheet-body").evaluate((b) => b.scrollTo(0, b.scrollHeight));
  await expect(fade(page)).not.toHaveAttribute("data-more");
});

test("a dropdown's window fades while there are more choices below", async ({ page }, info) => {
  phoneOnly(info);
  await start(page, `/app/${TWO_WAY}`);
  await openSystem(page, "Parts");
  await page.getByRole("button", { name: /^Your amplifier/ }).click();
  const win = page.locator("dialog.ui-select-window[open]");
  await win.waitFor();
  await page.setViewportSize({ width: 353, height: 320 });
  const list = win.locator(".ui-select-window-list");
  await list.evaluate((l) => l.scrollTo(0, 0));
  await expect(fade(page)).toHaveAttribute("data-more");
  await list.evaluate((l) => l.scrollTo(0, l.scrollHeight));
  await expect(fade(page)).not.toHaveAttribute("data-more");
});

test("the fade follows content that changes size while the window is open", async ({ page }, info) => {
  phoneOnly(info);
  const win = await SURFACES["library"]!.open(page);
  await expect(fade(page)).toHaveAttribute("data-more");
  // No rows left: everything fits. The search cleared: more below again.
  const search = win.getByRole("searchbox").or(win.getByRole("textbox")).first();
  await search.fill("zzz no such driver");
  await expect(fade(page)).not.toHaveAttribute("data-more");
  await search.fill("");
  await expect(fade(page)).toHaveAttribute("data-more");
});

test("the fade follows a fold that opens in the window", async ({ page }, info) => {
  phoneOnly(info);
  const win = await SURFACES["pr-finder"]!.open(page);
  const fold = win.locator("summary", { hasText: "Why not the others" });
  await expect(fold).toBeVisible();
  // Just tall enough for the window's content: no fade, until the fold's rows are there too.
  for (let h = 700; h < 2400; h += 50) {
    await page.setViewportSize({ width: 390, height: h });
    await page.waitForTimeout(50);
    if ((await fade(page).getAttribute("data-more")) === null) break;
  }
  await expect(fade(page)).not.toHaveAttribute("data-more");
  // Held at its height, as a window that fills the screen is: only the content inside it grows.
  const box = fade(page).locator("xpath=preceding-sibling::*[1]");
  const tall = await box.evaluate((b: HTMLElement) => {
    b.style.flex = "none";
    b.style.height = `${b.offsetHeight}px`;
    return b.offsetHeight;
  });
  await fold.click();
  await expect(fade(page)).toHaveAttribute("data-more");
  expect(await box.evaluate((b: HTMLElement) => b.offsetHeight)).toBe(tall);
  await fold.click();
  await expect(fade(page)).not.toHaveAttribute("data-more");
});
