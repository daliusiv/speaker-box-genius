/** What Build builds for the speaker (#874): the calculator's box, or the woofer's folded line. */
import { obCutList, type CutList, type Fold, type ObBuild } from "@sbg/engine";
import { cutoutFromSd, placements, wayFrameCm } from "./placement.ts";
import { lineFoldOf } from "./sim.ts";
import { allWays, canonical, speakerDesign, wayName } from "./speaker.ts";
import { DEFAULT_STATE, type AppState, type IbDesign, type LineDesign, type ObDesign } from "./state.ts";

/** What Build builds: the woofer way's box kind (sealed, ported, PR and bandpass are all boxes). */
export function buildKind(project: AppState): { kind: "box" } | { kind: "line"; line: LineDesign } | { kind: "ob"; ob: ObDesign } | { kind: "ib"; ib: IbDesign } {
  const c = canonical(project);
  const d = speakerDesign(c, c.speaker.ways[0]?.inSpeaker);
  if (d?.kind === "line") return { kind: "line", line: d };
  if (d?.kind === "ob") return { kind: "ob", ob: d };
  if (d?.kind === "ib") return { kind: "ib", ib: d };
  return { kind: "box" };
}

/** The woofer's folded line (mm), or null when it can't be built (no fold, a divider with no height, a line narrower than its driver). */
export function foldOf(project: AppState, line: LineDesign): Fold | null {
  const c = canonical(project);
  const cut = c.volume.driverCutout_mm;
  try {
    const f = lineFoldOf(line, c.volume.wall_mm, cut > 0 ? cut : undefined);
    if (f.warnings.some((w) => /no height|wider than the line/.test(w))) return null;
    return f.outside.height > 0 && f.outside.depth > 0 ? f : null;
  } catch {
    return null;
  }
}

/** What Build builds, with its outside size, for an open baffle, infinite baffle or folded line (null: a box). */
export function builtSizeText(project: AppState): string | null {
  const k = buildKind(project);
  if (k.kind === "ob") return `${k.ob.frame === "flat" ? "Board" : k.ob.frame === "h" ? "H-frame" : "U-frame"} ${Math.round(k.ob.w_cm)} × ${Math.round(k.ob.h_cm)}${k.ob.frame === "flat" ? "" : ` × ${Math.round(k.ob.depth_cm)}`} cm`;
  if (k.kind === "ib") return `Mounting board ${Math.round(boardOf(project).width_cm)} × ${Math.round(boardOf(project).height_cm)} cm`;
  if (k.kind !== "line") return null;
  const o = tlCabinet(project, k.line)?.outside;
  const r = (mm: number) => Math.round(mm / 10);
  return o ? `Folded line ${r(o.width)} × ${r(o.height)} × ${r(o.depth)} cm` : "Folded line";
}

/** A way's chamber above the folded line (#874 D6): its sealed compartment, top down. mm. */
export interface TlChamber {
  way: number;
  name: string;
  vb_l: number;
  /** Inside height: its volume across the fold's inside width and depth. */
  h: number;
  /** Its inside top, from the cabinet's outside top. */
  y: number;
  /** That way's driver cutout (0: unknown) and its centre from the outside top. */
  cutout: number;
  drivers: number;
}

/**
 * The cabinet a folded line is built as (#874): the fold, and any higher way's chamber stacked
 * above it as its own sealed compartment (D6). Each chamber adds its height and one board; the
 * fold below is unchanged, so the line's volume (and the simulation) don't move. mm.
 */
export function tlCabinet(project: AppState, line: LineDesign): { fold: Fold; chambers: TlChamber[]; top: number; outside: { width: number; height: number; depth: number }; cut: CutList } | null {
  const c = canonical(project);
  const fold = foldOf(c, line);
  if (!fold) return null;
  const T = c.volume.wall_mm;
  const ways = c.speaker.ways;
  const views = allWays(c);
  const chambers: TlChamber[] = [];
  let y = T;
  for (const [i, w] of ways.entries()) {
    if (i === 0 || w.chamberIn !== ways[0]!.id) continue;
    const d = speakerDesign(views[i]!, w.inSpeaker);
    const vb = d && "vb_l" in d && d.kind !== "ib" && d.kind !== "ob" && d.kind !== "line" ? d.vb_l : 0;
    if (!(vb > 0)) continue;
    const h = (vb * 1e6) / (fold.inside.width * fold.inside.depth);
    const cut = views[i]!.volume.driverCutout_mm;
    chambers.push({ way: i, name: wayName(c, i), vb_l: vb, h, y, cutout: cut > 0 ? cut : cutoutFromSd(views[i]!.ts.sd_cm2 ?? 50), drivers: views[i]!.drivers });
    y += h + T;
  }
  const top = y - T;
  const outside = { ...fold.outside, height: fold.outside.height + top };
  if (!chambers.length) return { fold, chambers, top: 0, outside, cut: fold.cut };
  const H = fold.outside.height, Hi = fold.inside.height;
  const taller = (p: CutList["panels"][number]) => {
    const grow = (x: number) => (Math.abs(x - H) < 0.5 || Math.abs(x - Hi) < 0.5 ? x + top : x);
    return /^(Front|Back|Sides)/.test(p.name) ? { ...p, a: grow(p.a), b: grow(p.b) } : p;
  };
  const r = Math.round;
  const cut: CutList = {
    ...fold.cut,
    panels: [
      ...fold.cut.panels.map(taller),
      ...chambers.map((ch) => ({ name: `Board under the ${ch.name.toLowerCase()} chamber`, qty: 1, a: Math.max(fold.inside.width, fold.inside.depth), b: Math.min(fold.inside.width, fold.inside.depth), note: `${r(ch.y + ch.h)} mm below the outside top; seals the ${ch.vb_l} L chamber from the line` })),
    ],
    holes: [
      ...fold.cut.holes.map((h) => (h.name === "Driver cutout" && fold.driverFromTop !== null ? { ...h, where: `Front, centre ${r(fold.driverFromTop + top)} mm from the top` } : h)),
      ...chambers.map((ch) => ({ name: `${ch.name} cutout`, qty: ch.drivers, diameter: ch.cutout, where: `Front, centre ${r(ch.y + ch.h / 2)} mm from the top, into the ${ch.name.toLowerCase()} chamber` })),
    ],
  };
  return { fold, chambers, top, outside, cut };
}

/** Where each way's driver sits on an open baffle's board (cm from the left and top): the woofer at the open baffle's own place (D3), the others where Layout puts them. */
export function obPlaces(project: AppState, ob: ObDesign): { x: number; y: number }[] {
  const c = canonical(project);
  const views = allWays(c);
  const places = placements(c, views.map((w) => w.ts.sd_cm2 ?? 50), { width_cm: ob.w_cm, height_cm: ob.h_cm });
  return views.map((_, i) => (i === 0 ? { x: ob.x_cm, y: ob.h_cm - ob.y_cm } : { x: places[i]!.x_cm, y: places[i]!.y_cm }));
}

/** obPlaces with each way's MTM spacing, as builtFront gives it. */
const boardFront = (project: AppState, at: { x: number; y: number }[], W: number, H: number) => {
  const c = canonical(project);
  return { at, spacing: placements(c, allWays(c).map((w) => w.ts.sd_cm2 ?? 50), { width_cm: W, height_cm: H }).map((p) => p.spacing_cm) };
};

/** An open baffle as built (engine obPanels/obCutList input, mm): the board, its frame and every way's cutout. */
export function obBuildOf(project: AppState, ob: ObDesign): ObBuild {
  const c = canonical(project);
  const views = allWays(c);
  const front = boardFront(c, obPlaces(c, ob), ob.w_cm, ob.h_cm);
  return {
    frame: ob.frame,
    width: ob.w_cm * 10,
    height: ob.h_cm * 10,
    depth: ob.depth_cm * 10,
    thickness: ob.t_cm * 10,
    holes: views.flatMap((v, i) => {
      const cut = v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : cutoutFromSd(v.ts.sd_cm2 ?? 50);
      return driverCentres(front, i, v.drivers).map((p) => ({ name: wayName(c, i), diameter: cut, x: p.x * 10, y: p.y * 10 }));
    }),
  };
}

/** The open baffle's cut list (null: not an open baffle, or it can't be built as entered). */
export function obCutOf(project: AppState): CutList | null {
  const k = buildKind(project);
  if (k.kind !== "ob") return null;
  try {
    return obCutList(obBuildOf(project, k.ob));
  } catch {
    return null;
  }
}

/** Wood round the drivers' frames on a mounting board nobody has sized (cm), as between frames in the default stack. */
const BOARD_EDGE_CM = 2;

/**
 * An infinite baffle's mounting board (cm): Layout's baffle size once someone has set it, else that
 * size or what the drivers' frames need, whichever is bigger (#1968: a 12″ needs more than 25 cm).
 * Where a driver was dragged to doesn't count, so the board keeps its size under the drag.
 */
export function boardOf(project: AppState): { width_cm: number; height_cm: number } {
  const c = canonical(project);
  const { width_cm, height_cm } = c.baffle;
  if (width_cm !== DEFAULT_STATE.baffle.width_cm || height_cm !== DEFAULT_STATE.baffle.height_cm) return { width_cm, height_cm: Math.round(height_cm * 100) / 100 };
  const free = { ...c, speaker: { ...c.speaker, ways: c.speaker.ways.map((w) => ({ ...w, x_cm: null, y_cm: null })) } };
  const views = allWays(free);
  const sd = views.map((w) => w.ts.sd_cm2 ?? 50);
  const frames = views.map((w, i) => (w.volume.driverFrame_mm ? w.volume.driverFrame_mm / 10 : wayFrameCm(c.speaker.ways[i]?.role, w.volume.driverCutout_mm, sd[i]!)));
  const low = placements(free, sd, { width_cm, height_cm: Infinity }).map((p, i) => p.y_cm + (views[i]!.drivers > 1 ? p.spacing_cm / 2 : 0) + frames[i]! / 2);
  if (Math.max(...frames) <= width_cm && Math.max(...low) <= height_cm) return { width_cm, height_cm };
  return { width_cm: Math.max(width_cm, Math.ceil(Math.max(...frames) + 2 * BOARD_EDGE_CM)), height_cm: Math.max(height_cm, Math.ceil(Math.max(...low) + BOARD_EDGE_CM)) };
}

/** Where each way's driver sits on an infinite baffle's mounting board (cm from the left and top): where Layout puts it on the board. */
export function ibPlaces(project: AppState): { x: number; y: number }[] {
  const c = canonical(project);
  const views = allWays(c);
  const places = placements(c, views.map((w) => w.ts.sd_cm2 ?? 50), boardOf(c));
  return views.map((_, i) => ({ x: places[i]!.x_cm, y: places[i]!.y_cm }));
}

/**
 * The board with a side typed: from then on it is as set. A board typed at just the size nobody has
 * set is kept a hair taller, so it isn't taken for one (shown and cut to 0.1 mm).
 */
export function boardTyped(project: AppState, side: { width_cm?: number; height_cm?: number }): { width_cm: number; height_cm: number } {
  const b = { ...boardOf(project), ...side };
  const unset = b.width_cm === DEFAULT_STATE.baffle.width_cm && b.height_cm === DEFAULT_STATE.baffle.height_cm;
  return unset ? { ...b, height_cm: b.height_cm + 0.001 } : b;
}

/** An infinite baffle's mounting board as built (#874 D2): Layout's baffle size, the wall thickness, every way's cutout. A flat board for the engine (mm). */
export function ibBuildOf(project: AppState): ObBuild {
  const c = canonical(project);
  const views = allWays(c);
  const board = boardOf(c);
  const front = boardFront(c, ibPlaces(c), board.width_cm, board.height_cm);
  const t = Math.max(1, c.volume.wall_mm);
  return {
    frame: "flat",
    width: board.width_cm * 10,
    height: board.height_cm * 10,
    depth: t,
    thickness: t,
    holes: views.flatMap((v, i) => {
      const cut = v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : cutoutFromSd(v.ts.sd_cm2 ?? 50);
      return driverCentres(front, i, v.drivers).map((p) => ({ name: wayName(c, i), diameter: cut, x: p.x * 10, y: p.y * 10 }));
    }),
  };
}

/** The mounting board's cut list (null: not an infinite baffle, or it can't be built). */
export function ibCutOf(project: AppState): CutList | null {
  if (buildKind(project).kind !== "ib") return null;
  try {
    const c = obCutList(ibBuildOf(project));
    return { ...c, panels: c.panels.map((p) => ({ ...p, name: "Mounting board", note: "cut the wall's opening to this size; seal it all round" })) };
  } catch {
    return null;
  }
}

/**
 * The front Build draws and checks for a line, an open baffle or an infinite baffle (#874): its size
 * (cm) and where each way's driver centre is — the woofer where its own box puts it (the line's
 * place, the open baffle's x/y), a way chambered above a line centred on its chamber, the others
 * where Layout puts them — with each way's MTM spacing. Null for a box (Layout's own front).
 */
export function builtFront(project: AppState): { W: number; H: number; at: { x: number; y: number }[]; spacing: number[] } | null {
  const c = canonical(project);
  const k = buildKind(c);
  if (k.kind === "box") return null;
  const views = allWays(c);
  const sd = views.map((w) => w.ts.sd_cm2 ?? 50);
  let W: number, H: number;
  const fixed = new Map<number, { x: number; y: number }>();
  if (k.kind === "ob") {
    W = k.ob.w_cm;
    H = k.ob.h_cm;
    fixed.set(0, { x: k.ob.x_cm, y: k.ob.h_cm - k.ob.y_cm });
  } else if (k.kind === "ib") {
    ({ width_cm: W, height_cm: H } = boardOf(c));
  } else {
    const cab = tlCabinet(c, k.line);
    if (!cab) return null;
    W = cab.outside.width / 10;
    H = cab.outside.height / 10;
    if (cab.fold.driverFromTop !== null) fixed.set(0, { x: W / 2, y: (cab.top + cab.fold.driverFromTop) / 10 });
    for (const ch of cab.chambers) fixed.set(ch.way, { x: W / 2, y: (ch.y + ch.h / 2) / 10 });
  }
  const places = placements(c, sd, { width_cm: W, height_cm: H });
  return { W, H, at: views.map((_, i) => fixed.get(i) ?? { x: places[i]!.x_cm, y: places[i]!.y_cm }), spacing: places.map((p) => p.spacing_cm) };
}

/** Each driver's centre of way i on a built front (an MTM's two, spaced up and down). */
export function driverCentres(front: { at: { x: number; y: number }[]; spacing: number[] }, i: number, drivers: number): { x: number; y: number }[] {
  const p = front.at[i]!;
  return drivers > 1 ? [{ x: p.x, y: p.y - front.spacing[i]! / 2 }, { x: p.x, y: p.y + front.spacing[i]! / 2 }] : [p];
}
