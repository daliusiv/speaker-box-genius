/**
 * The layout check: measures a screen in the browser and lists what breaks the UI rules
 * (claude rules-ui / the kit). Runs inside the page: `page.evaluate(measure, { root, tokens })`.
 * Each finding is one line, so a failing test reads as a to-do list.
 */
export interface Scales {
  space: number[];
  font: number[];
  radius: number[];
  /** From a section's divider to its first control or text, and from its last one to its end (#1725). */
  section: { top: number; bottom: number };
}

export function measure({ root: rootSel, scales, demoRows, groups: extraGroups }: { root: string; scales: Scales; demoRows?: string; groups?: string }): string[] {
  const root = document.querySelector(rootSel);
  if (!root) return [`${rootSel}: not on the page`];
  const out: string[] = [];
  // Space tokens ± a hairline (a border taken off or added in calc()).
  const SPACE = new Set([0, 1, 2, ...scales.space.flatMap((v) => [v - 1, v, v + 1])]);
  const FONT = new Set(scales.font);
  const RADIUS = new Set([0, ...scales.radius]);
  const coarse = matchMedia("(pointer: coarse)").matches;
  const phone = innerWidth < 768;

  const inClosedDetails = (e: Element) => {
    for (let d = e.closest("details:not([open])"); d; d = d.parentElement?.closest("details:not([open])") ?? null) {
      const summary = d.querySelector(":scope > summary");
      if (!(summary && summary.contains(e)) && e !== d) return true;
    }
    return false;
  };
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(e);
    // [data-legacy]: a not-yet-migrated part shown inside a migrated screen (checked once it migrates).
    return s.visibility !== "hidden" && +s.opacity > 0.05 && !e.closest("[inert],[aria-hidden=true],[data-legacy]") && !inClosedDetails(e);
  };
  const name = (e: Element) => {
    const parts: string[] = [];
    for (let n: Element | null = e, i = 0; n && n !== root.parentElement && i < 3; n = n.parentElement, i++) {
      const c = [...n.classList].slice(0, 2);
      parts.unshift(n.tagName.toLowerCase() + (c.length ? `.${c.join(".")}` : ""));
    }
    return parts.join(" > ");
  };
  const text = (e: Element) => (e.getAttribute("aria-label") || e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 32);
  const px = (v: string) => Math.round(parseFloat(v) * 10) / 10;
  const ownText = (e: Element) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
  const all = [...root.querySelectorAll("*")].filter((e) => !(e.closest("svg") && e.tagName.toLowerCase() !== "svg") && visible(e));

  // 1. Values off the token scales (spacing, text size, radius).
  const off = new Map<string, Set<string>>();
  const note = (what: string, e: Element) => {
    if (!off.has(what)) off.set(what, new Set());
    off.get(what)!.add(name(e));
  };
  for (const e of all) {
    const s = getComputedStyle(e);
    // Horizontal margins are left out (auto margins push things aside); gaps count on flex and grid only.
    const layout = /flex|grid/.test(s.display) && [...e.children].filter(visible).length > 1;
    if (e.matches("input[type=radio], input[type=checkbox]")) continue;
    for (const p of ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "marginTop", "marginBottom", "rowGap", "columnGap"] as const) {
      if (p.endsWith("Gap") && !layout) continue;
      const v = px(s[p]);
      if (v > 0 && v < 100 && !SPACE.has(v)) note(`${p.replace(/(Top|Right|Bottom|Left)$/, "")} ${v}px`, e);
    }
    if (ownText(e) && !FONT.has(px(s.fontSize))) note(`font-size ${px(s.fontSize)}px`, e);
    const r = px(s.borderTopLeftRadius);
    if (r > 0 && r < 500 && !RADIUS.has(r) && !s.borderTopLeftRadius.includes("%") && (s.borderTopStyle !== "none" || s.backgroundColor !== "rgba(0, 0, 0, 0)")) note(`radius ${r}px`, e);
  }
  for (const [what, where] of off) out.push(`off the token scale: ${what} on ${[...where].slice(0, 3).join(" | ")}${where.size > 3 ? ` (+${where.size - 3})` : ""}`);

  // 2. Field and value rows end on one right edge within their card, section or disclosure.
  const groups = new Map<Element, { right: number; what: string }[]>();
  for (const f of root.querySelectorAll(".ui-field")) {
    if (!visible(f)) continue;
    // InlineFields on one row (W × H, Kerf): each field is its own label + box, not on the card's control column.
    const inline = f.parentElement?.closest(".ui-inline-fields");
    if (inline && f.parentElement === inline && getComputedStyle(inline).display === "flex") continue;
    const box = f.closest([".ui-disclosure-body, .ui-section-body, .ui-section, .ui-card, .ui-sheet", extraGroups].filter(Boolean).join(", ")) ?? root;
    for (const k of f.children) {
      if (k.matches(".ui-field-label, .ui-field-label-marked, .ui-field-hint") || !visible(k)) continue;
      if (!groups.has(box)) groups.set(box, []);
      groups.get(box)!.push({ right: Math.round(k.getBoundingClientRect().right), what: text(f.querySelector(".ui-field-label") ?? f) });
    }
  }
  for (const [box, rows] of groups) {
    const edges = [...new Set(rows.map((r) => r.right))];
    if (edges.length > 1 && Math.max(...edges) - Math.min(...edges) > 1)
      out.push(`right edges differ in ${name(box)}: ${rows.map((r) => `${r.what} ${r.right}`).join(", ")}`);
  }

  // 3. A Stack's children are one gap apart.
  for (const st of root.querySelectorAll(".ui-stack")) {
    if (!visible(st)) continue;
    const gap = px(getComputedStyle(st).rowGap);
    const kids = [...st.children].filter(visible).map((k) => k.getBoundingClientRect());
    for (let i = 1; i < kids.length; i++) {
      const g = Math.round(kids[i]!.top - kids[i - 1]!.bottom);
      if (Math.abs(g - gap) > 1) out.push(`stack gap ${g}px instead of ${gap}px in ${name(st)}`);
    }
  }

  // 4. Text cut off without an ellipsis and its full text as a tooltip (screen-reader-only text is clipped on purpose).
  for (const e of all) {
    if (!ownText(e) || e.scrollWidth <= e.clientWidth + 1 || e.closest(".sr-only, .ui-sr-only")) continue;
    const s = getComputedStyle(e);
    if (!/(hidden|clip)/.test(s.overflowX)) continue;
    if (s.textOverflow !== "ellipsis") out.push(`clipped text "${text(e)}" in ${name(e)}`);
    else if (!e.closest("[title]")) out.push(`ellipsis without a title "${text(e)}" in ${name(e)}`);
  }

  // 5. Nothing wider than the window (rows that scroll inside themselves are fine).
  const scrolls = (e: Element) => {
    for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 1) return true;
    }
    return false;
  };
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`page overflows: ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);
  for (const e of all) {
    const b = e.getBoundingClientRect();
    if ((b.right > innerWidth + 1 || b.left < -1) && getComputedStyle(e).position !== "fixed" && !scrolls(e) && (ownText(e) || e.matches("button, input, select, a")))
      out.push(`off screen (${Math.round(b.left)}–${Math.round(b.right)}px): "${text(e)}" in ${name(e)}`);
  }

  // 6. Phones: at most 3 buttons side by side in a row.
  if (phone) {
    const rows = new Map<Element, number[]>();
    for (const b of root.querySelectorAll(".ui-button")) {
      if (!visible(b) || b.closest("[role=tablist], [role=radiogroup], [role=menu], .ui-segmented, .ui-chip-group")) continue;
      if (demoRows && b.parentElement!.matches(demoRows)) continue;
      const row = b.parentElement!;
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row)!.push(Math.round(b.getBoundingClientRect().top));
    }
    for (const [row, tops] of rows) {
      const lines = new Map<number, number>();
      for (const t of tops) {
        const k = [...lines.keys()].find((y) => Math.abs(y - t) < 6) ?? t;
        lines.set(k, (lines.get(k) ?? 0) + 1);
      }
      for (const n of lines.values()) if (n > 3) out.push(`${n} buttons in one phone row: ${name(row)}`);
    }
  }

  // 7. One primary in view.
  // With a modal open, the page behind it is dimmed and inert: count the top dialog's primaries.
  const top = [...document.querySelectorAll("dialog[open]")].filter((d) => d.matches(":modal")).pop() ?? document;
  const primaries = [...top.querySelectorAll(".ui-button[data-variant=primary]")].filter((b) => {
    const r = b.getBoundingClientRect();
    return visible(b) && r.bottom > 0 && r.top < innerHeight;
  });
  if (primaries.length > 1) out.push(`${primaries.length} primary buttons in view: ${primaries.map(text).join(", ")}`);

  // 8. Text in diagrams and charts: nothing drawn below the 12 px floor (font-size × the SVG's scale).
  for (const t of root.querySelectorAll("svg text")) {
    if (!visible(t) || !t.textContent!.trim()) continue;
    const m = (t as SVGTextElement).ownerSVGElement?.getScreenCTM();
    const size = parseFloat(getComputedStyle(t).fontSize) * (m ? Math.hypot(m.a, m.b) : 1);
    if (size < 11.5) out.push(`svg text ${Math.round(size * 10) / 10}px "${text(t)}" in ${name((t as SVGTextElement).ownerSVGElement ?? t)}`);
  }

  // 9. A select shows its whole choice (the clip check can't see inside a native select).
  const ctx = document.createElement("canvas").getContext("2d")!;
  for (const sel of root.querySelectorAll("select")) {
    if (!visible(sel)) continue;
    const s = getComputedStyle(sel);
    ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const label = (sel as HTMLSelectElement).selectedOptions[0]?.text ?? "";
    const room = sel.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    if (ctx.measureText(label).width > room + 1) out.push(`select text cut "${label}" (${Math.round(ctx.measureText(label).width)}px in ${Math.round(room)}px) in ${name(sel)}`);
  }

  // 11. Every section (closed ones are opened for the look) has the same room above its first and below its last control or text.
  for (const d of root.querySelectorAll<HTMLDetailsElement>("details.ui-section")) {
    if (inClosedDetails(d) || !visible(d.querySelector("summary")!)) continue;
    const was = d.open;
    d.open = true;
    const body = d.querySelector<HTMLElement>(":scope > .ui-section-body")!;
    let [first, last] = [Infinity, -Infinity];
    const add = (r: DOMRect, height = r.height) => {
      if (r.width < 1 || r.height < 1) return;
      first = Math.min(first, r.top + (r.height - height) / 2);
      last = Math.max(last, r.bottom - (r.height - height) / 2);
    };
    for (const e of body.querySelectorAll("*")) {
      // A number's field is the box round it: its input is taller, for taps.
      if (!visible(e) || e.closest(".sr-only, .ui-sr-only") || (e.closest("svg") && e.tagName !== "svg") || (e.matches("input") && e.closest(".ui-number, .ui-stepper, .ui-text"))) continue;
      const s = getComputedStyle(e);
      const drawn = (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none") || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor);
      if (drawn || e.matches("input, select, textarea, button, svg, canvas, img, hr")) add(e.getBoundingClientRect(), e.matches(".ui-slider") ? 20 : undefined);
      for (const n of e.childNodes) {
        if (n.nodeType !== 3 || !n.textContent!.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) add(r);
      }
    }
    if (last > first) {
      const b = body.getBoundingClientRect();
      const got = { top: first - b.top - parseFloat(getComputedStyle(body).borderTopWidth), bottom: b.bottom - last };
      for (const side of ["top", "bottom"] as const)
        if (Math.abs(got[side] - scales.section[side]) > 1) out.push(`section "${text(d.querySelector(".ui-section-title")!)}": ${px(String(got[side]))}px at the ${side} instead of ${scales.section[side]}px`);
    }
    d.open = was;
  }

  // 10. Touch: small controls still take a tap 21 px above and below their middle.
  if (coarse) {
    const y0 = scrollY;
    // An open menu's list lies over the controls behind it by design: out of the way while their taps are tried.
    const lists = [...document.querySelectorAll<HTMLElement>(".ui-menu-list")].map((el) => ({ el, was: el.style.visibility }));
    const showLists = (over: Element | null) => lists.forEach(({ el, was }) => (el.style.visibility = over && !el.contains(over) ? "hidden" : was));
    for (const e of root.querySelectorAll(".ui-button, button.ui-chip, .ui-text-button, .ui-slider, .footer-nav a")) {
      if (!visible(e) || e.getBoundingClientRect().height >= 44) continue;
      // Catalogue rows stack variants a line apart; a screen never does.
      if (demoRows && e.closest(demoRows)) continue;
      showLists(e);
      e.scrollIntoView({ block: "center" });
      const r = e.getBoundingClientRect();
      for (const dy of [-21, 21]) {
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy);
        // Two controls 8 px apart on touch share a few px of their 44 px tap areas: a hit on the neighbour there counts if 18 px still reaches this one.
        const shared = !!hit && !e.contains(hit) && !!hit.closest("button, a, label, input, select, summary") && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + Math.sign(dy) * 18));
        if (!hit || (!e.contains(hit) && !shared)) out.push(`tap ${dy > 0 ? "below" : "above"} "${text(e)}" misses (${hit ? name(hit) : "nothing"})`);
      }
    }
    showLists(null);
    scrollTo(0, y0);
  }
  return out;
}
