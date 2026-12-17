import { expect, test } from "@playwright/test";
import { phoneBar } from "./nav.ts";

/** The app's dropdown (MenuSelect), on the /ui catalogue: a window in the middle of a phone's screen, a search above ten choices. */
const field = (page: import("@playwright/test").Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}:`) }).first();

test("on a phone the choices open in a window in the middle of the screen; a tap picks and closes, Escape closes with nothing changed", async ({ page }) => {
  test.skip(!phoneBar(page), "wider windows keep the list under the field");
  await page.goto("/ui/");
  const coil = field(page, "Coil temperature");
  await coil.scrollIntoViewIfNeeded();
  await coil.click();
  const win = page.getByRole("dialog", { name: "Coil temperature" });
  await expect(win).toBeVisible();
  // In the middle, both ways (within a pixel).
  const box = (await win.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThanOrEqual(1);
  // Three choices: no search; the current one is ticked.
  await expect(win.getByPlaceholder("Search")).toHaveCount(0);
  await expect(win.getByRole("menuitemradio", { name: /Cold/ })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(win).toBeHidden();
  await expect(coil).toHaveText("Cold");
  await coil.click();
  await win.getByRole("menuitemradio", { name: /Fixed/ }).click();
  await expect(win).toBeHidden();
  await expect(coil).toHaveText("Fixed");
  // The close button and a tap outside close it too.
  await coil.click();
  await win.getByRole("button", { name: "Close" }).click();
  await expect(win).toBeHidden();
  await coil.click();
  await page.mouse.click(view.width / 2, 8);
  await expect(win).toBeHidden();
  await expect(coil).toHaveText("Fixed");
});

test("more than ten choices: a search field keeps the ones that fit, says when none do, and Enter picks the first", async ({ page }) => {
  await page.goto("/ui/");
  const size = field(page, "Size");
  await size.scrollIntoViewIfNeeded();
  await expect(size).toHaveText("Size?");
  await size.click();
  const list = page.getByRole("menu", { name: "Size" });
  const search = page.getByRole("textbox", { name: "Search: Size" });
  await expect(search).toBeVisible();
  // With a mouse, typing starts in the search; a phone doesn't raise its keyboard until the field is tapped.
  if (!phoneBar(page)) await expect(search).toBeFocused();
  await expect(list.getByRole("menuitemradio")).toHaveCount(11);
  // A choice that can't be picked now says why.
  await expect(list.getByRole("menuitemradio", { name: /24″/ })).toBeDisabled();
  await expect(list.getByRole("menuitemradio", { name: /24″/ })).toContainText("No drivers this size");
  await search.fill("1");
  await expect(list.getByRole("menuitemradio")).toHaveText(["10″", "12″", "15″", "18″", "21″"]);
  await search.fill("99");
  await expect(list.getByRole("menuitemradio")).toHaveCount(0);
  await expect(page.getByText("No matches")).toBeVisible();
  await search.fill("6.5");
  await search.press("Enter");
  await expect(list).toBeHidden();
  await expect(size).toHaveText("6.5″");
  // The search starts empty the next time.
  await size.click();
  await expect(search).toHaveValue("");
  await expect(list.getByRole("menuitemradio", { name: "6.5″" })).toHaveAttribute("aria-checked", "true");
});

test("on a phone a tap on the window's empty space, under a short or filtered list, keeps it open and keeps what was typed", async ({ page }) => {
  test.skip(!phoneBar(page), "wider windows keep the list under the field");
  await page.goto("/ui/");
  const size = field(page, "Size");
  await size.scrollIntoViewIfNeeded();
  await size.click();
  const win = page.getByRole("dialog", { name: "Size" });
  const search = page.getByRole("textbox", { name: "Search: Size" });
  await search.fill("99");
  await expect(page.getByText("No matches")).toBeVisible();
  // The window keeps its height while searching, so most of it is empty now.
  const box = (await win.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 12);
  await expect(win).toBeVisible();
  await expect(search).toHaveValue("99");
  // A tap outside still closes it.
  await page.mouse.click(box.x + box.width / 2, box.y / 2);
  await expect(win).toBeHidden();
  await expect(size).toHaveText("Size?");
});

test("ArrowUp from the search field lands on the last choice that can be picked", async ({ page }) => {
  await page.goto("/ui/");
  const size = field(page, "Size");
  await size.scrollIntoViewIfNeeded();
  await size.click();
  const search = page.getByRole("textbox", { name: "Search: Size" });
  await search.focus();
  await page.keyboard.press("ArrowUp");
  // 24″ can't be picked: 21″ is the last one that can.
  await expect(page.getByRole("menuitemradio", { name: "21″" })).toBeFocused();
});

test("on a phone, a window hidden by widening past 768 px doesn't come back when the window narrows again", async ({ page }) => {
  test.skip(!phoneBar(page), "the window opens under 768 px only");
  await page.goto("/ui/");
  const coil = field(page, "Coil temperature");
  await coil.scrollIntoViewIfNeeded();
  await coil.click();
  await expect(page.getByRole("dialog", { name: "Coil temperature" })).toBeVisible();
  await page.setViewportSize({ width: 1000, height: 844 });
  await expect(page.getByRole("dialog", { name: "Coil temperature" })).toHaveCount(0);
  await expect(page.getByRole("menu", { name: "Coil temperature" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("dialog", { name: "Coil temperature" })).toHaveCount(0);
});

// ---- The "Dropdown options" block: what a choice can carry, and the header look ----

/** Where a dropdown's choices are: the phone window, or the list under the field from 768 px. */
const choices = (page: import("@playwright/test").Page, name: string) => (phoneBar(page) ? page.getByRole("dialog", { name }) : page.getByRole("menu", { name }));

test("an option's picture and numbers show in the list and in the phone window; the foot line is under the choices", async ({ page }) => {
  await page.goto("/ui/");
  const shape = field(page, "Box shape");
  await shape.scrollIntoViewIfNeeded();
  await shape.click();
  const list = choices(page, "Box shape");
  await expect(list.getByRole("menuitemradio")).toHaveCount(3);
  await expect(list.locator("svg.ui-mini-response")).toHaveCount(2);
  await expect(list.getByRole("menuitemradio", { name: /QB3/ }).locator(".ui-menu-item-detail")).toHaveText("38 L · 34 Hz · F3 36 Hz");
  await expect(list.getByRole("menuitemradio", { name: /^BB4/ })).toContainText("Can't be reached");
  if (phoneBar(page)) {
    const foot = page.locator("dialog.ui-select-window > .ui-menu-foot");
    await expect(foot).toBeVisible();
    await expect(foot).toHaveText("Change Vb by hand and it reads Custom.");
    await expect(page.locator(".ui-select-window-list .ui-menu-foot")).toHaveCount(0);
  } else {
    await expect(page.locator(".ui-menu-list > .ui-menu-foot")).toHaveText("Change Vb by hand and it reads Custom.");
  }
});

test("options given as a function are not worked out until the dropdown opens", async ({ page }) => {
  await page.goto("/ui/");
  const spec = page.locator("[data-calls]");
  const align = field(page, "Alignment");
  await align.scrollIntoViewIfNeeded();
  await expect(spec).toHaveAttribute("data-calls", "0");
  await expect(align).toHaveText("Chebyshev");
  await align.click();
  await expect(choices(page, "Alignment").getByRole("menuitemradio")).toHaveCount(2);
  expect(Number(await spec.getAttribute("data-calls"))).toBeGreaterThanOrEqual(1);
  await choices(page, "Alignment").getByRole("menuitemradio", { name: /Butterworth/ }).click();
  await expect(align).toHaveText("Butterworth");
});

test("a divider, a refused choice and an action row", async ({ page }) => {
  await page.goto("/ui/");
  const role = field(page, "Role");
  await role.scrollIntoViewIfNeeded();
  await role.click();
  let list = choices(page, "Role");
  // The divider sits right before the marked choice.
  await expect(list.locator("hr.ui-menu-sep")).toHaveCount(1);
  await expect(list.locator("hr.ui-menu-sep + [role=menuitemradio]")).toContainText("Woofer's box");
  const sub = list.getByRole("menuitemradio", { name: /Subwoofer/ });
  await expect(sub).toHaveAttribute("aria-disabled", "true");
  // Not greyed out: it still takes a tap (Playwright counts aria-disabled as disabled, so check the attribute).
  await expect(sub).not.toHaveAttribute("disabled", /.*/);
  await sub.click({ force: true });
  await expect(list).toBeHidden();
  await expect(page.locator("[data-refused]")).toHaveAttribute("data-refused", "sub");
  await expect(role).toHaveText("Midrange");
  // The action row: a plain menu item (no tick) after the choices, and it runs.
  await role.click();
  list = choices(page, "Role");
  const add = list.getByRole("menuitem", { name: "Add a way…" });
  await expect(add.locator(".ui-menu-item-check")).toHaveCount(0);
  if (phoneBar(page)) {
    // In the window ArrowDown from the last choice lands on the action row.
    await list.getByRole("menuitemradio", { name: /Woofer's box/ }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(add).toBeFocused();
  }
  await add.click();
  await expect(list).toBeHidden();
  await expect(page.locator("[data-added]")).toHaveAttribute("data-added", "1");
  await expect(role).toHaveText("Midrange");
});

test("picking the ticked choice again: nothing by default, the handler with repick", async ({ page }) => {
  await page.goto("/ui/");
  for (const name of ["Pick again", "Pick again (repick)"]) {
    const f = field(page, name.replace(/[()]/g, "\\$&"));
    await f.scrollIntoViewIfNeeded();
    await f.click();
    await choices(page, name).getByRole("menuitemradio", { name: "Sheet A" }).click();
    await expect(choices(page, name)).toBeHidden();
  }
  await expect(page.locator("[data-picks]")).toHaveCount(0);
  await expect(page.locator("[data-repicks]")).toHaveAttribute("data-repicks", "1");
});

test("a disabled dropdown doesn't open (list and window)", async ({ page }) => {
  await page.goto("/ui/");
  const locked = field(page, "Locked");
  await locked.scrollIntoViewIfNeeded();
  await expect(locked).toBeDisabled();
  await locked.click({ force: true });
  await expect(page.getByRole("dialog", { name: "Locked" })).toHaveCount(0);
  await expect(page.getByRole("menu", { name: "Locked" })).toHaveCount(0);
});

test("the header look: a pill that opens the list from 768 px and the window under it, titled with its name", async ({ page }) => {
  await page.goto("/ui/");
  const pill = page.getByRole("button", { name: "Unit: mm" });
  await pill.scrollIntoViewIfNeeded();
  await expect(pill).toHaveText("mm");
  await expect(pill).toHaveAttribute("data-variant", "ghost");
  await expect(pill.locator(".ui-menu-header-caret")).toBeVisible();
  await pill.click();
  if (phoneBar(page)) {
    const win = page.getByRole("dialog", { name: "Unit" });
    await expect(win.getByRole("heading", { name: "Unit" })).toBeVisible();
    await win.getByRole("menu", { name: "Unit" }).getByRole("menuitemradio", { name: /^%/ }).click();
  } else {
    await page.getByRole("menu", { name: "Unit: mm" }).getByRole("menuitemradio", { name: /^%/ }).click();
  }
  await expect(page.getByRole("button", { name: "Unit: %" })).toHaveText("%");
});

test("no row ticked: the box shows its display text and no row has aria-checked true", async ({ page }) => {
  await page.goto("/ui/");
  const shelf = field(page, "Shelf");
  await shelf.scrollIntoViewIfNeeded();
  await expect(shelf).toHaveText("+4 dB at 200 Hz");
  await expect(shelf).toHaveAttribute("aria-label", "Shelf: +4 dB at 200 Hz");
  await shelf.click();
  const list = choices(page, "Shelf");
  await expect(list.getByRole("menuitemradio")).toHaveCount(3);
  await expect(list.locator('[aria-checked="true"]')).toHaveCount(0);
});

test("on a phone ArrowDown on a dropdown's field opens its window", async ({ page }) => {
  test.skip(!phoneBar(page), "from 768 px the list's own ArrowDown is tested in ui.spec.ts and boxes.spec.ts");
  await page.goto("/ui/");
  const align = field(page, "Alignment");
  await align.scrollIntoViewIfNeeded();
  await align.focus();
  await page.keyboard.press("ArrowDown");
  const win = page.getByRole("dialog", { name: "Alignment" });
  await expect(win).toBeVisible();
  expect(Number(await page.locator("[data-calls]").getAttribute("data-calls"))).toBeGreaterThanOrEqual(1);
  // Focus starts on the ticked choice, as from 768 px.
  await expect(win.getByRole("menuitemradio", { name: /Chebyshev/ })).toBeFocused();
});
