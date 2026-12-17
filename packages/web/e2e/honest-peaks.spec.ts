import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

test("no high-pass: the cone's peak below 20 Hz shows, and Checks adds a subsonic high-pass in one undo step (#751, #798)", async ({ page }, info) => {
  await start(page);
  const phone = info.project.name === "phone";
  if (phone) await page.locator(".phone-tabs").getByRole("tab", { name: /Charts/ }).click();
  const badge = page.locator(phone ? ".summary-line .ck-badge" : ".speaker-bar .ck-badge");
  // 1 W: nothing passes a limit.
  await expect(badge).toHaveCount(0);
  // At the rated 250 W the default ported box's cone goes past Xmax below 20 Hz, with nothing to stop it.
  await page.getByRole("button", { name: /^Show at the rated/ }).locator("visible=true").first().click();
  if (!phone) await expect(page.locator("button.below-link").first()).toContainText(/mm below 20 Hz/);
  await badge.click();
  const list = page.locator(phone ? "dialog.ck-sheet[open]" : "aside.ck-panel");
  const row = list.locator(".ck-row", { hasText: "Nothing protects the cone below 20 Hz" });
  await row.locator(".ck-line").click();
  const add = row.getByRole("button", { name: /^Add a 24 dB\/oct high-pass at \d+ Hz$/ });
  const hz = Number(/at (\d+) Hz/.exec((await add.textContent())!)![1]);
  // 0.8 × the lowest tuning of the boxes it protects (the default ported box, ~30 Hz).
  expect(hz).toBe(24);
  await add.click();
  await expect(list.locator(".ck-row", { hasText: "Nothing protects the cone" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");
  await badge.click();
  await expect(list.locator(".ck-row", { hasText: "Nothing protects the cone" })).toHaveCount(1);
});
