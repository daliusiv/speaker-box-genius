import { expect, test, type Page } from "@playwright/test";

/** Open /ui/ with fonts loaded, so text never renders in a fallback face. */
async function open(page: Page) {
  await page.goto("/ui/");
  await page.getByRole("heading", { name: "UI kit" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const SECTIONS = ["tokens", "buttons", "fields", "choices", "sections", "overlays", "feedback", "layout", "panel-recipe", "markers-menus-and-help", "dropdown-options", "results-and-tables"];

for (const id of SECTIONS) {
  test(`/ui ${id}`, async ({ page }) => {
    await open(page);
    await expect(page.locator(`#${id}`)).toHaveScreenshot(`${id}.png`, { animations: "disabled" });
  });
}

test("/ui sheet (open)", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Open sheet" }).click();
  await expect(page.getByRole("dialog", { name: "T/S parameters" })).toBeVisible();
  await expect(page).toHaveScreenshot("sheet-open.png", { animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: "Open sheet" })).toBeFocused();
});

test("numbers use tabular figures everywhere on /ui", async ({ page }) => {
  await open(page);
  const off = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('input[inputmode="decimal"], input[inputmode="numeric"], output, [data-numeric]')]
      .filter((el) => getComputedStyle(el).fontVariantNumeric !== "tabular-nums")
      .map((el) => el.outerHTML.slice(0, 80)),
  );
  expect(off).toEqual([]);
});

test("menu: arrow keys move, Escape closes and returns focus", async ({ page }) => {
  await open(page);
  const trigger = page.getByRole("button", { name: "Driver tools" });
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Export WinISD .wdr…" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Driver tools" })).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("stepper and segmented respond to input", async ({ page }) => {
  await open(page);
  const fields = page.locator("#fields");
  await fields.getByRole("button", { name: "More: Number of drivers" }).click();
  await expect(fields.getByRole("textbox", { name: "Number of drivers" })).toHaveValue("2");
  const loading = page.getByRole("radiogroup", { name: "Loading" });
  await loading.getByRole("radio", { name: "Normal" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(loading.getByRole("radio", { name: "Isobaric" })).toHaveAttribute("aria-checked", "true");
});

test("touch sizes: controls look at least 34 px tall and take taps across 44 px", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await open(page);
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const name = (el: Element) => `${el.className} "${el.textContent?.trim().slice(0, 20)}"`;
    const looks = ".ui-button:not([data-size=sm]), .ui-number, .ui-stepper, .ui-segmented:not([data-variant=pill]), .ui-section > summary, .ui-menu-item";
    for (const el of document.querySelectorAll(looks)) {
      const h = el.getBoundingClientRect().height;
      if (h > 0 && h < 34) out.push(`${name(el)} looks ${h} px`);
    }
    // Chart-header pills look 34 px, toggle chips and small buttons 32 px (their taps still reach 44 px, below).
    for (const el of document.querySelectorAll(".ui-segmented[data-variant=pill], button.ui-chip, .ui-button[data-size=sm]")) {
      const h = el.getBoundingClientRect().height;
      if (h > 0 && h < 32) out.push(`${name(el)} looks ${h} px`);
    }
    // A tap 21 px above or below the middle of anything tappable must still reach it.
    const taps = ".ui-button, button.ui-chip, .ui-number input, .ui-stepper button, .ui-stepper input, .ui-segmented button, .ui-section > summary, .ui-menu-item";
    for (const el of document.querySelectorAll(taps)) {
      if (!el.checkVisibility()) continue;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(x, r.top + r.height / 2 + dy);
        // Two controls 8 px apart on touch share a few px of their 44 px tap areas: a hit on the neighbour there counts if 18 px still reaches this one.
        const shared = !!hit && !el.contains(hit) && !!hit.closest("button, a, label, input, select, summary") && el.contains(document.elementFromPoint(x, r.top + r.height / 2 + Math.sign(dy) * 18));
        if (!hit || (!el.contains(hit) && !shared)) out.push(`${name(el)}: a tap ${dy} px from the middle misses (${hit?.tagName})`);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test("no horizontal overflow", async ({ page }) => {
  await open(page);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

test("layout parts: value rows end on the control column; list titles ellipsise with their full name", async ({ page }) => {
  await open(page);
  const layout = page.locator("#layout");
  const right = async (loc: ReturnType<Page["locator"]>) => Math.round((await loc.boundingBox())!.x + (await loc.boundingBox())!.width);
  const control = await right(layout.locator(".ui-number").first());
  for (const v of await layout.locator(".ui-value-row-value").all()) expect(await right(v)).toBe(control);
  const title = layout.locator(".ui-list-row-title").first();
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth || getComputedStyle(el).textOverflow === "ellipsis")).toBe(true);
  await expect(title).toHaveAttribute("title", /^Ported 54 L/);
  const group = layout.getByRole("group", { name: "Presets" });
  const label = await group.locator(".ui-chip-group-label").boundingBox();
  const chips = await group.locator(".ui-chip-group-chips").boundingBox();
  expect(chips!.y).toBeGreaterThanOrEqual(label!.y + label!.height);
});

test("/ui markers before a label: the field keeps its label, the row doesn't toggle on the marker", async ({ page }) => {
  await open(page);
  const block = page.locator("#markers-menus-and-help");
  await expect(block.getByLabel("Port Ø")).toHaveValue("7.6");
  const row = block.locator("details.ui-section").first();
  await expect(row).not.toHaveAttribute("open");
  await row.locator(".ui-section-mark-before button").click();
  await expect(row).not.toHaveAttribute("open");
  await row.locator("summary").click({ position: { x: 200, y: 10 } });
  await expect(row).toHaveAttribute("open");
  await expect(row.locator(".ui-section-mark-before button")).toBeVisible();
});

test("/ui card help in groups: loose fields first, then a heading per fold row with its fields, nothing lost", async ({ page }) => {
  await open(page);
  const block = page.locator("#markers-menus-and-help");
  // Rows without their own ⓘ.
  await expect(block.locator(".ui-section-help")).toHaveCount(0);
  await block.getByRole("button", { name: "Help", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Input" });
  await expect(sheet.locator(".ui-help-group")).toHaveText(["High-pass", "EQ"]);
  // Level (loose) · Freq + Slope (the row's field and its after-a-choice help) · More (the EQ line).
  await expect(sheet.locator("dt")).toHaveText(["Level", "Freq", "Slope", "More"]);
  await page.keyboard.press("Escape");
});

test("/ui card ⋯ menu: items, Help, then Remove last under a separator; Help starts with the card's About line", async ({ page }) => {
  await open(page);
  const block = page.locator("#markers-menus-and-help");
  await block.getByRole("button", { name: "More for Woofer" }).click();
  const menu = page.getByRole("menu", { name: "More for Woofer" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Round to E12", "Help", "Remove the way"]);
  await expect(menu.locator(":scope > *").nth(2)).toHaveClass(/ui-menu-sep/);
  await menu.getByRole("menuitem", { name: "Help" }).click();
  const sheet = page.getByRole("dialog", { name: "Woofer" });
  await expect(sheet.locator("dt")).toHaveText(["About Woofer", "Level"]);
  await page.keyboard.press("Escape");
});

test("/ui dropdown of choices: short name in the box, every option in the menu and in help", async ({ page }) => {
  await open(page);
  const block = page.locator("#markers-menus-and-help");
  const field = block.getByLabel("Coil temperature");
  await expect(field).toHaveText("Cold");
  await field.click();
  const menu = page.getByRole("menu", { name: "Coil temperature" });
  await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
  await expect(menu.getByRole("menuitemradio", { checked: true })).toContainText("Cold (datasheet)");
  await expect(menu.getByRole("menuitemradio").first()).toContainText("WinISD");
  await menu.getByRole("menuitemradio", { name: /Fixed/ }).click();
  await expect(field).toHaveText("Fixed");
  const help = await block.locator("[data-help-options]").first().evaluate((el) => `${el.getAttribute("data-help")} ${el.getAttribute("data-help-options")}`);
  expect(help).toContain("Cold (datasheet) (WinISD): The datasheet's 20 °C values · Fixed: A temperature you set");
});

test("/ui fold memory: a fold left closed stays closed after a reload, in this browser", async ({ page }) => {
  await open(page);
  const row = () => page.locator("#markers-menus-and-help details.ui-section", { hasText: "Crossover" });
  await expect(row()).toHaveAttribute("open");
  const kept = () => page.evaluate(() => localStorage.getItem("sbg.fold.ui.catalogue"));
  await row().locator("summary").click();
  await expect(row()).not.toHaveAttribute("open");
  // <details> fires toggle a moment after it closes: wait for it to be kept before reloading.
  await expect.poll(kept).toBe("0");
  await page.reload();
  await page.getByRole("heading", { name: "UI kit" }).waitFor();
  await expect(row()).not.toHaveAttribute("open");
  await row().locator("summary").click();
  await expect.poll(kept).toBe("1");
  await page.reload();
  await expect(row()).toHaveAttribute("open");
});

test("/ui unit button: clicking the unit switches it and doesn't put the caret in the number; a 44 px target on touch", async ({ page }, info) => {
  await open(page);
  const block = page.locator("#markers-menus-and-help");
  const unit = block.getByRole("button", { name: "Show the drive in volts" });
  await expect(unit).toHaveText("W");
  await expect(unit).toHaveAttribute("title", /1 W = 1.84 V/);
  await unit.click();
  await expect(block.getByRole("button", { name: "Show the drive in watts" })).toHaveText("V");
  await expect(block.getByLabel("Drive", { exact: true })).not.toBeFocused();
  if (info.project.name === "phone") {
    const tap = await block.locator(".ui-number-unit-button").evaluate((el) => {
      const after = getComputedStyle(el, "::after");
      return el.getBoundingClientRect().height - parseFloat(after.top) - parseFloat(after.bottom);
    });
    expect(tap).toBeGreaterThanOrEqual(44);
  }
});

test("/ui header picker: a pill with a caret, the choices with their lines, the pick shown in the trigger", async ({ page }, info) => {
  await open(page);
  const block = page.locator("#markers-menus-and-help");
  const trigger = block.getByRole("button", { name: "Show: mm" });
  await expect(trigger).toHaveAttribute("data-variant", "ghost");
  await expect(trigger.locator(".ui-menu-header-caret")).toBeVisible();
  // As tall as a field on touch (34 px, #1482); a mouse keeps the smaller pill.
  if (info.project.name === "phone") expect((await trigger.boundingBox())!.height).toBe(34);
  await trigger.click();
  // On a phone the choices open in the dropdown window titled with the picker's name; wider, in the list under the pill.
  const menu = info.project.name === "phone" ? page.locator('dialog[aria-label="Show"]').getByRole("menu", { name: "Show" }) : page.getByRole("menu", { name: "Show: mm" });
  await expect(menu.getByRole("menuitemradio")).toHaveCount(6);
  await expect(menu.getByRole("menuitemradio", { name: /^m\/s/ })).toContainText("Velocity (peak, m/s)");
  await menu.getByRole("menuitemradio", { name: /^%/ }).click();
  await expect(block.getByRole("button", { name: "Show: %" })).toBeFocused();
});

test("menu in a bar: the list opens above its trigger", async ({ page }) => {
  await open(page);
  const trigger = page.locator("#results-and-tables").getByRole("button", { name: "View: Woofer", exact: true });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const menu = page.getByRole("menu", { name: "View: Woofer" });
  await expect(menu).toBeVisible();
  const m = (await menu.boundingBox())!;
  const t = (await trigger.boundingBox())!;
  expect(m.y + m.height).toBeLessThanOrEqual(t.y);
});
