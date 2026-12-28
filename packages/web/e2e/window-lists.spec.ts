import { expect, test } from "@playwright/test";
import { start } from "./nav.ts";
import { SURFACES } from "./surfaces.ts";

/** A dropdown in a window: its list stays between the window's title and its buttons, and scrolls to every choice (#1939). */
for (const [w, h] of [[1366, 768], [1280, 900], [1366, 600]] as const)
  test(`Design assistant, ${w} × ${h}: Size from and Size to show every size`, async ({ page }, info) => {
    test.skip(info.project.name === "phone", "a phone opens the dropdown window");
    await page.setViewportSize({ width: w, height: h });
    const dialog = await SURFACES["assistant-limits"]!.open(page);
    for (const name of ["Size from", "Size to"]) {
      const field = dialog.getByRole("button", { name: new RegExp(`^${name}: `) });
      await field.scrollIntoViewIfNeeded();
      await field.click();
      const list = dialog.locator(".ui-menu-list");
      await expect(list).toBeVisible();
      if (process.env.SHOTS) await page.screenshot({ path: `shots/window-lists-${name.replace(" ", "-").toLowerCase()}-${w}x${h}.png` });
      await expect(list.locator('[aria-checked="true"]')).toBeInViewport({ ratio: 0.95 });
      const hidden = await list.evaluate((el) =>
        [...el.querySelectorAll<HTMLElement>(".ui-menu-item")].flatMap((row) => {
          // Only the list's own scrolling counts: the window must not have to move.
          if (row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight || row.offsetTop < el.scrollTop) el.scrollTop = row.offsetTop - 4;
          const r = row.getBoundingClientRect();
          const ends = [[r.left + 2, r.top + 4], [r.right - 2, r.bottom - 4]] as const;
          return ends.every(([x, y]) => row.contains(document.elementFromPoint(x, y))) ? [] : [row.textContent];
        }),
      );
      expect(hidden, name).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
    }
    // The largest size picked, at the list's end: it is in view as the list opens again.
    const to = dialog.getByRole("button", { name: /^Size to: / });
    await to.click();
    await dialog.getByRole("menuitemradio").last().click();
    await to.click();
    await expect(dialog.locator('.ui-menu-list [aria-checked="true"]')).toHaveText("21″");
    await expect(dialog.locator('.ui-menu-list [aria-checked="true"]')).toBeInViewport({ ratio: 0.95 });
  });

test("Save & Export, DSP filters: lists with room under their field still open downward", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "a phone opens the dropdown window");
  await page.setViewportSize({ width: 1366, height: 768 });
  await start(page);
  await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
  await page.getByRole("menuitem", { name: /Save & Export/ }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByText("DSP filters", { exact: true }).first().click();
  for (const name of ["Format", "Sample rate"]) {
    const field = dialog.getByRole("button", { name: new RegExp(`^${name}: `) });
    await field.click();
    const list = dialog.locator(".ui-menu-list");
    await expect(list).toBeVisible();
    const [f, l] = [(await field.boundingBox())!, (await list.boundingBox())!];
    expect(l.y, name).toBeGreaterThanOrEqual(f.y + f.height);
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight), name).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
  }
});
