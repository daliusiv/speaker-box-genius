import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

// Playwright hides scrollbars in headless Chromium: show them, as a browser does.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

for (const where of ["/app/", "/ui/"]) {
  test(`#1367: the app's thin scrollbar replaces a bar that takes room; a phone's overlay bar stays (${where})`, async ({ page }, info) => {
    if (where === "/app/") await start(page, where);
    else {
      await page.goto(where);
      await page.getByRole("heading", { name: "UI kit" }).waitFor();
    }
    const taken = await page.evaluate(() => {
      const box = document.createElement("div");
      box.style.cssText = "position:absolute;width:100px;height:50px;overflow-y:scroll";
      document.body.append(box);
      const px = box.offsetWidth - box.clientWidth;
      box.remove();
      return px;
    });
    expect(taken).toBe(info.project.name === "phone" ? 0 : 8);
  });
}

test("#1725 item 22: the side panel's cards are as wide on a short page as on one that scrolls", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "a phone has no side panel");
  await page.setViewportSize({ width: 1280, height: 3000 });
  await start(page, "/app/");
  const card = page.locator(".layout > .panel .ui-card").filter({ visible: true }).first();
  const short = (await card.boundingBox())!.width;
  await page.setViewportSize({ width: 1280, height: 420 });
  await expect.poll(() => page.locator(".layout > .panel").evaluate((p) => p.scrollHeight > p.clientHeight)).toBe(true);
  expect((await card.boundingBox())!.width).toBe(short);
});
