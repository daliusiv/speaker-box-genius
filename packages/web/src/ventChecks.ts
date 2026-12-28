/**
 * Checks for a box's port row and PR groups as Build cuts them (#1065), each with a line by its
 * Wall or position field: moved off the wall asked for (the charts follow, D6), a tube that runs
 * into something behind its wall (D14), a hole over another cutout, a hole off its wall.
 * Ids: `<kind>:<way id>:<group>` (a port row is group 0).
 */
import type { Issue, IssueGroup } from "./checks.ts";
import { cabinetFront } from "./chamber.ts";
import { boxCutOf, cabinetSpotsOf } from "./preview3d.ts";
import { linkedDesign } from "./sim.ts";
import { canonical, speakerDesign, viewOf, wayName } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { shownPlaceOf, ventPlaceOf, WALL_NAME, wallChoicesOf } from "./ventPlace.ts";

/** The cut list's warning for a port tube longer than the room behind a side, the top or the bottom. */
export const TUBE_WARNING = /^The port \(\d+ mm\) is longer than the \d+ mm (inside (width|height) |\(half the inside width)/;

const cm = (mm: number) => `${Math.round(mm) / 10} cm`;

export function ventIssues(project: AppState): Issue[] {
  const s = canonical(project);
  // One row per id: the wall the box can't use says why before the cut list's "doesn't fit".
  const seen = new Set<string>();
  return [...offWallIssues(s), ...lowestWayIssues(s)].filter((x) => !seen.has(x.id) && !!seen.add(x.id));
}

/**
 * A wall the box can't use (any way): a higher way's box short of the back panel, a side once a
 * second way is added, a slot asked for the top, both sides with one PR (#1076). Build cuts the holes
 * elsewhere and the charts use that (D6); the row by the Wall field says why.
 */
function offWallIssues(s: AppState): Issue[] {
  if (s.volume.shape !== "box") return [];
  const out: Issue[] = [];
  s.speaker.ways.forEach((way, i) => {
    const view = viewOf(s, i);
    const d = i === 0 ? linkedDesign(s) : speakerDesign(view, way.inSpeaker);
    if (!d || (d.kind !== "vented" && d.kind !== "pr")) return;
    const groups = d.kind === "pr" ? 1 + d.extra.length : 1;
    const what = d.kind === "pr" ? "passive radiators" : "port";
    for (let g = 0; g < groups; g++) {
      const asked = ventPlaceOf(d, g).wall;
      const shown = shownPlaceOf(view, d, g);
      const off = wallChoicesOf(view, d, g).find((c) => c.wall === asked)?.off;
      if (!shown || shown.wall === asked || !off) continue;
      const name = s.speaker.ways.length > 1 ? `${wayName(s, i)}: the` : "The";
      out.push({
        id: `vent_moved:${way.id}:${g}`,
        kind: "vent_moved",
        tone: "warn",
        group: { kind: "build", id: "cabinet", label: "Build · Cabinet" },
        title: `${name} ${what} can't go on the ${WALL_NAME[asked].toLowerCase()}`,
        detail: `${off}, so Build cuts them on the ${WALL_NAME[shown.wall].toLowerCase()}, and the charts use that. Keep them there, or pick another wall.`,
        actions: [{ id: "show_build", label: "Show in Build" }],
        where: `on the ${WALL_NAME[shown.wall].toLowerCase()}`,
      });
    }
  });
  return out;
}

function lowestWayIssues(s: AppState): Issue[] {
  const d = linkedDesign(s);
  if (!d || (d.kind !== "vented" && d.kind !== "pr") || s.volume.shape !== "box") return [];
  const way = s.speaker.ways[0]?.id ?? "0";
  const group: IssueGroup = { kind: "build", id: "cabinet", label: "Build · Cabinet" };
  const what = d.kind === "pr" ? "passive radiators" : "port";
  const out: Issue[] = [];
  const cut = boxCutOf(s);
  const spots = cabinetSpotsOf(s);
  if (!cut || !spots) return [];
  // A cabinet carrying other ways cuts them in the front or the back (#1884, as Build › Views and the cut list have it since #1818): the box alone's move to another wall isn't what is built.
  let shared = false;
  try {
    const f = cabinetFront(s);
    shared = f.holes.length > 0 || f.chambers.length > 0;
  } catch {
    // No front to lay out: the box's own cut list says.
  }
  // Moved: one row per group the cut list put elsewhere.
  for (const m of shared ? [] : (cut.moved ?? [])) {
    const g = d.kind === "pr" ? Math.max(0, cut.holes.find((h) => /^passive/i.test(h.name) && h.wall && (m.placed === "sides" ? h.wall === "left" : h.wall === m.placed))?.group ?? 0) : 0;
    const name = m.count > 1 ? `${m.count} ${m.what === "prs" ? "passive radiators" : "ports"} don't` : `The ${m.what === "prs" ? "passive radiator" : "port"} doesn't`;
    const wall = m.placed === "sides" ? (m.count > 1 ? "both sides" : "the left side") : `the ${m.placed}`;
    out.push({
      id: `vent_moved:${way}:${g}`,
      kind: "vent_moved",
      tone: "warn",
      group,
      title: `${name} fit ${m.from}`,
      detail: `${name} fit ${m.from}, so Build puts them ${m.to}, and the charts use that. Keep them there, or make the ${m.asked === "front" ? "front" : "cabinet"} bigger.`,
      actions: [{ id: "show_build", label: "Show in Build" }],
      where: `on ${wall}`,
    });
  }
  // A tube that doesn't fit behind its wall.
  const tube = cut.warnings.find((w) => TUBE_WARNING.test(w));
  if (tube && d.kind === "vented") {
    out.push({ id: `vent_tube:${way}:0`, kind: "vent_tube", tone: "over", group, title: "The port tube doesn't fit behind its wall", detail: tube, actions: [{ id: "show_build", label: "Show in Build" }] });
  }
  // A typed hole over a driver's cutout or another hole, or off its wall (front and back: the cut list keeps the others on their face).
  const W = s.volume.width_cm * 10, H = s.volume.height_cm * 10, T = s.volume.wall_mm;
  const holes = cut.holes.filter((h) => h.wall === "front" || h.wall === "back" || h.wall === undefined);
  const driver = cut.holes.find((h) => /^Driver/.test(h.name));
  const dr = (driver?.diameter ?? 0) / 2;
  const groups = d.kind === "pr" ? 1 + d.extra.length : 1;
  for (let g = 0; g < groups; g++) {
    const typed = ventPlaceOf(d, g);
    if (typed.x_cm === undefined && typed.y_cm === undefined) continue;
    const mine = spots.spots.filter((x) => (x.wall === "front" || x.wall === "back") && (d.kind !== "pr" || x.group === g));
    const r = (d.kind === "vented" ? holes.find((h) => /^Port|^Slot/.test(h.name))?.diameter : holes.find((h) => /^Passive/.test(h.name) && (h.group ?? 0) === g)?.diameter) ?? 0;
    if (!mine.length || !(r > 0)) continue;
    const over = mine.some((x) => x.wall === "front" && spots.cones.some((c) => Math.hypot(c.x - x.x, c.y - x.y) < dr + r / 2));
    if (over) out.push({ id: `vent_overlap:${way}:${g}`, kind: "vent_overlap", tone: "over", group, title: `The ${what} hole overlaps the driver's cutout`, detail: `Where it's typed, the ${what} hole runs into the driver's cutout on the front. Move it, or pick another wall.`, actions: [{ id: "show_build", label: "Show in Build" }] });
    const off = Math.max(...mine.map((x) => Math.max(T - (x.x - r / 2), x.x + r / 2 - (W - T), T - (x.y - r / 2), x.y + r / 2 - (H - T))));
    if (off > 0) out.push({ id: `vent_off_wall:${way}:${g}`, kind: "vent_off_wall", tone: "over", group, title: `The ${what} hole runs off the ${mine[0]!.wall}`, detail: `Where it's typed, the hole runs ${cm(off)} past the inside of the ${mine[0]!.wall}'s edge. Move it in, or make the cabinet bigger.`, value: { now: off / 10, worse: "up", text: cm(off), show: (v: number) => `${Math.round(v * 10) / 10} cm` }, actions: [{ id: "show_build", label: "Show in Build" }] });
  }
  return out;
}
