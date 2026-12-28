import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";

/** #1796: a notice's icon is centred on its first line, and a notice that opens keeps its line where it was. */
test("A notice that opens keeps its line, one line or two", async ({ page }) => {
  await page.goto("/ui/");
  await page.evaluate(() => document.fonts.ready);
  const fold = page.locator(".ui-notice-fold").first();
  const head = fold.locator(".ui-notice-fold-head");
  const top = () => head.evaluate((h) => h.getBoundingClientRect().top - h.closest(".ui-notice")!.getBoundingClientRect().top);
  const more = () => fold.evaluate((n) => n.querySelector(".ui-notice-fold-more")!.getBoundingClientRect().top - n.querySelector(".ui-notice-fold-head")!.getBoundingClientRect().bottom);
  for (const long of [false, true]) {
    if (long) await head.locator("span").first().evaluate((s) => (s.textContent = "A line long enough to wrap ".repeat(12)));
    const was = await top();
    await head.click();
    expect(Math.abs((await top()) - was)).toBeLessThan(0.3);
    expect(await more()).toBeCloseTo(4, 0);
    await head.click();
  }
});

test("The icon of a notice that starts with a paragraph is on its first line", async ({ page }) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState({ ...DEFAULT_STATE, ts: { ...DEFAULT_STATE.ts, qts: 0.8, fs: 60 } }));
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  const edit = page.getByRole("button", { name: "Edit T/S", exact: true }).first();
  if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
  const notice = page.locator(".ts-editor .ui-notice", { hasText: "These values disagree" });
  await notice.waitFor();
  const off = await notice.evaluate((n) => {
    const icon = n.querySelector(".ui-notice-icon svg")!.getBoundingClientRect();
    const r = document.createRange();
    r.selectNodeContents(n.querySelector("p b")!);
    const line = r.getClientRects()[0]!;
    return icon.top + icon.height / 2 - (line.top + line.height / 2);
  });
  expect(Math.abs(off)).toBeLessThan(1);
});
