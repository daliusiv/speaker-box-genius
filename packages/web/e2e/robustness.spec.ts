import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openSystem, pickView, start } from "./nav.ts";

const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

/**
 * Parts of the app that load on their own (the Save & Export window, the chart worker) failing to
 * load must not take the page down or freeze the numbers (web app audit, 7 Dec).
 */

test("Robustness: the Save & Export window's code failing to load leaves the app working", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  // As if this tab had just reloaded for a missing file, so a second failure is not retried by reloading.
  await page.addInitScript(() => sessionStorage.setItem("sbg-chunk-reload", String(Date.now())));
  await page.route(/ExportWindow[^/]*\.(js|tsx)(\?.*)?$/, (r) => r.abort());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: "Close" }).click();
  // Before: the whole page went blank once the closed window's code failed to load.
  await expect(page.getByRole("button", { name: "Share" }).first()).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.getByRole("button", { name: "Share" }).first()).toBeVisible();
});

test("Robustness: an XSim file whose importer can't load says it couldn't be read", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await page.addInitScript(() => sessionStorage.setItem("sbg-chunk-reload", String(Date.now())));
  await page.route(/(formats\/xsim\.ts|assets\/xsim-[^/]*\.js)(\?.*)?$/, (r) => r.abort());
  await start(page);
  await page.getByRole("button", { name: "Menu", exact: true }).locator("visible=true").first().click();
  await page.getByRole("menuitem", { name: /Open \/ Import/ }).click();
  const buffer = readFileSync(new URL("../test/fixtures/xsim4-2way.dxo", import.meta.url));
  await page.locator("dialog.open-window input[type=file]").setInputFiles({ name: "xsim4-2way.dxo", mimeType: "application/octet-stream", buffer });
  await expect(page.getByText("xsim4-2way.dxo: couldn't be read as an XSim design.")).toBeVisible();
});

test("Robustness: with the chart worker's file unavailable, a new power still reaches the numbers", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await page.route(/designsWorker[^/]*\.(js|ts)(\?.*)?$/, (r) => r.abort());
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: "Close" }).click();
  const row = page.locator(".summary-scroll tbody tr").first();
  await expect(row).toBeVisible();
  const before = await row.innerText();
  await page.locator('input[type="range"]:visible').first().evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, el.max);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // Before: the charts and table kept the first result for the whole visit.
  await expect.poll(() => row.innerText()).not.toBe(before);
});

test("Links: a link that can't be read, pasted into an open tab, says so and leaves the project as it is (#1214)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: "Close" }).click();
  const boxes = page.locator(".bx-list");
  const before = await boxes.innerText();
  // As pasting a damaged link into the address bar of the open tab: a hashchange.
  await page.evaluate(() => {
    location.hash = "#z=not-a-project";
  });
  await expect(page.getByText("This link couldn't be opened. It may be damaged or from a newer version.")).toBeVisible();
  await expect(page.getByText("Opened the design from the link.")).toHaveCount(0);
  expect(await boxes.innerText()).toBe(before);
});

test("Links: a damaged link pasted while the app writes its own link still says it couldn't be opened (#1316)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await page.goto("/app/");
  await page.getByRole("dialog", { name: "Start a new project" }).getByRole("button", { name: "Close" }).click();
  const boxes = page.locator(".bx-list");
  const before = await boxes.innerText();
  await page.waitForFunction(() => location.hash.length > 1); // the app's own link is in the address
  // The paste, then the app's own link write (replaceState) landing before the hashchange is handled,
  // as happens under load: the address then shows the project's own link again.
  await page.evaluate(() => {
    const own = location.hash;
    location.hash = "#z=not-a-project";
    history.replaceState(null, "", own);
  });
  await expect(page.getByText("This link couldn't be opened. It may be damaged or from a newer version.")).toBeVisible();
  await expect(page.getByText("Opened the design from the link.")).toHaveCount(0);
  expect(await boxes.innerText()).toBe(before);
});

test("Links: opening the app with a link that can't be read shows the toast, not the \"You opened a design from a link\" note (#1187)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await page.goto("/app/#z=not-a-project");
  await expect(page.getByText("This link couldn't be opened. It may be damaged or from a newer version.")).toBeVisible();
  await expect(page.getByText("You opened a design from a link.")).toHaveCount(0);
});

test("Links: the \"You opened a design from a link\" note closes by itself on the first change, so it doesn't follow you onto an added way", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await start(page, "/app/" + TWO_WAY);
  const note = page.getByText("You opened a design from a link.");
  await expect(note).toBeVisible();
  // Before: it stayed until Close, so adding a tweeter took it onto the tweeter's charts.
  await openSystem(page);
  await page.getByRole("button", { name: /Apply starting point/ }).click();
  await pickView(page, 0);
  await expect(page.locator(".bx-list")).toBeVisible();
  await expect(note).toHaveCount(0);
});

test("Robustness: a view whose code can't load shows a notice with Try again, and the rest of the app keeps working (#1211)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  await page.addInitScript(() => sessionStorage.setItem("sbg-chunk-reload", String(Date.now())));
  let block = true;
  await page.route(/SettingsPanel[^/]*\.(js|tsx)(\?.*)?$/, (r) => (block ? r.abort() : r.continue()));
  await start(page);
  await openSystem(page, "Settings");
  const notice = page.locator("#panel-settings .ui-notice", { hasText: "This part couldn't load." });
  // Before: the whole page went blank.
  await expect(notice).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" }).first()).toBeVisible();
  block = false;
  await notice.getByRole("button", { name: "Try again" }).click();
  // Chrome keeps the failed file failed: Try again loads it under a fresh address (lazyChunk).
  await expect(page.locator("#panel-settings .ui-section").first()).toBeVisible({ timeout: 15_000 });
  await expect(notice).toHaveCount(0);
});

test("Robustness: an error anywhere in the app shows Reload instead of a blank page (#1211)", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "same on a phone: desktop only");
  // Any render error that reaches the top: here the app's layout query (phone or desktop) throws while it renders.
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => {
      if (q.includes("max-width")) throw new Error("test: an error while the app renders");
      return real(q);
    };
  });
  await page.goto("/app/");
  const fallback = page.locator(".app-fallback");
  await expect(fallback).toContainText("Something went wrong. Your project is kept in Recent.");
  await expect(fallback.getByRole("button", { name: "Reload" })).toBeVisible();
});
