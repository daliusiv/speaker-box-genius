import { expect, test } from "@playwright/test";
import { openBuild, phoneBar, start } from "./nav.ts";

// The demo woofer + an SB29RDAC tweeter, no crossover yet.
const TWO_WAY = "#z=fVLBjtowEP2V6J0HGkJAwjfY7XVbdY8Vipx4AGvjONgmoUL598phaWgPvXlm3ryZ98Y3dBA5QTndsds52SgIfL1K09acbC9KWxBa27ODWBBKeTjUDHGDbSCCu_BAUOz1sfEQP2_QsV8tQPjQI5dnWbMCoZGGIfB-jwd6YLMJ23ETnrHfrQt_YZcTtnVPOOm97jhxUmkZrPMY9gTfsvyIe9_Qy19P6_VxPWejDvTWHthNI_psqoWeOcTinmDDid2d4-7V26ecXbKt7MUHXfnkfZdtfrxuX2YvaZrOcvzr6zP4T_Gb00fdRKfKmXxUv_gy2zglq1n1oAo-Kjl4iHWaEs7GQ2TzjHBmD5HON4RzGF_rnOAYYknwqqhMBrGZrwnG-OIYAfmKUNaxPR8INRfmFNPpinA18loYE8NsRWi56CEWceB_r6zL6RpvNintdXSts_XFjN_lrvWV23Aa6ZfLkf8zrX1b1OMKi2HYD8Nv";

test("#1280: a sideways drag of a driver grabbed off its centre moves it only sideways; the ways below stay", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  await start(page, "/app/" + TWO_WAY);
  await openBuild(page);
  const front = page.locator(".build-views svg.build-front");
  const woofer = front.locator(".layout-driver").nth(0);
  const tweeter = front.locator(".layout-driver").nth(1);
  await expect(tweeter).toBeVisible();
  const at = async () => ({ wy: Number(await woofer.getAttribute("cy")), tx: Number(await tweeter.getAttribute("cx")), ty: Number(await tweeter.getAttribute("cy")) });
  const before = await at();
  await page.getByRole("switch", { name: "Move drivers" }).click();
  await expect(front).toHaveClass(/editing/);
  const box = (await tweeter.boundingBox())!;
  // Grab it well below its centre, then move straight right.
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await at()).tx).toBeGreaterThan(before.tx + 1);
  const after = await at();
  expect(after.ty).toBe(before.ty);
  expect(after.wy).toBe(before.wy);
});

test("#1582: a tap on a driver in Move drivers that doesn't move it adds no undo step", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  await start(page, "/app/" + TWO_WAY);
  await openBuild(page);
  const front = page.locator(".build-views svg.build-front");
  const tweeter = front.locator(".layout-driver").nth(1);
  await expect(tweeter).toBeVisible();
  await page.getByRole("switch", { name: "Move drivers" }).click();
  await expect(front).toHaveClass(/editing/);
  const undo = page.locator(".undo-redo").getByRole("button", { name: "Undo" });
  const before = await undo.isEnabled();
  // Turning Move drivers on is its own step when it is one at all: wait past the undo grouping (800 ms).
  await page.waitForTimeout(900);
  const url = page.url();
  const box = (await tweeter.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // A jittery tap: a pixel's move, well inside the 0.25 cm no-move band.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 1, y, { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  expect(page.url()).toBe(url);
  expect(await undo.isEnabled()).toBe(before);
  // The drawing still follows the way afterwards: a typed place moves the circle.
  await page.getByLabel("From left").filter({ visible: true }).fill("12");
  await page.keyboard.press("Enter");
  await expect.poll(async () => Number(await tweeter.getAttribute("cx"))).toBe(12);
});

test("#1582: the same tap by touch, and a press the browser cancels: no undo step, the drawing lets go", async ({ page }) => {
  await start(page, "/app/" + TWO_WAY);
  await openBuild(page);
  // On a phone the drawing is the bottom bar's Views.
  const views = page.locator(".phone-tabs").getByRole("tab", { name: /Views/ });
  if (await views.isVisible()) await views.click();
  const front = page.locator(".build-views svg.build-front");
  const tweeter = front.locator(".layout-driver").nth(1);
  await expect(tweeter).toBeVisible();
  await page.getByRole("switch", { name: "Move drivers" }).click();
  await expect(front).toHaveClass(/editing/);
  await page.waitForTimeout(900);
  const url = page.url();
  const cx = await tweeter.getAttribute("cx");
  // A finger that shifts a pixel, then lifts (or the browser takes the touch over): well inside the no-move band.
  for (const end of ["pointerup", "pointercancel"]) {
    await tweeter.evaluate((el, end) => {
      const r = el.getBoundingClientRect();
      const fire = (type: string, dx: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2 }));
      // A made-up pointer can't be captured.
      (el as SVGElement).setPointerCapture = () => undefined;
      fire("pointerdown", 0);
      fire("pointermove", 1);
      fire(end, 1);
    }, end);
    await page.waitForTimeout(500);
    expect(page.url(), end).toBe(url);
    expect(await tweeter.getAttribute("cx"), end).toBe(cx);
  }
  // The drawing still follows the way afterwards: a typed place moves the circle (the fields are beside the drawing on a wide screen only).
  if (phoneBar(page)) return;
  await page.getByLabel("From left").filter({ visible: true }).first().fill("12");
  await page.keyboard.press("Enter");
  await expect.poll(async () => Number(await tweeter.getAttribute("cx"))).toBe(12);
});

// Two SB17NRX woofers and an SB26 tweeter, the front sized for them.
const MTM = "#z=hZLNbtswEIRfxZgzzYrUb3hLnHOKNocWCAqBkmibiCgqIm25MPTuBRUrNnJIb-Qud7k7851xhEgImkEf1fAkjYLA88PqvrYH53XtVs8PLH_6-Ztv4nRdYHn5MMiu-fQUBJ01upNtaffGQRQE3kGcsXUQcUZTgrcQT2gajspBRDTJCd78-5ETHKUrWwieEwwKIqU5gWvK2nAIxgoCY1y5g2AxvSOoWoiM8nQiaFVp9qELSwlORp5KY0J9StCrcoRII4LejmqAYMsaDoITVHK7bVUY1HYQfjioieBo24OZg63uXiHQMBCMuvH7sjYQMaeMYK_0bu_nQMpoQdCo_vKAF5QTNFoa5dVwU-Nt_-ujDY_mwOO1LKEf4z1q1wc1Ipp8xDYHbw9-Xo4lCb2blsT3Qe90BwFXreXiyTdXsbwbTrxe7FNO7zoH8XKGbpa1XvXsplOyVU3w8QLCcj9WYYyYBc37QTnlIfDD16uI5lGO6Q-B65V8DeKeMcq_Nx-M4YPBBoExWrtVAyay5Pg150cVhJqbWb-fzXk5f0kmz-4fN-tNFEXr5H9ofi0Sz2RTr-ul0xXbrIgu1PKA4gwto0VxgZZRxt5JjYPbC6lZuFxIjWhcvJPKaHYLapTcgBrRbAGVBSa-9ElXV4-e7Kqyp1m1K7IXfGaoQvc4CcN_gmoKNbWsdBfsPMPZ9hg6zghjmqZ_";

test("#1278: the woofer pair sits either side of the tweeter; dragging the tweeter sideways leaves the pair round it", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  await start(page, "/app/" + MTM);
  await openBuild(page);
  const front = page.locator(".build-views svg.build-front");
  const circles = front.locator(".layout-driver");
  await expect(circles).toHaveCount(3);
  const ys = async () => Promise.all([0, 1, 2].map(async (k) => Number(await circles.nth(k).getAttribute("cy"))));
  const [w1, w2, t] = await ys();
  expect(Math.min(w1!, w2!)).toBeLessThan(t!);
  expect(Math.max(w1!, w2!)).toBeGreaterThan(t!);
  await expect(page.locator(".views-table").first().locator("tbody tr")).toHaveCount(3);
  await page.getByRole("switch", { name: "Move drivers" }).click();
  const box = (await circles.nth(2).boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Number(await circles.nth(2).getAttribute("cx"))).toBeGreaterThan(Number(await circles.nth(0).getAttribute("cx")) + 1);
  expect(await ys()).toEqual([w1, w2, t]);
});

test("#1278: dragging one of the pair's woofers sideways leaves the tweeter where it is", async ({ page }, info) => {
  test.skip(info.project.name === "phone");
  await start(page, "/app/" + MTM);
  await openBuild(page);
  const circles = page.locator(".build-views svg.build-front .layout-driver");
  await expect(circles).toHaveCount(3);
  const t0 = Number(await circles.nth(2).getAttribute("cy"));
  const top0 = Number(await circles.nth(0).getAttribute("cy"));
  await page.getByRole("switch", { name: "Move drivers" }).click();
  const box = (await circles.nth(0).boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Number(await circles.nth(0).getAttribute("cx"))).toBeGreaterThan(Number(await circles.nth(2).getAttribute("cx")) + 1);
  expect(Number(await circles.nth(2).getAttribute("cy"))).toBe(t0);
  expect(Number(await circles.nth(0).getAttribute("cy"))).toBe(top0);
});
