import { expect, test, type Page } from "@playwright/test";
import { openSystem, pickView, settled, start } from "./nav.ts";

/**
 * Datasheet curves from the database (#1085): a 2-way whose tweeter is an SB Acoustics dome with
 * traced curves. The tweeter gets them without a file being loaded; a link carries only their
 * reference and fetches them on open.
 */
const TWEETER = "sb-acoustics/sb26st-c000-5";

/**
 * The tests run without the built database (CI's UI job): serve the index row, the brand file and
 * the curves file from the tweeter's repository entry, as the bundle would.
 */
async function serveDatabase(page: Page) {
  const { readFileSync } = await import("node:fs");
  const { tracedHash, curvesFile } = await import("../../db-tools/src/tracedHash.ts");
  const rec = JSON.parse(readFileSync(new URL(`../../../drivers/${TWEETER}.json`, import.meta.url), "utf8"));
  const hash = tracedHash(rec.traced);
  const row = { id: TWEETER, brand: rec.brand, model: rec.model, type: rec.type, ohms: rec.nominal_ohms, size_in: rec.size_in, fs: rec.ts.fs, sd_cm2: rec.ts.sd_cm2, curves: { hash, has: ["frd", "zma"] } };
  const index = { generated: "test", brands: {}, drivers: [row], filesOnly: [], passiveRadiators: [] };
  const { traced, ...rest } = rec;
  const shard = { drivers: { [TWEETER]: { ...rest, traced: { url: traced.url, page: traced.page, retrieved: traced.retrieved, hash } } }, passiveRadiators: {} };
  await page.context().route("**/db/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(index) }));
  await page.context().route(`**/db/${TWEETER.split("/")[0]}.json*`, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(shard) }));
  await page.context().route("**/db/curves/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(curvesFile(rec.traced)) }));
}

async function twoWayWithTweeter(page: Page) {
  await serveDatabase(page);
  const { DEFAULT_STATE, encodeStateShort } = await import("../src/state.ts");
  const { addWay } = await import("../src/speaker.ts");
  const { driverFromRecord } = await import("../src/library.ts");
  const { newWayFields } = await import("../src/newWayFields.ts");
  // The entry from the repository (the app's own copy is served under its base path).
  const { readFileSync } = await import("node:fs");
  const rec = JSON.parse(readFileSync(new URL(`../../../drivers/${TWEETER}.json`, import.meta.url), "utf8"));
  const d = driverFromRecord(TWEETER, rec);
  const r = addWay(DEFAULT_STATE, "tweeter", newWayFields(DEFAULT_STATE, d, "none", 1));
  if (typeof r === "string") throw new Error(r);
  return { state: r.state, encode: encodeStateShort };
}

async function openTweeterSource(page: Page) {
  await openSystem(page, "Ways");
  await settled(page);
  await page.locator("#panel-system .xo-way").nth(1).getByRole("button", { name: /^Response:/ }).click();
  const sheet = page.getByRole("dialog", { name: /response data/ });
  await sheet.waitFor();
  return sheet;
}

test("a tweeter picked from the database plays its traced datasheet curves", async ({ page }) => {
  const { state, encode } = await twoWayWithTweeter(page);
  const curves = page.waitForRequest((r) => r.url().includes(`/db/curves/${TWEETER}.`));
  await start(page, "/app/#" + (await encode(state)));
  await curves;
  const sheet = await openTweeterSource(page);
  await expect(sheet.getByRole("radio", { name: /Datasheet/ })).toBeChecked();
  await expect(sheet.getByText(/^Traced from the SB26ST-C000-5 datasheet/)).toBeVisible();
  await expect(sheet.getByText("Traced from the same datasheet")).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Datasheet" })).toBeVisible();
  // The note under the curves is as tall as its text (#1823): it shrank in a full sheet.
  const note = sheet.locator(".ui-notice", { hasText: "Traced from the datasheet" });
  expect(await note.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  const on = sheet.getByRole("button", { name: /^Measured on/ }).or(sheet.getByRole("combobox", { name: /^Measured on/ })).first();
  const measuredOn = (await on.textContent())!;
  expect(measuredOn).not.toContain("This speaker");
  // Measured starts empty (#1253 item 3): the traced curves stay with Datasheet.
  await sheet.getByRole("radio", { name: /Measured/ }).check();
  await expect(sheet.getByText(/^Traced from/)).toHaveCount(0);
  await expect(sheet.getByText("Datasheet curves", { exact: true })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Use this" })).toBeDisabled();
  await sheet.getByRole("radio", { name: /Datasheet/ }).check();
  await expect(sheet.getByText(/^Traced from the SB26ST-C000-5 datasheet/)).toBeVisible();
  // With what they were measured on (#1660): it stayed at "This speaker".
  await expect(on).toHaveText(measuredOn);
});

test("a link names the curves by reference and fetches them on open", async ({ page, browser }) => {
  // Two browsers, each loading the app and the database: over the usual 30 s on a loaded runner (#1203).
  test.slow();
  const { state, encode } = await twoWayWithTweeter(page);
  // The app's own state after the curves arrived, as its short link: the curves' reference only.
  await start(page, "/app/#" + (await encode(state)));
  await openTweeterSource(page);
  const link = await page.evaluate(() => location.hash);
  expect(link.length).toBeLessThan(1500);
  // A fresh browser opens it: the curves come from the database again.
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const other = await ctx.newPage();
  await serveDatabase(other);
  const fetched = other.waitForRequest((r) => r.url().includes(`/db/curves/${TWEETER}.`));
  await start(other, "/app/" + link);
  await fetched;
  const sheet = await openTweeterSource(other);
  await expect(sheet.getByText(/^Traced from the SB26ST-C000-5 datasheet/)).toBeVisible();
  // The curves arriving is not a change of the person's: the "opened from a link" note stays (#1437).
  await other.keyboard.press("Escape");
  await pickView(other, 0);
  await expect(other.getByText("You opened a design from a link.")).toHaveCount(1);
  await ctx.close();
});
