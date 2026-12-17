import { expect, test, type Page } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

async function centred(page: Page, sel: string) {
  const box = (await page.locator(sel).boundingBox())!;
  const vp = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - vp.height / 2)).toBeLessThanOrEqual(1);
}

/** #1257 T-059: windows on wider screens open centred (a unitless calc() in the whole-pixel snap dropped their insets), the curve tracer over Response data too. */
test("Response data and its curve tracer open in the middle of a wide screen", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "wide screens only");
  await SURFACES["way-source"]!.open(page);
  await centred(page, "dialog.way-source[open]");
  await page.getByRole("dialog", { name: /response data/ }).getByRole("button", { name: "Trace…" }).click();
  await page.locator("dialog.trace-sheet[open]").waitFor();
  await centred(page, "dialog.trace-sheet[open]");
});

test("a window opened from inside a Stack (Compare types) is centred too", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "wide screens only");
  await SURFACES["compare-types"]!.open(page);
  await centred(page, "dialog.compare-types[open]");
});

test("the XSim import window's notices keep the space above them", async ({ page }) => {
  await SURFACES["xsim-import"]!.open(page);
  // The rule that clears margins in the source window must stay weaker than the notice's own.
  const margin = await page.locator("dialog.xsim-import .ui-sheet-body").evaluate((body) => {
    const n = body.appendChild(document.createElement("div"));
    n.className = "ui-notice";
    const m = getComputedStyle(n).marginTop;
    n.remove();
    return m;
  });
  expect(margin).toBe("12px");
});
