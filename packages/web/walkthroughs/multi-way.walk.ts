import { isPhone, open, speakerTab, test } from "./kit.ts";
import { openAddWaySheet } from "../e2e/nav.ts";

/**
 * #811 "Multi-way on the dev preview": from the one-driver demo, add a tweeter way as a person
 * would, apply the crossover starting point, then look at System's sum and the spinorama.
 */
test("add a tweeter, crossover starting point, System sum and spinorama", async ({ page, walk }) => {
  const item = "#811: Multi-way on the dev preview";
  await open(page);
  await walk.step("One-driver demo", "The app open on the demo woofer: Speaker bar with one way and an Add button, charts drawn, no error toast", { item: "#811: One driver: the Speaker bar" });

  await openAddWaySheet(page);
  const sheet = page.locator("dialog.add-way");
  await sheet.waitFor();
  await walk.step("Add a way sheet", "Sheet titled Add a way: role cards (tweeter, mid…), Cancel and Next", { item, of: sheet });

  await sheet.getByRole("radio", { name: /Tweeter/ }).first().check({ force: true });
  await sheet.getByRole("button", { name: "Next" }).click();
  await walk.step("Add a tweeter, step 2", "Sheet titled Add a tweeter: a Driver chooser, Box for this way, Drivers in this way, Back and a disabled Add tweeter button", { item, of: sheet });
  await sheet.getByRole("button", { name: /Choose a tweeter/ }).click();
  const db = page.getByRole("dialog", { name: /drivers/ }).last();
  await db.locator("tbody tr").first().waitFor();
  await walk.step("Tweeter picker", "Driver table of tweeters only, best fit first, readable columns, a search box", { item });
  // In the Add a way sheet one click picks the tweeter and closes the table.
  await db.locator("tbody tr").first().click();
  await walk.step("Tweeter picked", "The sheet shows the picked tweeter's model and brand; the Add tweeter button is enabled", { item, of: sheet });
  await sheet.getByRole("button", { name: /^Add / }).click();
  await sheet.waitFor({ state: "hidden" });
  await walk.step("Tweeter way added", "Speaker bar has Woofer and Tweeter tabs plus System; the tweeter's view is open with its charts", { item });

  await speakerTab(page, "System");
  await page.getByRole("tab", { name: /^\s*Ways\s*$/ }).locator("visible=true").first().click();
  await walk.step("System before the starting point", "System › Ways: a section per way; the tweeter says it has no crossover yet and offers the starting point", { item, full: !isPhone(page) });

  await page.getByRole("button", { name: /Apply starting point/ }).first().click();
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  await walk.step("Starting point applied", "Each way has crossover parts (woofer low-pass, tweeter high-pass) with values; a crossover point near 2–3 kHz", { item, full: !isPhone(page) });

  const charts = page.getByRole("tablist", { name: "Controls" }).getByRole("tab", { name: "Charts" });
  if (await charts.isVisible()) await charts.click();
  const sum = page.locator('figure[data-chart="system-spl"]').locator("visible=true").first();
  await sum.locator("svg[role=img]").waitFor();
  await sum.scrollIntoViewIfNeeded();
  await walk.step("System sum", "Response chart with a summed curve plus each way; the sum is smooth through the crossover (no deep notch), legend readable", { item, of: sum });

  const spin = page.locator('figure[data-chart="system-spin"]').locator("visible=true").first();
  await spin.locator("svg[role=img]").waitFor();
  await spin.scrollIntoViewIfNeeded();
  await walk.step("Spinorama", "Spinorama: on-axis, listening window, early reflections, sound power and DI curves, all drawn and labelled", { item, of: spin });

  const dir = page.locator('figure[data-chart="system-dir-hor"]').locator("visible=true").first();
  if (await dir.count()) {
    await dir.scrollIntoViewIfNeeded();
    await walk.step("Directivity", "Horizontal directivity map or curves drawn, narrowing toward high frequencies", { item, of: dir });
  }
});

/** #811: the 768 px tablet layout. */
test("768 px window is the tablet layout", async ({ page, walk }) => {
  test.skip(isPhone(page), "desktop only");
  await page.setViewportSize({ width: 768, height: 900 });
  await open(page);
  await walk.step("768 px", "A tablet layout: controls and charts arranged for the width, not a stretched phone layout; nothing cut off on the right", { item: "#811: Window at 768 px" });
});

/** #811: header logo, toast and the Share / Open / Export sheets. */
test("header logo, Share, Open and Export sheets", async ({ page, walk }) => {
  await open(page);
  for (const name of ["Share", "Open", "Export"]) {
    const btn = page.getByRole("button", { name: new RegExp(`^${name}`) }).locator("visible=true").first();
    if (!(await btn.count())) {
      await page.getByRole("button", { name: /Menu/ }).locator("visible=true").first().click();
      await page.getByRole("menuitem", { name: new RegExp(name) }).first().click();
    } else await btn.click();
    const sheet = page.getByRole("dialog").filter({ visible: true }).last();
    await sheet.waitFor();
    await walk.step(`${name} sheet`, `The ${name} sheet: clear title, its options readable and aligned, a close button`, { item: "#811: Toast, Share / Open / Export sheets" });
    await page.keyboard.press("Escape");
  }
  await page.locator("header.top .title").click();
  await walk.step("Header logo", "Start a new project opens (driver start or a choice of how to start)", { item: "#811: Header logo and name" });
});
