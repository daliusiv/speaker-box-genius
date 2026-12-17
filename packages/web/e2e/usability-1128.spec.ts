import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { openBuild, openSystem, settled, start, pickView, openAddWaySheet } from "./nav.ts";

// A 3-way: woofer, mid, tweeter (no box).
const THREE_WAY = "#z=pZPNjpswFIVfJbprx7WNyUy8y2S66Gb6M4suqgoZcBJrADO2AxlFvHtlSICJqlZqd8b3-Pr4foczNCA4gtzqRtkHK6scBHw8ybIu1GJzzLUBBLVplQVBEaRytysUiDOYCoS3R9UhaExxLPvNVuf-kGQlCE7xCsFB6f3B9xsxQ5Cr-lpe4XsEuZal8srOTnhTfx-bsGHjcTwWUcy60MfpfeVA_DiDDoZzCghedG_eKVmoHBBUMpiC5-G7Q1ctm7SNqvxc-8VY_04bTdraznTSOd2ohZW5lt5YB91PBK5W8iUM6gytfJvZa4M9a8LgoDVmp-x0RRtNtVIHL9lBlqmyn6rh5KRkk9K3Kgyuv9b4g7LDbQPGp8vDHxabzByd15lbPD_QeLvZRmTJ4Rb3XDgWP1u918GCS5fyWv3gUhpnMru08S68dedARAzHCF5LB4LjFUXwqhwIgiOO4NUPS4qgkS4pQDCCGQKrQESYInB5kpUMxD1DUJYu2YOgFEcI0qJv1yEoVFIeQhfKEJxKeUrKkCkEtUpaEDH5t1AgaNJgKMYcQW2VUx4EfPXZguA7cteP93fpputgb5ZuxsNDpnwziu9u8j2ceZfv8Jh3-aY8jHEA8KhdHbwRzKIuhOBPcNn62-Nmu9wS8t-A2drmMltm11YT5BUhF8Ys8LsgXo-EV3wkTDBhhPML5AnxOvzjF8YE83hgzDCfMybxjDHBbMRMyd8463Ri_GQWqTndMLydLaFdEBTaeVXpat9rtPOyylQSQCI49WiqY1EgeBvXXdf9Ag";

// Small items from the 5 Dec usability session (#1128).

/** A saved PDF's text and the names of the fonts that text is set in. */
async function pdfText(path: string): Promise<{ text: string; fonts: string[] }> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(readFileSync(path)) }).promise;
  let text = "";
  const fonts = new Set<string>();
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    await page.getOperatorList(); // loads the page's fonts
    for (const item of (await page.getTextContent()).items) {
      if (!("str" in item) || !item.str.trim()) continue;
      text += item.str + "\n";
      fonts.add((page.commonObjs.get(item.fontName) as { name: string }).name);
    }
  }
  return { text, fonts: [...fonts] };
}

test("#1128 line 2: Add a way's 'Usual' chip is on 'In the cabinet' for a mid, not for a tweeter", async ({ page }) => {
  await start(page);
  await openAddWaySheet(page);
  // Two steps (#1396): the type on step 1, the box on step 2.
  const sheet = page.locator("dialog.add-way");
  const roles = sheet.getByRole("group", { name: "What it does" });
  const cabinet = sheet.getByRole("group", { name: "Box for this way" }).locator(".ui-radio-card", { hasText: "In the cabinet" });
  const next = sheet.getByRole("button", { name: "Next" });
  const back = sheet.getByRole("button", { name: "Back" });
  await roles.getByRole("radio", { name: /Midrange/ }).check();
  await next.click();
  await expect(cabinet.locator(".ui-radio-card-aside")).toHaveText("Usual");
  await back.click();
  await roles.getByRole("radio", { name: /^Tweeter/ }).check();
  await next.click();
  await expect(cabinet).toBeVisible();
  await expect(cabinet.locator(".ui-radio-card-aside")).toHaveCount(0);
  await back.click();
  await roles.getByRole("radio", { name: /Super-tweeter/ }).check();
  await next.click();
  await expect(cabinet.locator(".ui-radio-card-aside")).toHaveCount(0);
  await back.click();
});

test("#1128 line 4: System shows loading cards in its charts' places until its charts arrive", async ({ page }) => {
  // A three-way's System: slow on a busy runner (#957).
  test.slow();
  // Hold System's charts code back, as on a slow first load (the app prefetches it after its first draw).
  let release = () => {};
  const held = new Promise<void>((ok) => (release = ok));
  await page.route(/SystemView/, async (r) => {
    await held;
    await r.continue();
  });
  await start(page, "/app/" + THREE_WAY);
  await pickView(page, "System");
  await settled(page);
  const loading = page.locator(".system-loading");
  // The default slots less the off-axis ones: schematic, response, delay, filter, impedance.
  await expect(loading.locator(".ui-card")).toHaveCount(5);
  await expect(loading.locator("progress.lib-loading")).toHaveCount(5);
  await expect(loading.locator(".ui-card").first()).toContainText("Working out the speaker (a few seconds)…");
  release();
  await expect(page.locator("figure.chart[data-chart='system-spl']")).toBeVisible();
  await expect(loading).toHaveCount(0);
});

test("#1128 line 5: Save & Export's Build group runs Build's and Parts' own exports", async ({ page }) => {
  // A three-way's System and Build, and five exports.
  test.setTimeout(180_000);
  await start(page, "/app/" + THREE_WAY);
  const exportWindow = async () => {
    await page.locator("header").getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /Save & Export/ }).click();
    const d = page.locator("dialog[open]").last();
    await expect(d).toBeVisible();
    return d;
  };
  const go = (d: ReturnType<typeof page.locator>, name: string) => d.getByRole("group", { name: "Build" }).getByRole("radio", { name }).click();
  const items = (d: ReturnType<typeof page.locator>) => d.getByRole("group", { name: "Build" }).getByRole("radio");
  // No crossover parts yet: no parts list.
  let d = await exportWindow();
  await expect(items(d)).toHaveText(["Workshop packPDF", "Cut listPDF", "FreeCAD macro.FCMacro"]);
  await d.getByRole("button", { name: "Close", exact: true }).click();
  await openSystem(page, "Ways");
  await page.getByRole("button", { name: /Apply starting point/ }).click();
  await settled(page);
  d = await exportWindow();
  await expect(items(d)).toHaveText(["Workshop packPDF", "Cut listPDF", "Parts list.csv", "FreeCAD macro.FCMacro"]);

  // The parts list: System › Parts' file.
  await go(d, "Parts list");
  const parts = page.waitForEvent("download");
  await d.getByRole("button", { name: "Download" }).click();
  expect((await parts).suggestedFilename()).toBe("crossover-parts.csv");

  // The FreeCAD macro: Build's, without Build open.
  d = await exportWindow();
  await go(d, "FreeCAD macro");
  const macro = page.waitForEvent("download");
  await d.getByRole("button", { name: "Download" }).click();
  expect((await macro).suggestedFilename()).toMatch(/\.FCMacro$/);

  // The cut list, from the tweeter's screens: a .pdf of Build's own sheet (#1252).
  await pickView(page, /Tweeter/);
  await settled(page);
  d = await exportWindow();
  await go(d, "Cut list");
  const cutPdf = page.waitForEvent("download");
  await d.getByRole("button", { name: "Download" }).click();
  expect((await cutPdf).suggestedFilename()).toMatch(/3-way\.pdf$/);
  await expect(page.locator("#print-root .cut-table").first()).toBeAttached();
  await expect(page.locator("#print-root .workshop-pack")).toHaveCount(0);

  // The workshop pack: its pages before the cut list.
  d = await exportWindow();
  await go(d, "Workshop pack");
  const packPdf = page.waitForEvent("download");
  await d.getByRole("button", { name: "Download" }).click();
  const pack = await packPdf;
  expect(pack.suggestedFilename()).toMatch(/ workshop pack\.pdf$/);
  // The drawings' labels are in Inter too: a weight the PDF doesn't have falls back to Times, where Ω prints as ©.
  const { text, fonts } = await pdfText((await pack.path())!);
  expect(text).toContain("Ω");
  expect(text).not.toContain("©");
  expect(fonts.filter((f) => !/Inter/.test(f))).toEqual([]);
  await expect(page.locator("#print-root .workshop-pack")).toHaveCount(1);
  await expect(page.locator("#print-root .cut-table").first()).toBeAttached();

  // With Build open: its own cut list is saved, each time asked.
  await openBuild(page);
  for (let n = 0; n < 2; n++) {
    d = await exportWindow();
    await go(d, "Cut list");
    const again = page.waitForEvent("download");
    await d.getByRole("button", { name: "Download" }).click();
    expect((await again).suggestedFilename()).toMatch(/\.pdf$/);
  }
});

test("#1128 line 3: a tweeter's Response chart has no Edit; the woofer's has", async ({ page }) => {
  await start(page, "/app/" + THREE_WAY);
  await pickView(page, /Woofer/);
  await settled(page);
  await expect(page.locator(".chart-edit").first()).toBeVisible();
  await pickView(page, /Tweeter/);
  await settled(page);
  await expect(page.locator("figure.chart").first()).toBeVisible();
  await expect(page.locator(".chart-edit")).toHaveCount(0);
});

test("#1128 line 1: with a port that can't fit, Checks' card grades the drive only", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the Boxes panel sits beside the charts on desktop");
  // The demo at its start drive: nothing over a drive limit.
  await page.goto("/app/");
  await page.getByText("Explore the live demo project").click();
  await page.locator('figure[data-chart="response"] svg[role=img]').waitFor();
  await page.getByRole("tab", { name: /Boxes/ }).first().click();
  const card = page.locator('#panel-boxes .bx-card[data-kind="vented"]');
  await card.getByText("Port", { exact: true }).click();
  const length = card.getByLabel("Length");
  await length.fill("150");
  await length.press("Enter");
  await page.locator(".speaker-bar .ck-badge").click();
  const panel = page.getByRole("complementary", { name: "Checks" });
  const row = panel.locator(".ck-row[data-tone=over]", { hasText: "Port can't fit in this box" });
  await expect(row).toHaveCount(1);
  const fix = panel.locator(".ck-fix");
  await expect(fix.locator(".k")).toHaveText("Drive");
  await expect(fix.locator(".h")).toHaveText("No drive limit is passed");
  // The port fitted: no red row left, the card is all clear again.
  await row.locator(".ck-line").click();
  await row.getByRole("button", { name: "Fit a port for this tuning" }).click();
  await expect(row).toHaveCount(0);
  await expect(fix.locator(".k")).toHaveText("All clear");
  await expect(fix.locator(".h")).toHaveText("Nothing over a limit");
});
