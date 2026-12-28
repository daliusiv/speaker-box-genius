import { expect, test, type Locator, type Page } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

/** A dropdown in the side panel, which scrolls and so clips: every choice shows, whatever the panel's width and wherever the field is in it (#1863, #1721 items 2 and 3). */

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === "phone", "a phone opens the dropdown window");
  await page.setViewportSize({ width: 1366, height: 768 });
});

/** The open list's rows that something covers or cuts: those whose top left or bottom right corner can't be clicked once the list has scrolled to them. */
const hidden = (page: Page) =>
  page.locator(".panel .ui-menu-list").evaluate((list) =>
    [...list.querySelectorAll<HTMLElement>(".ui-menu-item")].flatMap((row) => {
      // Only the list's own scrolling counts: the panel must not have to move.
      if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight || row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop - 4;
      const r = row.getBoundingClientRect();
      const ends = [
        [r.left + 2, r.top + 4],
        [r.right - 2, r.bottom - 4],
      ] as const;
      return ends.every(([x, y]) => row.contains(document.elementFromPoint(x, y))) ? [] : [row.textContent];
    }),
  );

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `shots/menu-panel-${name}.png` });
};

/** Scroll the panel so the field ends this far above the panel's foot. */
async function putAtFoot(field: Locator, gap: number) {
  await field.scrollIntoViewIfNeeded();
  await field.evaluate((el, gap) => {
    const panel = el.closest(".panel")!;
    panel.scrollTop += el.getBoundingClientRect().bottom - (panel.getBoundingClientRect().bottom - gap);
  }, gap);
}

test("the line's Preset list shows whole, and the panel gets no sideways scroll", async ({ page }) => {
  // Wide enough that the page sits in the middle: the window's edge doesn't push the list back into the panel.
  await page.setViewportSize({ width: 2560, height: 1000 });
  const card = await SURFACES["boxes-line"]!.open(page);
  await card.getByRole("button", { name: /^Preset: / }).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(5);
  await shot(page, "preset");
  expect(await hidden(page)).toEqual([]);
  expect(await page.locator(".panel:has(.ui-menu-list)").evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
});

for (const [name, surface, field] of [
  ["Ratio", "build", /^Ratio: /],
  ["Goal", "system-schematic", /^Goal: /],
  ["Filter type", "system-schematic", /^Filter type: /],
] as const) {
  test(`${name} at the panel's foot shows every choice`, async ({ page }) => {
    await SURFACES[surface]!.open(page);
    const box = page.locator(".panel").getByRole("button", { name: field }).last();
    if (name === "Ratio" && !(await box.isVisible())) await page.locator("#panel-build summary", { hasText: "Size for a volume" }).click();
    await putAtFoot(box, 8);
    await box.click();
    await expect(page.locator(".panel .ui-menu-list")).toBeVisible();
    await shot(page, name.toLowerCase().replace(" ", "-"));
    // The ticked choice is in view as the list opens.
    const ticked = page.locator('.panel [role=menuitemradio][aria-checked="true"]');
    if (await ticked.count()) await expect(ticked).toBeInViewport({ ratio: 0.95 });
    expect(await hidden(page)).toEqual([]);
  });
}

test("a list that opens upward ends under the Speaker bar", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 500 });
  await SURFACES["system-schematic"]!.open(page);
  const add = page.locator("#panel-system .xo-way").first().getByRole("button", { name: "Add part…" });
  await putAtFoot(add, 8);
  await add.click();
  const list = page.locator(".panel .ui-menu-list");
  await expect(list).toBeVisible();
  await shot(page, "add-part");
  const bar = (await page.locator("nav.speaker-bar").boundingBox())!;
  expect((await list.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
});

test("an open list closes once its field has scrolled out of the panel, and not before (#1942)", async ({ page }) => {
  await SURFACES["system-schematic"]!.open(page);
  // A field with panel above and below it, in a low window: it can leave at both ends.
  await page.setViewportSize({ width: 1366, height: 600 });
  const field = page.locator("#panel-system .xo-way").first().getByRole("button", { name: "Add part…" });
  const list = page.locator(".panel .ui-menu-list");
  const scrollTo = (where: "part" | "tabs" | "foot") =>
    field.evaluate((el, where) => {
      const panel = el.closest(".panel")!;
      const b = el.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const tabs = panel.querySelector(".panel-tabs")!.getBoundingClientRect().bottom;
      panel.scrollTop += where === "part" ? b.top + b.height / 2 - tabs : where === "tabs" ? b.bottom - tabs + 4 : b.top - p.bottom - 4;
    }, where);
  for (const way of ["tabs", "foot"] as const) {
    await putAtFoot(field, 8);
    await field.click();
    await expect(list).toBeVisible();
    // Half under the tabs: still open, beside its field.
    await scrollTo("part");
    await page.waitForTimeout(100);
    await expect(list).toBeVisible();
    await scrollTo(way);
    await expect(list).toHaveCount(0);
    await expect(field).toHaveAttribute("aria-expanded", "false");
  }
});

test("a dropdown in a window isn't pinned: only the side panel's are", async ({ page }) => {
  const dialog = await SURFACES["assistant-limits"]!.open(page);
  await dialog.getByRole("button", { name: /^Size from: / }).click();
  const list = dialog.locator(".ui-menu-list");
  await expect(list).toBeVisible();
  expect(await list.evaluate((l) => getComputedStyle(l).position)).toBe("absolute");
});
