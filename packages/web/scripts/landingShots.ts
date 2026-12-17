/**
 * The landing page's pictures and hero video (site/landing/, committed; site/landing.ts SHOTS),
 * from the built app with the site's own examples:
 *
 *   pnpm build                        (or: build:db + web build + build:site)
 *   pnpm shots:landing [--chrome <path>] [--base http://localhost:4180]
 *
 * Serves packages/web/dist itself (vite preview) unless --base is given. The pages are opened as
 * https://speakerboxgenius.com (requests answered from the local server), so the Share sheet in
 * the video shows the real address. Needs ffmpeg for the
 * video (WebM + MP4) and ImageMagick's `convert` for the JPEGs. Re-run after a UI change the
 * pictures show; the README rewrite uses the same captures.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "@playwright/test";
import { encodeStateShort } from "../src/state.ts";
import { EXAMPLES } from "../../../site/examples.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const web = fileURLToPath(new URL("..", import.meta.url));
const OUT = fileURLToPath(new URL("../../../site/landing/", import.meta.url));
const TMP = join(web, "shots", "landing-tmp");
const PORT = 4180;

function must(cmd: string, a: string[]) {
  const r = spawnSync(cmd, a, { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${cmd} failed`);
}

/** The app with the launcher, banners and toasts out of the way. */
async function open(page: Page, base: string, hash: string, view = "") {
  await page.goto(`${base}/app/${view}#${hash}`);
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => (d as HTMLDialogElement).close()));
  await page.getByRole("button", { name: "Close" }).first().click({ timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(2500);
}

/** A toast (e.g. "The cabinet is built for…") closed so it isn't in the picture. */
const noToast = (page: Page) => page.locator(".toast-close").click({ timeout: 800 }).catch(() => {});

const tab = async (page: Page, name: string) => {
  // Under 768 px the Speaker bar is the view switcher in the bottom bar (#1456).
  if ((page.viewportSize()?.width ?? 1280) < 768) {
    await page.locator("nav.phone-nav .way-switch > .ui-button").click();
    await page.locator(".way-switch").getByRole("menuitemradio", { name: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).first().click();
  } else await page.locator("nav.speaker-bar").getByRole("tab", { name }).first().click();
  await page.locator(".layout[data-switching]").waitFor({ state: "detached" }).catch(() => {});
  await page.waitForTimeout(1200);
  await noToast(page);
};

async function main() {
  let base = opt("--base");
  let server: ReturnType<typeof spawn> | null = null;
  if (!base) {
    server = spawn("pnpm", ["exec", "vite", "preview", "--port", String(PORT), "--strictPort"], { cwd: web, stdio: "ignore" });
    base = `http://localhost:${PORT}`;
    for (let i = 0; i < 60; i++) {
      if (await fetch(`${base}/app/`).then((r) => r.ok).catch(() => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const clip = { start: 0, end: 0 };
  const sub = await encodeStateShort(EXAMPLES["car-example"]!());
  const twoWay = await encodeStateShort(EXAMPLES["two-way"]!());
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const local = base;
  const SITE = "https://speakerboxgenius.com";
  /** A context whose speakerboxgenius.com requests are answered by the local build. */
  const context = async (o: Parameters<typeof browser.newContext>[0]) => {
    const c = await browser.newContext({ ...o, serviceWorkers: "block" });
    await c.route(`${SITE}/**`, async (route) => {
      const r = await fetch(local + route.request().url().slice(SITE.length).split("#")[0]);
      await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
    });
    await c.route((u) => !u.href.startsWith(SITE), (route) => route.abort());
    return c;
  };
  base = SITE;
  const browser = await chromium.launch({ executablePath: opt("--chrome"), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    // Stills, 1280 × 760 (served at that size; 1.5× for sharpness, scaled down by convert).
    const desk = await context({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1.5, colorScheme: "dark", locale: "en-GB" });
    const p = await desk.newPage();
    await open(p, base, sub);
    await p.screenshot({ path: join(TMP, "box.png") });
    await open(p, base, twoWay, "?view=system");
    // "Every way is now built in the one cabinet…" (since #1062): not in the picture.
    await noToast(p);
    await p.waitForTimeout(400);
    await p.screenshot({ path: join(TMP, "crossover.png") });
    await tab(p, "Build");
    await noToast(p);
    await p.screenshot({ path: join(TMP, "build.png") });
    await desk.close();

    const phone = await context({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: "dark", locale: "en-GB" });
    const pp = await phone.newPage();
    await open(pp, base, sub);
    await pp.screenshot({ path: join(TMP, "phone.png") });
    await phone.close();

    // The hero video: one 2-way, box → System (the crossover) → Build → Share, about 10 s.
    const t0 = Date.now();
    const rec = await context({ viewport: { width: 1280, height: 760 }, colorScheme: "dark", locale: "en-GB", recordVideo: { dir: TMP, size: { width: 1280, height: 760 } } });
    const v = await rec.newPage();
    await open(v, base, twoWay);
    await noToast(v);
    clip.start = (Date.now() - t0) / 1000;
    await v.waitForTimeout(1500);
    await tab(v, "System");
    await v.waitForTimeout(2500);
    await tab(v, "Build");
    // 3D needs WebGL (swiftshader here); without it the front view stays.
    await v.getByRole("radio", { name: "3D", exact: true }).first().click({ timeout: 1500 }).catch(() => {});
    await v.waitForTimeout(2500);
    await v.locator(".share-button").first().click({ timeout: 2000 }).catch(() => {});
    await v.waitForTimeout(2500);
    clip.end = (Date.now() - t0) / 1000;
    await rec.close();
    const webm = readdirSync(TMP).find((f) => f.endsWith(".webm"));
    if (!webm) throw new Error("no video recorded");
    renameSync(join(TMP, webm), join(TMP, "raw.webm"));
  } finally {
    await browser.close();
    server?.kill();
  }

  for (const n of ["box", "crossover", "build"]) must("convert", [join(TMP, `${n}.png`), "-resize", "1280x760", "-strip", "-quality", "82", join(OUT, `${n}.jpg`)]);
  must("convert", [join(TMP, "crossover.png"), "-resize", "1280x760", "-strip", "-quality", "82", join(OUT, "poster.jpg")]);
  must("convert", [join(TMP, "phone.png"), "-resize", "390x844", "-strip", "-quality", "82", join(OUT, "phone.jpg")]);
  // Link previews: 1200 × 630 from the poster.
  must("convert", [join(TMP, "crossover.png"), "-resize", "1200x713^", "-gravity", "north", "-extent", "1200x630", "-strip", "-quality", "85", join(OUT, "og.jpg")]);
  // From the app being ready to the Share sheet; no sound.
  const trim = ["-y", "-ss", clip.start.toFixed(2), "-t", (clip.end - clip.start).toFixed(2), "-i", join(TMP, "raw.webm"), "-an"];
  must("ffmpeg", [...trim, "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "40", "-row-mt", "1", join(OUT, "hero.webm")]);
  must("ffmpeg", [...trim, "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(OUT, "hero.mp4")]);
  rmSync(TMP, { recursive: true, force: true });
  console.log(`Landing pictures and video in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
