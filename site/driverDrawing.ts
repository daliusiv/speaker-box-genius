/**
 * Drawings on a driver page: the dimension drawing above the Mechanical table (front and side view
 * with the published sizes), the small one beside the title and the suggested boxes to scale. All from the engine's
 * `driverShape`, which estimates the sizes a datasheet leaves out: an estimated part is drawn
 * dashed, and its size is never printed.
 */
import { driverShape, type DriverShape, type ShapeKey } from "../packages/engine/src/index.ts";
import type { Driver } from "../packages/schema/src/index.ts";
import type { Design } from "../packages/web/src/sim.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (v: number) => String(Math.round(v * 10) / 10);
/** A size as the Mechanical table writes it. */
const mm = (v: number) => String(Math.round(v * 100) / 100);
/** About how wide a text is at 13 px. */
const textWidth = (s: string) => s.length * 7;

const line = (cls: string, x1: number, y1: number, x2: number, y2: number) => `<path class="${cls}" d="M${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}"/>`;
const circle = (cls: string, x: number, y: number, r: number) => `<circle class="${cls}" cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}"/>`;
const rect = (cls: string, x: number, y: number, w: number, h: number, rx = 0) => `<rect class="${cls}" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"${rx ? ` rx="${rx}"` : ""}/>`;
const text = (x: number, y: number, s: string, anchor: "start" | "middle" | "end" = "middle", cls = "") => `<text${cls ? ` class="${cls}"` : ""} x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}">${esc(s)}</text>`;

/** The driver's shape for its page. */
export const shapeOf = (rec: Driver): DriverShape => driverShape({ physical: rec.physical, sd_cm2: rec.ts.sd_cm2, size_in: rec.size_in });

const hasCutout = (rec: Driver) => !!(rec.physical?.cutout_mm || (rec.physical?.cutout_w_mm && rec.physical.cutout_h_mm));
/** Width and height of a round or rectangular outline. */
const spanOf = (o: DriverShape["frame"]) => ("d" in o ? { w: o.d, h: o.d } : o);
/** "⌀ 186.4", "200 × 120" */
const sizeText = (o: DriverShape["frame"]) => ("d" in o ? `⌀ ${mm(o.d)}` : `${mm(o.w)} × ${mm(o.h)}`);
const outline = (cls: string, o: DriverShape["frame"], x: number, y: number, k: number) => ("d" in o ? circle(cls, x, y, (o.d / 2) * k) : rect(cls, x - (o.w / 2) * k, y - (o.h / 2) * k, o.w * k, o.h * k, 4));

/** The mounting holes on their circle, the first at the top; none unless both are published. */
function holes(cls: string, rec: Driver, x: number, y: number, k: number, r: number): string {
  const p = rec.physical;
  if (!p?.bolt_holes || !p.bolt_circle_mm) return "";
  return Array.from({ length: p.bolt_holes }, (_, i) => {
    const a = (2 * Math.PI * i) / p.bolt_holes! - Math.PI / 2;
    return circle(cls, x + Math.cos(a) * (p.bolt_circle_mm! / 2) * k, y + Math.sin(a) * (p.bolt_circle_mm! / 2) * k, r);
  }).join("");
}

/** "6 holes ⌀ 5 on ⌀ 209.5": as much of it as is published. */
function holesText(rec: Driver): string {
  const p = rec.physical;
  if (!p?.bolt_holes) return "";
  return `${p.bolt_holes} holes${p.bolt_hole_mm !== undefined ? ` ⌀ ${mm(p.bolt_hole_mm)}` : ""}${p.bolt_circle_mm !== undefined ? ` on ⌀ ${mm(p.bolt_circle_mm)}` : ""}`;
}

/** A dimension line between two points, level or upright, with a dot at each end. */
const dimension = (cls: string, x1: number, y1: number, x2: number, y2: number) => line(cls, x1, y1, x2, y2) + circle(`${cls} dot`, x1, y1, 2.2) + circle(`${cls} dot`, x2, y2, 2.2);

/** The parts a driver page can't give a size for, as the caption names them. */
const PART_NAME: Record<ShapeKey, string> = { cutout: "cutout", frame: "frame", flange: "flange", depth: "depth", magnet: "magnet", cone: "cone" };

/** What's dashed and why: "Dashed: the frame and magnet sizes are not fully published, so drawn as an estimate." */
function dashedNote(est: readonly ShapeKey[]): string {
  if (!est.length) return "";
  const names = est.map((k) => PART_NAME[k]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)} sizes are` : `${names[0]} size is`;
  return ` Dashed: the ${list} not fully published, so drawn as an estimate.`;
}

/** The front and side view in one drawing: beside each other, or one under the other on a phone. */
function views(rec: Driver, s: DriverShape, aria: string, narrow: boolean): string {
  const p = rec.physical!;
  const frame = spanOf(s.frame);
  const cut = spanOf(s.cutout);
  const isEst = (k: ShapeKey) => s.estimated.includes(k);
  const e = (k: ShapeKey) => (isEst(k) ? " e" : "");
  // With only the overall depth published, that is the size drawn: from the front of the flange.
  const overall = p.depth_mm === undefined;
  const depthText = overall ? `${mm(p.depth_overall_mm!)} overall` : `${mm(p.depth_mm!)} deep`;
  const frameText = isEst("frame") ? "" : `frame ${"d" in s.frame ? sizeText(s.frame) : mm(s.frame.h)}`;
  const cutText = `cutout ${"d" in s.cutout ? sizeText(s.cutout) : mm(s.cutout.h)}`;
  const width = narrow ? 340 : 686;
  const reach = narrow ? 16 : 26;
  const HALF = 98;
  // The side view's room between the two upright dimensions, then one scale for both views.
  const left = narrow ? 4 + (frameText ? textWidth(frameText) + reach + 10 : 40) : 424;
  const right = width - 4 - textWidth(cutText) - reach - 10;
  const k = Math.min((2 * HALF) / frame.w, (2 * HALF) / frame.h, (right - left) / (s.flange + s.depth));
  const fx = narrow ? 170 : 150;
  const fy = 42 + (frame.h / 2) * k + (narrow ? 0 : HALF - (frame.h / 2) * k);
  const bolts = holesText(rec);
  const frontEnd = fy + (frame.h / 2) * k + (bolts ? 22 : 0);
  const front =
    text(fx, 24, "Front", "middle", "v") +
    outline(`a${e("frame")}`, s.frame, fx, fy, k) +
    outline(`c${e("cutout")}`, s.cutout, fx, fy, k) +
    circle(`f${e("cone")}`, fx, fy, (s.cone / 2) * k) +
    holes("h", rec, fx, fy, k, Math.max(1.6, ((p.bolt_hole_mm ?? 4) / 2) * k)) +
    (bolts ? text(fx, frontEnd, bolts) : "");

  const top = narrow ? frontEnd + 36 : 24;
  const y = narrow ? top + 18 + (frame.h / 2) * k : fy;
  const z0 = left + s.flange * k;
  const back = z0 + s.depth * k;
  const magFront = back - s.magnet.h * k;
  const half = { frame: (frame.h / 2) * k, cut: (cut.h / 2) * k, basket: Math.min(cut.h / 2 - 2, frame.h / 2) * k, mag: (s.magnet.d / 2) * k };
  const below = y + half.frame + 16;
  const from = overall ? left : z0;
  const side =
    text((left + back) / 2, top, "Side", "middle", "v") +
    rect(`s${isEst("frame") || isEst("flange") ? " e" : ""}`, left, y - half.frame, s.flange * k, 2 * half.frame) +
    `<path class="b${overall ? " e" : ""}" d="M${r1(z0)} ${r1(y - half.basket)}L${r1(magFront)} ${r1(y - half.mag * 0.9)}V${r1(y + half.mag * 0.9)}L${r1(z0)} ${r1(y + half.basket)}Z"/>` +
    rect(`s${e("magnet")}`, magFront, y - half.mag, s.magnet.h * k, 2 * half.mag) +
    line("d", from, y + half.frame + 2, from, below + 5) +
    line("d", back, y + half.mag + 3, back, below + 5) +
    dimension("d", from, below, back, below) +
    text((from + back) / 2, below + 20, depthText) +
    line("k l", z0 + 4, y - half.cut, back + reach + 5, y - half.cut) +
    line("k l", z0 + 4, y + half.cut, back + reach + 5, y + half.cut) +
    dimension("k", back + reach, y - half.cut, back + reach, y + half.cut) +
    text(back + reach + 10, y + 4, cutText, "start", "k") +
    (frameText
      ? line("d", left - 3, y - half.frame, left - reach - 1, y - half.frame) +
        line("d", left - 3, y + half.frame, left - reach - 1, y + half.frame) +
        dimension("d", left - reach + 4, y - half.frame, left - reach + 4, y + half.frame) +
        text(left - reach - 4, y + 4, frameText, "end")
      : "");
  return `<svg class="chart dd" viewBox="0 0 ${width} ${Math.round(below + 38)}" role="img" aria-label="${esc(aria)}">${front}${side}</svg>`;
}

/** The dimension drawing; empty without a published cutout and a depth. */
export function dimensionDrawing(rec: Driver): string {
  const p = rec.physical;
  if (!p || !hasCutout(rec) || (p.depth_mm === undefined && p.depth_overall_mm === undefined)) return "";
  const s = shapeOf(rec);
  const overall = p.depth_mm === undefined;
  const aria = `${rec.brand} ${rec.model}, front and side view: cutout ${sizeText(s.cutout).replace("⌀ ", "")} mm, ${overall ? `overall depth ${mm(p.depth_overall_mm!)}` : `depth ${mm(p.depth_mm!)}`} mm${s.estimated.includes("frame") ? "" : `, frame ${sizeText(s.frame).replace("⌀ ", "")} mm`}`;
  const order: ShapeKey[] = ["frame", "flange", "magnet", "cone"];
  return `<figure class="dimdraw"><div class="ch-wide">${views(rec, s, aria, false)}</div><div class="ch-narrow">${views(rec, s, aria, true)}</div><figcaption>Sizes in mm.${dashedNote(order.filter((k) => s.estimated.includes(k)))}</figcaption></figure>
`;
}

/** The dust cap as a share of the cone: for looks only, in the title's drawing and on the boxes. */
const CAP = 0.305;

/** The small drawing beside the page's title: no numbers, and hidden from screen readers. Empty without a published cutout. */
export function titleDrawing(rec: Driver): string {
  if (!hasCutout(rec)) return "";
  const s = shapeOf(rec);
  const f = spanOf(s.frame);
  const k = 116 / Math.max(f.w, f.h);
  const cone = (s.cone / 2) * k;
  const edge = Math.min(spanOf(s.cutout).w, spanOf(s.cutout).h) / 2 * k;
  return `<div class="hd-pic"><svg viewBox="0 0 120 120" aria-hidden="true">${outline(`t1${s.estimated.includes("frame") ? " e" : ""}`, s.frame, 60, 60, k)}${outline("t2", s.cutout, 60, 60, k)}${circle("t3", 60, 60, Math.min(edge - 2, cone + 3))}${circle(`t4${s.estimated.includes("cone") ? " e" : ""}`, 60, 60, cone - 2)}${circle("t5", 60, 60, (cone - 2) * CAP)}${holes("t6", rec, 60, 60, k, 2)}</svg></div>`;
}

export const DRAWING_STYLE = `
.hd-row{display:flex;gap:1.4rem;align-items:center}
.hd-row>div:first-child{flex:1 1 0;min-width:0}
.hd-pic{flex:none;line-height:0}
.hd-pic svg{display:block;width:120px;height:120px}
.t1{fill:#252d39;stroke:#acb6c3;stroke-width:1.5}
.t2{fill:#151a23}
.t3{fill:#2b3442}
.t4{fill:#39465a;stroke:#151a23}
.t5{fill:#1b212b;stroke:#acb6c3}
.t6{fill:#10141b}
.e{stroke-dasharray:5 4}
.dimdraw{margin:1.2rem 0;padding:.6rem .6rem .5rem;border:1px solid var(--border);border-radius:.7rem;background:var(--card)}
.dimdraw figcaption{margin:.3rem 0 0 .3rem}
.dimdraw text{fill:var(--fg);font:13px system-ui,sans-serif}
.dimdraw text.v{fill:var(--muted)}
.dd .a,.dd .c{fill:none;stroke:#acb6c3;stroke-width:1.6}
.dd .c{stroke:#55b9c6}
.dd .f,.dd .s{fill:#252d39}
.dd .s,.dd .b{stroke:#acb6c3;stroke-width:1.6}
.dd .b{fill:#1f2732}
.dd .h{fill:#10141b;stroke:#acb6c3;stroke-width:1.2}
.dd .d{stroke:#8e96aa}
.dd .k{stroke:#55b9c6}
.dd .k.l{stroke:#3f7f89}
.dd .d.dot{fill:#8e96aa;stroke:none}
.dd .k.dot{fill:#55b9c6;stroke:none}
.dd text.k{fill:#7fd0da;stroke:none}
.bx path,.bx rect,.bx .w{stroke:#acb6c3;stroke-width:1.5;stroke-linejoin:round}
.bx .o1{fill:#222a36}
.bx .o2{fill:#2b3442}
.bx .o3{fill:#18202a}
.bx .w,.bx .w2{fill:#10141b}
.bx .w.e{stroke-dasharray:4 3}
.bx .f{fill:#252d39}
.bx .f,.bx .w2{stroke:#acb6c3}
.bx .p{fill:#0a0d12}
.dimdraw text.n{font-size:14px}
@media (max-width:600px){.hd-row{gap:.9rem}.hd-pic svg{width:76px;height:76px}}
`;

// ---------------------------------------------------------------------------
// The suggested boxes, to scale
// ---------------------------------------------------------------------------

/** Panel thickness of the example boxes (mm). */
const WALL = 18;
/** Inside proportions of the example shape: the golden ratio, height : width : depth. */
const GOLDEN = { h: (1 + Math.sqrt(5)) / 2, w: 1, d: (Math.sqrt(5) - 1) / 2 };
/** Least room around each part on the front, and behind the driver (mm). */
const ROOM = 10;
/** The longest inside size over the shortest, at most: past it the shape is a plank, not an example to build from (the golden ratio's is 2.6). */
const MAX_STRETCH = 4;
/** How far the side recedes, per mm of depth. */
const SLANT = 0.45;

export interface Inside {
  h: number;
  w: number;
  d: number;
}

/**
 * The inside of a box of `litres` (mm): the golden ratio, or the nearest to it that gives every
 * side at least what it `needs`. Null when no box of that size does.
 */
export function insideFor(litres: number, needs: Inside): Inside | null {
  const mm3 = litres * 1e6;
  const keys = ["h", "w", "d"] as const;
  const out: Inside = { ...GOLDEN };
  const set = new Set<keyof Inside>();
  for (;;) {
    const free = keys.filter((k) => !set.has(k));
    const fixed = [...set].reduce((v, k) => v * needs[k], 1);
    if (!free.length) return null;
    const scale = (mm3 / fixed / free.reduce((v, k) => v * GOLDEN[k], 1)) ** (1 / free.length);
    for (const k of keys) out[k] = set.has(k) ? needs[k] : GOLDEN[k] * scale;
    const short = free.filter((k) => out[k] < needs[k] - 1e-9);
    if (!short.length) return out;
    for (const k of short) set.add(k);
  }
}

/** A part on the front, its span in mm and how to draw it round a centre at a scale. */
interface Part {
  w: number;
  h: number;
  draw: (x: number, y: number, k: number) => string;
}
/** The front's parts, top to bottom: rows of parts side by side. */
type Rows = Part[][];

const roundDriver = (s: DriverShape, cone: string, cap: boolean): Part => {
  const f = spanOf(s.frame);
  return {
    ...f,
    draw: (x, y, k) => outline(`w${s.estimated.includes("frame") ? " e" : ""}`, s.frame, x, y, k) + `<circle class="f"${cone} cx="${r1(x)}" cy="${r1(y)}" r="${r1((s.cone / 2) * k)}"/>` + (cap ? circle("w2", x, y, (s.cone / 2) * k * CAP) : ""),
  };
};

/** The parts a box has on its front, in the ways they can be laid out. */
function layouts(rec: Driver, d: Design): Rows[] {
  const driver = roundDriver(shapeOf(rec), "", true);
  const x = d.design;
  const color = ` style="stroke:${d.color}"`;
  if (x.kind === "vented") {
    const slot = x.shape === "slot";
    const open = slot ? { w: x.slotWidth_cm * 10, h: x.slotHeight_cm * 10 } : { w: x.diameter_cm * 10, h: x.diameter_cm * 10 };
    const lip = slot ? 0 : x.flare_cm > 0 ? x.flare_cm * 10 : 3;
    const port: Part = {
      w: open.w + 2 * lip,
      h: open.h + 2 * lip,
      draw: (cx, cy, k) =>
        slot
          ? `<rect class="p"${color} x="${r1(cx - (open.w / 2) * k)}" y="${r1(cy - (open.h / 2) * k)}" width="${r1(open.w * k)}" height="${r1(open.h * k)}"/>`
          : `<circle class="f"${color} cx="${r1(cx)}" cy="${r1(cy)}" r="${r1((open.w / 2 + lip) * k)}"/><circle class="p"${color} cx="${r1(cx)}" cy="${r1(cy)}" r="${r1((open.w / 2) * k)}"/>`,
    };
    const ports = Array.from({ length: x.count }, () => port);
    return [[[driver], ports], ...(ports.length > 1 ? [[[driver], ...ports.map((p) => [p])]] : [])];
  }
  if (x.kind === "pr") {
    // A PR's frame isn't published: worked out from its cone area, so dashed.
    const pr = roundDriver(driverShape({ sd_cm2: x.params.sd_cm2 }), color, false);
    const all = Array.from({ length: x.count }, () => pr);
    const pairs = Array.from({ length: Math.ceil(x.count / 2) }, (_, i) => all.slice(2 * i, 2 * i + 2));
    return [[[driver], ...all.map((p) => [p])], ...(x.count > 1 ? [[[driver], ...pairs], [[driver, pr], ...Array.from({ length: Math.ceil((x.count - 1) / 2) }, (_, i) => all.slice(1 + 2 * i, 3 + 2 * i))]] : [])];
  }
  return [[[driver]]];
}

const rowW = (row: Part[]) => row.reduce((n, p) => n + p.w, 0) + ROOM * (row.length - 1);
const rowH = (row: Part[]) => Math.max(...row.map((p) => p.h));

export interface ExampleBox {
  design: Design;
  /** Inside, mm. */
  inside: Inside;
  /** Nearest the golden ratio, or changed so the parts fit. */
  golden: boolean;
  rows: Rows;
}

/**
 * An example box for a design: its net volume as the inside, in the golden ratio when the driver
 * fits its depth and the driver, port and passive radiators fit its front, else the nearest shape
 * they do fit. Null when they fit none worth building (and for an infinite baffle, which has no box).
 */
export function exampleBox(rec: Driver, design: Design): ExampleBox | null {
  if (design.design.kind === "ib") return null;
  const s = shapeOf(rec);
  const g = insideFor(design.vb_l, { h: 0, w: 0, d: 0 })!;
  let best: (ExampleBox & { off: number }) | null = null;
  for (const rows of layouts(rec, design)) {
    const inside = insideFor(design.vb_l, {
      h: rows.reduce((n, r) => n + rowH(r), 0) + ROOM * (rows.length + 1) - 2 * WALL,
      w: Math.max(...rows.map(rowW)) + 2 * ROOM - 2 * WALL,
      d: s.depth + ROOM,
    });
    if (!inside || Math.max(inside.h, inside.w, inside.d) > MAX_STRETCH * Math.min(inside.h, inside.w, inside.d)) continue;
    const off = Math.abs(Math.log(inside.h / g.h)) + Math.abs(Math.log(inside.w / g.w)) + Math.abs(Math.log(inside.d / g.d));
    if (!best || off < best.off - 1e-9) best = { design, inside, golden: off < 1e-6, rows, off };
  }
  return best;
}

const BOX_NAME = { vented: "Ported", sealed: "Sealed", pr: "Passive radiator" } as const;

/** One box at scale k, its front's bottom left corner at (x, base). */
function boxSvg(b: ExampleBox, x: number, base: number, k: number): string {
  const W = (b.inside.w + 2 * WALL) * k;
  const H = (b.inside.h + 2 * WALL) * k;
  const s = (b.inside.d + 2 * WALL) * k * SLANT;
  const top = base - H;
  let out =
    `<path class="o2" d="M${r1(x)} ${r1(top)}l${r1(s)} ${r1(-s)}h${r1(W)}l${r1(-s)} ${r1(s)}z"/><path class="o3" d="M${r1(x + W)} ${r1(top)}l${r1(s)} ${r1(-s)}v${r1(H)}l${r1(-s)} ${r1(s)}z"/>` + rect("o1", x, top, W, H);
  // The room left is shared above, between and below the rows; a port sits nearer the bottom.
  const free = H - b.rows.reduce((n, r) => n + rowH(r) * k, 0);
  const mid = b.design.design.kind === "vented" ? 2.75 : 1;
  const unit = free / (2 + mid * (b.rows.length - 1));
  let y = top + unit;
  for (const row of b.rows) {
    const h = rowH(row) * k;
    const gap = Math.min(30 * k, (W - row.reduce((n, p) => n + p.w * k, 0)) / (row.length + 1));
    let cx = x + (W - row.reduce((n, p) => n + p.w * k, 0) - gap * (row.length - 1)) / 2;
    for (const p of row) {
      out += p.draw(cx + (p.w * k) / 2, y + h / 2, k);
      cx += p.w * k + gap;
    }
    y += h + unit * mid;
  }
  return out;
}

/** The boxes side by side, or one under the other on a phone, all at one scale. */
function boxesSvg(boxes: ExampleBox[], narrow: boolean): string {
  const width = narrow ? 340 : 686;
  const cell = narrow ? width : width / boxes.length;
  const span = (b: ExampleBox) => ({ w: b.inside.w + 2 * WALL + (b.inside.d + 2 * WALL) * SLANT, h: b.inside.h + 2 * WALL + (b.inside.d + 2 * WALL) * SLANT });
  const k = Math.min(...boxes.map((b) => Math.min((narrow ? 200 : 247) / span(b).h, (cell - 24) / span(b).w)));
  const tall = Math.max(...boxes.map((b) => span(b).h)) * k;
  let y = 14;
  let body = "";
  boxes.forEach((b, i) => {
    const base = y + (narrow ? span(b).h * k : tall);
    const x = (narrow ? 0 : i * cell) + (cell - span(b).w * k) / 2;
    const mid = x + ((b.inside.w + 2 * WALL) * k) / 2;
    const cm = (v: number) => Math.round((v + 2 * WALL) / 10);
    // The label sits under the front, but never past the drawing's edge.
    const size = `${r1(b.design.vb_l)} L · ${cm(b.inside.h)} × ${cm(b.inside.w)} × ${cm(b.inside.d)} cm`;
    const lx = Math.min(width - 4 - textWidth(size) / 2, Math.max(4 + textWidth(size) / 2, mid));
    body += boxSvg(b, x, base, k) + text(lx, base + 22, BOX_NAME[b.design.design.kind as keyof typeof BOX_NAME], "middle", "n") + text(lx, base + 41, size, "middle", "v");
    if (narrow) y = base + 41 + 26;
  });
  const height = narrow ? y - 26 + 10 : 14 + tall + 50;
  const n = ["", "", "two ", "three "][boxes.length] ?? "";
  return `<svg class="chart bx" viewBox="0 0 ${width} ${Math.round(height)}" role="img" aria-label="${boxes.length > 1 ? `The ${n}suggested boxes drawn to the same scale` : "The suggested box drawn to scale"}">${body}</svg>`;
}

/** The suggested boxes drawn to scale, under their table; empty when the page has none to draw. */
export function boxesDrawing(rec: Driver, designs: readonly Design[]): string {
  const boxes = designs.filter((d) => !d.compare).map((d) => exampleBox(rec, d)).filter((b) => b !== null);
  if (!boxes.length) return "";
  const golden = boxes.every((b) => b.golden) ? "golden ratio" : "golden ratio where the parts fit it";
  const ported = boxes.some((b) => b.design.design.kind === "vented");
  const dashed = shapeOf(rec).estimated.includes("frame") || boxes.some((b) => b.design.design.kind === "pr");
  return `<figure class="dimdraw"><div class="ch-wide">${boxesSvg(boxes, false)}</div><div class="ch-narrow">${boxesSvg(boxes, true)}</div><figcaption>To scale. Example shapes (${golden}, 18 mm walls), outside height × width × depth, before the space the driver ${ported ? "and port take" : "takes"}.${dashed ? " Dashed: frame size not published." : ""}</figcaption></figure>
`;
}
