/**
 * The README's pictures and hero GIF (docs/img/, committed), from the built app:
 *
 *   pnpm build                        (or: build:db + web build + build:site)
 *   pnpm shots:readme [--chrome <path>] [--base http://localhost:4181] [--only gif|stills]
 *
 * Serves packages/web/dist itself (vite preview) unless --base is given. Stills are 1280 wide,
 * dark, PNG; the GIF is 960 wide. Needs ffmpeg for the GIF. Re-run after a UI change the
 * pictures show. The hero story: an 8″ woofer in three boxes goes from 1 W to 50 W and past Xmax,
 * Checks' fix adds the high-pass, a tweeter joins with the LR4 starting point, Build takes the
 * cabinet apart in 3D, then Share.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";
import { DEFAULT_STATE, encodeStateShort, newDesign, type AppState, type DesignState } from "../src/state.ts";
import { sizeAllForDriver } from "../src/presets.ts";
import { addWay, setWaysXo, wayFieldsOf } from "../src/speaker.ts";
import { simulateSpeaker } from "../src/speakerSim.ts";
import { levelPatches, startingPatches } from "../src/startingPoint.ts";
import { EXAMPLES, prParams, withDriver } from "../../../site/examples.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const web = fileURLToPath(new URL("..", import.meta.url));
const OUT = fileURLToPath(new URL("../../../docs/img/", import.meta.url));
const TMP = join(web, "shots", "readme-tmp");
const PORT = 4181;
const SITE = "https://speakerboxgenius.com";

function must(cmd: string, a: string[]) {
  const r = spawnSync(cmd, a, { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${cmd} failed`);
}

/** The hero's woofer and PR: a Purifi 8″ in a sealed, a ported and a two-PR box, sized by the presets. */
export const HERO = { woofer: "purifi/ptt8-0x08-nab-02", pr: "purifi/ptt8-0pr-na2-01", prName: "Purifi PTT8.0PR-NA2-01", tweeter: "sb-acoustics/sb26adc-c000-4", watts: 50, cabinet_l: 45 };

function heroBoxes(): AppState {
  const s = withDriver({ ...DEFAULT_STATE, power: 1, highPass: { ...DEFAULT_STATE.highPass, on: false } }, HERO.woofer);
  const pr = { ...newDesign("pr", []), prName: HERO.prName, prId: HERO.pr, params: prParams(HERO.pr), count: 2 } as DesignState;
  return sizeAllForDriver({ ...s, designs: [newDesign("sealed", []), newDesign("vented", []), pr] }).state;
}

/**
 * The hero's 2-way: the ported box with the high-pass Checks adds, its port on the back, the box
 * grown to the cabinet's space (so Build has nothing to check), the tweeter with the LR4 starting
 * point and matched levels.
 */
function heroTwoWay(boxes: AppState): AppState {
  const ported = boxes.designs.find((d) => d.kind === "vented")!;
  const woofer: AppState = { ...boxes, power: HERO.watts, highPass: { ...boxes.highPass, on: true, type: "butterworth", order: 4, freq: 22 }, designs: [{ ...ported, vb_l: HERO.cabinet_l, vent: { wall: "back" } } as DesignState] };
  const tweeter = { ...withDriver(DEFAULT_STATE, HERO.tweeter), designs: [{ ...newDesign("ib", []), name: "No box" }] };
  const added = addWay(woofer, "tweeter", wayFieldsOf(tweeter));
  if (typeof added === "string") throw new Error(added);
  let s = added.state;
  s = setWaysXo(s, startingPatches(s, simulateSpeaker(s, { file: () => null })));
  return setWaysXo(s, levelPatches(s, simulateSpeaker(s, { file: () => null })));
}

/** The Build still's 2-way: the port low in the middle, clear of the woofer's magnet in the side section too (it flattens the width). */
const portLow = (s: AppState): AppState => ({ ...s, designs: s.designs.map((d) => (d.kind === "vented" ? { ...d, vent: { wall: "back", x_cm: 20, y_cm: 42 } } : d)) });

/** The app with the launcher, steps, notices and toasts out of the way. */
async function open(page: Page, hash: string, view = "") {
  // A blank page first: going to the same address with another # doesn't reload the app.
  await page.goto("data:text/html,<body style=\"background:%230c0f14\">");
  await page.goto(`${SITE}/app/${view}#${hash}`);
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await page.getByRole("button", { name: "Steps" }).first().click({ timeout: 1500 }).then(() => page.getByRole("menuitem", { name: "Hide the steps" }).click()).catch(() => {});
  await page.getByRole("button", { name: "Close", exact: true }).first().click({ timeout: 1000 }).catch(() => {});
  await noToast(page);
  await page.waitForTimeout(1500);
}
const noToast = (page: Page) => page.locator(".toast-close").click({ timeout: 800 }).catch(() => {});
const tab = async (page: Page, name: string) => {
  await page.locator("nav.speaker-bar").getByRole("tab", { name }).first().click();
  await page.locator(".layout[data-switching]").waitFor({ state: "detached" }).catch(() => {});
  await page.waitForTimeout(1200);
  await noToast(page);
};
/** Types a drive in watts into the Power field. */
const drive = async (page: Page, watts: number) => {
  const box = page.locator("input[aria-label^='Drive']").first();
  await box.fill(String(watts));
  await box.press("Enter");
};
const chart = async (page: Page, from: string, to: string) => {
  await page.getByRole("button", { name: `Chart: ${from}` }).first().click();
  await page.getByRole("menuitemradio", { name: new RegExp(`^${to}`) }).first().click();
  await page.waitForTimeout(800);
};

async function stills(browser: Browser, ctx: Ctx, s: Record<string, string>) {
  const c = await ctx(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: "dark", locale: "en-GB" });
  const p = await c.newPage();
  const shot = (name: string) => p.screenshot({ path: join(OUT, `${name}.png`) });
  // Charts: cone excursion at 50 W, past Xmax below the tuning, with the redline.
  await open(p, s.boxes!);
  await drive(p, HERO.watts);
  await p.waitForTimeout(800);
  await chart(p, "Response", "Cone excursion");
  await shot("excursion");
  // The Checks panel's fix card.
  await p.getByRole("button", { name: /^Checks/ }).first().click();
  await p.waitForTimeout(1000);
  await shot("checks");
  await p.keyboard.press("Escape");
  await chart(p, "Cone excursion", "Response");
  // A transmission line and an open baffle.
  await open(p, s.tl!);
  await shot("transmission-line");
  await open(p, s.ob!);
  await shot("open-baffle");
  // The crossover: System's Ways tab, the Schematic chart first (#1273).
  await open(p, s.twoWay!);
  await tab(p, "System");
  await p.waitForTimeout(1000);
  await shot("crossover");
  // Build: Ways (the woofer open: its Port block) and Box, the Back view with the port.
  await open(p, s.build!);
  await tab(p, "Build");
  await p.locator("summary", { hasText: "Main space" }).first().click();
  await p.getByRole("radio", { name: "Back", exact: true }).first().click();
  await p.waitForTimeout(800);
  await shot("build");
  await c.close();
}

async function gif(browser: Browser, ctx: Ctx, s: Record<string, string>) {
  /** The parts of the recording kept: the page loading between them is cut out. */
  const parts: [number, number][] = [];
  const c = await ctx(browser, { viewport: { width: 1280, height: 760 }, colorScheme: "dark", locale: "en-GB", recordVideo: { dir: TMP, size: { width: 1280, height: 760 } } });
  const v = await c.newPage();
  // The recording starts with the page: counted from before it, a part's end ran into the next page loading (#1876).
  const t0 = Date.now();
  const now = () => (Date.now() - t0) / 1000;
  // 1. Three boxes at 1 W; 50 W puts the ported and PR cones past Xmax; Checks' fix adds the high-pass.
  await open(v, s.boxes!);
  let start = now();
  await v.waitForTimeout(1000);
  await drive(v, HERO.watts);
  await v.waitForTimeout(1800);
  await v.getByRole("button", { name: /^Checks/ }).first().click();
  await v.waitForTimeout(1300);
  await v.getByRole("button", { name: /^Add the .* high-pass$/ }).first().click();
  await v.waitForTimeout(1800);
  // A little short of the clock, which still runs a frame or two ahead of the picture.
  parts.push([start, now() - 0.25]);
  // 2. + tweeter: the 2-way with the LR4 starting point (a cut to the prepared design), then its parts.
  await open(v, s.twoWay!, "?view=system");
  start = now();
  await v.waitForTimeout(1600);
  await v.getByRole("tab", { name: "Parts" }).first().click();
  await v.waitForTimeout(1800);
  // 3. Build: the cabinet in 3D, taken apart.
  await tab(v, "Build");
  await v.getByRole("radio", { name: "3D", exact: true }).first().click({ timeout: 1500 }).catch(() => {});
  await v.waitForTimeout(1000);
  const slider = v.locator("input[type=range]").last();
  for (const x of [0.25, 0.5, 0.75, 1]) {
    await slider.evaluate((el, x) => {
      const i = el as HTMLInputElement;
      const val = Number(i.min || 0) + (Number(i.max || 100) - Number(i.min || 0)) * x;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(i, String(val));
      i.dispatchEvent(new Event("input", { bubbles: true }));
      i.dispatchEvent(new Event("change", { bubbles: true }));
    }, x);
    await v.waitForTimeout(300);
  }
  await v.waitForTimeout(900);
  // 4. Share: the link and the forum image.
  await v.locator(".share-button").first().click({ timeout: 2000 }).catch(() => {});
  await v.waitForTimeout(3200);
  parts.push([start, now()]);
  await c.close();
  const webm = readdirSync(TMP).find((f) => f.endsWith(".webm"));
  if (!webm) throw new Error("no video recorded");
  renameSync(join(TMP, webm), join(TMP, "raw.webm"));
  const cut = parts.map(([a, b], i) => `[0:v]trim=${a.toFixed(2)}:${b.toFixed(2)},setpts=PTS-STARTPTS[p${i}]`).join(";") + `;${parts.map((_, i) => `[p${i}]`).join("")}concat=n=${parts.length}:v=1[cut]`;
  const scale = "fps=10,scale=960:-1:flags=lanczos";
  const raw = ["-y", "-i", join(TMP, "raw.webm")];
  must("ffmpeg", [...raw, "-filter_complex", `${cut};[cut]${scale},palettegen=stats_mode=diff[pal]`, "-map", "[pal]", join(TMP, "palette.png")]);
  must("ffmpeg", [...raw, "-i", join(TMP, "palette.png"), "-filter_complex", `${cut};[cut]${scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, join(OUT, "hero.gif")]);
}

type Ctx = (b: Browser, o: Parameters<Browser["newContext"]>[0]) => ReturnType<Browser["newContext"]>;

async function main() {
  let local = opt("--base");
  let server: ReturnType<typeof spawn> | null = null;
  if (!local) {
    server = spawn("pnpm", ["exec", "vite", "preview", "--port", String(PORT), "--strictPort"], { cwd: web, stdio: "ignore" });
    local = `http://localhost:${PORT}`;
    for (let i = 0; i < 60; i++) {
      if (await fetch(`${local}/app/`).then((r) => r.ok).catch(() => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const boxes = heroBoxes();
  const s = {
    boxes: await encodeStateShort(boxes),
    twoWay: await encodeStateShort(heroTwoWay(boxes)),
    build: await encodeStateShort(portLow(heroTwoWay(boxes))),
    tl: await encodeStateShort(EXAMPLES["tl-example"]!()),
    ob: await encodeStateShort(EXAMPLES["ob-frames"]!()),
  };
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  /** A context whose speakerboxgenius.com requests are answered by the local build. */
  const ctx: Ctx = async (b, o) => {
    const c = await b.newContext({ ...o, serviceWorkers: "block" });
    await c.route(`${SITE}/**`, async (route) => {
      const r = await fetch(local + route.request().url().slice(SITE.length).split("#")[0]);
      await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
    });
    await c.route((u) => !u.href.startsWith(SITE), (route) => route.abort());
    return c;
  };
  const browser = await chromium.launch({ executablePath: opt("--chrome"), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    if (opt("--only") !== "gif") await stills(browser, ctx, s);
    if (opt("--only") !== "stills") await gif(browser, ctx, s);
  } finally {
    await browser.close();
    server?.kill();
  }
  rmSync(TMP, { recursive: true, force: true });
  console.log(`README pictures in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
