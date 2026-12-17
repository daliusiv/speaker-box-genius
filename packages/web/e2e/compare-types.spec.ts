import { expect, test, type Locator, type Page } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

/** Compare types opens its results in a window (#1406): a table with bars on wider screens, a card per type on a phone, Apply on each. */
test.setTimeout(90_000);

const TYPES = ["Classic TL", "TQWT", "Offset TL", "MLTL", "Front horn"];

async function openWindow(page: Page): Promise<{ card: Locator; dialog: Locator }> {
  const card = await SURFACES["boxes-line"]!.open(page);
  await card.getByRole("button", { name: "Compare types" }).click();
  return { card, dialog: page.getByRole("dialog", { name: "Compare types" }) };
}

const done = (dialog: Locator) => expect(dialog.getByText("Starting points from the presets")).toBeVisible({ timeout: 60_000 });

test("Compare types opens a window and fills it", async ({ page }) => {
  const { card, dialog } = await openWindow(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Select a simulation preset as a starting point")).toBeVisible();
  await done(dialog);
  for (const t of TYPES) await expect(dialog.getByText(t, { exact: true }).first()).toBeVisible();
  // The card itself (the dialog is rendered inside it) shows nothing of the comparison.
  await expect(card.locator("table:not(dialog *)").filter({ has: page.getByRole("columnheader", { name: "Type" }) })).toHaveCount(0);
  await expect(card.locator("button:not(dialog *)", { hasText: /^Use$/ })).toHaveCount(0);
  await expect(card.locator(":not(dialog *)", { hasText: /^Starting points from the presets/ })).toHaveCount(0);
});

test("Desktop: a table with the four column titles and a bar per value", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "the phone shows cards");
  const { dialog } = await openWindow(page);
  await done(dialog);
  for (const h of ["F3", "Cabinet size", "Ripple", "Cone excursion"]) await expect(dialog.getByRole("columnheader", { name: h })).toBeVisible();
  const rows = dialog.locator("tbody tr").filter({ has: page.getByRole("button", { name: /^Apply / }) });
  expect(await rows.count()).toBeGreaterThan(0);
  for (const r of await rows.all()) await expect(r.locator(".ui-meter")).toHaveCount(4);
  for (const t of ["Deepest", "Smallest", "Smoothest"]) await expect(dialog.locator(".ui-chip", { hasText: t })).toHaveCount(1);
});

test("Phone: a card per type with four boxes", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "desktop shows a table");
  const { dialog } = await openWindow(page);
  await done(dialog);
  await expect(dialog.locator(".ui-rowcard")).toHaveCount(5);
  await expect(dialog.locator(".ui-rowcard").first().locator("dt")).toHaveText(["F3", "Size", "Ripple", "Cone"]);
  await expect(dialog.locator("table")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("Apply uses the line and closes the window", async ({ page }) => {
  const { card, dialog } = await openWindow(page);
  const volume = card.locator(".ui-readout", { hasText: "Volume" }).locator("output");
  const before = await volume.textContent();
  await done(dialog);
  await dialog.getByRole("button", { name: "Apply TQWT" }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByRole("button", { name: /^Preset: / })).toHaveAccessibleName("Preset: Custom");
  await expect(volume).not.toHaveText(before!);
  await expect(card.getByRole("button", { name: "Compare types" })).toBeFocused();
});

test("Closing while it runs stops it; pressing again runs again", async ({ page }) => {
  const { card, dialog } = await openWindow(page);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(3000);
  await expect(dialog).toBeHidden();
  // A search still running would keep the button disabled.
  const button = card.getByRole("button", { name: "Compare types" });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[role=status], tbody tr, .ui-rowcard").first()).toBeVisible();
});

/**
 * Holds the search worker's messages so Stop always lands while the search runs (#1433): "first" lets the first
 * finished type through and drops the rest, "none" drops everything. Other workers are left alone.
 */
async function holdSearch(page: Page, pass: "first" | "none") {
  // A plain function, not a class: the script is sent to the page as text, so no transpiler helpers.
  await page.addInitScript((pass) => {
    const Real = window.Worker;
    const own = Object.getOwnPropertyDescriptor(Real.prototype, "onmessage")!;
    function Held(url: string | URL, opts?: WorkerOptions): Worker {
      const w = new Real(url, opts);
      if (!String(url).includes("searchWorker")) return w;
      Object.defineProperty(w, "onmessage", {
        get: () => own.get!.call(w),
        set: (f: ((e: MessageEvent) => void) | null) => {
          let types = 0;
          own.set!.call(
            w,
            f &&
              ((e: MessageEvent) => {
                const m = e.data as { type?: string; tick?: { step?: { kind?: string } } };
                if (pass !== "first" || types > 0) return;
                if (m.type === "tick" && m.tick?.step?.kind === "compare") types++;
                f.call(w, e);
              }),
          );
        },
      });
      return w;
    }
    Held.prototype = Real.prototype;
    window.Worker = Held as unknown as typeof Worker;
  }, pass);
}

test("Stop keeps the types done so far", async ({ page }) => {
  await holdSearch(page, "first");
  const { dialog } = await openWindow(page);
  await expect(dialog.getByText(TYPES[0]!, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  // The rest are held, so the search is still running when Stop is pressed.
  await dialog.getByRole("button", { name: "Stop" }).click();
  await done(dialog);
  await expect(dialog.getByRole("button", { name: /^Apply / })).toHaveCount(1);
  await expect(dialog).toBeVisible();
});

test("Stop before any type is done closes the window and goes back to the button", async ({ page }) => {
  await holdSearch(page, "none");
  const { card, dialog } = await openWindow(page);
  await dialog.getByRole("button", { name: "Stop" }).click();
  await expect(dialog).toBeHidden();
  const button = card.getByRole("button", { name: "Compare types" });
  await expect(button).toBeEnabled();
  await expect(button).toBeFocused();
});
