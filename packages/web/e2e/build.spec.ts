import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { openBuild, start, choose } from "./nav.ts";

/** Open the app on Build (the start dialog closed), fonts loaded. */
async function build(page: Page) {
  await start(page);
  await openBuild(page);
  await page.locator("#panel-build .ui-section").first().waitFor();
}

const row = (page: Page, title: string) => page.locator("#panel-build .ui-section").filter({ has: page.locator("summary", { hasText: title }) }).first();
const value = (page: Page, title: string) => row(page, title).locator(".ui-section-value");

/** The cut list: beside the panel on wide screens, its own screen (bottom bar → Cut list) on a phone. */
async function cutList(page: Page) {
  const tab = page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ });
  if (await tab.isVisible()) await tab.click();
  return page.locator(".build-main");
}

test("Build: Ways and Box cards, each setting a row that shows its value", async ({ page }) => {
  await build(page);
  await expect(page.locator("#panel-build .ui-card-title")).toHaveText(["Ways", "Box"]);
  // A one-way project has a one-row Ways card.
  await expect(page.locator("#panel-build .ui-card").first().locator("details.ui-section")).toHaveCount(1);
  await expect(value(page, "Shape")).toHaveText("Box");
  // One way: the cabinet is sized for the box in the speaker as Build opens.
  await expect(value(page, "Outside size")).toHaveText(/^[\d.]+ × [\d.]+ × [\d.]+ cm · 18 mm$/);
  await row(page, "Outside size").locator("summary").click();
  await row(page, "Outside size").getByLabel("Walls").fill("12");
  await row(page, "Outside size").getByLabel("Walls").blur();
  await expect(value(page, "Outside size")).toHaveText(/ cm · 12 mm$/);
  await row(page, "Shape").locator("summary").click();
  await choose(row(page, "Shape"), "Shape", "Car wedge");
  await expect(value(page, "Shape")).toHaveText("Car wedge");
  await expect(row(page, "Driver fit")).toBeVisible();
});

test("Build: a car wedge's lip shows in Outside size, the drawing and Angles and inside", async ({ page }) => {
  await build(page);
  await row(page, "Shape").locator("summary").first().click();
  await choose(row(page, "Shape"), "Shape", "Car wedge");
  const outside = row(page, "Outside size");
  await outside.locator("summary").first().click();
  await expect(outside.locator(".wedge-drawing")).toBeVisible();
  const lip = outside.getByLabel("Lip height");
  await expect(lip).toHaveValue("0");
  await expect(page.locator(".wedge-drawing .wedge-dim", { hasText: /^L / })).toHaveCount(0);
  await lip.fill("15");
  await lip.blur();
  await expect(value(page, "Outside size")).toHaveText(/^[\d.]+ × [\d.]+ × [\d.]+\/[\d.]+ cm · lip 15 · 18 mm$/);
  await expect(page.locator(".wedge-drawing .wedge-dim", { hasText: "L 150" })).toHaveCount(1);
  await expect(outside.locator(".ui-disclosure-value")).toHaveText(/^θ [\d.]+° · inside [\d.]+ L$/);
  await outside.locator(".ui-disclosure summary").click();
  await expect(outside.locator(".ui-field", { hasText: "Inside lip" }).locator("output")).toHaveText("12.8 cm");
});

test("Build: Inside parts change the net volume; Size box finds the size", async ({ page }) => {
  await build(page);
  const net = await value(page, "Net volume").textContent();
  await row(page, "Inside parts").locator("summary").click();
  await row(page, "Inside parts").getByLabel("Bracing").fill("10");
  await row(page, "Inside parts").getByLabel("Bracing").blur();
  await expect(value(page, "Net volume")).not.toHaveText(net!);
  const size = row(page, "Size for a volume");
  await size.locator("summary").click();
  await size.getByLabel("Target").fill("50");
  await size.getByLabel("Target").blur();
  await size.getByRole("button", { name: "Size box" }).click();
  await expect(size.locator(".hint")).toContainText(/gives 50(\.\d+)? L/);
  await expect(value(page, "Net volume")).toHaveText(/^50\.\d L$/);
});

test("Build: the cut list's Cutouts column and sheet line; Export copies it; the PDF is one column without fields", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await build(page);
  const cut = await cutList(page);
  await expect(cut.locator(".cut-table:not(.views-table) th")).toHaveText(["Part", "Qty", "Size mm", "Cutouts"]);
  await expect(cut.locator(".cut-table:not(.views-table) tr", { hasText: "Front (baffle)" }).locator(".cut-holes")).toHaveText(/^⌀\d+ drivercentre \d+ mm from the top$/);
  await expect(cut.locator(".build-usage")).toHaveText(/^1 sheet · [\d.]+ m² of panels · \d+ % used$/);
  await cut.getByRole("button", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Copy cut list" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cut list copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("| Part | Qty |");
  await cut.getByRole("button", { name: "Export" }).click();
  // A real .pdf file, not the print dialog (#1252).
  const pdf = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Cut list only (PDF)" }).click();
  const file = await pdf;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  expect(readFileSync(await file.path()).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(page.getByRole("status").filter({ hasText: /^Saved .*\.pdf\.$/ })).toBeVisible();
  const printed = page.locator("#print-root");
  await expect(printed.locator("details")).toHaveCount(0);
  await expect(printed.locator(".ui-field")).toHaveCount(0);
  await expect(printed.locator(".ui-inline-fields")).toHaveCount(0);
  await expect(printed.locator(".cut-table:not(.views-table) th").last()).toHaveText("Cutouts");
  await expect(printed.locator(".build-summary")).toHaveCount(1);
  await expect(printed.locator(".sheet-svg")).toHaveCount(1);
});

test("Build: the Box card", async ({ page }) => {
  await build(page);
  await page.mouse.move(0, 0);
  await expect(page.locator("#panel-build .ui-card", { has: page.getByRole("heading", { name: "Box", exact: true }) })).toHaveScreenshot("build-box-card.png");
});

test("Build on phones: controls look at least 34 px and take taps across 44 px; no sideways scroll", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await build(page);
  for (const t of ["Shape", "Outside size", "Inside parts", "Net volume", "Size for a volume"]) await row(page, t).locator("summary").click();
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const panel = document.querySelector("#panel-build")!;
    const name = (el: Element) => `${el.className} "${el.textContent?.trim().slice(0, 20)}"`;
    for (const el of panel.querySelectorAll(".ui-section .ui-button:not([data-size=sm]), .ui-section .ui-number")) {
      const h = el.getBoundingClientRect().height;
      if (el.checkVisibility() && h > 0 && h < 34) out.push(`${name(el)} looks ${h} px`);
    }
    for (const el of panel.querySelectorAll(".ui-section .ui-button, .ui-section .ui-number input, .ui-section .ui-switch")) {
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

// Browser page translation (Firefox Translations, Google Translate) swaps the page's text nodes for
// new ones. React still points at the old ones, so inserting text next to them used to throw
// "insertBefore … not a child of this node" and blank the app (#406: Firefox in German,
// Build → Shape → Car wedge).
test("Build: a page translated by the browser keeps working when the shape changes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await build(page);
  await page.evaluate(() => {
    const walk = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walk.nextNode()) if (walk.currentNode.nodeValue!.trim()) nodes.push(walk.currentNode as Text);
    nodes.forEach((n, i) => {
      // Half as a translator's <font> wrapper (Google), half as a fresh text node (Firefox).
      if (i % 2) {
        const f = document.createElement("font");
        f.textContent = n.nodeValue;
        n.replaceWith(f);
      } else n.replaceWith(document.createTextNode(n.nodeValue!));
    });
  });
  await row(page, "Shape").locator("summary").click();
  for (const shape of ["Car wedge", "Cylinder", "Box", "Car wedge", "Sphere", "Tapered", "Box"]) {
    await choose(row(page, "Shape"), "Shape", shape);
  }
  await expect(page.locator("#panel-build .ui-card-title").first()).toBeVisible();
  await cutList(page);
  await expect(page.locator(".cut-table:not(.views-table)")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Build: the cut list's Export menu stays on screen, clear of the phone tab bar", async ({ page }) => {
  await build(page);
  // Export: in the card's head; on a phone, at its foot (#997).
  const exportButton = (await cutList(page)).getByRole("button", { name: /Export/ });
  await exportButton.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 4000));
  await exportButton.click();
  const list = page.getByRole("menu", { name: "Export" });
  await expect(list.getByRole("menuitem")).toHaveCount(4);
  const box = (await list.boundingBox())!;
  const floor = await page.evaluate(() => {
    const bar = document.querySelector("[data-bottom-bar]")?.getBoundingClientRect();
    return bar && bar.height > 0 ? bar.top : innerHeight;
  });
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(floor);
  await expect(list.getByRole("menuitem", { name: "FreeCAD macro" })).toBeInViewport();
});

test("#1663: a PDF export that fails says so, and the next one works", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the same export on a phone: desktop only");
  await page.route(/Inter-Regular.*\.ttf/, (r) => r.abort());
  await build(page);
  const cut = await cutList(page);
  const save = async () => {
    await cut.getByRole("button", { name: "Export" }).click();
    await page.getByRole("menuitem", { name: "Cut list only (PDF)" }).click();
  };
  await save();
  await expect(page.getByRole("status").filter({ hasText: "Couldn't make the PDF. Try again." })).toBeVisible();
  await page.unroute(/Inter-Regular.*\.ttf/);
  const pdf = page.waitForEvent("download");
  await save();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
});
