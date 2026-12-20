import { expect, test, type Page } from "@playwright/test";
import { choose, start } from "./nav.ts";

/** Open the app on the Boxes tab (the start dialog closed), fonts loaded. */
async function boxes(page: Page) {
  await page.goto("/app/");
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  await page.locator("#panel-boxes .bx-card").first().waitFor();
}

const card = (page: Page, kind: string) => page.locator(`#panel-boxes .bx-card[data-kind="${kind}"]`);

test("Boxes: the ported card with its Port section open", async ({ page }) => {
  await boxes(page);
  const ported = card(page, "vented");
  await ported.getByText("Port", { exact: true }).click();
  // The phone's sticky status strip would sit over a tall card in the element screenshot, and on
  // wide screens the sticky Speaker bar and the side panel's scroll box would cover or clip it:
  // hide the strip, unstick the bars and let the panel grow.
  await page.addStyleTag({ content: ".status-strip { visibility: hidden !important; } .panel { position: static !important; max-height: none !important; } .panel > .panel-tabs, nav.speaker-bar, .drive-bar { position: static !important; }" });
  await expect(ported).toHaveScreenshot("ported-card.png", { timeout: 20_000 });
});

test("Boxes: top row is + Box, Size all and fold all; + Box lists the kinds", async ({ page }) => {
  await boxes(page);
  const top = page.locator("#panel-boxes .bx-top");
  await expect(top.getByRole("button", { name: "Add a box" })).toBeVisible();
  await expect(top.getByRole("button", { name: /Size all/ })).toBeVisible();
  await top.getByRole("button", { name: "Add a box" }).click();
  await expect(page.getByRole("menu", { name: "Box type" }).getByRole("menuitem")).toHaveText(["Sealed", "Ported", "Passive radiators", "Bandpass", "Transmission line", "Infinite baffle", "Open baffle"]);
  await page.keyboard.press("Escape");
  await top.getByRole("button", { name: "Fold all boxes" }).click();
  await expect(page.locator("#panel-boxes .bx-body")).toHaveCount(0);
  await top.getByRole("button", { name: "Open all boxes" }).click();
  await expect(page.locator("#panel-boxes .bx-body").first()).toBeVisible();
});

test("Size all asks for the goal; To a tuning sizes every ported and PR box for the Fb typed, one undo step (#750)", async ({ page }) => {
  await boxes(page);
  const top = page.locator("#panel-boxes .bx-top");
  await top.getByRole("button", { name: /Size all/ }).click();
  await expect(page.getByRole("menu", { name: "Size all" }).getByRole("menuitem")).toHaveText([/^Balanced/, /^Compact/, /^Deep/, /^To a tuning…/]);
  await page.getByRole("menuitem", { name: /^To a tuning…/ }).click();
  const fb = page.locator(".bx-tune-all input");
  await fb.fill("24");
  await fb.press("Enter");
  await page.locator(".bx-tune-all").getByRole("button", { name: "Size to 24 Hz" }).click();
  await expect(page.locator(".bx-tune-all")).toHaveCount(0);
  for (const kind of ["vented", "pr"]) {
    const f = card(page, kind).locator(".ui-field", { has: page.locator('.ui-field-label:text-is("Fb")') }).locator("input");
    await expect(f).toHaveValue(/^24(\.0)?$/);
  }
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card(page, "vented").locator(".ui-field", { has: page.locator('.ui-field-label:text-is("Fb")') }).locator("input")).not.toHaveValue(/^24(\.0)?$/);
});

test("Boxes: Preset comes first, then Vb", async ({ page }) => {
  await boxes(page);
  const labels = await card(page, "vented").locator(".bx-body .ui-field-label").allTextContents();
  expect(labels.slice(0, 3)).toEqual(["Preset", "Vb", "Fb"]);
});

test("Boxes: the ⋯ menu duplicates a box", async ({ page }) => {
  await boxes(page);
  const before = await page.locator("#panel-boxes .bx-card").count();
  await card(page, "sealed").getByRole("button", { name: /More for/ }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.locator("#panel-boxes .bx-card")).toHaveCount(before + 1);
});

test("Boxes on phones: controls look at least 34 px and take taps across 44 px; no sideways scroll", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await boxes(page);
  await card(page, "vented").getByText("Port", { exact: true }).click();
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const panel = document.querySelector("#panel-boxes")!;
    const name = (el: Element) => `${el.className} "${el.textContent?.trim().slice(0, 20)}"`;
    for (const el of panel.querySelectorAll(".ui-button:not([data-size=sm]), .ui-number, .ui-stepper, .ui-segmented")) {
      const h = el.getBoundingClientRect().height;
      if (el.checkVisibility() && h > 0 && h < 34) out.push(`${name(el)} looks ${h} px`);
    }
    for (const el of panel.querySelectorAll(".ui-button, .ui-number input, .ui-stepper button, .ui-segmented button")) {
      if (!el.checkVisibility()) continue;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(x, r.top + r.height / 2 + dy);
        // Two controls 8 px apart on touch share a few px of their 44 px tap areas: a hit on the neighbour there counts if 18 px still reaches this one.
        const shared = !!hit && !el.contains(hit) && !!hit.closest("button, a, label, input, select, summary") && el.contains(document.elementFromPoint(x, r.top + r.height / 2 + Math.sign(dy) * 18));
        if (!hit || (!el.contains(hit) && !shared)) out.push(`${name(el)}: a tap ${dy} px from the middle misses (${hit?.className})`);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("Boxes: Preset is a picker; each preset shows its box, F3, a line and its curve; picking one applies it", async ({ page }, info) => {
  await boxes(page);
  const ported = card(page, "vented");
  const picker = ported.getByRole("button", { name: /^Preset: / });
  await expect(picker).toHaveText("Custom");
  await picker.click();
  const items = page.getByRole("menuitemradio");
  await expect(items).toHaveCount(3);
  const qb3 = items.filter({ hasText: /^QB3/ });
  await expect(qb3).toContainText(/\d+(\.\d)? L · \d+\.\d Hz · F3 \d+ Hz/);
  await expect(qb3).toContainText("Flat: the usual vented box");
  await expect(qb3.locator("polyline")).toHaveCount(1);
  // The foot line: in the list from 768 px; on a phone under the window's choices, outside the scrolling list.
  if (info.project.name === "phone") await expect(page.locator("dialog.ui-select-window > .ui-menu-foot")).toContainText("reads Custom");
  else await expect(page.getByRole("menu").getByText("reads Custom")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `shots/msa-1-${info.project.name}.png` });
  await qb3.click();
  await expect(picker).toHaveText("QB3");
  await picker.click();
  await expect(page.getByRole("menuitemradio").filter({ hasText: /^QB3/ })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(picker).toBeFocused();
  // A hand edit makes it Custom again.
  await ported.getByLabel("Vb").fill("70");
  await ported.getByLabel("Vb").blur();
  await expect(picker).toHaveText("Custom");
});

test("Boxes: the preset window fits the phone, shows a curve per preset and its rows take taps", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await boxes(page);
  await card(page, "vented").getByRole("button", { name: /^Preset: / }).click();
  const win = page.locator('dialog[aria-label="Preset"]');
  await expect(win).toBeVisible();
  const box = (await win.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  await expect(win.locator("polyline")).toHaveCount(3);
  for (const h of await win.getByRole("menuitemradio").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
  // No row runs wider than the window's list.
  expect(await win.locator(".ui-select-window-list").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("Boxes: the preset picker opened from the keyboard shows the curves and lands on the ticked preset", async ({ page }) => {
  await page.goto("/app/");
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  const picker = page.getByRole("button", { name: /^Preset:/ }).first();
  await picker.click();
  await page.getByRole("menuitemradio", { name: /^Qtc 0\.577/ }).click();
  await picker.focus();
  await page.keyboard.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Preset" });
  await expect(menu.locator("svg.ui-mini-response")).toHaveCount(3);
  await expect(page.getByRole("menuitemradio", { name: /^Qtc 0\.577/ })).toBeFocused();
});

test("Boxes: ↑/↓ nudge Vb (Shift ×10, snapped), one held burst is one undo step, Ctrl+arrow is left alone", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "keyboard: desktop");
  // Undo groups changes less than 800 ms apart (Date.now), and a busy runner can take longer than
  // that between two key presses: the page's clock is stopped for the burst instead (#957).
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await boxes(page);
  const vb = card(page, "vented").getByLabel("Vb");
  await vb.fill("50");
  // Ten minutes on, then stopped: the typed value is its own undo step, the presses below one burst.
  await page.clock.pauseAt(new Date("2026-01-01T00:10:00Z"));
  await vb.press("ArrowUp");
  await vb.press("ArrowUp");
  await vb.press("ArrowUp");
  await expect(vb).toHaveValue("53");
  await vb.press("Shift+ArrowUp");
  await expect(vb).toHaveValue("60");
  await vb.press("ArrowDown");
  await expect(vb).toHaveValue("59");
  await vb.press("Control+ArrowUp");
  await expect(vb).toHaveValue("59");
  await page.keyboard.press("Control+z");
  await expect(vb).toHaveValue("50");
});

test("Boxes: a new Vb keeps the tuning (the port is re-cut), says so, and one undo takes both back", async ({ page }) => {
  await boxes(page);
  const ported = card(page, "vented");
  const fb = ported.getByLabel("Fb", { exact: true });
  const before = await fb.inputValue();
  await ported.getByText("Port", { exact: true }).click();
  const length = ported.getByLabel("Length");
  const lenBefore = await length.inputValue();
  const vb = ported.getByLabel("Vb");
  await vb.fill("45");
  await vb.press("Enter");
  await expect(fb).toHaveValue(before);
  await expect(length).not.toHaveValue(lenBefore);
  await expect(ported.locator(".bx-body p.hint")).toHaveText(new RegExp(`^Port re-cut ${lenBefore} cm → .* cm to keep ${Number(before).toFixed(1)} Hz\\.$`));
  // Any other edit clears the line.
  await length.fill("30");
  await length.press("Enter");
  await expect(ported.locator(".bx-body p.hint")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(length).toHaveValue(lenBefore);
  await expect(vb).not.toHaveValue("45");
});

/** Add a passive-radiator box (if there's none yet) and open its Passive radiator section. */
async function prCard(page: Page) {
  await boxes(page);
  if ((await card(page, "pr").count()) === 0) {
    await page.locator("#panel-boxes .bx-top").getByRole("button", { name: "Add a box" }).click();
    await page.getByRole("menu", { name: "Box type" }).getByRole("menuitem", { name: "Passive radiators" }).click();
  }
  const pr = card(page, "pr").first();
  const mass = pr.getByLabel("Added mass").first();
  if (!(await mass.isVisible())) await pr.getByText(/^Passive radiators?$/).first().click();
  await mass.waitFor();
  return pr;
}

test("Boxes: the PR card keeps each action in its row", async ({ page }) => {
  const pr = await prCard(page);
  // Find best tuning… is in the card's ⋯ (#1345 item 37); ✦ Find beside the PR picker, on its line; no Tune to / Set mass rows.
  await expect(pr.getByRole("button", { name: "Best tuning…" })).toHaveCount(0);
  await pr.getByRole("button", { name: /^More for / }).click();
  await expect(page.getByRole("menuitem", { name: "Find best tuning…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pr.locator(".bx-picker").getByRole("button", { name: "Find a PR for this driver…" })).toBeVisible();
  const picker = await pr.locator(".bx-picker > .picker").boundingBox();
  const find = await pr.getByRole("button", { name: "Find a PR for this driver…" }).boundingBox();
  expect(Math.abs(picker!.y - find!.y)).toBeLessThan(1);
  expect(Math.abs(picker!.height - find!.height)).toBeLessThan(1);
  await expect(pr.getByLabel("Tune to")).toHaveCount(0);
  await expect(pr.getByRole("button", { name: "Set mass" })).toHaveCount(0);
  // Fb is a number box you can type in.
  await expect(pr.getByLabel("Fb", { exact: true })).toBeEditable();
  const massBox = await pr.locator(".ui-field", { has: page.getByLabel("Added mass") }).first().locator(".ui-number").boundingBox();
  // One group: Position is a dropdown under Added mass (#1345 item 48), its four choices with their lines.
  const position = pr.getByRole("button", { name: /^Position: / });
  expect((await position.boundingBox())!.y).toBeGreaterThan(massBox!.y);
  await position.click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(4);
  await expect(page.getByRole("menuitemradio", { name: /Both sides/ })).toBeVisible();
  await page.keyboard.press("Escape");
  // No floating rows of text buttons are left in the card.
  await expect(pr.locator(".bx-actions")).toHaveCount(0);
  // One full-width Add button: as wide as the section's rows.
  const add = await pr.getByRole("button", { name: "Add a different PR" }).boundingBox();
  const row = await pr.locator(".ui-field", { has: page.getByLabel("Added mass") }).first().boundingBox();
  expect(Math.abs(add!.width - row!.width)).toBeLessThan(2);
  // The phone's sticky status strip would sit over a tall card in the element screenshot, and on
  // wide screens the sticky Speaker bar and the side panel's scroll box would cover or clip it:
  // hide the strip, unstick the bars and let the panel grow.
  await page.addStyleTag({ content: ".status-strip { visibility: hidden !important; } .panel { position: static !important; max-height: none !important; } .panel > .panel-tabs, nav.speaker-bar, .drive-bar { position: static !important; }" });
  await expect(pr).toHaveScreenshot("pr-card.png", { timeout: 20_000 }); // the card settles slowly on a busy runner
});

test("Boxes: a PR tuning out of reach turns Fb red, says why under it, and changes nothing", async ({ page }) => {
  const pr = await prCard(page);
  const mass = pr.getByLabel("Added mass").first();
  const before = await mass.inputValue();
  const fb = pr.getByLabel("Fb", { exact: true });
  await fb.fill("200");
  await fb.press("Enter");
  await expect(fb).toHaveAttribute("aria-invalid", "true");
  const warn = pr.locator(".bx-body > .ui-notice[data-tone=warn]", { hasText: "can't reach" });
  await expect(warn).toContainText("The PRs can't reach 200 Hz.");
  await expect(warn).toContainText("Fb stays");
  await expect(mass).toHaveValue(before);
});

test("Boxes: mixed PRs are group panels with one Fb ≈; Add mass to picks the group a typed Fb changes", async ({ page }) => {
  const pr = await prCard(page);
  await pr.getByRole("button", { name: "Add a different PR" }).click();
  const groups = pr.locator(".bx-group");
  await expect(groups).toHaveCount(2);
  // Position once, above the groups; group 1 can't be removed, group 2 can.
  await expect(pr.getByRole("button", { name: /^Position: / })).toHaveCount(1);
  expect((await pr.getByRole("button", { name: /^Position: / }).boundingBox())!.y).toBeLessThan((await groups.nth(0).boundingBox())!.y);
  await expect(groups.nth(0).getByRole("button", { name: /Remove/ })).toHaveCount(0);
  await expect(groups.nth(1).getByRole("button", { name: "Remove Group 2" })).toBeVisible();
  await expect(pr.getByLabel("Fb ≈", { exact: true })).toHaveCount(1);
  // Set mass on group 2 only.
  const mass1 = groups.nth(0).getByLabel("Added mass");
  const mass2 = groups.nth(1).getByLabel("Added mass");
  const before1 = await mass1.inputValue();
  const before2 = await mass2.inputValue();
  await choose(pr, "Add mass to", "Group 2");
  await pr.getByLabel("Fb ≈", { exact: true }).fill("33");
  await pr.getByLabel("Fb ≈", { exact: true }).press("Enter");
  await expect(mass2).not.toHaveValue(before2);
  await expect(mass1).toHaveValue(before1);
  // No sideways scroll with the group panels.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  // The phone's sticky status strip would sit over a tall card in the element screenshot, and on
  // wide screens the sticky Speaker bar and the side panel's scroll box would cover or clip it:
  // hide the strip, unstick the bars and let the panel grow.
  await page.addStyleTag({ content: ".status-strip { visibility: hidden !important; } .panel { position: static !important; max-height: none !important; } .panel > .panel-tabs, nav.speaker-bar, .drive-bar { position: static !important; }" });
  await expect(pr).toHaveScreenshot("pr-card-mixed.png", { timeout: 20_000 }); // the card settles slowly on a busy runner
});

test("Boxes: the ported card's Position is a dropdown; a typed Fb cuts the port, or names the limit and leads to the port's size", async ({ page }) => {
  await boxes(page);
  const ported = card(page, "vented").first();
  const port = ported.getByRole("button", { name: /^Position: / });
  if (!(await port.isVisible())) await ported.getByText(/^Port$/).first().click();
  await expect(port).toHaveAccessibleName("Position: Beside");
  await port.click();
  await page.getByRole("menuitemradio", { name: /Further away by/ }).click();
  await expect(ported.getByLabel("Distance").first()).toBeVisible();
  await expect(ported.getByLabel("Tune to")).toHaveCount(0);
  const fb = ported.getByLabel("Fb", { exact: true });
  const length = ported.getByLabel("Length");
  const before = await length.inputValue();
  // Typing alone changes nothing; Enter sets it.
  await fb.fill("35");
  await expect(length).toHaveValue(before);
  await fb.press("Enter");
  await expect(length).not.toHaveValue(before);
  await expect(fb).toHaveValue("35");
  // Out of reach: red, why under it, a note at the foot of the Port fold, and the button to that field.
  await fb.fill("400");
  await fb.press("Enter");
  await expect(fb).toHaveAttribute("aria-invalid", "true");
  const warn = ported.locator(".bx-body > .ui-notice[data-tone=warn]", { hasText: "can't reach" });
  // Right under the Fb row.
  expect(await warn.evaluate((n) => n.previousElementSibling?.querySelector("input")?.getAttribute("aria-invalid"))).toBe("true");
  await expect(warn).toContainText("The port can't reach 400 Hz.");
  await expect(ported.getByRole("button", { name: /Highest tuning .* Hz$/ })).toBeVisible();
  await warn.getByRole("button", { name: "Change Port Ø →" }).click();
  await expect(ported.getByLabel("Port Ø")).toBeFocused();
});

test("Hiding the box in the speaker says which box the speaker uses now, with Undo (#773)", async ({ page }) => {
  await boxes(page);
  const sealed = card(page, "sealed");
  await sealed.getByRole("button", { name: /^Show .* on the charts$/ }).click();
  const toast = page.getByRole("status").filter({ hasText: "is hidden, so the speaker now uses" });
  await expect(toast).toContainText(/Sealed is hidden, so the speaker now uses Ported\./);
  // One Undo, which takes it back once the guard against a double click has passed.
  await expect(toast.getByRole("button", { name: "Undo" })).toHaveCount(1);
  await page.waitForTimeout(450);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(sealed.getByRole("button", { name: /^Show .* on the charts$/ })).toHaveAttribute("aria-pressed", "true");
});

test("Box header: dot, name, in speaker, menu, chevron; the box in the speaker is tagged, another card's button moves it", async ({ page }) => {
  await boxes(page);
  const sealed = card(page, "sealed");
  const ported = card(page, "vented");
  const names = await ported.locator(".ui-card-head").evaluate((h) =>
    [...h.querySelectorAll("button, input")].map((e) => e.getAttribute("aria-label") ?? e.getAttribute("title") ?? e.tagName),
  );
  expect(names).toEqual(["Show Ported on the charts", "Design name", "Use this box in the speaker", "More for Ported", "Fold Ported"]);
  // One box per way is in the speaker: it says so in words; another card's button takes it over.
  await expect(sealed.locator(".ui-card-head").getByText("In the speaker", { exact: true })).toBeVisible();
  await expect(sealed.getByRole("button", { name: "Use this box in the speaker" })).toHaveCount(0);
  await ported.getByRole("button", { name: "Use this box in the speaker" }).click();
  await expect(ported.locator(".ui-card-head").getByText("In the speaker", { exact: true })).toBeVisible();
  await expect(sealed.getByRole("button", { name: "Use this box in the speaker" })).toBeVisible();
  // Hidden: the dot is the toggle, the box folds and can't open until shown.
  await ported.getByRole("button", { name: "Show Ported on the charts" }).click();
  await expect(ported.getByRole("button", { name: "Show Ported on the charts" })).toHaveAttribute("aria-pressed", "false");
  await expect(ported.locator(".bx-body")).toHaveCount(0);
  // Hidden, it is still the box in the speaker, and says so (#1293 item 3).
  await expect(ported.locator(".ui-card-head").getByText("In the speaker", { exact: true })).toBeVisible();
});

test("A new port size or count keeps Fb: the length is re-cut and the hint says so (#770)", async ({ page }) => {
  await boxes(page);
  const ported = card(page, "vented").first();
  if (!(await ported.getByLabel("Port Ø").isVisible())) await ported.getByText(/^Port$/).first().click();
  const fb = ported.getByLabel("Fb", { exact: true });
  const length = ported.getByLabel("Length");
  const fbBefore = await fb.inputValue();
  const lenBefore = await length.inputValue();
  const dia = ported.getByLabel("Port Ø");
  await dia.fill("10");
  await dia.press("Enter");
  await expect(length).not.toHaveValue(lenBefore);
  await expect(fb).toHaveValue(fbBefore);
  await expect(ported.locator(".bx-body .hint", { hasText: /^Port re-cut .* to keep .* Hz\.$/ })).toBeVisible();
  // Typing the Length still sets the tuning by hand.
  await length.fill("10");
  await length.press("Enter");
  await expect(fb).not.toHaveValue(fbBefore);
});

test("At 8 boxes, + Box greys out and a line under it says that is the most (#1253 item 7)", async ({ page }) => {
  await boxes(page);
  await expect(page.locator("#panel-boxes").getByText("8 boxes is the most", { exact: true })).toHaveCount(0);
  const add = page.locator("#panel-boxes").getByRole("button", { name: "Add a box" });
  for (let k = await page.locator("#panel-boxes .bx-card").count(); k < 8; k++) {
    await add.click();
    await page.getByRole("menuitem", { name: "Sealed" }).click();
  }
  await expect(page.locator("#panel-boxes .bx-card")).toHaveCount(8);
  await expect(add).toBeDisabled();
  await expect(page.locator("#panel-boxes").getByText("8 boxes is the most", { exact: true })).toBeVisible();
});

test("Boxes: a preset on a very small driver gives its real box, not 0 L (#1799)", async ({ page }) => {
  // Dayton CE4249N-4 (Vas 0.04 L) in a 5 L sealed box.
  await start(page, "/app/#z=XVG7TsMwFP2V6syXQBK3EG9AWWFgYEBVZGq3tYjj1HaTVlH-HdnQgth87nnch0f04Iwgne6VexZGgWMpTsG2s_uD1Hb2-MQKVj1fMZxVD0608p_sQr44vdUtOGRir0Rkr9cqhrQpJHjwERsPnt8xwt548EW2uCXslQe_yeYlYR_Sk1WEXvi6ieCmrAhOgZdZSfCyXpsiWQnG-HoLnmcF4aMBL7KKTYRG1WYXrXlJOBpxrI2JqgWhU_UAPid0dlAOPCf0tjnE_UcMWoZdvTbgd1lF2Cm93YVfLFX3Q8-znCC1MCoolyqLOFuw3dslgiW8vHhYdns-1lL7Lu12Ljwegj2ENGVRTrGT19vWg7-P0PHmMgfhU6f7eyUaJUFov7_t9Yz7jxg6n1YE3ynxGfcbMYjTn6AhBjnbRONg7UY5TKtp-gI");
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  const picker = card(page, "sealed").getByRole("button", { name: /^Preset: / });
  await picker.click();
  const option = page.getByRole("menuitemradio", { name: /^Qtc 0\.707/ });
  await expect(option).toContainText("0.04 L");
  await option.click();
  await expect(picker).toHaveAccessibleName(/Qtc 0\.707/);
  await expect(card(page, "sealed").getByRole("textbox", { name: /^Vb/ }).first()).toHaveValue("0.04");
});

test("The line under Fb goes when stuffing moves the tuning, and names the Fb shown (#1720)", async ({ page }) => {
  await boxes(page);
  const ported = card(page, "vented");
  const vb = ported.getByLabel("Vb", { exact: true }).first();
  await vb.fill("55");
  await vb.press("Enter");
  const note = ported.locator(".bx-body p.hint");
  const fb = Number(await ported.getByLabel("Fb", { exact: true }).first().inputValue());
  await expect(note).toHaveText(new RegExp(`^Port re-cut .* to keep ${fb.toFixed(1)} Hz\\.$`));
  await ported.locator("summary", { hasText: "Stuffing" }).first().click();
  await choose(ported, "Stuffing", "Filled");
  await expect(note).toHaveCount(0);
});

test("An open box card's head is as tall with a preset beside its name as without; folded, the summary keeps its own line (#1725 item 13)", async ({ page }) => {
  await boxes(page);
  const sealed = card(page, "sealed");
  const head = sealed.locator(".ui-card-head");
  const tall = async () => Math.round((await head.boundingBox())!.height);
  await expect(head.locator(".ui-card-sub")).toHaveCount(0);
  const plain = await tall();
  await choose(sealed, "Preset", "Qtc 0.707");
  await expect(head.locator(".ui-card-sub")).toHaveText("Qtc 0.707");
  expect(await tall()).toBe(plain);
  const name = (await head.locator("input").boundingBox())!;
  const sub = (await head.locator(".ui-card-sub").boundingBox())!;
  expect(sub.x).toBeGreaterThanOrEqual(name.x + name.width);
  await sealed.getByRole("button", { name: /^Fold / }).click();
  expect((await head.locator(".ui-card-sub").boundingBox())!.y).toBeGreaterThan((await head.locator("input").boundingBox())!.y + 8);
});

test("A fold row whose title wraps keeps room above and below it (#1725 item 4)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "wraps in the side panel only");
  await boxes(page);
  const sealed = card(page, "sealed");
  await sealed.locator("summary", { hasText: "Stuffing" }).first().click();
  const row = sealed.locator(".ui-disclosure > summary", { hasText: "Fit to a measured impedance sweep" });
  const text = (await row.locator(".ui-disclosure-title").boundingBox())!;
  const box = (await row.boundingBox())!;
  expect(text.y - box.y).toBeGreaterThanOrEqual(4);
  expect(box.y + box.height - text.y - text.height).toBeGreaterThanOrEqual(4);
});

test("The line under Fb shows for a port edit in a box sized from its dimensions, with the Fb shown (#1720)", async ({ page }) => {
  await boxes(page);
  const ported = card(page, "vented");
  await ported.getByRole("button", { name: /^More/ }).first().click();
  await page.getByRole("menuitem", { name: /Size from dimensions/ }).click();
  await page.keyboard.press("Escape");
  await expect(ported.getByRole("textbox", { name: "Vb", exact: true })).toHaveCount(0);
  await ported.locator("summary", { hasText: "Port" }).first().click();
  const dia = ported.getByLabel("Port Ø", { exact: true });
  await dia.fill("12");
  await dia.press("Enter");
  const fb = Number(await ported.getByLabel("Fb", { exact: true }).first().inputValue());
  await expect(ported.locator(".bx-body p.hint", { hasText: /^Port re-cut/ })).toHaveText(new RegExp(`^Port re-cut .* to keep ${fb.toFixed(1)} Hz\\.$`));
});

test("A long box name beside a preset is cut to the card, and a cleared one is still a click away (#1725 item 13)", async ({ page }) => {
  await boxes(page);
  const sealed = card(page, "sealed");
  const width = (await sealed.boundingBox())!.width;
  await choose(sealed, "Preset", "Qtc 0.707");
  const name = sealed.locator(".ui-card-head input");
  await name.fill("Sealed for the living room, second try");
  expect((await sealed.boundingBox())!.width).toBeCloseTo(width, 0);
  await name.fill("");
  await name.blur();
  const line = (await sealed.locator(".ui-card-head-text").boundingBox())!;
  await page.mouse.click(line.x + 60, line.y + line.height / 2);
  await expect(name).toBeFocused();
});

test("Bandpass: a chamber's line under Fb names the Fb shown, and goes when a new volume moves the tuning (#1826)", async ({ page }) => {
  await boxes(page);
  await page.locator("#panel-boxes .bx-top").getByRole("button", { name: "Add a box" }).click();
  await page.getByRole("menuitem", { name: "Bandpass", exact: true }).click();
  const bp = card(page, "bandpass").last();
  await bp.locator("summary", { hasText: "Front chamber" }).first().click();
  const fb = async () => Number(await bp.getByLabel("Fb", { exact: true }).first().inputValue()).toFixed(1);
  const dia = bp.getByLabel("Port Ø", { exact: true }).first();
  await dia.fill("9");
  await dia.press("Enter");
  const line = bp.locator("p.hint", { hasText: /^Port re-cut/ });
  await expect(line).toHaveText(new RegExp(`to keep ${await fb()} Hz\\.$`));
  // A chamber so big that its port would have to be shorter than it can be: the port stays, the tuning moves.
  const vb = bp.getByLabel("Front Vb", { exact: true });
  await vb.fill("400");
  await vb.press("Enter");
  await expect(line).toHaveCount(0);
  await expect(bp.locator("p.hint", { hasText: /^Front chamber: Couldn't keep/ })).toHaveText(new RegExp(`The tuning is now ${await fb()} Hz\\.$`));
});

test("Size all's open menu leaves a phone's page as wide as the screen (#1819)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "a phone's menu");
  await boxes(page);
  const size = () => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]);
  expect(await size()).toEqual([390, 390]);
  await page.locator("#panel-boxes .bx-top").getByRole("button", { name: /Size all/ }).click();
  const menu = page.getByRole("menu", { name: "Size all" });
  await expect(menu).toBeVisible();
  expect(await size()).toEqual([390, 390]);
  const b = (await menu.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(8);
  expect(b.x + b.width).toBeLessThanOrEqual(382);
  // The bottom bar and the open list are both on top where they are drawn.
  const onTop = (sel: string) =>
    page.locator(sel).filter({ visible: true }).first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
  expect(await onTop("[data-bottom-bar]")).toBe(true);
  expect(await onTop(".bx-top .ui-menu-list")).toBe(true);
});

test("A phone's open card shows its preset beside the name only with room for it (#1825)", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "a touch layout");
  const { DEFAULT_STATE, encodeState, newDesign } = await import("../src/state.ts");
  const { addWay, viewOf } = await import("../src/speaker.ts");
  const open = async (name: string) => {
    const d = { ...newDesign("pr", []), id: "b", name, preset: "SC4" };
    const added = addWay({ ...DEFAULT_STATE, designs: [d, { ...newDesign("sealed", []), id: "c" }] } as typeof DEFAULT_STATE, "tweeter");
    if (typeof added === "string") throw new Error(added);
    const s = added.state;
    const at = { ...s, speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: "b" } : w)) } };
    await page.goto("about:blank");
    await start(page, "/app/#" + encodeState(viewOf(at as typeof DEFAULT_STATE, 0)));
    await page.getByRole("tab", { name: /Boxes/ }).first().click();
    const head = card(page, "pr").locator(".ui-card-head");
    await expect(head.getByText("In the speaker")).toBeVisible();
    await expect(head.locator(".ui-card-sub")).toHaveText(/SC4$/);
    const text = (await head.locator(".ui-card-head-text").boundingBox())!;
    const sub = (await head.locator(".ui-card-sub").boundingBox())!;
    return { shown: sub.y + 1 < text.y + text.height, height: Math.round((await head.boundingBox())!.height), room: sub.width };
  };
  const full = await open("Passive radiators");
  expect(full.shown).toBe(false);
  const short = await open("PR");
  expect(short.shown).toBe(true);
  expect(short.room).toBeGreaterThan(24);
  expect(full.height).toBe(short.height);
});
