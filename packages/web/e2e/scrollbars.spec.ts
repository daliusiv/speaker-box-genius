import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

// Playwright hides scrollbars in headless Chromium: show them, as a browser does.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

test("#1367: the app's thin scrollbar replaces a bar that takes room; a phone's overlay bar stays", async ({ page }, info) => {
  await start(page, "/app/");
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
