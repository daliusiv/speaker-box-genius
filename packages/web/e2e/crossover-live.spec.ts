import { expect, test, type Page } from "@playwright/test";
import { openSystem, pickView, settled, start } from "./nav.ts";

/** The Crossover card is live while the parts are still the starting point (#1124). */
const TWO_WAY = "#z=fZJPb9swDMW_SvDOTOa4ToDolrS7dsN6HApDtplUqGQ5kvynCPzdBzlNne2wGwn-SL1H6oIOIiNUTnXsDk7WFQS-D9I0mhf7tlIWhMb27CDWhEIej5ohLrA1RHAtj4SKvTrVHuL3BSr2V2sQ3tU0y7PUXIFQS8MQeLnmI93YdGY7rsM9-9O68Bf7MLONu-Ok96rjhZOVksE6j_GV4BuW71H3Bb38uJPXR3nORh_orT2ym5_o07kWeuYQi68EG97YXWdcd_X8aeew2Je29UGVfvFySHe_nvaPy8ckSZYZ_t3rPfxV_OHUSdVxU8VS3qrffJHuXCXLZXkbFXx0cvQQ2yQhnI2HSFcp4cweIlntCOcwRduM0Emf65gkaZJlBMcQDwRf5aVJIXarLcEYn58ik20IhY7jspGgOTdvU-uGMBg55MbENN0QGs57iHUU8N-rq2K-zrNdFHaYtthZ3Zrp-1y9PynffMpcjxHQygeuVX2aGOWDrEvODURKGPLSQNSt1oSPr3gcxz8";

async function twoWay(page: Page) {
  await start(page, "/app/" + TWO_WAY);
  await openSystem(page);
  await page.getByRole("button", { name: /Build crossover/ }).click();
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
}

const tweeterC1 = (page: Page) => page.locator("#panel-system .xo-way").nth(1).getByLabel("C1 capacitance");
const point = (page: Page) => page.locator("#panel-system").getByLabel("Crossover point");

test("a changed crossover point makes the starting point again at once, one undo step; after an edit by hand it says what the parts are for", async ({ page }) => {
  await twoWay(page);
  const before = await tweeterC1(page).inputValue();
  // Live: the tweeter's capacitor follows the point.
  await point(page).fill("2200");
  await expect(tweeterC1(page)).not.toHaveValue(before);
  const at2200 = await tweeterC1(page).inputValue();
  await expect(page.getByText(/you've changed a part/)).toHaveCount(0);
  // One Undo takes the point and the parts back together.
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect(tweeterC1(page)).toHaveValue(before);
  await expect(point(page)).not.toHaveValue("2200");
  // Live again at 2200, then C1 by hand: a new point no longer touches the parts, and the line says why.
  await point(page).fill("2200");
  await expect(tweeterC1(page)).toHaveValue(at2200);
  await tweeterC1(page).fill("10");
  await point(page).fill("2500");
  await expect(tweeterC1(page)).toHaveValue("10");
  await expect(page.locator("#panel-system")).toContainText("Parts are for LR4 at 2.2 kHz (you've changed a part). Build crossover to make them for 2.5 kHz.");
});

test("Zobels on a fresh starting point go on at once (no 'added when you build' line); after an edit by hand they wait for Build crossover", async ({ page }) => {
  await twoWay(page);
  const tweeter = page.locator("#panel-system .xo-way").nth(1);
  const hint = page.locator("#panel-system").getByText("Zobels are added when you build the crossover.");
  await page.locator("#panel-system").getByLabel("Zobels").click();
  await expect(tweeter.getByLabel("Z1 resistance")).toHaveCount(1);
  await expect(hint).toHaveCount(0);
  await page.locator("#panel-system").getByLabel("Zobels").click();
  await expect(tweeter.getByLabel("Z1 resistance")).toHaveCount(0);
  await tweeterC1(page).fill("10");
  await page.locator("#panel-system").getByLabel("Zobels").click();
  await expect(tweeter.getByLabel("Z1 resistance")).toHaveCount(0);
  await expect(hint).toBeVisible();
});

test("#1719: after a reload the Zobels and Baffle step switches show the parts that are there, stay live, and Build crossover keeps them", async ({ page }) => {
  await twoWay(page);
  const panel = page.locator("#panel-system");
  const tweeter = panel.locator(".xo-way").nth(1);
  const zobels = panel.getByLabel("Zobels");
  const bsc = panel.getByLabel("Baffle step (BSC)");
  await zobels.click();
  await bsc.click();
  await expect(tweeter.getByLabel("Z1 resistance")).toHaveCount(1);
  await expect(panel.getByLabel("B1 resistance")).toHaveCount(1);
  // The address carries both parts (it's written a moment after a change).
  const { decodeStateAny } = await import("../src/state.ts");
  const kinds = async () => {
    const s = await decodeStateAny(await page.evaluate(() => location.hash.slice(1)));
    return (s?.speaker.ways ?? []).flatMap((w) => w.network.map((p) => p.kind));
  };
  await expect.poll(kinds).toEqual(expect.arrayContaining(["RC", "RLCp"]));
  await page.reload();
  await settled(page);
  await openSystem(page);
  await expect(zobels).toBeChecked();
  await expect(bsc).toBeChecked();
  await panel.getByRole("button", { name: /Build crossover/ }).click();
  await expect(tweeter.getByLabel("Z1 resistance")).toHaveCount(1);
  await expect(panel.getByLabel("B1 resistance")).toHaveCount(1);
  // Live, as before the reload: off takes the part out at once, with nothing left waiting for Build crossover.
  await bsc.click();
  await expect(panel.getByLabel("B1 resistance")).toHaveCount(0);
  await expect(bsc).not.toBeChecked();
  await expect(panel.getByText(/added when you build the crossover/)).toHaveCount(0);
});

test("#1719: a switch left waiting for Build crossover doesn't follow into a link opened in the same tab", async ({ page }) => {
  await twoWay(page);
  const panel = page.locator("#panel-system");
  const tweeter = panel.locator(".xo-way").nth(1);
  const zobels = panel.getByLabel("Zobels");
  const z1 = tweeter.getByLabel("Z1 resistance");
  const { decodeStateAny } = await import("../src/state.ts");
  const hasZobel = async () => {
    const s = await decodeStateAny(await page.evaluate(() => location.hash.slice(1)));
    return (s?.speaker.ways ?? []).some((w) => w.network.some((p) => p.kind === "RC"));
  };
  await zobels.click();
  await expect(z1).toHaveCount(1);
  await expect.poll(hasZobel).toBe(true);
  const link = await page.evaluate(() => location.hash);
  // By hand, then Zobels off: that waits for Build crossover, with Z1 still there.
  await tweeterC1(page).fill("10");
  await zobels.click();
  await expect(zobels).not.toBeChecked();
  await expect(z1).toHaveCount(1);
  // The link with the Zobel, opened in the same tab: its own parts show, and Build crossover keeps them.
  // Once the address has the edits: it's written a moment after them, and setting the same hash opens nothing.
  await expect.poll(() => page.evaluate(() => location.hash)).not.toBe(link);
  await page.evaluate((h) => void (location.hash = h), link);
  await expect(page.getByText("Opened the design from the link.")).toBeVisible();
  await openSystem(page);
  await expect(tweeterC1(page)).not.toHaveValue("10");
  await expect(zobels).toBeChecked();
  await panel.getByRole("button", { name: /Build crossover/ }).click();
  await expect(z1).toHaveCount(1);
});

test("#1719: after an Undo the switches and the Step show the parts that are back, and Build crossover keeps them", async ({ page }) => {
  await twoWay(page);
  const panel = page.locator("#panel-system");
  const bsc = panel.getByLabel("Baffle step (BSC)");
  const step = panel.getByLabel("Step", { exact: true });
  const b1 = panel.getByLabel("B1 resistance");
  const undo = page.locator(".undo-redo").getByRole("button", { name: "Undo" });
  await bsc.click();
  await expect(step).toHaveValue("4");
  const at4 = await b1.inputValue();
  await step.fill("2");
  await expect(b1).not.toHaveValue(at4);
  const at2 = await b1.inputValue();
  await bsc.click();
  await expect(b1).toHaveCount(0);
  await undo.click();
  await expect(b1).toHaveValue(at2);
  await expect(step).toHaveValue("2");
  await undo.click();
  await expect(b1).toHaveValue(at4);
  await expect(step).toHaveValue("4");
  await panel.getByRole("button", { name: /Build crossover/ }).click();
  await expect(b1).toHaveValue(at4);
  // Zobels off waits on parts changed by hand; with Z1 taken out by the starting point and back by Undo, the switch is on.
  await panel.getByLabel("Zobels").click();
  const z1 = panel.locator(".xo-way").nth(1).getByLabel("Z1 resistance");
  await expect(z1).toHaveCount(1);
  await tweeterC1(page).fill("10");
  await panel.getByLabel("Zobels").click();
  await expect(z1).toHaveCount(1);
  await panel.getByRole("button", { name: /Build crossover/ }).click();
  await expect(z1).toHaveCount(0);
  await undo.click();
  await expect(z1).toHaveCount(1);
  await expect(panel.getByLabel("Zobels")).toBeChecked();
});

test("#1732–#1735: on parts changed by hand, what waits for Build crossover is said; an Undo of the edit shows the parts that are there", async ({ page }) => {
  await twoWay(page);
  const panel = page.locator("#panel-system");
  const zobels = panel.getByLabel("Zobels");
  const bsc = panel.getByLabel("Baffle step (BSC)");
  const step = panel.getByLabel("Step", { exact: true });
  const b1 = panel.getByLabel("B1 resistance");
  const undo = page.locator(".undo-redo").getByRole("button", { name: "Undo" });
  const said = (text: string) => expect(panel.getByText(text, { exact: true })).toHaveCount(1);
  await zobels.click();
  await bsc.click();
  await expect(step).toHaveValue("4");
  const at4 = await b1.inputValue();
  await tweeterC1(page).fill("10");
  await expect(panel.getByText(/when you build the crossover/)).toHaveCount(0);
  // A new Step, then Baffle step off and on: the Step typed is still there (#1733).
  await step.fill("2");
  await said("The new Step is used when you build the crossover.");
  await bsc.click();
  await said("The baffle step is removed when you build the crossover.");
  await bsc.click();
  await expect(step).toHaveValue("2");
  await said("The new Step is used when you build the crossover.");
  await zobels.click();
  await said("Zobels are removed when you build the crossover. The new Step is used when you build the crossover.");
  await bsc.click();
  await said("Zobels and the baffle step are removed when you build the crossover.");
  // The edit by hand undone: the parts are the starting point's, with both parts in (#1732).
  await undo.click();
  await expect(tweeterC1(page)).not.toHaveValue("10");
  await expect(zobels).toBeChecked();
  await expect(bsc).toBeChecked();
  await expect(step).toHaveValue("4");
  await expect(panel.getByText(/when you build the crossover/)).toHaveCount(0);
  // Live again.
  await step.fill("2");
  await expect(b1).not.toHaveValue(at4);
});

test("#1734: Build crossover remembers the Step it made the part for: a second woofer in parallel leaves it as typed", async ({ page }) => {
  await twoWay(page);
  const panel = page.locator("#panel-system");
  const step = panel.getByLabel("Step", { exact: true });
  const b1 = panel.getByLabel("B1 resistance");
  await panel.getByLabel("Baffle step (BSC)").click();
  // Typed on parts changed by hand, so it's Build crossover that makes the part.
  await tweeterC1(page).fill("10");
  await step.fill("5");
  await panel.getByRole("button", { name: /Build crossover/ }).click();
  await expect(step).toHaveValue("5");
  const part = await b1.inputValue();
  await pickView(page, /Woofer/);
  await page.getByRole("tab", { name: /Driver/ }).locator("visible=true").first().click();
  await page.getByRole("button", { name: "More: Number of drivers" }).locator("visible=true").first().click();
  await openSystem(page);
  await expect(b1).toHaveValue(part);
  await expect(step).toHaveValue("5");
});

test("#1743: a raised trim names the way's L-pad when it has one", async ({ page }) => {
  await twoWay(page);
  const tweeter = page.locator("#panel-system .xo-way").nth(1);
  const level = async (v: string) => {
    const field = tweeter.getByLabel("Level", { exact: true });
    if (!(await field.isVisible())) await tweeter.locator("summary", { hasText: "Alignment" }).click();
    await field.fill(v);
    await field.blur();
  };
  await level("3");
  await expect(tweeter).toContainText("so lower the other ways instead.");
  const add = async (name: RegExp, label: string, value: string) => {
    await tweeter.getByRole("button", { name: "Add part…" }).click();
    await page.getByRole("menuitem", { name }).click();
    await tweeter.getByLabel(label).fill(value);
  };
  await add(/^Resistor in line/, "R1 resistance", "2");
  await add(/^Resistor across/, "R2 resistance", "10");
  await expect(tweeter).toContainText("so make this way's L-pad smaller instead.");
});

test("#1175: Build crossover on the demo woofer + SB29RDAC tweeter inverts the tweeter, so the sum has no dip at the crossover", async ({ page }) => {
  await start(page, "/app/#z=fVLBjtowEP2V6J0HGkJAwjfY7XVbdY8Vipx4AGvjONgmoUL598phaWgPvXlm3ryZ98Y3dBA5QTndsds52SgIfL1K09acbC9KWxBa27ODWBBKeTjUDHGDbSCCu_BAUOz1sfEQP2_QsV8tQPjQI5dnWbMCoZGGIfB-jwd6YLMJ23ETnrHfrQt_YZcTtnVPOOm97jhxUmkZrPMY9gTfsvyIe9_Qy19P6_VxPWejDvTWHthNI_psqoWeOcTinmDDid2d4-7V26ecXbKt7MUHXfnkfZdtfrxuX2YvaZrOcvzr6zP4T_Gb00fdRKfKmXxUv_gy2zglq1n1oAo-Kjl4iHWaEs7GQ2TzjHBmD5HON4RzGF_rnOAYYknwqqhMBrGZrwnG-OIYAfmKUNaxPR8INRfmFNPpinA18loYE8NsRWi56CEWceB_r6zL6RpvNintdXSts_XFjN_lrvWV23Aa6ZfLkf8zrX1b1OMKi2HYD8Nv");
  await openSystem(page);
  await page.getByRole("button", { name: /Build crossover/ }).click();
  const panel = page.locator("#panel-system");
  await expect(panel.locator(".xo-way").nth(1).getByLabel("C1 capacitance")).toHaveCount(1);
  // The Alignment fold's summary ends with the way's polarity.
  await expect(panel.locator(".xo-way").nth(1).locator("summary", { hasText: "Alignment" })).toContainText("· Inverted");
  await expect(panel.locator(".xo-way").nth(0).locator("summary", { hasText: "Alignment" })).toContainText("· Normal");
});

test("#1722: the Baffle step switch matches the levels in the same step, on and off; one Undo takes both back", async ({ page }) => {
  await twoWay(page);
  const panel = page.locator("#panel-system");
  const bsc = panel.getByLabel("Baffle step (BSC)");
  const toast = page.locator(".toast");
  const clear = () => page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  const match = panel.getByRole("button", { name: "Match levels" }).first();
  const networks = async () => {
    const { decodeStateAny } = await import("../src/state.ts");
    const s = await decodeStateAny(await page.evaluate(() => location.hash.slice(1)));
    return JSON.stringify((s?.speaker.ways ?? []).map((w) => [w.network, w.level_db]));
  };
  await match.click();
  await clear();
  await page.waitForTimeout(600);
  const before = await networks();
  await bsc.click();
  await expect(panel.getByLabel("B1 resistance")).toHaveCount(1);
  await expect.poll(networks).not.toBe(before);
  // Nothing is left for Match levels to do.
  await match.click();
  await expect(toast).toContainText("Levels already matched.");
  await clear();
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect(bsc).not.toBeChecked();
  await expect.poll(networks).toBe(before);
  await clear();
  // On and off again, live both times: matched without the coil too.
  await bsc.click();
  await expect(panel.getByLabel("B1 resistance")).toHaveCount(1);
  await bsc.click();
  await expect(panel.getByLabel("B1 resistance")).toHaveCount(0);
  await clear();
  await match.click();
  await expect(toast).toContainText("Levels already matched.");
});

test("#1870: a new Step matches the levels again in the same step: nothing left for Match levels, one Undo takes both back", async ({ page }) => {
  await twoWay(page);
  const panel = page.locator("#panel-system");
  const toast = page.locator(".toast");
  const clear = () => page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  const { decodeStateAny } = await import("../src/state.ts");
  const ways = async () => JSON.stringify((await decodeStateAny(await page.evaluate(() => location.hash.slice(1))))!.speaker.ways.map((w) => [w.network, w.level_db]));
  await panel.getByLabel("Baffle step (BSC)").click();
  const b1 = panel.getByLabel("B1 resistance");
  await expect(b1).toHaveCount(1);
  await expect.poll(ways).toContain("RLCp");
  await page.waitForTimeout(600);
  const at4 = { b1: await b1.inputValue(), ways: await ways() };
  await clear();
  await panel.getByLabel("Step", { exact: true }).fill("6");
  await expect(b1).not.toHaveValue(at4.b1);
  await clear();
  await panel.getByRole("button", { name: "Match levels" }).first().click();
  await expect(toast).toContainText("Levels already matched.");
  await page.locator(".undo-redo").getByRole("button", { name: "Undo" }).click();
  await expect(b1).toHaveValue(at4.b1);
  await expect.poll(ways).toBe(at4.ways);
});

test("#1856: while the crossover point isn't one, the line under the switches says so", async ({ page }) => {
  await twoWay(page);
  const hint = page.locator("#panel-system").getByText("Type a valid crossover point first.");
  await expect(hint).toHaveCount(0);
  await point(page).fill("5");
  await expect(hint).toBeVisible();
  await point(page).fill("2200");
  await expect(hint).toHaveCount(0);
});

test("#1860: with the coil heated by the drive the Baffle step switch still leaves nothing for Match levels to do", async ({ page }) => {
  // A hot coil cools as its level drops, so one pass of matching leaves the ways apart (#1866): the switch must match as the button does.
  const { decodeStateAny, encodeState } = await import("../src/state.ts");
  const s = (await decodeStateAny(TWO_WAY.slice(1)))!;
  const hot = { ...s, drive: "watts" as const, power: 100, settings: { ...s.settings, coilMode: "heated" as const } };
  await start(page, "/app/#" + encodeState(hot));
  await openSystem(page);
  await page.getByRole("button", { name: /Build crossover/ }).click();
  const panel = page.locator("#panel-system");
  const toast = page.locator(".toast");
  const clear = () => page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  const match = panel.getByRole("button", { name: "Match levels" }).first();
  await clear();
  await match.click();
  await clear();
  await page.waitForTimeout(600);
  await match.click();
  await expect(toast).toContainText("Levels already matched.");
  await clear();
  for (const parts of [1, 0]) {
    await panel.getByLabel("Baffle step (BSC)").click();
    await expect(panel.getByLabel("B1 resistance")).toHaveCount(parts);
    await clear();
    await match.click();
    await expect(toast).toContainText("Levels already matched.");
    await clear();
  }
});

test("#1719: the schematic names a notch, trap and Zobel as the way's card does", async ({ page }) => {
  await twoWay(page);
  const woofer = page.locator("#panel-system .xo-way").first();
  for (const [item, name] of [["Notch in line", "Notch"], ["Trap across", "Trap"], ["Zobel across", "Zobel"], ["Shelf in line", "Shelf"]] as const) {
    await woofer.getByRole("button", { name: "Add part…" }).click();
    await page.getByRole("menuitem", { name: item }).click();
    await expect(page.locator(".xo-sch-part text", { hasText: new RegExp(`^${name}$`) })).not.toHaveCount(0);
  }
  await expect(page.locator(".xo-sch-part text", { hasText: /^RC|^RLC/ })).toHaveCount(0);
});
