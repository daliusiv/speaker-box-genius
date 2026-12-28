import { expect, test, type Page } from "@playwright/test";
import { openBuild, start } from "./nav.ts";
import { build } from "../test/cabinetCases.ts";

/** Checks' rows about what Build can't make: #1976, #1970 line 9, #1983, #1853. SHOTS=<folder> saves a picture of each. */
type State = import("../src/state.ts").AppState;

const shot = async (page: Page, name: string, project: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${project}.png` });
};

async function open(page: Page, s: State) {
  const { encodeState } = await import("../src/state.ts");
  await start(page, "/app/#" + encodeState(s));
}

/** The Checks panel, open. */
async function checks(page: Page) {
  await page.locator(".ck-badge").locator("visible=true").first().click();
  const panel = page.getByRole("complementary", { name: "Checks" }).or(page.locator("dialog[open]"));
  await expect(panel.locator(".ck-row").first()).toBeVisible();
  return panel;
}

async function bandpassTwoWay(): Promise<State> {
  const { canonical } = await import("../src/speaker.ts");
  const { linkVolume } = await import("../src/sim.ts");
  const { newDesign } = await import("../src/state.ts");
  const s = canonical(build({ name: "bandpass", ways: [{ role: "woofer", box: "sealed" }, { role: "tweeter", box: "none" }], cabinet: { solve: "depth" } }));
  const d = newDesign("bandpass", []);
  const next = canonical({ ...s, designs: [d], speaker: { ...s.speaker, ways: s.speaker.ways.map((w, i) => (i === 0 ? { ...w, inSpeaker: d.id } : w)) } });
  return { ...next, volume: linkVolume(next, d.id) };
}

/** A 12-inch driver, 146 mm deep, in a line; its depth typed, as CI has no driver database. */
async function lineProject(): Promise<State> {
  const { canonical } = await import("../src/speaker.ts");
  const { withDriver } = await import("../src/assistant.ts");
  const { newDesignFor } = await import("../src/newLine.ts");
  const { DEFAULT_STATE } = await import("../src/state.ts");
  const { drv } = await import("../test/smokeFiveWay.ts");
  const one = withDriver(DEFAULT_STATE, drv("dayton-audio/rss315hf-4"));
  const d = newDesignFor(one, "line");
  const s = canonical({ ...one, driverOrigin: undefined, designs: [d], volume: { ...one.volume, link: "none" } } as State);
  return { ...s, speaker: { ...s.speaker, ways: [{ ...s.speaker.ways[0]!, inSpeaker: d.id }] } };
}

test("#1976: a bandpass in the lowest way: Checks says the tweeter isn't in the cabinet", async ({ page }, info) => {
  test.setTimeout(60_000);
  await open(page, await bandpassTwoWay());
  // A phone's Checks opens from a way's summary line, which Build doesn't have.
  if (info.project.name === "desktop") await openBuild(page);
  const panel = await checks(page);
  const row = panel.locator(".ck-row", { hasText: "The tweeter isn't in the cabinet" });
  if (await row.count()) await row.locator(".ck-line").click();
  await shot(page, "1-bandpass", info.project.name);
  await expect(row).toHaveCount(1);
});

test("#1970 line 9, #1983: a line's rows in Checks, each once, and their markers at Fold it into a box", async ({ page }, info) => {
  test.setTimeout(60_000);
  await open(page, await lineProject());
  const panel = await checks(page);
  const once = panel.locator(".ck-row", { hasText: "The driver can't sit right at the closed end" });
  const deep = panel.locator(".ck-row", { hasText: "The driver is deeper than the line behind it" });
  await expect(once.first()).toBeVisible();
  await shot(page, "2-line-rows", info.project.name);
  if (await deep.count()) await deep.locator(".ck-line").click();
  await shot(page, "3-line-deep", info.project.name);
  await expect(once).toHaveCount(1);
  await expect(deep).toHaveCount(1);
});

test("no box picked: a line's two warnings are two rows, the depths with their own", async ({ page }, info) => {
  test.setTimeout(60_000);
  const { newDesign } = await import("../src/state.ts");
  const s = await lineProject();
  await open(page, { ...s, designs: [...s.designs, newDesign("sealed", s.designs)], speaker: { ...s.speaker, ways: [{ ...s.speaker.ways[0]!, inSpeaker: null }] } });
  const panel = await checks(page);
  await expect(panel.locator(".ck-row", { hasText: "The driver can't sit right at the closed end" })).toHaveCount(1);
  const deep = panel.locator(".ck-row", { hasText: "The driver is deeper than the line behind it" });
  await deep.locator(".ck-line").click();
  await expect(deep).toContainText("It reaches 128 mm behind the front");
  await shot(page, "5-compared", info.project.name);
});

test("#1853: Boxes gives the lowest way's bent port the cut list's lengths", async ({ page }, info) => {
  test.setTimeout(60_000);
  const { canonical, setWayDesign } = await import("../src/speaker.ts");
  const { linkedDesign } = await import("../src/sim.ts");
  // The depth typed: a depth worked out makes room for the port, and it needs no bend.
  const s0 = canonical(build({ name: "bent port", ways: [{ role: "subwoofer", box: "ported", wall: "back" }, { role: "woofer", box: "ported", wall: "back", builtAs: "box" }, { role: "tweeter", box: "none" }], cabinet: { solve: "none" } }));
  await open(page, setWayDesign(s0, 0, linkedDesign(s0)!.id, { shape: "round", count: 1, diameter_cm: 7, length_cm: 112, bend: 1 } as object));
  if (info.project.name === "phone") await page.locator(".phone-tabs").getByRole("tab", { name: /Boxes/ }).click();
  const port = page.locator('.bx-card[data-kind="vented"] details.ui-section', { hasText: "Round 7.0 cm" }).first();
  await port.locator("summary").first().click();
  const legs = port.getByText(/^Legs /);
  await expect(legs).toBeVisible();
  if (process.env.SHOTS) await port.screenshot({ path: `${process.env.SHOTS}/4-legs-${info.project.name}.png` });
  const [, a, b] = /Legs ([\d.]+) \+ ([\d.]+) cm/.exec((await legs.textContent())!)!;
  await openBuild(page);
  if (info.project.name === "phone") await page.locator(".phone-tabs").getByRole("tab", { name: /Cut list/ }).click();
  await expect(page.locator(".build-sheet")).toContainText(`${Math.round(Number(a) * 10)} mm and ${Math.round(Number(b) * 10)} mm`);
});
