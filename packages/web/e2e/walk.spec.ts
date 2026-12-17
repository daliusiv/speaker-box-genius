import { expect, test, type Page } from "@playwright/test";
import { start } from "./nav.ts";

/**
 * The app matrix's UI walk (#1578, rule 46): seeded random clicks through the built app, at 390 and
 * 1280 px. After every click: no page or console error, no "Something went wrong", no NaN or
 * Infinity on screen. A click that only changes the view (a tab, a disclosure) leaves the
 * project's link as it was; one that changes the design is taken back by Ctrl+Z.
 *
 * Nightly only (`.github/workflows/app-matrix-nightly.yml`): UI_WALK=1 runs it, UI_WALK_SEEDS and
 * UI_WALK_STEPS size it (default 3 walks of 60 clicks per screen size). A failure names the seed and
 * the clicks that led to it, so `UI_WALK_SEEDS=<seed> UI_WALK_FROM=<seed>` replays it.
 */
const SEEDS = Number(process.env.UI_WALK_SEEDS) || 3;
const FROM = Number(process.env.UI_WALK_FROM) || 1;
const STEPS = Number(process.env.UI_WALK_STEPS) || 60;

/** Controls a walk never clicks: they leave the page, open a file or share dialog, write the clipboard, reload or send something. */
const SKIP = /share|save|export|open|import|download|upload|submit|send|print|copy|paste|install|feedback|report|reset|delete|clear|recent|privacy|sign|help|guide|tutorial|email|github|\.sbgenius|file/i;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** The project's link, once the app has written it (a short link takes a moment: 150 ms, then the deflate). */
async function linkNow(page: Page): Promise<string> {
  let last = "";
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const h = await page.evaluate(() => location.hash);
    if (h === last) return h;
    last = h;
  }
  return last;
}

/** A menu, sheet or dialog is open (it has the keyboard: Ctrl+Z is the page's only with none open). */
const somethingOpen = (page: Page) => page.evaluate(() => !!document.querySelector('dialog[open], [role="menu"], [role="listbox"], [role="dialog"]:not([hidden])'));

interface Target {
  index: number;
  name: string;
  viewOnly: boolean;
}

/** The visible controls a click could go to, with their names and whether they only change the view. */
async function targets(page: Page): Promise<Target[]> {
  return page.evaluate((skip) => {
    const re = new RegExp(skip, "i");
    const all = [...document.querySelectorAll<HTMLElement>('button, [role="tab"], [role="radio"], [role="switch"], [role="menuitemradio"], [role="menuitem"], input[type="checkbox"], input[type="radio"], summary')];
    const out: { index: number; name: string; viewOnly: boolean }[] = [];
    all.forEach((el, index) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || (el as HTMLButtonElement).disabled || el.closest("[inert], [aria-hidden='true']")) return;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.pointerEvents === "none") return;
      const name = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 60);
      if (!name || re.test(name) || el.closest("a[href]")) return;
      const role = el.getAttribute("role");
      // A tab, a disclosure or a fold: only the view changes.
      const viewOnly = role === "tab" || el.tagName === "SUMMARY" || (el.hasAttribute("aria-expanded") && !el.hasAttribute("aria-haspopup"));
      out.push({ index, name, viewOnly });
    });
    return out;
  }, SKIP.source);
}

async function clickTarget(page: Page, t: Target): Promise<void> {
  await page.evaluate((i) => {
    const el = document.querySelectorAll<HTMLElement>('button, [role="tab"], [role="radio"], [role="switch"], [role="menuitemradio"], [role="menuitem"], input[type="checkbox"], input[type="radio"], summary')[i];
    el?.scrollIntoView({ block: "center" });
  }, t.index);
  const el = page.locator('button, [role="tab"], [role="radio"], [role="switch"], [role="menuitemradio"], [role="menuitem"], input[type="checkbox"], input[type="radio"], summary').nth(t.index);
  // Covered or gone by the time of the click: a plain click event, else the step goes by.
  await el.click({ timeout: 2000 }).catch(() => el.dispatchEvent("click", undefined, { timeout: 1000 }).catch(() => {}));
}

for (let seed = FROM; seed < FROM + SEEDS; seed++) {
  test(`UI walk, seed ${seed}: no errors, no NaN, view-only clicks keep the link, undo takes a change back`, async ({ page }) => {
    test.skip(!process.env.UI_WALK, "nightly only: UI_WALK=1");
    test.setTimeout(STEPS * 6000 + 30_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`page error: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      // A file the test server doesn't have (no database bundle) is the server's, not the app's.
      if (/Failed to load resource/.test(m.text())) return;
      errors.push(`console: ${m.text().slice(0, 200)}`);
    });
    const r = rng(seed * 7919 + (page.viewportSize()?.width ?? 0));
    await start(page);
    // The app writes the project's link a moment after it opens.
    await expect.poll(() => page.evaluate(() => location.hash), { timeout: 10_000 }).not.toBe("");
    const trail: string[] = [];
    const fail = (what: string) => `${what}\n  seed ${seed}, after: ${trail.slice(-12).join(" › ")}`;
    for (let step = 0; step < STEPS; step++) {
      // Now and then, close what is open (a sheet, a menu), as people do.
      if (r() < 0.1) {
        await page.keyboard.press("Escape");
        trail.push("Escape");
        continue;
      }
      const list = await targets(page);
      if (!list.length) {
        await page.keyboard.press("Escape");
        continue;
      }
      const t = list[Math.floor(r() * list.length)]!;
      const before = await linkNow(page);
      trail.push(`${t.name}${t.viewOnly ? " (view)" : ""}`);
      await clickTarget(page, t);
      const after = await linkNow(page);
      expect(errors, fail("errors")).toEqual([]);
      await expect(page.getByText("Something went wrong"), fail("the error fallback is showing")).toHaveCount(0);
      const text = await page.locator("body").innerText();
      const bad = /(?:^|[^\w])(NaN|Infinity|undefined)(?:$|[^\w])/.exec(text);
      expect(bad?.[1] ?? null, fail(`"${bad?.[1]}" on screen: …${text.slice(Math.max(0, (bad?.index ?? 0) - 60), (bad?.index ?? 0) + 60).replace(/\s+/g, " ")}…`)).toBeNull();
      if (t.viewOnly) expect(after, fail(`the view-only click "${t.name}" changed the project's link`)).toBe(before);
      // (Undo and Redo buttons are history themselves: Ctrl+Z after them goes one step further.)
      else if (after !== before && !/^(undo|redo)\b/i.test(t.name) && !(await somethingOpen(page)) && r() < 0.3) {
        // Undo, with nothing focused in a text box (the paste box keeps the browser's own undo).
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
        await page.keyboard.press("Control+z");
        trail.push("Ctrl+Z");
        expect(await linkNow(page), fail(`Ctrl+Z after "${t.name}" didn't take the project back`)).toBe(before);
      }
    }
  });
}
