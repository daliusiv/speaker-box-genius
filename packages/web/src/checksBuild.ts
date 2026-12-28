/**
 * Checks from the box and the build (plan: Checks, #798): a port that won't fit or is shorter
 * than its flares, a chamber that can't be built as the mid needs, a driver cutout off the front.
 * Ids: `<kind>:<way id>:<design id>` for a box, `<kind>:<way id>` for a way's place in the cabinet.
 */
import { reachBehindBaffle } from "@sbg/engine";
import { bentLegs, insideOf, type BentLegs, type PortWall } from "./bentPort.ts";
import type { Issue, IssueGroup } from "./checks.ts";
import { titleOf } from "./checks.ts";
import { chambersOf, lowestOnFront_cm } from "./chamber.ts";
import { litresText } from "./presets.ts";
import { bandpassBuildOf } from "./bandpassBuild.ts";
import { cachedMechanics, mountOf, shapeOfWay } from "./driverMechanics.ts";
import { cabinetPlan, mainSpaceOff } from "./sections.ts";
import { asBuilt, lineFoldOf, linkedDesign, portRoom_cm, solveDriver, volumeFor } from "./sim.ts";
import { allWays, belowCm, boxVolumeOf, canonical, viewOf, wayName } from "./speaker.ts";
import type { AppState, DesignState, LineDesign } from "./state.ts";
import type { Clearance, FrameClash } from "./frames.ts";

const cm = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} cm`;

/** What the port checks know of the cabinet (App's portContext). */
export interface PortRoom {
  internalMax_cm: number | null;
  /** The room is the cabinet Build would size for this box (it isn't the one in the speaker), not the speaker's. */
  own?: boolean;
  /** Build folds this slot (it fits that way). */
  folds: boolean;
  /** Whether a port that fits straight exists for this box and tuning (asked only when this one can't fit). */
  canRefit?: () => boolean;
  /** The cabinet's inside (cm) and the port's wall: a round port bent once fits if its two legs do (#1113). */
  inside_cm?: { w: number; h: number; d: number } | null;
  portWall?: PortWall;
  bentStart_cm?: { width?: number; height?: number };
  /** One of several ways: the bent port's legs as the cut list gives them (#1853). */
  legs?: BentLegs | null;
}

/** How much longer than the straight room a port folded along two walls can be. */
export const FOLD_ROOM = 3;

/** A ported box's port: too long to fit (or beyond folding), or shorter than its two flares. */

export function portIssues(way: { id: string; label: string }, d: DesignState, color: string, vb_l: number, room: PortRoom): Issue[] {
  if (d.kind !== "vented") return [];
  const group: IssueGroup = { kind: "box", id: `${way.id}:${d.id}`, label: `${way.label} · ${d.name}`, color };
  const what = d.shape === "slot" ? "slot" : "port";
  const out: Issue[] = [];
  const clearance = d.shape === "round" ? d.diameter_cm : d.slotHeight_cm;
  const fits = portRoom_cm(vb_l, clearance, room.internalMax_cm);
  // Bent once (#1113): it fits when its two legs do.
  const bent = d.shape === "round" && d.bend === 1 && (room.legs ?? bentLegs(room.inside_cm ?? insideOf(null, vb_l), room.portWall ?? "front", d.diameter_cm, d.length_cm, room.bentStart_cm)) !== null;
  if (d.length_cm > fits && !room.folds && !bent) {
    // Folded along two walls it gets about FOLD_ROOM × the straight line; past that no folding saves it.
    const folded = Math.max(0, fits) * FOLD_ROOM;
    const cant = d.length_cm > folded;
    const Name = what === "slot" ? "Slot" : "Port";
    const inside = !room.internalMax_cm ? "a cube-shaped box of this volume" : room.own ? "its own cabinet's longest inside line" : "this cabinet's longest inside line";
    out.push({
      id: `port_fit:${way.id}:${d.id}`,
      kind: "port_fit",
      tone: cant ? "over" : "warn",
      group,
      title: cant ? `${Name} can't fit in this box` : `${Name} too long to fit`,
      detail: cant
        ? `The ${what} is ${cm(d.length_cm)} long; even folded along two walls this box holds about ${cm(folded)}. A smaller ${what} is shorter for the same tuning; a higher tuning or a passive radiator also works.`
        : `The ${what} is ${cm(d.length_cm)} long, but ${inside} leaves room for about ${cm(Math.max(0, fits))} in a straight line. ` +
          (d.shape === "slot" ? "Fold the slot along two walls, or make the box bigger." : "Use a bent (L-shaped) port or a slot along a wall, or make the box bigger."),
      value: { now: d.length_cm, worse: "up", text: cm(d.length_cm), show: cm },
      actions: [...(cant && room.canRefit?.() ? [{ id: "fit_port" as const, label: "Fit a port for this tuning" }] : []), { id: "show_box", label: "Show the port" }],
      designIds: [d.id],
      where: `room for ${cm(Math.max(0, fits))}`,
    });
  }
  if (d.shape === "round" && d.flare_cm > 0 && d.length_cm < 2 * d.flare_cm) {
    out.push({
      id: `port_flare:${way.id}:${d.id}`,
      kind: "port_flare",
      tone: "warn",
      group,
      title: "Port shorter than its flares",
      detail: `The port is ${cm(d.length_cm)} long, less than its two ${cm(d.flare_cm)} flares: lengthen it or use a smaller flare radius.`,
      actions: [{ id: "show_box", label: "Show the port" }],
      designIds: [d.id],
    });
  }
  return out;
}

/** A way's cutout off the front (SpeakerBuild's offBaffleOf): which way, which edge, by how much. */
export interface OffFront {
  way: number;
  edge: string;
  by_cm: number;
}


/** The cabinet: chambers that can't hold the mid as asked, driver cutouts off the front (`off`), frames that clash (`frames`). */
export function buildIssues(project: AppState, off: readonly OffFront[] = [], frames: readonly FrameClash[] = [], room: readonly Clearance[] = []): Issue[] {
  const s = canonical(project);
  const group: IssueGroup = { kind: "build", id: "cabinet", label: "Build · Cabinet" };
  const wayId = (k: number) => s.speaker.ways[k]?.id ?? String(k);
  const out: Issue[] = [];
  let chambers: ReturnType<typeof chambersOf> = [];
  try {
    chambers = chambersOf(s);
  } catch {
    chambers = [];
  }
  for (const c of chambers) {
    c.warnings.forEach((w, n) =>
      out.push({
        id: `chamber:${wayId(c.way)}:${n}`,
        kind: "chamber",
        tone: "warn",
        group,
        title: `${wayName(s, c.way)}'s chamber`,
        detail: w,
        actions: [{ id: "show_build", label: "Show in Build" }],
      }),
    );
  }
  // The woofer's box: no air left after the deductions.
  const host = viewOf(s, 0);
  const hostBox = linkedDesign(host);
  if (hostBox && host.volume.link === hostBox.id) {
    let net = 1;
    try {
      net = volumeFor(host, hostBox).net_l;
    } catch {
      net = 1;
    }
    if (!(net > 0.05)) {
      const name = wayName(s, 0).toLowerCase();
      out.push({
        id: `box_no_room:${wayId(0)}`,
        kind: "box_no_room",
        tone: "over",
        group,
        title: `No room left for the ${name}'s box`,
        detail: `The drivers, ports, bracing, chambers and other parts take up all of the cabinet's ${volumeFor(host, hostBox).gross_l.toFixed(1)} L inside: make the cabinet bigger or the walls thinner, or take something out.`,
        value: { now: Math.round(net * 100) / 100, worse: "down", text: `${net.toFixed(2)} L`, show: (v) => `${v.toFixed(2)} L` },
        actions: [{ id: "show_build", label: "Show in Build" }],
      });
    }
  }
  // A divider closing the woofer's box above a driver: that driver would sit in the sealed space below.
  if (s.volume.shape === "box" && belowCm(s) > 0 && s.speaker.ways.length > 1) {
    const top = boxVolumeOf(host).height_cm - s.volume.wall_mm / 10;
    const low = lowestOnFront_cm(s);
    if (low > top + 0.05) {
      const by = Math.round((low - top) * 10) / 10;
      out.push({
        id: `driver_below_divider:${wayId(0)}`,
        kind: "driver_below_divider",
        tone: "over",
        group,
        title: "Drivers below the divider",
        detail: `The divider that closes the ${wayName(s, 0).toLowerCase()}'s box is ${cm(top)} from the top, but the drivers reach ${cm(low)} down: they would sit in the sealed space below. Make Space below smaller (at most ${cm(Math.max(0, belowCm(s) - by))}), or move the drivers up.`,
        value: { now: by, worse: "up", text: cm(by), show: cm },
        actions: [{ id: "show_build", label: "Show in Build" }],
      });
    }
  }
  // A typed cutout smaller than the cone: the driver's basket can't go through it.
  if (s.volume.shape === "box" || s.volume.shape === "wedge") {
    for (const [k, v] of allWays(s).entries()) {
      const cut = v.volume.driverCutout_mm;
      const sd = v.ts.sd_cm2;
      if (!(cut > 0) || !(typeof sd === "number" && sd > 0)) continue;
      const cone = Math.round(2 * Math.sqrt(sd / Math.PI) * 10);
      if (cut >= cone) continue;
      const name = wayName(s, k);
      out.push({
        id: `cutout_small:${wayId(k)}`,
        kind: "cutout_small",
        tone: "warn",
        group,
        title: `${name}'s cutout smaller than its cone`,
        detail: `The ${name.toLowerCase()}'s cutout is ${cut} mm, but its cone alone is about ${cone} mm across (from Sd): the driver won't go through. Check the cutout on the datasheet.`,
        actions: [{ id: "show_build", label: "Show in Build" }],
      });
    }
  }
  for (const o of off) {
    out.push({
      id: `cutout_off:${wayId(o.way)}`,
      kind: "cutout_off",
      tone: "over",
      group,
      title: `${wayName(s, o.way)}'s cutout off the front`,
      detail: `The ${wayName(s, o.way).toLowerCase()}'s cutout runs ${o.by_cm} cm off the front's ${o.edge} edge: move it, or make the cabinet bigger.`,
      value: { now: o.by_cm, worse: "up", text: cm(o.by_cm), show: cm },
      actions: [{ id: "show_build", label: "Show in Build" }],
    });
  }
  for (const f of frames) {
    const name = wayName(s, f.way);
    // An edge is already a cutout off the front when the hole itself runs off: one issue is enough.
    if (f.edge && off.some((o) => o.way === f.way)) continue;
    const same = f.other === f.way;
    out.push({
      id: `frame_overlap:${wayId(f.way)}:${f.edge ?? wayId(f.other!)}`,
      kind: "frame_overlap",
      // Frames are estimates, so a small overlap is worth checking; past 2 cm the drivers really collide.
      tone: !f.edge && f.by_cm > 2 ? "over" : "warn",
      group,
      title: f.edge ? `${name}'s frame past the front's edge` : same ? `${name}'s two frames overlap` : `${name}'s and ${wayName(s, f.other!).toLowerCase()}'s frames overlap`,
      detail: f.edge
        ? `The ${name.toLowerCase()}'s frame runs ${f.by_cm} cm past the front's ${f.edge} edge, so it can't sit flat: move it, or make the cabinet bigger.`
        : `The frames overlap by ${f.by_cm} cm, so the drivers can't both be mounted: move them apart.`,
      value: { now: f.by_cm, worse: "up", text: cm(f.by_cm), show: cm },
      actions: [{ id: "show_build", label: "Show in Build" }],
    });
  }
  const mm = (v: number) => `${Math.round(v)} mm`;
  for (const c of room) {
    const name = wayName(s, c.way);
    const where = c.behind === "chamber" ? "its chamber's back wall" : c.behind === "floor" ? "the rear chamber's floor" : "the cabinet's back";
    // What to make bigger: the rear chamber's height (a bandpass box), else the depth.
    const grow = c.behind === "floor" ? "the box (the rear chamber) taller" : `the cabinet${c.behind === "chamber" ? " or the chamber" : ""} deeper`;
    out.push({
      id: `driver_clearance:${wayId(c.way)}`,
      kind: "driver_clearance",
      tone: c.gap_mm < 0 ? "over" : "warn",
      group,
      title: c.gap_mm < 0 ? `${name} deeper than the space behind it` : `${name}'s magnet too close to ${where}`,
      detail:
        c.gap_mm < 0
          ? `The ${name.toLowerCase()} reaches ${mm(-c.gap_mm)} past ${where}: make ${grow}, or mount the driver on a thinner ${c.behind === "floor" ? "divider" : "front"}.`
          : `${mm(c.gap_mm)} behind the ${name.toLowerCase()}'s magnet; it needs ${mm(c.need_mm)}${c.vented ? " (vented pole)" : ""} so air can move behind it: make ${grow}.`,
      value: { now: c.gap_mm, worse: "down", text: mm(c.gap_mm), show: mm },
      actions: [{ id: "show_build", label: "Show in Build" }],
    });
  }
  return out;
}

/** What folding a line as set runs into, as its card works it out. The cutout is the driver's own, else about 1.12 × the cone diameter. */
function foldOf(view: AppState, d: LineDesign): (ReturnType<typeof lineFoldOf> & { cutout?: number }) | null {
  const solved = solveDriver(view);
  const sd = solved.missing.length ? undefined : solved.values.sd_cm2;
  const cutout = view.volume.driverCutout_mm > 0 ? view.volume.driverCutout_mm : sd ? Math.round(1.12 * 2 * Math.sqrt(sd / Math.PI) * 10) : undefined;
  try {
    return { ...lineFoldOf(d, view.volume.wall_mm, cutout), cutout };
  } catch {
    return null;
  }
}

/** The fold's own guess about the magnet, which knows no driver's depth. */
const SHALLOW_RUN = /^Run 1 is very shallow/;

/**
 * How far a driver on the front reaches behind it, and the depth of the run it stands in (mm), when it
 * reaches further (#1983). Only from a depth somebody gave (typed, or the database's): an estimate
 * isn't enough to say it won't fit. Null for a horn or tapped horn, whose driver isn't on the front.
 */
function deeperThanRun(view: AppState, d: LineDesign, fold: NonNullable<ReturnType<typeof foldOf>>): { reach: number; run: number } | null {
  const first = fold.runs[0];
  if (!first || d.end === "horn" || d.end === "tapped" || fold.driverFromTop === null) return null;
  const shape = shapeOfWay(view, cachedMechanics(view.driverOrigin));
  if (shape.estimated.includes("depth")) return null;
  const reach = Math.round(reachBehindBaffle(shape, mountOf(view)));
  const run = Math.round(first.depth);
  return reach > run ? { reach, run } : null;
}

/** A way's lines that can't be folded as set (LineBody's "Fold it into a box"), from the project (#900): counted whether or not the line's card is open. */
export function lineFoldIssues(way: { id: string }, view: AppState, designs: readonly DesignState[]): Issue[] {
  return designs.flatMap((d) => {
    const fold = d.kind === "line" ? foldOf(view, d) : null;
    if (d.kind !== "line" || !fold) return [];
    const row = (key: string | number, title: string, detail: string): Issue => ({
      id: `line_fold:${way.id}:${d.id}:${key}`,
      kind: "line_fold",
      tone: "warn",
      group: { kind: "box", id: `${way.id}:${d.id}`, label: d.name },
      title,
      detail,
      actions: [{ id: "show_box", label: "Show the line" }],
      designIds: [d.id],
    });
    const deep = deeperThanRun(view, d, fold);
    // A narrower fold has deeper runs (the same area), as far as the cutout leaves room.
    const width_cm = deep ? Math.floor((d.fold.width_cm * deep.run) / deep.reach) : 0;
    const fix = width_cm * 10 >= (fold.cutout ?? 0) ? `An Inside width of ${width_cm} cm makes it deep enough.` : "The line needs more area behind the driver.";
    const deepRow = (key: string | number) =>
      row(key, "The driver is deeper than the line behind it", `It reaches ${deep!.reach} mm behind the front, and the line's first run is ${deep!.run} mm deep. ${fix}`);
    // With the depths known, their row takes the place of the fold's guess.
    const guessed = fold.warnings.some((w) => SHALLOW_RUN.test(w));
    return [
      ...fold.warnings.map((w, n) => (deep && SHALLOW_RUN.test(w) ? deepRow(n) : row(n, titleOf(w), w))),
      ...(deep && !guessed ? [deepRow("depth")] : []),
    ];
  });
}

/**
 * The id of the line's row in Checks that already says a warning of the cut list (#1970 line 9), or
 * null. The numbers may differ (Build cuts a rear mounted driver's own hole), so they don't count.
 */
export function lineFoldIdOf(view: AppState, d: LineDesign, warning: string): string | null {
  const words = (t: string) => t.replace(/[\d.]+/g, "#");
  const n = foldOf(view, d)?.warnings.findIndex((w) => words(w) === words(warning)) ?? -1;
  return n < 0 ? null : `line_fold:${canonical(view).speaker.ways[view.speaker?.viewWay ?? 0]?.id ?? "0"}:${d.id}:${n}`;
}

/**
 * One way whose box Build sizes bigger than the volume set (#1282, Dalius 13 Dec: fit the driver;
 * Checks says the built box is bigger than the one simulated): the least box that carries the
 * driver, with room for its magnet, holds more. Until Build's box is linked (an edit there links
 * it, #1251) the charts use the volume set; once linked they use what's built and this goes.
 */
function oneBoxIssues(project: AppState): Issue[] {
  const s = canonical(project);
  if (s.speaker.ways.length > 1) return [];
  const built = asBuilt(s);
  if (built === s || built.volume.shape !== "box") return [];
  const d = linkedDesign(built);
  if (!d || !(d.vb_l > 0)) return [];
  const net = volumeFor(built, d).net_l;
  if (!(net > d.vb_l + Math.max(0.3, 0.01 * d.vb_l))) return [];
  const L = litresText;
  const name = wayName(s, 0).toLowerCase();
  // The text rounds as Build's Net volume does; "Use" rounds up, so the box it sets still carries the driver (#1581).
  const least = Math.ceil(net * 10) / 10;
  const shown = Math.round(net * 10) / 10;
  return [
    {
      id: `section_small:${s.speaker.ways[0]?.id ?? "0"}`,
      kind: "section_small",
      tone: "warn",
      group: { kind: "build", id: "cabinet", label: "Build · Cabinet" },
      title: `The ${name}'s ${L(d.vb_l)} can't be built round its driver`,
      detail: `The least box that carries the driver, with room for its magnet behind the front, is ${L(shown)}. Build makes ${L(shown)}; the charts still use the ${L(d.vb_l)} you set.`,
      value: { now: Math.round((least - d.vb_l) * 10) / 10, worse: "up", text: `${L(least)} of ${L(d.vb_l)}`, show: (v) => `+${v.toFixed(1)} L` },
      actions: [
        { id: "use_vb", label: `Use ${L(least)}`, data: least },
        { id: "show_build", label: "Show in Build" },
      ],
    },
  ];
}

/** The lowest way's bandpass box is the whole cabinet: its front, 3D view and cut list have no place for another way's driver (#1976). */
function bandpassLeavesOut(project: AppState): Issue[] {
  const s = canonical(project);
  if (s.speaker.ways.length < 2 || !bandpassBuildOf(viewOf(s, 0))) return [];
  return s.speaker.ways.slice(1).map((way, n) => ({
    id: `way_left_out:${way.id}`,
    kind: "way_left_out",
    tone: "warn",
    group: { kind: "build", id: "cabinet", label: "Build · Cabinet" },
    title: `The ${wayName(s, n + 1).toLowerCase()} isn't in the cabinet`,
    detail: "A bandpass box has no place for another way's driver: Build leaves it out of the cut list. Build it as its own cabinet by hand.",
    actions: [{ id: "show_build", label: "Show in Build" }],
  }));
}

/**
 * The one cabinet's own rows (#1052): a box that can't be built at its Vb, a cabinet too small or
 * with room no box needs, a front too short for its drivers' boxes, a narrow passage behind a
 * wall-to-wall box, a cone with no box sharing another way's air, a way the cabinet can't hold.
 */
export function cabinetIssues(project: AppState): Issue[] {
  const plan = cabinetPlan(project);
  if (!plan) return [...oneBoxIssues(project), ...bandpassLeavesOut(project)];
  const s = canonical(project);
  const group: IssueGroup = { kind: "build", id: "cabinet", label: "Build · Cabinet" };
  const wayId = (k: number) => s.speaker.ways[k]?.id ?? String(k);
  const L = litresText;
  const out: Issue[] = [];
  const main = plan.spaces[0]!;
  for (const sp of plan.spaces) {
    if (sp.noBox) {
      // Built as says a box inside, and it can't be one here (#1969): the real reason, whatever volume the section gives.
      const name = wayName(s, sp.way).toLowerCase();
      const gets = Math.max(0, Math.floor(sp.net_l * 10) / 10);
      const shown = Math.max(0, Math.round(sp.net_l * 10) / 10);
      const need = sp.noBox.depth_mm;
      out.push({
        id: `section_small:${wayId(sp.way)}`,
        kind: "section_small",
        tone: "warn",
        group,
        title: `The ${name}'s box inside doesn't fit the cabinet`,
        detail: `${need === null ? "The other drivers and boxes leave no room for it at any depth" : `It needs the cabinet ${(need / 10).toFixed(1)} cm deep, not ${plan.size.depth_cm.toFixed(1)}`}. Build makes a section across the cabinet instead: ${L(shown)}, where its box is ${L(sp.vb_l)}.`,
        value: { now: Math.round(Math.abs(sp.net_l - sp.vb_l) * 10) / 10, worse: "up", text: `${L(shown)} of ${L(sp.vb_l)}`, show: (v) => `${v.toFixed(1)} L off` },
        actions: [...(need !== null ? [{ id: "solve_depth" as const, label: "Work out the depth" }] : gets > 0.5 ? [{ id: "use_vb" as const, label: `Use ${L(gets)}`, data: gets }] : []), { id: "show_build" as const, label: "Show in Build" }],
      });
      continue;
    }
    if (sp.least_l === null) continue;
    const name = wayName(s, sp.way);
    // A section's extra volume comes from running across the cabinet, picked by the user or by the app (#1969).
    const forced = sp.shape === "section";
    out.push({
      id: `section_small:${wayId(sp.way)}`,
      kind: "section_small",
      tone: "warn",
      group,
      title: forced ? `The ${name.toLowerCase()}'s section is bigger than its box` : `The ${name.toLowerCase()}'s ${L(sp.vb_l)} can't be built behind its driver`,
      detail: forced
        ? `A section across the cabinet gives it ${L(sp.least_l)}, where its box is ${L(sp.vb_l)}. The charts use ${L(sp.vb_l)}: use ${L(sp.least_l)} so they match what's built, or build it as ${sp.auto ? "A box inside" : "Worked out"}.`
        : `The least it can be built at is ${L(sp.least_l)} (its driver, or its port, needs the depth). Build makes ${L(sp.least_l)}; the charts still use the ${L(sp.vb_l)} you set.`,
      value: { now: Math.round((sp.least_l - sp.vb_l) * 10) / 10, worse: "up", text: `${L(sp.least_l)} of ${L(sp.vb_l)}`, show: (v) => `+${v.toFixed(1)} L` },
      actions: [
        { id: "use_vb", label: `Use ${L(sp.least_l)}`, data: sp.least_l },
        { id: "show_build", label: "Show in Build" },
      ],
    });
  }
  // A box or section the other drivers and boxes leave too little room for (#1190).
  for (const sp of plan.spaces.slice(1)) {
    if (sp.noBox || sp.least_l !== null || !(sp.net_l < sp.vb_l - Math.max(0.3, 0.01 * sp.vb_l))) continue;
    const name = wayName(s, sp.way).toLowerCase();
    const what = sp.shape === "section" ? "section" : "box";
    const fits = Math.max(0, Math.floor(sp.net_l * 10) / 10);
    out.push({
      id: `section_small:${wayId(sp.way)}`,
      kind: "section_small",
      tone: "over",
      group,
      title: `The ${name}'s ${what} is too small for its box`,
      detail: `Between the other drivers and boxes it gets ${L(fits)} of its ${L(sp.vb_l)}. Move a driver, make the cabinet bigger, or use what fits.`,
      value: { now: Math.round((sp.vb_l - sp.net_l) * 10) / 10, worse: "up", text: `${L(fits)} of ${L(sp.vb_l)}`, show: (v) => `−${v.toFixed(1)} L` },
      actions: [...(fits > 0.5 ? [{ id: "use_vb" as const, label: `Use ${L(fits)}`, data: fits }] : []), { id: "show_build" as const, label: "Show in Build" }],
    });
  }
  const mainName = wayName(s, main.way).toLowerCase();
  const off = mainSpaceOff(main);
  if (off === "short") {
    out.push({
      id: `cabinet_short:${wayId(main.way)}`,
      kind: "cabinet_short",
      tone: "over",
      group,
      title: `The cabinet is too small for the ${mainName}'s box`,
      detail: `With every side typed, the ${mainName}'s box gets ${L(Math.max(0, main.net_l))} of its ${L(main.vb_l)}. Let the app work out the depth, or use what fits.`,
      value: { now: Math.round((main.vb_l - main.net_l) * 10) / 10, worse: "up", text: `${L(Math.max(0, main.net_l))} of ${L(main.vb_l)}`, show: (v) => `−${v.toFixed(1)} L` },
      actions: [
        { id: "solve_depth", label: "Work out the depth" },
        ...(main.net_l > 0.5 ? [{ id: "use_vb" as const, label: `Use ${L(main.net_l)}`, data: Math.floor(main.net_l * 10) / 10 }] : []),
      ],
    });
  } else if (off === "spare") {
    const extra = main.net_l - main.vb_l;
    out.push({
      id: `cabinet_spare:${wayId(main.way)}`,
      kind: "cabinet_spare",
      tone: "warn",
      group,
      title: `${L(extra)} more than the ${mainName}'s box`,
      detail: `${plan.floor ? `The ${plan.solved} is held at ${(plan.floor.mm / 10).toFixed(1)} cm by ${plan.floor.why}` : "Every side is typed"}, and there's no room to close off below the drivers: the ${mainName}'s space is ${L(main.net_l)} where its box is ${L(main.vb_l)}. Give it to the box (the charts follow), or make the cabinet smaller.`,
      value: { now: Math.round(extra * 10) / 10, worse: "up", text: `+${L(extra)}`, show: (v) => `+${v.toFixed(1)} L` },
      actions: [
        { id: "use_vb", label: `Give it to the ${mainName}'s box`, data: Math.floor(main.net_l * 10) / 10 },
        { id: "show_build", label: "Show in Build" },
      ],
    });
  }
  const inside = s.volume.height_cm * 10 - 2 * s.volume.wall_mm;
  if (plan.frontNeed_mm > inside + 1) {
    const need = Math.ceil((plan.frontNeed_mm + 2 * s.volume.wall_mm + (plan.below_cm > 0 ? plan.below_cm * 10 + s.volume.wall_mm : 0)) / 10);
    out.push({
      id: `front_short:${wayId(0)}`,
      kind: "front_short",
      tone: "over",
      group,
      title: "The drivers and their boxes don't fit the front",
      detail: `With their boxes round them they need ${need} cm of front; the cabinet is ${Math.round(s.volume.height_cm)} cm tall.`,
      value: { now: need - Math.round(s.volume.height_cm), worse: "up", text: `${need} cm needed`, show: (v) => `${v} cm short` },
      actions: [
        { id: "set_height", label: `Set the height to ${need} cm`, data: need },
        { id: "show_build", label: "Show in Build" },
      ],
    });
  }
  for (const sp of plan.spaces) {
    // Its own passage, or the neck it leaves together with what stands beside it (#1867).
    const past = sp.passage && sp.passage.area_cm2 < sp.passage.cone_cm2 ? sp.passage : sp.neck;
    if (!past) continue;
    // The air going past it is its host's: a section's way when it stands in one (#1181).
    const host = plan.spaces.find((x) => x.within?.includes(sp.way));
    const hostName = host ? wayName(s, host.way).toLowerCase() : mainName;
    out.push({
      id: `cabinet_passage:${wayId(sp.way)}`,
      kind: "cabinet_passage",
      tone: "warn",
      group,
      title: `A narrow passage ${sp.open.left && sp.open.right ? "behind" : "round"} the ${wayName(s, sp.way).toLowerCase()}'s box`,
      detail: `Its box ${sp.open.left && sp.open.right ? "runs wall to wall and " : ""}leaves the ${hostName} ${past.area_cm2} cm² to reach the air beyond, less than its cone (${past.cone_cm2} cm²). Build it as a section (the air on its side goes to it), or accept it.`,
      value: { now: past.area_cm2, worse: "down", text: `${past.area_cm2} cm²`, show: (v) => `${Math.round(v)} cm²` },
      actions: [
        { id: "make_section", label: "Make it a section" },
        { id: "show_build", label: "Show in Build" },
      ],
    });
  }
  // Two ways' boxes that overlap even sharing a board at the least clearance (#1185).
  for (const o of plan.overlaps) {
    const up = wayName(s, o.upper).toLowerCase(), low = wayName(s, o.lower).toLowerCase();
    const by = Math.round((o.moveTo_cm - (plan.places[o.lower]?.y_cm ?? o.moveTo_cm)) * 10) / 10;
    out.push({
      id: `box_overlap:${wayId(o.lower)}`,
      kind: "box_overlap",
      tone: "over",
      group,
      // One of them has no box of its own (#1190): the other's box would cross its cutout.
      title: o.cutout ? `The ${o.space === o.lower ? low : up}'s ${plan.spaces.find((sp) => sp.way === o.space)?.shape === "section" ? "section" : "box"} reaches the ${o.space === o.lower ? up : low}'s cutout` : `The ${up}'s and ${low}'s boxes overlap`,
      detail: o.cutout ? `Their drivers are too close for the board between them: it would cross the cutout by ${o.mm} mm.` : `Their drivers are too close for a box each, even sharing a board: the boxes overlap by ${o.mm} mm.`,
      value: { now: o.mm, worse: "up", text: `${o.mm} mm`, show: (v) => `${Math.round(v)} mm` },
      actions: [
        { id: "move_way", label: `Move the ${low} down ${by.toFixed(1)} cm`, data: o.moveTo_cm },
        { id: "show_build", label: "Show in Build" },
      ],
    });
  }
  for (const k of plan.sharing) {
    out.push({
      id: `way_shares_air:${wayId(k)}`,
      kind: "way_shares_air",
      tone: "warn",
      group,
      title: `The ${wayName(s, k).toLowerCase()} has no box`,
      detail: `Its cone opens into another way's space and shares its air. Give it a sealed box (its Boxes tab), or accept it if its back is closed.`,
      actions: [{ id: "show_box", label: "Add a sealed box" }],
    });
  }
  for (const k of plan.left) {
    out.push({
      id: `way_left_out:${wayId(k)}`,
      kind: "way_left_out",
      tone: "warn",
      group,
      title: `The ${wayName(s, k).toLowerCase()}'s box isn't in the cabinet`,
      detail: "A bandpass or line box doesn't fit a space in the one cabinet: Build leaves it out of the cut list. Build it as its own cabinet by hand.",
      actions: [{ id: "show_box", label: "Show its box" }],
    });
  }
  return out;
}

/** The speed of sound (m/s) the passage tuning uses. */
const C_AIR = 343;

/** A wall-to-wall box's passage as a Helmholtz neck (#1191): its tuning and what it joins. */
export interface PassageTuning {
  /** The way whose box leaves the passage, and the way whose air goes through it. */
  way: number;
  host: number;
  /** Behind a wall-to-wall box, or round a box with air beyond it (#1190). */
  behind: boolean;
  area_cm2: number;
  /** The neck's length (the box's height) and its end corrections (cm). */
  length_cm: number;
  lengthEff_cm: number;
  /** The host's air on the far side of the box from its driver (L). */
  beyond_l: number;
  hz: number;
}

/** f = c / 2π · √(A / (V · L_eff)); L_eff = L + 2 × 0.85 r, r the radius of a round hole of the same area. */
export function passageHz(area_cm2: number, length_cm: number, beyond_l: number): { hz: number; lengthEff_cm: number } {
  const A = area_cm2 / 1e4, V = beyond_l / 1e3;
  const r = Math.sqrt(A / Math.PI);
  const L = length_cm / 100 + 2 * 0.85 * r;
  return { hz: A > 0 && V > 0 && L > 0 ? (C_AIR / (2 * Math.PI)) * Math.sqrt(A / (V * L)) : NaN, lengthEff_cm: L * 100 };
}

/**
 * Each box with a passage (wall to wall, or a neck round it, #1190): the passage's air mass and the
 * host's air beyond the box form a resonator (#1191). Only when the host's driver(s) are all on one
 * side of the box: with drivers on both sides there is no "beyond".
 */
export function passageTunings(project: AppState): PassageTuning[] {
  const plan = cabinetPlan(project);
  if (!plan) return [];
  const out: PassageTuning[] = [];
  const inSection = new Set(plan.spaces.flatMap((x) => x.within ?? []));
  for (const sp of plan.spaces) {
    if (!sp.passage || sp.passage.area_cm2 <= 0) continue;
    const host = plan.spaces.find((x) => x.within?.includes(sp.way)) ?? plan.spaces[0]!;
    const top = sp.outer.y, bottom = sp.outer.y + sp.outer.h;
    const ys = host.centres.map((c) => c.y);
    if (!ys.length) continue;
    const above = ys.every((y) => y < top), below = ys.every((y) => y > bottom);
    if (!above && !below) continue;
    const hTop = host.outer.y, hBottom = host.outer.y + host.outer.h;
    const [from, to] = above ? [bottom, hBottom] : [hTop, top];
    if (to - from <= 0) continue;
    // The air there: the host's inside across that span, less the other boxes standing in it.
    // A section counts whole, so the boxes inside it don't count again (as `spaceVolume` does).
    const others = plan.spaces.filter((x) => x !== sp && x !== host && x.shape !== "main" && (host.shape === "main" ? !inSection.has(x.way) : host.within?.includes(x.way)) && x.outer.y >= from - 0.5 && x.outer.y + x.outer.h <= to + 0.5);
    const beyond_l = (host.inside.w * host.inside.d * (to - from)) / 1e6 - others.reduce((a, x) => a + x.takes_l, 0);
    if (beyond_l <= 0) continue;
    const { hz, lengthEff_cm } = passageHz(sp.passage.area_cm2, sp.outer.h / 10, beyond_l);
    if (!Number.isFinite(hz)) continue;
    out.push({ way: sp.way, host: host.way, behind: sp.open.left && sp.open.right, area_cm2: sp.passage.area_cm2, length_cm: sp.outer.h / 10, lengthEff_cm, beyond_l, hz });
  }
  return out;
}

/**
 * Checks › Build · Cabinet (#1191): a passage tuned inside its host way's band. `band(k)`: way k's
 * passband (Hz), from System's crossover points; null when it can't be worked out.
 */
export function passageTunedIssues(project: AppState, band: (way: number) => [number, number] | null): Issue[] {
  const s = canonical(project);
  const group: IssueGroup = { kind: "build", id: "cabinet", label: "Build · Cabinet" };
  const out: Issue[] = [];
  for (const p of passageTunings(project)) {
    const b = band(p.host);
    if (!b || p.hz < b[0] || p.hz > b[1]) continue;
    const name = wayName(s, p.way).toLowerCase(), hostName = wayName(s, p.host).toLowerCase();
    const hz = Math.round(p.hz);
    out.push({
      id: `passage_tuned:${s.speaker.ways[p.way]?.id ?? String(p.way)}`,
      kind: "passage_tuned",
      tone: "warn",
      group,
      title: `The passage ${p.behind ? "behind" : "round"} the ${name}'s box is tuned to ${hz} Hz, in the ${hostName}'s band`,
      detail: `Its ${p.area_cm2} cm², ${p.length_cm.toFixed(1)} cm long, joins the ${hostName}'s ${p.beyond_l.toFixed(1)} L beyond the box: below ${hz} Hz the ${hostName} works into all its air, above it into the part in front of the box only. Build it as a section, or accept it.`,
      value: { now: hz, worse: "down", text: `${hz} Hz`, show: (v) => `${Math.round(v)} Hz` },
      actions: [
        { id: "make_section", label: "Make it a section" },
        { id: "show_build", label: "Show in Build" },
      ],
    });
  }
  return out;
}
