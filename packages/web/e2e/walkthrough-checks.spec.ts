import { expect, test } from "@playwright/test";
import { readPage } from "../scripts/walkthroughChecks.ts";

// The walkthrough's cut-off text check (`readPage`), on hand-made pages (#1468, from #1455 nits 1 and 2).

const box = "width:80px;overflow:hidden;white-space:nowrap;font:14px sans-serif";

test("a box whose own text fits is not flagged because a child is wider", async ({ page }) => {
  await page.setContent(`<div id="a" style="${box}">Port<div style="width:400px;height:4px"></div></div>`);
  expect((await page.evaluate(readPage, null)).clipped).toEqual([]);
});

test("a box whose own text runs past its edge is flagged", async ({ page }) => {
  await page.setContent(`<div style="${box}">A label far too long for its box</div>`);
  expect((await page.evaluate(readPage, null)).clipped).toEqual(["A label far too long for its box"]);
});

test("the shot element itself is checked, not only what is inside it", async ({ page }) => {
  await page.setContent(`<div id="shot" style="${box}">A label far too long for its box</div>`);
  const facts = await page.locator("#shot").evaluate(readPage);
  expect(facts.clipped).toEqual(["A label far too long for its box"]);
});

test("text in an inline child that runs past the box's edge is flagged (#1468, from #1504 nit 2)", async ({ page }) => {
  await page.setContent(`<div style="${box}">Label: <b>far too long for its box</b></div>`);
  expect((await page.evaluate(readPage, null)).clipped).toEqual(["Label: far too long for its box"]);
});

test("an inline child that fits is not flagged", async ({ page }) => {
  await page.setContent(`<div style="${box}">Port <b>5</b></div>`);
  expect((await page.evaluate(readPage, null)).clipped).toEqual([]);
});
