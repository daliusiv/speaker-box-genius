import { expect, test, type Locator } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

/** Find best line's result as a framed block with value rows, and Stuffing › Fit to a measured impedance sweep in the kit's layout (#1411). */
test.setTimeout(120_000);

const readNum = async (l: Locator) => parseFloat(((await l.textContent()) ?? "").replace(/[^\d.\-]/g, ""));

test("Find best line shows a framed result with value rows", async ({ page }) => {
  const card = await SURFACES["boxes-line"]!.open(page);
  await card.getByRole("button", { name: "Find best line" }).click();
  await page.getByRole("menuitem", { name: /^Smoothest/ }).click();
  const frame = card.locator(".line-best-result");
  const none = card.getByText("No combination gave a usable response");
  await expect(frame.or(none)).toBeVisible({ timeout: 90_000 });
  expect(await none.count(), "the search found no usable line for the default driver").toBe(0);
  await expect(card.locator(".ui-frame.line-best-result")).toBeVisible();
  const heading = frame.getByRole("heading", { level: 4 });
  await expect(heading).toHaveText(/^(Smoothest line|Already about as smooth)/);
  await expect(frame.locator(".ui-subheading-row").getByRole("button", { name: "Use it" })).toBeVisible();
  for (const label of ["Stuffing", "F3", "Ripple"]) await expect(frame.locator(".ui-readout", { hasText: label })).toHaveCount(1);
  await expect(frame.getByText(/^\d+ tried\. The length is retuned to \d+(\.\d+)? Hz when used\.$/)).toBeVisible();
  await expect(card.getByText("Closest:")).toHaveCount(0);
});

test("Use it still applies the result", async ({ page }) => {
  const card = await SURFACES["boxes-line"]!.open(page);
  await card.getByRole("button", { name: "Find best line" }).click();
  await page.getByRole("menuitem", { name: /^Smoothest/ }).click();
  const frame = card.locator(".line-best-result");
  await expect(frame).toBeVisible({ timeout: 90_000 });
  const driverRow = frame.locator(".ui-readout", { hasText: "Driver" }).locator("output");
  const where = (await driverRow.textContent())?.trim() ?? "";
  const pct = where.startsWith("At the closed end") ? 0 : parseFloat(where);
  await frame.getByRole("button", { name: "Use it" }).click();
  await expect(frame).toBeHidden();
  await expect(card.getByText("Couldn't")).toHaveCount(0);
  const at = await card.getByLabel("Driver at").inputValue();
  const length = await readNum(card.locator(".ui-readout", { hasText: "Length" }).first().locator("output"));
  expect(Math.abs((parseFloat(at) / length) * 100 - pct)).toBeLessThanOrEqual(1);
});

test("Stuffing fit: one full-width Load button and the line of text", async ({ page }) => {
  const card = await SURFACES["boxes-stuffing"]!.open(page);
  const fold = card.locator("details", { hasText: "Fit to a measured impedance sweep" }).last();
  await fold.locator("summary").first().click();
  await expect(fold.getByText("the fit finds the volume the box acts as and its Qa.")).toBeVisible();
  const load = fold.getByRole("button", { name: "Load a sweep (.zma)" });
  const box = await load.boundingBox();
  const tools = await fold.locator(".fit-tools").boundingBox();
  expect(Math.abs(box!.width - tools!.width)).toBeLessThanOrEqual(2);
  await expect(fold.getByRole("button", { name: "Fit", exact: true })).toHaveCount(0);
});

test("Stuffing fit: with a sweep, Fit and Load side by side; the result has a title row", async ({ page }) => {
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const { sweep } = await import("../test/helpers/sweep.ts");
  const sealed = DEFAULT_STATE.designs.find((d) => d.kind === "sealed")!;
  const m = sweep(DEFAULT_STATE, sealed, 23, 18);
  const zma = m.f.map((f, i) => `${f.toFixed(3)} ${m.v[i]!.toFixed(4)} 0`).join("\n");

  const card = await SURFACES["boxes-stuffing"]!.open(page);
  const fold = card.locator("details", { hasText: "Fit to a measured impedance sweep" }).last();
  await fold.locator("summary").first().click();
  await fold.locator("input[type=file]").setInputFiles({ name: "box.zma", mimeType: "text/plain", buffer: Buffer.from(zma) });
  const fit = fold.getByRole("button", { name: "Fit", exact: true });
  const load = fold.getByRole("button", { name: "Load .zma" });
  await expect(fit).toBeVisible();
  const a = (await fit.boundingBox())!;
  const b = (await load.boundingBox())!;
  expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  const remove = fold.getByRole("button", { name: /^Remove / });
  expect((await remove.boundingBox())!.x).toBeGreaterThan(b.x);
  await expect(fold.getByRole("heading", { name: "Fitted values" })).toBeVisible({ timeout: 60_000 });
  const row = fold.locator(".ui-subheading-row", { hasText: "Fitted values" });
  const anyway = fold.getByRole("button", { name: "Use them anyway" });
  if ((await anyway.count()) > 0) await expect(fold.getByRole("button", { name: "Use these values" })).toHaveCount(0);
  else await expect(row.getByRole("button", { name: "Use these values" })).toBeVisible();
});
