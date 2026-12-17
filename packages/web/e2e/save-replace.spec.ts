import { expect, test, type Page } from "@playwright/test";
import { SURFACES } from "./surfaces.ts";

const KEY = "speaker-box-genius.projects";

/** #1152: the name field filled with the name of another project's save. */
async function takenName(page: Page) {
  await SURFACES.export!.open(page);
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify([{ name: "Mine", savedAt: "2026-12-01T00:00:00.000Z", hash: "s=another" }])), KEY);
  const sheet = page.locator("dialog.export-window[open]");
  await sheet.getByRole("radio", { name: /Save in this browser/ }).click();
  await sheet.getByRole("textbox", { name: "Name" }).fill("Mine");
  return sheet;
}
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!)[0].hash as string, KEY);

test("Save in this browser: Enter on a taken name shows the question and leaves it open", async ({ page }) => {
  const sheet = await takenName(page);
  await sheet.getByRole("textbox", { name: "Name" }).press("Enter");
  const ask = page.getByRole("dialog", { name: "Replace “Mine”?" });
  await page.waitForTimeout(600); // past the double-tap guard: the question stays until it is answered
  await expect(ask).toBeVisible();
  expect(await saved(page)).toBe("s=another");
  await ask.getByRole("button", { name: "Replace" }).click();
  await expect(sheet).toBeHidden();
  expect(await saved(page)).not.toBe("s=another");
});

test("Save in this browser: a double tap on Save doesn't answer the question", async ({ page }) => {
  const sheet = await takenName(page);
  const b = (await sheet.getByRole("button", { name: "Save", exact: true }).boundingBox())!;
  const at = [b.x + b.width * 0.75, b.y + b.height / 2] as const; // on a phone, Replace opens here
  await page.mouse.click(...at);
  await page.waitForTimeout(120);
  await page.mouse.click(...at);
  await page.waitForTimeout(200);
  expect(await saved(page)).toBe("s=another");
});

const menu = async (page: Page, item: RegExp) => {
  await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
  await page.getByRole("menuitem", { name: item }).click();
};
const project = async (driverName: string, power: number) => {
  const { DEFAULT_STATE, encodeState } = await import("../src/state.ts");
  return encodeState({ ...DEFAULT_STATE, driverName, power });
};

/** Saves the project shown as `name`; true when the Replace question came up instead. */
async function saveAs(page: Page, name: string) {
  await menu(page, /Save & Export/);
  const sheet = page.locator("dialog.export-window[open]");
  await sheet.getByRole("radio", { name: /Save in this browser/ }).click();
  await sheet.getByRole("textbox", { name: "Name" }).fill(name);
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  const ask = page.getByRole("dialog", { name: `Replace “${name}”?` });
  await expect.poll(async () => (await ask.isVisible()) || !(await sheet.isVisible())).toBe(true);
  return ask.isVisible();
}

test("Save in this browser asks for a project that a link opened in the same tab, not after a reload", async ({ page }) => {
  await page.goto(`/app/#${await project("Project A", 41)}`);
  expect(await saveAs(page, "Alpha")).toBe(false);
  const a = await saved(page);
  await page.waitForTimeout(400); // the address follows
  await page.reload();
  expect(await saveAs(page, "Alpha")).toBe(false); // the same project
  await page.goto("about:blank");
  await page.goto(`/app/#${await project("Project B", 42)}`);
  expect(await saveAs(page, "Alpha")).toBe(true);
  expect(await saved(page)).toBe(a);
});

test("Save in this browser asks once Undo took the opened save away again", async ({ page }) => {
  await page.goto(`/app/#${await project("Project B", 42)}`);
  const a = await project("Project A", 41);
  await page.evaluate(([k, hash]) => localStorage.setItem(k!, JSON.stringify([{ name: "Alpha", savedAt: "2026-12-01T00:00:00.000Z", hash }])), [KEY, a]);
  await menu(page, /Open \/ Import/);
  await page.locator("dialog[open]").getByText("Alpha", { exact: true }).click();
  await page.getByText("Opened “Alpha”.").waitFor();
  await page.waitForTimeout(400); // the address follows
  await page.getByRole("button", { name: "Undo", exact: true }).locator("visible=true").last().click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("sbg.saved-as"))).toBe("null"); // B shows again
  expect(await saveAs(page, "Alpha")).toBe(true);
  expect(await saved(page)).toBe(a);
});
