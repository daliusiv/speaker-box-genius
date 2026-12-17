/**
 * Plain breakage a walkthrough step can catch without anyone looking at its picture: a number
 * that came out as NaN, a page that scrolls sideways on a phone, text cut off by its box. The
 * tour kit reads these facts from the page before each screenshot and records the flags next to
 * the step's console errors, so the nightly reviewer can skip changed pictures that have neither
 * (a restyle that moved everything) on weekdays and still not miss broken ones.
 */
export interface PageFacts {
  /** The visible text of the page or the element being shot. */
  text: string;
  /** How far the page is wider than its layout width, in CSS px (0 = no sideways scroll). A phone zooms out to fit, so the window's own width would hide it. */
  sideways: number;
  /** Texts cut off by their own box (overflow hidden, no ellipsis), in the window. */
  clipped: string[];
}

const BAD = /(?<![\w-])(NaN|undefined|-?Infinity|\[object Object\])(?![\w-])/g;

/** Words that only show when a value went wrong. */
export function flagText(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(BAD)) found.add(m[1]!);
  return [...found].map((w) => `check: the screen shows "${w}"`);
}

/** The step's check lines from what the page reported. Sideways scroll counts on phones only. */
export function flagFacts(facts: PageFacts, phone: boolean): string[] {
  const out = flagText(facts.text);
  if (phone && facts.sideways > 1) out.push(`check: the page scrolls sideways by ${Math.round(facts.sideways)} px`);
  for (const c of facts.clipped.slice(0, 5)) out.push(`check: text cut off: "${c}"`);
  if (facts.clipped.length > 5) out.push(`check: ${facts.clipped.length - 5} more cut-off texts`);
  return out;
}

/**
 * Runs in the browser (passed to Playwright's evaluate), so it must not use anything from outside
 * its own body. `root` is the element being shot, or null for the whole window.
 */
export function readPage(root: Element | null): PageFacts {
  const el = (root ?? document.body) as HTMLElement;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const clipped: string[] = [];
  // The shot element itself too: a step that shoots one clipped box is checked as well.
  for (const e of [el, ...Array.from(el.querySelectorAll<HTMLElement>("*"))]) {
    if (clipped.length > 20) break;
    if (e.closest("svg, canvas, input, select, textarea, [aria-hidden='true']")) continue;
    // The box's own text: its text nodes and those of inline children (`Label: <b>long</b>`), whose own box has no clientWidth to check.
    const texts: Node[] = [];
    const collect = (p: Element) => {
      for (const n of Array.from(p.childNodes)) {
        if (n.nodeType === 3) texts.push(n);
        else if (n.nodeType === 1 && getComputedStyle(n as Element).display === "inline" && !(n as Element).matches("svg, [aria-hidden='true']")) collect(n as Element);
      }
    };
    collect(e);
    const own = texts
      .map((n) => n.textContent ?? "")
      .join("")
      .trim();
    // Text for screen readers only (.sr-only, a hidden legend) is a 1 px box on purpose.
    if (!own || e.clientWidth <= 2 || e.clientHeight <= 2) continue;
    const s = getComputedStyle(e);
    if (s.textOverflow === "ellipsis" || s.visibility === "hidden") continue;
    if (!/hidden|clip/.test(s.overflowX) || e.scrollWidth <= e.clientWidth + 1) continue;
    const r = e.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= h || r.right <= 0 || r.left >= w) continue;
    // Only the box's own text counts: a wider child (a chart, a long row) is not this box's text cut off.
    const range = document.createRange();
    const left = r.left + e.clientLeft;
    const right = left + e.clientWidth;
    let cut = false;
    for (const n of texts) {
      range.selectNodeContents(n);
      for (const t of Array.from(range.getClientRects())) if (t.width > 0 && (t.right > right + 1 || t.left < left - 1)) cut = true;
    }
    if (!cut) continue;
    clipped.push(own.length > 40 ? own.slice(0, 40) + "…" : own);
  }
  return { text: el.innerText ?? "", sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth, clipped };
}
