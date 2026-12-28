/**
 * What must hold for every one-cabinet speaker Build makes (#1190): the checks the matrix test runs
 * on each generated case. Each returns the broken rules in plain words, tagged `[rule]`, so one run
 * lists everything wrong with a case.
 *
 * Geometry here is worked out again from the plan's and the 3D view's own numbers, not through the
 * helpers Build uses, so a helper that is wrong doesn't check itself.
 */
import { bandpassBuildOf } from "../src/bandpassBuild.ts";
import { buildCutOf } from "../src/buildCut.ts";
import { cabinetStep } from "../src/cabinet.ts";
import { cabinetIssues } from "../src/checksBuild.ts";
import { freecadFor } from "../src/freecadExport.ts";
import { freecadMacro, shapeSections } from "@sbg/engine";
import { cachedMechanics, mountOf, shapeOfWay } from "../src/driverMechanics.ts";
import { boxCutSet, boxInsidePieces, meshForState } from "../src/preview3d.ts";
import { PRESETS, frame, prepareScene } from "../src/render3d.ts";
import { cabinetPlan, mainSpaceOff, spaceVolume, ventsOf, type CabinetPlan, type Space } from "../src/sections.ts";
import { canonical, speakerDesign, viewOf, wayName } from "../src/speaker.ts";
import type { AppState } from "../src/state.ts";

/** A cuboid in the cabinet (mm): x across from the outside left, y down from the outside top, z back from the front's inner face. */
interface Cuboid {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

const EPS = 1.5;
const overlap1 = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
const overlaps = (a: Cuboid, b: Cuboid, by = EPS) => overlap1(a.x0, a.x1, b.x0, b.x1) > by && overlap1(a.y0, a.y1, b.y0, b.y1) > by && overlap1(a.z0, a.z1, b.z0, b.z1) > by;
const outerOf = (sp: Space): Cuboid => ({ x0: sp.outer.x, x1: sp.outer.x + sp.outer.w, y0: sp.outer.y, y1: sp.outer.y + sp.outer.h, z0: 0, z1: sp.outer.d });

/** How far a circle reaches into a rectangle on the front (mm); 0 when apart. */
function reach(cx: number, cy: number, r: number, c: Cuboid): number {
  const dx = Math.max(c.x0 - cx, 0, cx - c.x1);
  const dy = Math.max(c.y0 - cy, 0, cy - c.y1);
  const d = Math.hypot(dx, dy);
  if (d === 0) return r + Math.min(cx - c.x0, c.x1 - cx, cy - c.y0, c.y1 - cy);
  return Math.max(0, r - d);
}
/** How far a circle sticks out of a rectangle (mm); 0 when inside. */
const sticksOut = (cx: number, cy: number, r: number, c: Cuboid) => Math.max(0, c.x0 - (cx - r), cx + r - c.x1, c.y0 - (cy - r), cy + r - c.y1);

export interface Checked {
  plan: CabinetPlan | null;
  broken: string[];
  /** Checks' rows for the cabinet (kinds). */
  rows: string[];
}

/** A plan in words that don't depend on the ways' ids or the order they were added in. */
export function planKey(s: AppState): unknown {
  const p = cabinetPlan(s);
  if (!p) return null;
  const role = (i: number) => canonical(s).speaker.ways[i]!.role + (canonical(s).speaker.ways.slice(0, i).some((w) => w.role === canonical(s).speaker.ways[i]!.role) ? "2" : "");
  return {
    size: p.size,
    solved: p.solved,
    floor: p.floor,
    spare: p.spare_cm,
    spaces: p.spaces.map((sp) => ({ way: role(sp.way), shape: sp.shape, outer: sp.outer, inside: sp.inside, open: sp.open, net: Math.round(sp.net_l * 100) / 100, least: sp.least_l, holds: sp.holds.map(role), within: (sp.within ?? []).map(role), vents: sp.vents, passage: sp.passage, neck: sp.neck ?? null, board: sp.board ?? null })),
    places: p.places.map((q) => [Math.round(q.x_cm * 100) / 100, Math.round(q.y_cm * 100) / 100]),
    overlaps: p.overlaps.map((o) => ({ ...o, upper: role(o.upper), lower: role(o.lower) })),
    rows: cabinetIssues(s).map((i) => i.kind),
  };
}

/** Every rule of #1190 on one project. `only`: leave the slow 3D frames out (the fast tier). */
export function check(s: AppState, opts: { frames?: boolean } = {}): Checked {
  const broken: string[] = [];
  const bad = (rule: string, text: string) => broken.push(`[${rule}] ${text}`);
  const real = cabinetPlan(s);
  const c = canonical(s);
  // One way (or a shape the solver doesn't size): a plain box, with no spaces to check.
  const plan: CabinetPlan = real ?? { size: { width_cm: c.volume.width_cm, height_cm: c.volume.height_cm, depth_cm: c.volume.depth_cm }, solved: "none", floor: null, spare_cm: 0, below_cm: 0, frontNeed_mm: 0, spaces: [], left: [], sharing: [], places: [], overlaps: [] };
  const ways = c.speaker.ways;
  const name = (i: number) => wayName(c, i).toLowerCase();
  const t = c.volume.wall_mm;
  const W = c.volume.width_cm * 10, H = c.volume.height_cm * 10, D = c.volume.depth_cm * 10;
  const Wi = W - 2 * t, Di = D - 2 * t;
  const top = t;
  const bottom = H - t - (plan.below_cm > 0 ? plan.below_cm * 10 + t : 0) - (plan.spare_cm > 0 ? plan.spare_cm * 10 + t : 0);
  const issues = cabinetIssues(s);
  const rows = issues.map((i) => i.kind);
  const rowFor = (kind: string, way?: number) => issues.some((i) => i.kind === kind && (way === undefined || i.id.endsWith(`:${ways[way]!.id}`)));
  const main = plan.spaces[0];
  const others = plan.spaces.slice(1);
  const boxes = others.filter((sp) => sp.shape === "box");
  const sections = others.filter((sp) => sp.shape === "section");
  const inOverlap = (i: number) => plan.overlaps.some((o) => o.upper === i || o.lower === i);
  const frontShort = rows.includes("front_short");
  // A section squeezed to nothing between pinned drivers (#1231) is nowhere: Checks has to say both that it
  // gets less than its box and that the drivers are too close, and then there is no inside to check.
  const squeezed = (sp: Space) => sp.shape === "section" && sp.inside.h === 0 && rowFor("section_small", sp.way) && rowFor("box_overlap") && inOverlap(sp.way);
  // The way whose box a board is (panels.ts names a chamber's boards after the way: `<way-name>-top`).
  const slug = (i: number) => wayName(c, i).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const boardOf = (id: string) => ways.findIndex((_, i) => id.startsWith(`${slug(i)}-`));

  // The plan is the project's: a step changes nothing, and the cabinet's size is the plan's.
  if (cabinetStep(s) !== s) bad("stable", "a second cabinet step changes the project");
  if (plan.solved !== "none" && (Math.abs(plan.size.depth_cm - c.volume.depth_cm) > 0.05 || Math.abs(plan.size.height_cm - c.volume.height_cm) > 0.05)) bad("stable", `the plan's size ${JSON.stringify(plan.size)} isn't the cabinet's ${c.volume.height_cm} × ${c.volume.depth_cm}`);

  // Every way's cutout(s) on the front.
  const cutouts = (real ? ways : []).map((_, i) => {
    const v = viewOf(c, i);
    const sp = plan.spaces.find((x) => x.way === i);
    const place = plan.places[i]!;
    const n = v.drivers > 1 ? (place.spacing_cm * 10) / 2 : 0;
    const cut = sp ? sp.cutout_mm : v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : 0;
    return { way: i, r: cut / 2, at: (n ? [place.y_cm * 10 - n, place.y_cm * 10 + n] : [place.y_cm * 10]).map((y) => ({ x: place.x_cm * 10, y })) };
  });
  const spaceOf = (i: number) => plan.spaces.find((sp) => sp.way === i) ?? plan.spaces.find((sp) => sp.holds.includes(i));
  const insideOf = (sp: Space): Cuboid =>
    sp.shape === "main"
      ? { x0: t, x1: W - t, y0: top, y1: bottom, z0: 0, z1: Di }
      : { x0: sp.outer.x + (sp.open.left ? 0 : t), x1: sp.outer.x + sp.outer.w - (sp.open.right ? 0 : t), y0: sp.outer.y + (sp.open.top ? 0 : t), y1: sp.outer.y + sp.outer.h - (sp.open.bottom ? 0 : t), z0: 0, z1: sp.outer.d - (sp.open.back ? 0 : t) };

  // 1. Every boxed way's driver sits in its own space; none in another way's.
  for (const cu of cutouts) {
    if (plan.left.includes(cu.way)) continue;
    const own = spaceOf(cu.way);
    if (!own) {
      bad("own-air", `the ${name(cu.way)} is in no space`);
      continue;
    }
    for (const at of cu.at) {
      const out = sticksOut(at.x, at.y, cu.r, insideOf(own));
      if (out > EPS && !inOverlap(own.way) && !frontShort) bad("own-air", `the ${name(cu.way)}'s cutout runs ${out.toFixed(0)} mm out of the ${name(own.way)}'s ${own.shape}`);
      for (const sp of others) {
        if (sp === own) continue;
        // A box standing in a section is the section's: its driver is in its own box there.
        if (sp.shape === "section" && (sp.within?.includes(own.way) || sp.within?.includes(cu.way))) continue;
        const into = reach(at.x, at.y, Math.max(cu.r, 1), outerOf(sp));
        if (into > EPS && !inOverlap(sp.way) && !frontShort) bad("own-air", `the ${name(cu.way)}'s cutout reaches ${into.toFixed(0)} mm into the ${name(sp.way)}'s ${sp.shape}`);
      }
    }
  }

  // 2. Boxes stay in the cabinet and apart; no divider cuts a box; touching boxes share one board.
  const covers = (a: Space, b: Space) => {
    const x = a.board?.x ?? a.outer.x, w = a.board?.w ?? a.outer.w, d = a.board?.d ?? a.outer.d;
    return x <= b.outer.x + EPS && x + w >= b.outer.x + b.outer.w - EPS && d >= b.outer.d - EPS;
  };
  for (const sp of others) {
    const o = outerOf(sp), i = sp.inside, n = name(sp.way);
    if (o.x0 < t - EPS || o.x1 > W - t + EPS || o.y0 < top - EPS || o.y1 > bottom + EPS || o.z1 > Di + EPS) bad("bounds", `the ${n}'s ${sp.shape} ${JSON.stringify(sp.outer)} leaves the inside (${Wi} × ${bottom - top} × ${Di} mm)`);
    if (!(i.w > 0 && i.h > 0 && i.d > 0) && !squeezed(sp)) bad("bounds", `the ${n}'s ${sp.shape} has no inside: ${JSON.stringify(i)}`);
    const iw = sp.outer.w - (sp.open.left ? 0 : t) - (sp.open.right ? 0 : t), ih = sp.outer.h - (sp.open.top ? 0 : t) - (sp.open.bottom ? 0 : t), id = sp.outer.d - (sp.open.back ? 0 : t);
    if (Math.abs(iw - i.w) > 1.5 || Math.abs(ih - i.h) > 1.5 || Math.abs(id - i.d) > 1.5) bad("boards", `the ${n}'s ${sp.shape}: inside ${i.w} × ${i.h} × ${i.d} isn't its outside ${sp.outer.w} × ${sp.outer.h} × ${sp.outer.d} less its boards (${iw} × ${ih} × ${id})`);
    // A side said to be the cabinet's wall is at that wall; a side with its own board leaves room for it.
    if (sp.open.left && Math.abs(o.x0 - t) > EPS) bad("boards", `the ${n}'s ${sp.shape} has no left board, ${(o.x0 - t).toFixed(0)} mm from the wall`);
    if (sp.open.right && Math.abs(o.x1 - (W - t)) > EPS) bad("boards", `the ${n}'s ${sp.shape} has no right board, ${(W - t - o.x1).toFixed(0)} mm from the wall`);
    if (sp.open.back && Math.abs(o.z1 - Di) > EPS) bad("boards", `the ${n}'s ${sp.shape} has no back board, ${(Di - o.z1).toFixed(0)} mm from the back`);
    // A section under another section is closed by that one's divider.
    const sectionAbove = sections.some((a) => a !== sp && Math.abs(a.outer.y + a.outer.h - o.y0) <= EPS && !a.open.bottom);
    const sectionBelow = sections.some((b) => b !== sp && Math.abs(b.outer.y - o.y1) <= EPS && !b.open.top);
    if (sp.open.top && Math.abs(o.y0 - top) > EPS && !sectionAbove && !boxes.some((a) => a !== sp && Math.abs(a.outer.y + a.outer.h - o.y0) <= EPS && !a.open.bottom && covers(a, sp)))
      bad("boards", `the ${n}'s ${sp.shape} has no top board and nothing closes it`);
    if (sp.open.bottom && Math.abs(o.y1 - bottom) > EPS && !sectionBelow && !inOverlap(sp.way) && !boxes.some((b) => b !== sp && Math.abs(b.outer.y - o.y1) <= EPS && !b.open.top && covers(b, sp)))
      bad("boards", `the ${n}'s ${sp.shape} has no bottom board and nothing closes it`);
  }
  for (const [k, a] of boxes.entries()) {
    for (const b of boxes.slice(k + 1)) {
      const flagged = plan.overlaps.some((o) => (o.upper === a.way && o.lower === b.way) || (o.upper === b.way && o.lower === a.way));
      if (overlaps(outerOf(a), outerOf(b)) && !flagged) bad("apart", `the ${name(a.way)}'s and ${name(b.way)}'s boxes overlap`);
      if (flagged && !rowFor("box_overlap")) bad("flag", `the ${name(a.way)}'s and ${name(b.way)}'s boxes overlap with no Checks row`);
      // Touching, one above the other: one board between them, not two and not none.
      const [up, low] = a.outer.y <= b.outer.y ? [a, b] : [b, a];
      const across = overlap1(up.outer.x, up.outer.x + up.outer.w, low.outer.x, low.outer.x + low.outer.w) > EPS;
      if (across && Math.abs(up.outer.y + up.outer.h - low.outer.y) <= EPS) {
        const n = (up.open.bottom ? 0 : 1) + (low.open.top ? 0 : 1);
        if (n !== 1) bad("boards", `the ${name(up.way)}'s box stands on the ${name(low.way)}'s with ${n} boards between them`);
      }
    }
  }
  for (const sec of sections) {
    const o = outerOf(sec);
    for (const sp of others) {
      if (sp === sec) continue;
      const within = sec.within?.includes(sp.way) ?? false;
      const cut = overlaps(o, outerOf(sp));
      if (within && (sp.outer.y < o.y0 - EPS || sp.outer.y + sp.outer.h > o.y1 + EPS)) bad("apart", `the ${name(sp.way)}'s box stands in the ${name(sec.way)}'s section but reaches out of it`);
      if (!within && cut && !squeezed(sec)) bad("apart", `the ${name(sec.way)}'s section runs through the ${name(sp.way)}'s ${sp.shape}`);
    }
  }

  // 3. Every space at its Vb, or said so in Checks.
  for (const sp of plan.spaces) {
    const n = name(sp.way);
    const off = sp.net_l - sp.vb_l;
    const tol = Math.max(0.005 * sp.vb_l, 0.05);
    if (sp.shape === "main") {
      const m = mainSpaceOff(sp);
      if (m === "short" && !rowFor("cabinet_short")) bad("flag", `the ${n}'s space is ${sp.net_l.toFixed(1)} L of ${sp.vb_l} L with no Checks row`);
      if (m === "spare" && !rowFor("cabinet_spare")) bad("flag", `the ${n}'s space is ${sp.net_l.toFixed(1)} L for ${sp.vb_l} L with no Checks row`);
      // The worked-out side closes the main space on its Vb unless something holds it.
      // Exempt only where Checks gives the reason: a way built as the user says (Built as) can leave the main space
      // with air nobody asked for, and boxes Checks says overlap take air the plan can't place.
      const held = (!plan.spaces.every((x) => x.auto) && (rowFor("cabinet_short") || rowFor("cabinet_spare"))) || plan.overlaps.length > 0;
      if (plan.solved !== "none" && !plan.floor && Math.abs(off) > tol + 0.25 && !frontShort && !held) bad("vb", `the ${n}'s space is ${sp.net_l.toFixed(2)} L for ${sp.vb_l} L though the ${plan.solved} is worked out and nothing holds it`);
    } else {
      if (sp.least_l !== null && !rowFor("section_small", sp.way)) bad("flag", `the ${n}'s ${sp.shape} can't be built at its Vb (${sp.least_l} L of ${sp.vb_l} L) with no Checks row`);
      const short = sp.least_l === null && sp.net_l < sp.vb_l - Math.max(0.3, 0.01 * sp.vb_l);
      if (short && !rowFor("section_small", sp.way)) bad("flag", `the ${n}'s ${sp.shape} is ${sp.net_l.toFixed(1)} L of ${sp.vb_l} L with no Checks row`);
      if (sp.least_l === null && !short && Math.abs(off) > tol + 0.25 && !inOverlap(sp.way) && !frontShort) bad("vb", `the ${n}'s ${sp.shape} is ${sp.net_l.toFixed(2)} L for ${sp.vb_l} L, and nothing says so`);
    }
    // Build's own readout of the space (the volume calculator on its inside) agrees with the plan.
    const view = viewOf(c, sp.way);
    const d = speakerDesign(view, ways[sp.way]!.inSpeaker) ?? undefined;
    const shown = spaceVolume(view, d);
    // Its inside is kept in whole millimetres: half a millimetre on each side is as close as the two can be.
    const whole = (0.5 * (sp.inside.w * sp.inside.h + sp.inside.h * sp.inside.d + sp.inside.w * sp.inside.d)) / 1e6;
    if (!shown || Math.abs(shown.net_l - sp.net_l) > Math.max(0.3, 0.002 * sp.net_l, whole)) bad("vb", `Build shows the ${n}'s ${sp.shape} as ${shown ? shown.net_l.toFixed(2) : "?"} L, the plan as ${sp.net_l.toFixed(2)} L`);
  }

  // 6. The main space's air, cut into cells at every board: one piece, and no neck narrower than the cone without a Checks row.
  const inSection = new Set(sections.flatMap((x) => x.within ?? []));
  const solids: Cuboid[] = others.filter((sp) => !inSection.has(sp.way)).flatMap((sp) => {
    const o = outerOf(sp);
    return sp.board ? [o, { x0: sp.board.x, x1: sp.board.x + sp.board.w, y0: o.y1 - t, y1: o.y1, z0: 0, z1: sp.board.d }] : [o];
  });
  const cuts = (lo: number, hi: number, pick: (q: Cuboid) => [number, number]) => [...new Set([lo, hi, ...solids.flatMap(pick).filter((v) => v > lo && v < hi)])].sort((a, b) => a - b);
  const xs = cuts(t, W - t, (q) => [q.x0, q.x1]), ys = cuts(top, bottom, (q) => [q.y0, q.y1]), zs = cuts(0, Di, (q) => [q.z0, q.z1]);
  const nx = xs.length - 1, ny = ys.length - 1, nz = zs.length - 1;
  const free: boolean[] = [];
  const at = (i: number, j: number, k: number) => (i * ny + j) * nz + k;
  let freeVol = 0;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++)
      for (let k = 0; k < nz; k++) {
        const cx = (xs[i]! + xs[i + 1]!) / 2, cy = (ys[j]! + ys[j + 1]!) / 2, cz = (zs[k]! + zs[k + 1]!) / 2;
        const f = !solids.some((q) => cx > q.x0 && cx < q.x1 && cy > q.y0 && cy < q.y1 && cz > q.z0 && cz < q.z1);
        free[at(i, j, k)] = f;
        if (f) freeVol += (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!) * (zs[k + 1]! - zs[k]!);
      }
  const mainCut = main ? cutouts[main.way]! : { way: 0, r: 0, at: [{ x: 0, y: 0 }] };
  const find = (v: number, list: number[]) => Math.max(0, Math.min(list.length - 2, list.findIndex((e, n) => n < list.length - 1 && v >= e && v <= list[n + 1]!)));
  const start = at(find(mainCut.at[0]!.x, xs), find(mainCut.at[0]!.y, ys), 0);
  if (main && nx > 0 && ny > 0 && nz > 0) {
    if (!free[start] && plan.overlaps.length) {
      // Checks says a box reaches the main space's driver: nothing more to check on its air.
    } else if (!free[start]) bad("own-air", `the ${name(main.way)}'s driver has a box behind it, not the main space`);
    else {
      const seen = new Set<number>([start]);
      const todo = [start];
      while (todo.length) {
        const q = todo.pop()!;
        const k = q % nz, j = ((q - k) / nz) % ny, i = (q - k - j * nz) / nz / ny;
        for (const [a, b, e] of [[i - 1, j, k], [i + 1, j, k], [i, j - 1, k], [i, j + 1, k], [i, j, k - 1], [i, j, k + 1]] as const) {
          if (a < 0 || b < 0 || e < 0 || a >= nx || b >= ny || e >= nz) continue;
          const n = at(a, b, e);
          if (free[n] && !seen.has(n)) {
            seen.add(n);
            todo.push(n);
          }
        }
      }
      let cutOff = 0;
      // A cell no more than EPS thick is where two whole-millimetre sizes don't quite meet, not air.
      const thick = (i: number, j: number, k: number) => Math.min(xs[i + 1]! - xs[i]!, ys[j + 1]! - ys[j]!, zs[k + 1]! - zs[k]!) > EPS;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) if (thick(i, j, k) && free[at(i, j, k)] && !seen.has(at(i, j, k))) cutOff += (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!) * (zs[k + 1]! - zs[k]!);
      // Boxes Checks says overlap can shut air in between them, as they take air the plan can't place (rule 3).
      if (cutOff > 1e5 && !(plan.overlaps.length && rowFor("box_overlap"))) bad("air-pocket", `${(cutOff / 1e6).toFixed(1)} L of the ${name(main.way)}'s space is a pocket its driver can't reach`);
      // Necks: the free area at each height, where there is air to reach on the far side of the driver.
      const cone = (viewOf(c, main.way).ts.sd_cm2 ?? 0) * viewOf(c, main.way).drivers;
      const areaAt = (j: number) => {
        let a = 0;
        for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) if (free[at(i, j, k)]) a += (xs[i + 1]! - xs[i]!) * (zs[k + 1]! - zs[k]!);
        return a / 100;
      };
      const volAt = (j: number) => areaAt(j) * (ys[j + 1]! - ys[j]!) * 100;
      const home = find(mainCut.at[0]!.y, ys);
      for (let j = 0; j < ny; j++) {
        if (j === home) continue;
        // Air beyond this layer, away from the driver: worth reaching when it is more than a litre.
        let beyond = 0;
        for (let m = j < home ? 0 : j + 1; m < (j < home ? j : ny); m++) beyond += volAt(m);
        const a = areaAt(j);
        if (beyond > 1e6 && a < cone - 0.5 && !rowFor("cabinet_passage")) bad("air-neck", `the ${name(main.way)}'s air squeezes through ${a.toFixed(0)} cm² (cone ${cone.toFixed(0)} cm²) at ${Math.round(ys[j]!)}–${Math.round(ys[j + 1]!)} mm from the top to reach ${(beyond / 1e6).toFixed(1)} L, with no Checks row`);
      }
    }
    // The air left is what the plan says the main space has (its inside less what stands in it).
    const planned = main.gross_l - others.filter((sp) => !inSection.has(sp.way)).reduce((a, sp) => a + sp.takes_l, 0);
    if (Math.abs(freeVol / 1e6 - planned) > Math.max(sections.length ? 0.6 : 0.3, 0.002 * planned) && !plan.overlaps.length) bad("vb", `the air round the boxes is ${(freeVol / 1e6).toFixed(2)} L by their sizes, ${planned.toFixed(2)} L in the plan`);
  }

  // 4, 5. The cut list, the 3D view and the FreeCAD macro build the same thing.
  let cut: ReturnType<typeof buildCutOf> | null = null;
  let set: ReturnType<typeof boxCutSet> | null = null;
  try {
    cut = buildCutOf(c, "box", new Map(), new Map(), c.ts.sd_cm2);
  } catch (e) {
    bad("throws", `the cut list: ${(e as Error).message}`);
  }
  try {
    set = boxCutSet(c);
  } catch (e) {
    bad("throws", `the 3D view: ${(e as Error).message}`);
  }
  if (cut && cut.kind !== "cut") bad("throws", `no cut list (${cut.kind})`);
  if (cut?.kind === "cut" && set) {
    const panels = set.set.panels;
    // A bandpass box (#840) is built taller than the calculator's box (its front chamber on top), and
    // its driver is cut in the divider: the 3D view and the cut list measure from its own outside top (#1602).
    const bp = bandpassBuildOf(c);
    const H3 = bp ? bp.outside.height : H;
    const shell = new Set(["side-left", "side-right", "top", "bottom", "back", "baffle"]);
    // 3D solids as cuboids in the plan's frame (the view's x runs back to front, its y up).
    const solidOf = (p: (typeof panels)[number]): Cuboid => {
      const px = p.profile.map((q) => q[0]!), py = p.profile.map((q) => q[1]!);
      return { x0: p.z0, x1: p.z1, y0: H3 - Math.max(...py), y1: H3 - Math.min(...py), z0: D - t - Math.max(...px), z1: D - t - Math.min(...px) };
    };
    const inner = panels.filter((p) => !shell.has(p.id));
    // The rows placed with no room (tight), by their centres on the front or back.
    const tight = plan.spaces.flatMap((sp) => (sp.way === 0 ? ventsOf(viewOf(s, 0), sp, c.volume.wall_mm, plan) : sp.vents).filter((v) => v.tight));
    // The slot wall of such a row, by its opening and the board it runs from: the cut list's "No room for the port …" is about it (#1690).
    const noRoomSlot = (p: (typeof panels)[number]) => {
      if (!p.id.startsWith("slot-wall-") || cut?.kind !== "cut" || !cut.c.warnings.some((w) => w.startsWith("No room for the port"))) return false;
      const b = solidOf(p);
      return tight.some((v) => v.slot && (v.on === "back" ? b.z1 > Di - 1 : b.z0 < 1) && b.x1 > v.x - 1 && b.x0 < v.x + 1 && Math.min(Math.abs(b.y0 - (v.y + v.slot.height / 2)), Math.abs(b.y1 - (v.y - v.slot.height / 2))) <= t + 1);
    };
    // No two pieces of wood in the same place: a divider through a box, two boxes.
    for (const [k, a] of inner.entries()) {
      for (const b of inner.slice(k + 1)) {
        // Boxes Checks already says overlap are drawn overlapping: only those two ways' boards.
        if (inOverlap(boardOf(a.id)) && inOverlap(boardOf(b.id))) continue;
        if (overlaps(solidOf(a), solidOf(b), 1.5)) bad("3d-overlap", `3D: ${a.id} and ${b.id} are in the same place`);
      }
    }
    // Every board the cut list cuts is drawn, and the other way round, at the same size.
    const key = (a: number, b: number) => `${Math.round(Math.max(a, b))}×${Math.round(Math.min(a, b))}`;
    const count = (list: string[]) => list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
    const cutBoards = count(cut.c.panels.flatMap((p) => Array.from({ length: p.qty }, () => key(p.a, p.b))));
    const drawn = count(panels.filter((p) => p.blank).map((p) => key(p.blank!.a, p.blank!.b)));
    const near = (m: Map<string, number>, k: string) => {
      // Sizes round differently by a millimetre.
      const [a, b] = k.split("×").map(Number) as [number, number];
      for (const da of [0, -1, 1]) for (const db of [0, -1, 1]) if ((m.get(`${a + da}×${b + db}`) ?? 0) > 0) return `${a + da}×${b + db}`;
      return null;
    };
    const left = new Map(drawn);
    const missing: string[] = [];
    for (const [k, n] of cutBoards) {
      for (let q = 0; q < n; q++) {
        const hit = near(left, k);
        if (hit) left.set(hit, left.get(hit)! - 1);
        else missing.push(k);
      }
    }
    const extra = [...left].flatMap(([k, n]) => Array.from({ length: n }, () => k));
    if (missing.length || extra.length) bad("panels", `cut list boards not in the 3D view: ${missing.join(", ") || "none"}; 3D boards not in the cut list: ${extra.join(", ") || "none"}`);
    // The boards the plan needs: a divider under the spare room and one over the user's sealed space.
    const dividers = (plan.below_cm > 0 ? 1 : 0) + (plan.spare_cm > 0 ? 1 : 0);
    const have = inner.filter((p) => p.id !== "bandpass-divider").filter((p) => {
      const q = solidOf(p);
      return q.x1 - q.x0 > Wi - 2 && q.z1 - q.z0 > Di - 2 && q.y0 >= bottom - EPS;
    }).length;
    if (have !== dividers) bad("spare-divider", `${dividers} divider(s) close the room below the spaces in the plan, ${have} in the 3D view`);
    // FreeCAD's inside pieces are the 3D view's.
    try {
      // A bandpass box's macro is its own panel table, as Build › Export writes it (BuildSheet).
      const m = bp ? { text: freecadMacro(bp.set, { name: "matrix" }) } : freecadFor(c.volume, cut.c, "matrix", cut.cabinet, boxInsidePieces(c));
      if (typeof m === "string") bad("freecad", m);
      else {
        const ids = new Set([...m.text.matchAll(/^# ([\w-]+): .*, [\d.]+ mm thick$/gm)].map((x) => x[1]!));
        const want = inner.map((p) => p.id);
        const gone = want.filter((id) => !ids.has(id));
        if (gone.length) bad("freecad", `not in the FreeCAD macro: ${gone.join(", ")}`);
      }
    } catch (e) {
      bad("throws", `the FreeCAD macro: ${(e as Error).message}`);
    }
    // Holes: the cut list's centres are the 3D view's.
    const holeKey = (kind: string, on: string, x: number, y: number) => `${kind} ${on} ${Math.round(x / 2)},${Math.round(y / 2)}`;
    const drawnHoles = panels.flatMap((p) => (p.id === "baffle" || p.id === "back" ? (p.holes ?? []).map((h) => holeKey(h.kind, p.id === "back" ? "back" : "front", h.center[2], H3 - h.center[1])) : []));
    const cutHoles = cut.c.holes.flatMap((h) => {
      const kind = /passive/i.test(h.name) ? "pr" : /cutout/i.test(h.name) ? "driver" : "port";
      const on = h.wall === "back" ? "back" : "front";
      if (h.wall && h.wall !== "front" && h.wall !== "back") return [];
      // A bandpass's driver is cut in its divider, not the front.
      if (/^Divider/.test(h.where ?? "")) return [];
      // A tweeter with no cutout size yet isn't cut anywhere.
      if (kind === "driver" && !((h.diameter ?? 0) > 0)) return [];
      // The back's centres are marked from behind.
      return (h.at ?? []).map((a) => holeKey(kind, on, on === "back" ? W - a.x : a.x, a.y));
    });
    const dh = count(drawnHoles), ch = count(cutHoles);
    const onlyCut = [...ch].filter(([k, n]) => (dh.get(k) ?? 0) < n).map(([k]) => k);
    const onlyDrawn = [...dh].filter(([k, n]) => (ch.get(k) ?? 0) < n).map(([k]) => k);
    if (onlyCut.length || onlyDrawn.length) bad("holes", `holes only in the cut list: ${onlyCut.join("; ") || "none"}; only in the 3D view: ${onlyDrawn.join("; ") || "none"}`);
    const tightAt = (x: number, y: number) => tight.some((v) => Math.abs(v.x - x) <= 1 && Math.abs(v.y - y) <= 1);
    // No board behind a hole: a cutout, port or PR opens into air.
    for (const p of panels.filter((x) => x.id === "baffle" || x.id === "back")) {
      for (const h of p.holes ?? []) {
        const hx = h.center[2], hy = H3 - h.center[1], r = (h.slot ? Math.min(h.slot.width, h.slot.height) : h.diameter) / 2;
        for (const q of inner) {
          const b = solidOf(q);
          const touches = p.id === "baffle" ? b.z0 < 1 : b.z1 > Di - 1;
          // A box Checks already says overlaps is drawn as it is.
          if (inOverlap(boardOf(q.id))) continue;
          // A port or PR with no room in its own way's space is placed anyway, tight, and the cut list
          // says so ("No room for the …"): any board behind that row is what the warning is about
          // (#1246, Dalius 7 Dec: the warning is the answer).
          if (h.kind !== "driver" && cut.kind === "cut" && tightAt(hx, hy) && cut.c.warnings.some((w) => w.startsWith("No room for the"))) continue;
          if (noRoomSlot(q)) continue;
          if (touches && reach(hx, hy, r, b) > 2) bad("hole-blocked", `3D: ${q.id} stands behind a ${h.kind} hole on the ${p.id === "back" ? "back" : "front"} (${Math.round(hx)}, ${Math.round(hy)})`);
        }
      }
    }
    // Ports and passive radiators open into their own way's space.
    const vents: { way: number; kind: string; on: "front" | "back"; x: number; y: number; r: number; tight: boolean }[] = [
      ...others.flatMap((sp) => sp.vents.map((v) => ({ way: sp.way, kind: v.kind, on: v.on, x: v.x, y: v.y, r: (v.slot ? Math.min(v.slot.width, v.slot.height) : v.diameter) / 2, tight: v.tight }))),
      ...(main && main.way !== 0 ? main.vents.map((v) => ({ way: main!.way, kind: v.kind, on: v.on, x: v.x, y: v.y, r: (v.slot ? Math.min(v.slot.width, v.slot.height) : v.diameter) / 2, tight: v.tight })) : []),
      ...(cut.cabinet?.holes ?? []).filter((h) => h.kind !== "driver").map((h) => ({ way: 0, kind: h.kind, on: h.on, x: h.x, y: h.y, r: (h.slot ? Math.min(h.slot.width, h.slot.height) : h.diameter) / 2, tight: tightAt(h.x, h.y) })),
    ];
    for (const v of vents) {
      const own = plan.spaces.find((sp) => sp.way === v.way);
      if (!own) continue;
      if (v.tight && v.way !== 0 && !cut.c.warnings.some((w) => w.includes(`in the ${name(v.way)}'s own space`))) bad("flag", `the ${name(v.way)}'s ${v.kind} has no room in its space and the cut list doesn't say so`);
      const n = `the ${name(v.way)}'s ${v.kind === "pr" ? "passive radiator" : "port"} on the ${v.on}`;
      if (v.on === "back" && own.shape !== "main" && !own.open.back) bad("vents", `${n}: its ${own.shape} doesn't reach the back`);
      const out = sticksOut(v.x, v.y, v.r, insideOf(own));
      if (out > EPS && !v.tight) bad("vents", `${n} runs ${out.toFixed(0)} mm out of its own ${own.shape}, and nothing says so`);
      for (const sp of others) {
        if (sp === own) continue;
        if (own.shape === "section" && own.within?.includes(sp.way) && v.on === "back" && !sp.open.back) continue;
        if (sp.shape === "section" && sp.within?.includes(own.way)) continue;
        if (v.on === "back" && !sp.open.back) continue;
        const into = reach(v.x, v.y, v.r, outerOf(sp));
        if (into > EPS && !v.tight) bad("vents", `${n} opens ${into.toFixed(0)} mm into the ${name(sp.way)}'s ${sp.shape}`);
      }
      // A straight tube or slot runs into the cabinet from its wall: no box and no driver's motor in its way (#1717, #1690).
      const port = v.kind === "port" ? speakerDesign(viewOf(c, v.way), ways[v.way]!.inSpeaker) : null;
      if (port?.kind === "vented" && !port.bend && !v.tight && !port.vent?.x_cm && !port.vent?.y_cm) {
        const round = port.shape !== "slot";
        const hw = round ? v.r : port.slotWidth_cm * 5, hh = round ? v.r : port.slotHeight_cm * 5;
        // A tube counts its length from the cabinet's outside, a slot's wall from its inside.
        const reachIn = port.length_cm * 10 - (round ? t : 0);
        const tube: Cuboid = { x0: v.x - hw, x1: v.x + hw, y0: v.y - hh, y1: v.y + hh, z0: v.on === "back" ? Di - reachIn : 0, z1: v.on === "back" ? Di : reachIn };
        for (const sp of others) if (sp !== own && !(sp.shape === "section" && sp.within?.includes(own.way)) && overlaps(tube, outerOf(sp))) bad("vents", `${n} runs through the ${name(sp.way)}'s ${sp.shape}`);
        for (const cu of cutouts) {
          if (plan.left.includes(cu.way) || spaceOf(cu.way) !== own) continue;
          const dv = viewOf(c, cu.way);
          for (const q of shapeSections(shapeOfWay(dv, cachedMechanics(dv.driverOrigin)), mountOf(dv, t))) {
            if (q.part === "cone" || q.part === "flange" || q.z1 - t <= tube.z0 + EPS) continue;
            // The basket narrows towards the motor: its radius where the tube ends.
            const r = q.z1 > q.z0 ? q.r0 + ((q.r1 - q.r0) * Math.max(0, tube.z0 + t - q.z0)) / (q.z1 - q.z0) : q.r0;
            for (const a of cu.at) if (v.on === "back" && reach(a.x, a.y, r, tube) > EPS) bad("vents", `${n} runs into the ${name(cu.way)}'s ${q.part}`);
          }
        }
      }
      for (const cu of cutouts) for (const a of v.on === "front" ? cu.at : []) if (Math.hypot(a.x - v.x, a.y - v.y) < cu.r + v.r - EPS && !v.tight) bad("vents", `${n} overlaps the ${name(cu.way)}'s cutout`);
    }
  }

  // 8. Nothing throws; the 3D view stays in view at every preset.
  try {
    const mesh = meshForState(c);
    if (opts.frames) {
      const scene = prepareScene(mesh);
      for (const [id, p] of Object.entries(PRESETS)) {
        for (const apart of [0, 1]) {
          const items = frame(scene, { yaw: p.yaw, pitch: p.pitch, zoom: 1 }, apart, 400, 300, { ghost: true });
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (const it of items) for (let k = 0; k < it.pts.length; k += 2) {
            x0 = Math.min(x0, it.pts[k]!);
            x1 = Math.max(x1, it.pts[k]!);
            y0 = Math.min(y0, it.pts[k + 1]!);
            y1 = Math.max(y1, it.pts[k + 1]!);
          }
          if (!items.length || x0 < 0 || y0 < 0 || x1 > 400 || y1 > 300) bad("3d-view", `3D view out of the picture at ${id}${apart ? ", taken apart" : ""}`);
        }
      }
    }
  } catch (e) {
    bad("throws", `the 3D mesh: ${(e as Error).message}`);
  }
  return { plan: real, broken, rows };
}
