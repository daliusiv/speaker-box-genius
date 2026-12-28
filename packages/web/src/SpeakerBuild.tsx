/**
 * Build for a multi-way speaker: one page for the whole cabinet (the lowest way's box, whose front
 * is the baffle). The front with every driver (drag to move), a side section, and the fields for
 * where each driver sits; the cabinet itself is the volume calculator's (VolumePanel) and the cut
 * list the build sheet's (BuildSheet).
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { IssueLine } from "./Checks.tsx";
import { WayBadge } from "./AddWaySheet.tsx";
import { cabinetFront, chambersOf, EDGE_MM, offCabinetWays } from "./chamber.ts";
import { cutoutFromSd, mtmAround } from "./placement.ts";
import { allWays, belowCm, boxVolumeOf, canonical, speakerDesign, viewOf, wayName, type WayXo } from "./speaker.ts";
import type { AppState, DesignState, PrMount } from "./state.ts";
import { linkedDesign } from "./sim.ts";
import { bentLegs, insideOf } from "./bentPort.ts";
import { wayPortsOf } from "./buildCut.ts";
import { mountPatch, prCutoutOf, prGroupsOf, prMountOf } from "./prMounting.ts";
import { boxCutOf, ventMoveOf } from "./preview3d.ts";
import { cabinetPlan } from "./sections.ts";
import { holePlacesOf, positionChoiceOf, positionPatch, type PositionChoice } from "./ventPlace.ts";
import { VentPlaceFields, type VentPatch } from "./VentPlaceFields.tsx";
import { useHoleDrag } from "./holeDrag.ts";
import { cutoutCells } from "./cutoutCells.ts";
import { Num } from "./components.tsx";
import { track, trackOnce } from "./telemetry.ts";
import { slotFoldOf } from "./slotFold.ts";
import { cabinetSpotsOf, faceHolesOf, sideHolesOf } from "./preview3d.ts";

import { shapeSections, type SlotFold } from "@sbg/engine";
import { mountOf, prShape, shapeOfWay, shapeText, useMechanics, type Mechanics } from "./driverMechanics.ts";

import { bandpassBuildOf } from "./bandpassBuild.ts";
import type { BandpassBox, DriverShape, ShapeSection } from "@sbg/engine";
import { Button, Card, FieldRow, Hint, MenuSelect, Notice, NumberField, Segmented, Split, Subheading, Switch, ValueRow, HelpText } from "./ui/index.ts";
import { NARROW, useMedia } from "./ui/useMedia.ts";
import { WAY_COLOR } from "./wayStyle.ts";
import { useUnits } from "./units.ts";
import { frontOf } from "./frontGeometry.ts";
export { clearancesOf, frameClashesOf, frontOf, offBaffleOf, type FrontWay } from "./frontGeometry.ts";

type XoPatch = Partial<Omit<WayXo, "id" | "role">>;
const half = (v: number) => Math.round(v * 2) / 2;

/** The cabinet's front with every way's driver(s): tap one to pick it; with `editing` on, drag it to move it. */
export function BuildFront(props: { project: AppState; pick: number; editing?: boolean; onPick: (i: number) => void; onWay: (i: number, patch: XoPatch, gesture?: "start" | "hold") => void; onVent?: (patch: VentPatch, way: number, gesture: "start" | "hold") => void }) {
  const { project } = props;
  const { W, H, ways } = frontOf(project);
  const chambers = chambersOf(project).filter((c) => c.host === 0 && c.outer.w > 0);
  const below = belowCm(project);
  const host = boxVolumeOf(canonical(project));
  const t = project.volume.wall_mm / 10;
  const svg = useRef<SVGSVGElement>(null);
  // The lowest way's port row or PR groups on the front move by drag too (#1065).
  const holeDrag = useHoleDrag(svg, project, "front", props.editing ? props.onVent : undefined);
  // The drawing's box and size are held from the press: with the height or depth worked out, moving a
  // driver resizes the front under the pointer, and the driver ran away from it (#1081).
  /** `grab`: where the pointer took hold, from the way's centre (cm); `from`: the centre then. */
  const drag = useRef<{ way: number; moved: boolean; sent: number; last: { x_cm: number; y_cm: number } | null; rect: DOMRect; W: number; H: number; grab: { x: number; y: number }; from: { x: number; y: number } } | null>(null);
  const [live, setLive] = useState<{ way: number; x_cm: number; y_cm: number } | null>(null);
  const views = allWays(project);
  /** How far a way's cutout reaches from its centre (cm), with the frame's margin: across, and up and down (two drivers stack). */
  const reachOf = (k: number) => {
    const v = views[k];
    const r = ways[k];
    if (!v || !r) return { x: 0, y: 0 };
    const rad = (v.volume.driverCutout_mm > 0 ? v.volume.driverCutout_mm : cutoutFromSd(r.sd_cm2 || 50)) / 20 + EDGE_MM / 10;
    return { x: rad, y: rad + (r.drivers > 1 ? r.placement.spacing_cm / 2 : 0) };
  };
  // The drawing has the Side view's 1 cm margin round the board.
  const pointerCm = (e: PointerEvent, r: DOMRect, w: number, h: number) => ({ x: ((e.clientX - r.left) / r.width) * (w + 2) - 1, y: ((e.clientY - r.top) / r.height) * (h + 2) - 1 });
  /**
   * The way's new centre: where the pointer is, less where it took hold (#1280: a driver grabbed off
   * its centre jumped to the pointer, so a sideways drag moved it up or down too, and the ways below
   * with it). A direction moved less than the 0.5 cm step keeps its value.
   */
  const toCm = (e: PointerEvent, d: NonNullable<typeof drag.current>) => {
    const p = pointerCm(e, d.rect, d.W, d.H);
    const at = (v: number, from: number) => (Math.abs(v - from) < 0.25 ? from : half(v));
    return { x: at(p.x - d.grab.x, d.from.x), y: at(p.y - d.grab.y, d.from.y) };
  };
  const down = (way: number) => (e: PointerEvent) => {
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    props.onPick(way);
    const rect = svg.current!.getBoundingClientRect();
    const c = ways[way]!.placement;
    const p = pointerCm(e, rect, W, H);
    drag.current = { way, moved: false, sent: 0, last: null, rect, W, H, grab: { x: p.x - c.x_cm, y: p.y - c.y_cm }, from: { x: c.x_cm, y: c.y_cm } };
  };
  const send = (d: NonNullable<typeof drag.current>) => {
    if (!d.last) return;
    // A tap, or a drag still inside the no-move band: nothing is placed and no undo step is added (#1582).
    if (!d.moved && d.last.x_cm === d.from.x && d.last.y_cm === d.from.y) return;
    // An MTM pair round the way above (#1278): placing either by hand places the pair where it is,
    // with its spacing, so it stays round it (the default only applies while neither is placed).
    const around = mtmAround(project);
    const r = ways[d.way];
    const keepSpacing = around[d.way] !== null && r ? { spacing_cm: r.placement.spacing_cm } : {};
    props.onWay(d.way, { ...d.last, ...keepSpacing }, d.moved ? "hold" : "start");
    if (!d.moved) {
      // The other way of the trio stays where it is, in the same undo step.
      const pair = around.indexOf(d.way);
      const p = ways[pair]?.placement;
      if (pair >= 0 && p) props.onWay(pair, { x_cm: p.x_cm, y_cm: p.y_cm, spacing_cm: p.spacing_cm }, "hold");
      const mid = around[d.way];
      const m = mid !== null && mid !== undefined ? ways[mid]?.placement : undefined;
      if (mid !== null && mid !== undefined && m) props.onWay(mid, { x_cm: m.x_cm, y_cm: m.y_cm }, "hold");
    }
    d.moved = true;
    d.sent = performance.now();
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toCm(e, d);
    // The whole cutout (and its frame's edge margin) stays on the front; a front too small for it keeps it centred.
    const r = reachOf(d.way);
    const keep = (v: number, size: number, m: number) => (2 * m >= size ? size / 2 : Math.max(m, Math.min(size - m, v)));
    const snap = (v: number, from: number) => (v === from ? v : half(v));
    d.last = { x_cm: snap(keep(p.x, d.W, r.x), d.from.x), y_cm: snap(keep(p.y, d.H, r.y), d.from.y) };
    setLive({ way: d.way, ...d.last });
    if (performance.now() - d.sent > 150) send(d);
  };
  const up = () => {
    const d = drag.current;
    if (d && d.last) send(d);
    // Nothing was placed: no new place comes back to take the drawing over, so let go of it here.
    if (d && !d.moved) setLive(null);
    drag.current = null;
  };
  const placed = live ? ways[live.way]?.placement : null;
  useEffect(() => {
    if (live && !drag.current && placed && Math.abs(placed.x_cm - live.x_cm) < 0.01 && Math.abs(placed.y_cm - live.y_cm) < 0.01) setLive(null);
  }, [live, placed]);
  const divY = below > 0 ? host.height_cm - t / 2 : null;
  // The divider that closes off room no box needs (#1846), as the cut list has it: under the spaces, above the space below.
  const spare = spareOf(project);
  // A folded slot opens on the front against the floor, across the middle (#776).
  const fold = sideFold(project);
  const slot = fold ? speakerDesign(canonical(project), canonical(project).speaker.ways[0]?.inSpeaker) : null;
  const slotRect = slot && slot.kind === "vented" ? { w: slot.slotWidth_cm, h: slot.slotHeight_cm } : null;
  return (
    <svg ref={svg} className={`layout-baffle build-front${props.editing ? " editing" : ""}`} viewBox={`-1 -1 ${W + 2} ${H + 2}`} role="img" aria-label={`Front ${W} × ${H} cm with ${ways.map((w) => w.name).join(", ")}`} onPointerMove={(e) => { move(e); holeDrag.move(e); }} onPointerUp={() => { up(); holeDrag.up(); }} onPointerCancel={() => { up(); holeDrag.up(); }}>
      <rect x={0} y={0} width={W} height={H} className="layout-board" />
      {chambers.map((c) => (
        <g key={`ch-${c.way}`} className="layout-chamber">
          <rect x={c.outer.x / 10} y={c.outer.y / 10} width={c.outer.w / 10} height={c.outer.h / 10}>
            <title>{`${wayName(project, c.way)} chamber (${c.shape === "shelf" ? "shelf" : "box inside the box"})`}</title>
          </rect>
        </g>
      ))}
      {slotRect && (
        <rect x={(W - slotRect.w) / 2} y={host.height_cm - t - slotRect.h} width={slotRect.w} height={slotRect.h} className="layout-port">
          <title>{`Slot opening ${slotRect.w} × ${slotRect.h} cm, against the floor (the slot folds behind the front)`}</title>
        </rect>
      )}
      {faceHolesOf(canonical(project))
        .filter((h) => !(h.slot && slotRect))
        .map((h, k) =>
          h.slot ? (
            <rect key={`face-${k}`} x={h.x_cm - h.slot.w_cm / 2} y={h.y_cm - h.slot.h_cm / 2} width={h.slot.w_cm} height={h.slot.h_cm} className={`layout-port${h.on === "back" ? " layout-behind" : ""}`} pointerEvents={holeDrag.active && h.on === "front" && h.way === 0 ? "all" : undefined} onPointerDown={holeDrag.active && h.on === "front" && h.way === 0 ? holeDrag.down(h.group) : undefined}>
              <title>{`Slot opening ${h.slot.w_cm} × ${h.slot.h_cm} cm${h.on === "back" ? ", on the back" : ""}`}</title>
            </rect>
          ) : h.kind === "pr" ? (
            <circle key={`face-${k}`} cx={h.x_cm} cy={h.y_cm} r={prShape(h.d_cm * 10, project.volume.wall_mm).frame / 20} className={`layout-pr${h.on === "back" ? " layout-behind" : ""}`} onPointerDown={holeDrag.active && h.on === "front" && h.way === 0 ? holeDrag.down(h.group) : undefined}>
              <title>{`Passive radiator, cutout ⌀ ${Math.round(h.d_cm * 10)} mm${h.on === "back" ? ", on the back" : ""}`}</title>
            </circle>
          ) : (
            <circle key={`face-${k}`} cx={h.x_cm} cy={h.y_cm} r={h.d_cm / 2} className={`layout-port${h.on === "back" ? " layout-behind" : ""}`} pointerEvents={holeDrag.active && h.on === "front" && h.way === 0 ? "all" : undefined} onPointerDown={holeDrag.active && h.on === "front" && h.way === 0 ? holeDrag.down(h.group) : undefined}>
              <title>{`Port, hole ⌀ ${Math.round(h.d_cm * 10)} mm${h.on === "back" ? ", on the back" : ""}`}</title>
            </circle>
          ),
        )}
      {divY !== null && (
        <g className="layout-chamber">
          <line x1={0} x2={W} y1={divY} y2={divY} className="build-divider">
            <title>Divider: the woofer's box is above it, a sealed space below</title>
          </line>
        </g>
      )}
      {spare && (
        <g className="layout-chamber">
          <line x1={0} x2={W} y1={spare.y + t / 2} y2={spare.y + t / 2} className="build-divider">
            <title>Divider: closes the room no box needs</title>
          </line>
        </g>
      )}
      {ways.map((r, k) => {
        const p = live?.way === k ? { ...r.placement, x_cm: live.x_cm, y_cm: live.y_cm } : r.placement;
        const ys = r.drivers > 1 ? [p.y_cm - p.spacing_cm / 2, p.y_cm + p.spacing_cm / 2] : [p.y_cm];
        return ys.map((y, j) => (
          <circle key={`${k}-${j}`} cx={p.x_cm} cy={y} r={r.frame_cm} className={`layout-driver${k === props.pick ? " on" : ""}`} style={{ ["--way" as string]: WAY_COLOR[r.role] }} onPointerDown={props.editing ? down(k) : undefined} onClick={props.editing ? undefined : () => props.onPick(k)}>
            <title>{r.name}</title>
          </circle>
        ));
      })}
    </svg>
  );
}

/**
 * A folded slot's air in the side section, and its centre line with an arrow at the open end:
 * along the floor, up the back, forward under the top (as far as the fold goes).
 */
function SlotChannel(props: { fold: SlotFold; h: number; xOf: (u: number) => number; yOf: (v: number) => number }) {
  const { fold, xOf, yOf } = props;
  const h = props.h * 10;
  const [, riser, top] = fold.boards;
  const D = riser ? riser.u1 + h : (fold.boards[0]!.u1);
  const back = riser ? riser.u1 : 0;
  const H = riser ? riser.v1 + h : 0;
  const pts: [number, number][] = [[0, h / 2]];
  if (!riser) pts.push([fold.boards[0]!.u1, h / 2]);
  else {
    pts.push([back + h / 2, h / 2]);
    if (fold.kind === "L") pts.push([back + h / 2, riser.v1]);
    else {
      pts.push([back + h / 2, riser.v1 + h / 2]);
      pts.push([top ? top.u0 : riser.u0, riser.v1 + h / 2]);
    }
  }
  const air = riser
    ? [`M${xOf(0)} ${yOf(0)} H${xOf(D)} V${yOf(fold.kind === "L" ? riser.v1 : H)}`, fold.kind === "L" ? `H${xOf(back)}` : `H${xOf(top ? top.u0 : riser.u0)} V${yOf(riser.v1)} H${xOf(back)}`, `V${yOf(h)} H${xOf(0)} Z`].join(" ")
    : `M${xOf(0)} ${yOf(0)} H${xOf(fold.boards[0]!.u1)} V${yOf(h)} H${xOf(0)} Z`;
  const [ex, ey] = pts.at(-1)!;
  const [px, py] = pts.at(-2)!;
  const dir = ex === px ? (ey > py ? "up" : "down") : ex < px ? "fwd" : "back";
  const a = 1.3; // arrow size, cm
  const X = xOf(ex), Y = yOf(ey);
  const head = dir === "up" ? `${X},${Y - a} ${X - a / 2},${Y} ${X + a / 2},${Y}` : dir === "fwd" ? `${X - a},${Y} ${X},${Y - a / 2} ${X},${Y + a / 2}` : `${X + a},${Y} ${X},${Y - a / 2} ${X},${Y + a / 2}`;
  return (
    <>
      <path d={air} className="build-slot" />
      <polyline points={pts.map(([u, v]) => `${xOf(u)},${yOf(v)}`).join(" ")} className="build-slot-path" />
      <polygon points={head} className="build-slot-arrow" />
    </>
  );
}

/** The folded slot of the woofer's box in the speaker, as the Side view draws it (null: none, or not folded). */
export function sideFold(project: AppState): SlotFold | null {
  const s = canonical(project);
  if (s.volume.shape !== "box") return null;
  const host = speakerDesign(s, s.speaker.ways[0]?.inSpeaker);
  return host && host.kind === "vented" ? slotFoldOf(s, host) : null;
}

/** The line under the Side view: the folded slot's path and the cutouts on the sides, when there are any. */
export function sideCaption(project: AppState): string {
  const first = allWays(canonical(project))[0];
  if (first && bandpassBuildOf(first)) return "Front on the left. The driver sits on the divider and fires up into the front chamber; the rear chamber is below it. The gap is the room under the magnet.";
  const fold = sideFold(project);
  const holes = sideHolesOf(canonical(project));
  const what = holes.some((h) => h.kind === "pr") ? "passive radiator" : "port";
  const parts = [
    ...(fold ? [`Front on the left. ${fold.text} Dashed: the air's path.`] : []),
    ...(holes.length ? [`${fold ? "" : "Front on the left. "}${holes.some((h) => h.far) ? `The ${what} on the right side, seen through the box.` : `Dashed circle: the ${what} cut in the side (one in each side: the far side's is in the same place).`}`] : []),
  ];
  const prs = faceHolesOf(canonical(project)).filter((h) => h.kind === "pr");
  if (prs.length) parts.push(`${parts.length ? "" : "Front on the left. "}The passive radiator${prs.length > 1 ? "s" : ""} on the ${[...new Set(prs.map((h) => h.on))].join(" and ")}, drawn from the cutout (dashed: estimated).`);
  return parts.length ? parts.join(" ") : "The port, the chambers and the sealed space below the divider.";
}

/** Under the Side view: each way's driver sizes and the room behind its motor (estimated sizes say "about"; dashed in the drawing). */
/** The ways top to bottom on the front (a pair by its upper driver). */
function topDown(project: AppState): number[] {
  const { ways } = frontOf(project);
  return ways.map((w, i) => ({ i, y: w.placement.y_cm })).sort((a, b) => a.y - b.y || b.i - a.i).map((x) => x.i);
}

/** Way i's badge and name, as the tables' first cell. */
function WayCell(props: { project: AppState; i: number }) {
  const x = props.project.speaker.ways[props.i]!;
  return (
    <th scope="row" className="views-way">
      <WayBadge role={x.role} /> {wayName(props.project, props.i)}
    </th>
  );
}

/** The passive radiators on the lowest way's box, as rows: a badge in its way's colour and where Build put the group. */
function prRows(project: AppState): { k: number; name: string; placed: string; cutout: number }[] {
  const s = canonical(project);
  const d = linkedDesign(s);
  const placed = prPlacement(s);
  return prGroupsOf(d)
    .map((g, k) => ({ k, name: g.name || "Passive radiator", count: g.count, placed: (placed[k] ?? "").split(" · ")[0] ?? "", cutout: prCutoutOf(s.volume, k, g) }))
    .filter((g) => g.count > 0)
    .map((g) => ({ k: g.k, name: `PR ${g.k + 1}${g.placed ? ` · ${g.placed.toLowerCase()}` : ""}`, placed: g.placed, cutout: g.cutout }));
}

function PrBadge(props: { k: number; color?: string }) {
  return (
    <span className="way-badge" style={{ "--way-color": props.color ?? "var(--muted)" } as CSSProperties} aria-hidden="true">
      P{props.k + 1}
    </span>
  );
}

/** Under the Front view: where each driver sits, top to bottom, and the distance to the next one, centre to centre (To next). */
export function FrontPlaces(props: { project: AppState; /** The holes' table (#1065), under the drivers'. */ holes?: ReactNode }) {
  const s = canonical(props.project);
  const { fmt } = useUnits();
  if (s.volume.shape !== "box") return null;
  const { ways } = frontOf(s);
  // One row per driver (#1278: both of an MTM pair), top to bottom.
  const rows = ways
    .flatMap((w, i) => (w.drivers > 1 ? [-1, 1] : [0]).map((side) => ({ i, side, x: w.placement.x_cm, y: w.placement.y_cm + (side * w.placement.spacing_cm) / 2 })))
    .sort((a, b) => a.y - b.y || b.i - a.i);
  const len = (cm: number) => fmt(cm, "len", 1);
  return (
    <div className="views-under">
      <div className="views-table-wrap">
        <table className="cut-table views-table">
          <thead>
            <tr>
              <th scope="col">Driver</th>
              <th scope="col" data-numeric>From left</th>
              <th scope="col" data-numeric>From top</th>
              <th scope="col" data-numeric>To next</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, n) => {
              const next = rows[n + 1];
              return (
                <tr key={`${r.i}:${r.side}`}>
                  <WayCell project={s} i={r.i} />
                  <td data-numeric>{len(r.x)}</td>
                  <td data-numeric>{len(r.y)}</td>
                  <td data-numeric>{next === undefined ? "–" : len(Math.hypot(next.x - r.x, next.y - r.y))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {props.holes}
      <HelpText text={props.holes ? "Centres, from the outside edges of each wall as you look at it (the back from behind)." : "Centres, from the cabinet's outside left and top edges."} />
    </div>
  );
}

/** Under the Side section: each driver's sizes, top to bottom; ~ for an estimate. */
export function SideDrivers(props: { project: AppState }) {
  const s = canonical(props.project);
  const views = allWays(s);
  const mech = useMechanics(views.map((w) => w.driverOrigin));
  // A phone's card has room for four columns (#1753): the magnet's is left out there.
  const magnet = !useMedia(NARROW);
  if (s.volume.shape !== "box") return null;
  const mm = (v: number, est: boolean) => `${est ? "~" : ""}${Math.round(v)} mm`;
  const order = topDown(s);
  const shapes = views.map((view) => shapeOfWay(view, view.driverOrigin ? mech.get(view.driverOrigin) : null));
  const est = shapes.some((x) => x.estimated.some((k) => magnet || k !== "magnet"));
  const color = WAY_COLOR[s.speaker.ways[0]!.role];
  const prs = prRows(s);
  // The Front has a hole's row here, and as many table rows as this one: the two notes share a line. Passive radiators add rows to this table only, an MTM pair to the Front's only.
  const level = prs.length === 0 && holePlacesOf(s).length > 0 && frontOf(s).ways.every((w) => w.drivers === 1);
  return (
    <div className="views-under">
      <div className="views-table-wrap">
        <table className="cut-table views-table">
          <thead>
            <tr>
              <th scope="col">Driver</th>
              <th scope="col" data-numeric>Frame ⌀</th>
              <th scope="col" data-numeric>Flange</th>
              <th scope="col" data-numeric>Depth</th>
              {magnet && <th scope="col" data-numeric>Magnet</th>}
            </tr>
          </thead>
          <tbody>
            {order.map((i) => {
              const x = shapes[i]!;
              const e = (k: (typeof x.estimated)[number]) => x.estimated.includes(k);
              const frame = "d" in x.frame ? x.frame.d : Math.max(x.frame.w, x.frame.h);
              return (
                <tr key={i}>
                  <WayCell project={s} i={i} />
                  <td data-numeric>{mm(frame, e("frame"))}</td>
                  <td data-numeric>{`${e("flange") ? "~" : ""}${Math.round(x.flange * 10) / 10} mm`}</td>
                  <td data-numeric>{mm(x.depth, e("depth"))}</td>
                  {magnet && <td data-numeric>{`${e("magnet") ? "~" : ""}⌀ ${Math.round(x.magnet.d)} × ${Math.round(x.magnet.h)}`}</td>}
                </tr>
              );
            })}
            {prs.map((r) => {
              const pr = prShape(r.cutout, s.volume.wall_mm);
              return (
                <tr key={`pr${r.k}`}>
                  <th scope="row" className="views-way">
                    <PrBadge k={r.k} color={color} /> {r.name}
                  </th>
                  <td data-numeric>{mm(pr.frame, true)}</td>
                  <td data-numeric>–</td>
                  <td data-numeric>{mm(pr.depth, true)}</td>
                  {magnet && <td data-numeric>none</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {est && <Hint className={level ? "views-note-level" : undefined}>~ estimated from the cutout and depth (not on the datasheet).</Hint>}
    </div>
  );
}

/**
 * The divider that closes off room no box needs (#1846): the top of the divider (cm from the outside
 * top) and the height of the room it closes off (cm), or null when there is none. Under the spaces,
 * above the typed space below and its divider, as the cut list and the 3D view put it.
 */
function spareOf(project: AppState): { y: number; h: number } | null {
  const s = canonical(project);
  if (s.volume.shape !== "box") return null;
  const spare = cabinetPlan(s)?.spare_cm ?? 0;
  if (!(spare > 0)) return null;
  const t = s.volume.wall_mm / 10;
  const below = belowCm(s);
  return { y: s.volume.height_cm - t - (below > 0 ? below + t : 0) - spare - t, h: spare };
}

/** The cabinet from the side, cut through: the woofer's box, the mid's chamber, the port, the space below. */
export function SideSection(props: { project: AppState; editing?: boolean; onVent?: (patch: VentPatch, way: number, gesture: "start" | "hold") => void }) {
  const s = canonical(props.project);
  const v = s.volume;
  // Holes on the sides move by drag here (#1065), in the side's own frame: from the front, from the top.
  const svgRef = useRef<SVGSVGElement>(null);
  const holeDrag = useHoleDrag(svgRef, s, "side", props.editing ? props.onVent : undefined);
  // The lowest way's on the front or back, seen from the side: up and down only (#1836).
  const faceDrag = (h: { way: number; group: number }) => (holeDrag.active && h.way === 0 ? { pointerEvents: "all" as const, onPointerDown: holeDrag.down(h.group, "height") } : {});
  const views = allWays(s);
  // Each way's driver as drawn: its sizes from the database (or estimated), front mounted (#836).
  // Every hook runs before the shape check, so a shape change keeps the hook order.
  const mech = useMechanics(views.map((w) => w.driverOrigin));
  const { fmt } = useUnits();
  const len = (cm: number) => fmt(cm, "len", 1);
  if (v.shape !== "box") return null;
  const { ways } = frontOf(s);
  const t = v.wall_mm / 10;
  const H = v.height_cm, D = v.depth_cm;
  const box = boxVolumeOf(s);
  const below = belowCm(s);
  const spare = spareOf(s);
  const chambers = chambersOf(s).filter((c) => c.host === 0 && c.outer.w > 0);
  const host = speakerDesign(s, s.speaker.ways[0]?.inSpeaker);
  const port = host && host.kind === "vented" ? host : null;
  const fold = port ? slotFoldOf(s, port) : null;
  // PRs or ports on the sides (#775): the near side's, drawn where they're cut (the far side's are the same place).
  const sideHoles = sideHolesOf(s);
  // PRs and ports in the front or back, and each way's own port (#1793): its length, shape and bend.
  const faces = faceHolesOf(s);
  const ports = wayPortsOf(s);
  // A bandpass box (#840): the chambers stacked, the driver on the divider.
  const bp = views[0] ? bandpassBuildOf(views[0], views[0].driverOrigin ? mech.get(views[0].driverOrigin) : null) : null;
  if (bp && views[0]) {
    const shape = shapeOfWay(views[0], views[0].driverOrigin ? mech.get(views[0].driverOrigin) : null);
    return <BandpassSide bp={bp} shape={shape} secs={shapeSections(shape, mountOf(views[0], v.wall_mm))} wall={v.wall_mm} name={wayName(s, 0)} color={WAY_COLOR[s.speaker.ways[0]!.role]} />;
  }
  const drivers = ways.flatMap((w, i) => {
    const view = views[i]!;
    const shape = shapeOfWay(view, view.driverOrigin ? mech.get(view.driverOrigin) : null);
    const secs = shapeSections(shape, mountOf(view, v.wall_mm));
    const back = Math.max(...secs.map((x) => x.z1)) / 10;
    // What's behind the motor: its own chamber's back wall, else the cabinet's back.
    const host = s.speaker.ways.findIndex((x) => x.id === s.speaker.ways[i]!.sharesBoxWith);
    const own = chambers.find((c) => c.way === i || c.way === host);
    const wall = own ? t + own.outer.d / 10 : D - t;
    // A way of two drivers: each at its own height, as on the front (#1640).
    const half = view.drivers > 1 ? w.placement.spacing_cm / 2 : 0;
    return (half ? [-half, half] : [0]).map((dy) => ({ i, w, shape, secs, back, wall, y: w.placement.y_cm + dy }));
  });
  // Each driver's depth label above its gap line; one that would land on an earlier one's (#1598) goes under its line instead.
  const labelY = drivers.reduce<number[]>((ys, d, i) => {
    const clash = drivers.slice(0, i).some((o, j) => o.wall > o.back && Math.abs(ys[j]! - (d.y - 0.8)) < 3 && o.back < d.wall && d.back < o.wall);
    return [...ys, clash ? d.y + 2 : d.y - 0.8];
  }, []);
  const prFlange = (on: "front" | "back") => Math.max(0, ...faces.filter((h) => h.kind === "pr" && h.on === on).map((h) => prShape(h.d_cm * 10, v.wall_mm).flange / 10 + 0.5));
  const front = Math.max(1, prFlange("front"), ...drivers.flatMap((d) => d.secs.map((x) => -x.z0 / 10 + 0.5)));
  const rear = Math.max(1, prFlange("back"));
  // The fold frame (mm: u back from the baffle's inner face, v up from the floor) in the drawing's cm.
  const floor = box.height_cm - t;
  const xOf = (u: number) => t + u / 10;
  const yOf = (v: number) => floor - v / 10;
  return (
    <svg ref={svgRef} className={`build-side${props.editing ? " editing" : ""}`} viewBox={`${-front} -1 ${D + rear + front} ${H + 2}`} role="img" aria-label={`Side section, ${D} cm deep`} onPointerMove={holeDrag.move} onPointerUp={holeDrag.up} onPointerCancel={holeDrag.up}>
      <rect x={0} y={0} width={D} height={H} className="build-shell" />
      <rect x={t} y={t} width={D - 2 * t} height={box.height_cm - 2 * t} className="build-air" />
      {below > 0 && <rect x={0} y={box.height_cm - t} width={D} height={t} className="build-panel" />}
      {below > 0 && <rect x={t} y={box.height_cm} width={D - 2 * t} height={below} className="build-space" />}
      {spare && <rect x={0} y={spare.y} width={D} height={t} className="build-panel" />}
      {spare && <rect x={t} y={spare.y + t} width={D - 2 * t} height={spare.h} className="build-space" />}
      {chambers.map((c) => (
        <rect key={c.way} x={t} y={c.outer.y / 10} width={c.outer.d / 10} height={c.outer.h / 10} className="build-chamber" />
      ))}
      {port && fold && (
        <g className="build-fold">
          <title>{`Slot ${port.length_cm} cm, folded: ${fold.text}`}</title>
          <SlotChannel fold={fold} h={port.slotHeight_cm} xOf={xOf} yOf={yOf} />
          {fold.boards.map((b, k) => (
            <rect key={b.name} x={xOf(b.u0)} y={yOf(b.v1)} width={(b.u1 - b.u0) / 10} height={(b.v1 - b.v0) / 10} className="build-panel">
              <title>{`${b.name}: ${Math.round(b.length)} mm, ${b.role}`}</title>
              <desc>{k + 1}</desc>
            </rect>
          ))}
          <line x1={0} x2={0} y1={floor - port.slotHeight_cm} y2={floor} className="build-port-open" />
        </g>
      )}
      {faces
        .filter((h) => h.kind === "port" && !(h.way === 0 && fold))
        .map((h, k) => {
          const own = ports.get(h.way);
          if (!own) return null;
          const port = own.d;
          const len = Math.min(port.length_cm, D - 2 * t);
          const tall = h.slot ? h.slot.h_cm : h.d_cm;
          // Bent once (#1113): leg 1 straight in from its wall, the elbow, leg 2 up or down (or across, seen end-on).
          // Leg 2 starts where the hole is (its centre, inside the walls) and runs to the farther wall.
          // Two or more ways: the cut list's legs, in that way's own space.
          const bent = port.shape === "round" && port.bend === 1;
          const legs = bent && ways.length > 1 ? own.legs : bent ? bentLegs(insideOf(v, port.vb_l), h.on, port.diameter_cm, port.length_cm, { height: h.y_cm - t, width: h.x_cm - t }) : null;
          if (legs) {
            const xe = h.on === "back" ? D - t - legs.leg1_cm : t + legs.leg1_cm;
            const up = (ways.length > 1 ? own.legs?.up : undefined) ?? h.y_cm - t > box.height_cm - t - h.y_cm;
            const title = `Port ${port.length_cm} cm, bent once: ${legs.leg1_cm} cm from the ${h.on} to the elbow, then ${legs.leg2_cm} cm along the ${legs.along2}`;
            // The tube itself (its wall included); only the mouth at the wall is flared (the hole's size).
            const tw = port.diameter_cm + (2 * v.portWall_mm) / 10;
            return (
              <g key={`port-${k}`} {...faceDrag(h)}>
                <title>{title}</title>
                <rect x={h.on === "back" ? xe - tw / 2 : 0} y={h.y_cm - tw / 2} width={h.on === "back" ? D - xe + tw / 2 : xe + tw / 2} height={tw} className="build-port" />
                {legs.along2 === "height" ? (
                  <rect x={xe - tw / 2} y={up ? h.y_cm - legs.leg2_cm : h.y_cm - tw / 2} width={tw} height={legs.leg2_cm + tw / 2} className="build-port" />
                ) : (
                  <circle cx={xe} cy={h.y_cm} r={tw / 2} className="build-port" />
                )}
              </g>
            );
          }
          return (
            <rect key={`port-${k}`} x={h.on === "back" ? D - len : 0} y={h.y_cm - tall / 2} width={len} height={tall} className="build-port" {...faceDrag(h)}>
              <title>{`Port ${port.length_cm} cm, from the ${h.on}`}</title>
            </rect>
          );
        })}
      {faces
        .filter((h) => h.kind === "pr")
        .map((h, k) => {
          const pr = prShape(h.d_cm * 10, v.wall_mm);
          const z = (mm: number) => (h.on === "back" ? D - mm / 10 : mm / 10);
          return (
            <g key={`pr-${k}`} className="build-drv build-pr" {...faceDrag(h)}>
              <title>{`Passive radiator on the ${h.on}: cutout ⌀ ${Math.round(h.d_cm * 10)} mm, frame about ⌀ ${Math.round(pr.frame)} mm, about ${Math.round(pr.depth)} mm deep`}</title>
              {pr.secs.map((x) => (
                <polygon key={x.part} className="build-drv-part build-drv-est" points={`${z(x.z0)},${h.y_cm - x.r0 / 10} ${z(x.z1)},${h.y_cm - x.r1 / 10} ${z(x.z1)},${h.y_cm + x.r1 / 10} ${z(x.z0)},${h.y_cm + x.r0 / 10}`} />
              ))}
            </g>
          );
        })}
      {sideHoles.map((h, k) => (
        <g key={`side-${k}`} className="build-side-hole">
          <title>{`${h.kind === "pr" ? "Passive radiator" : "Port"} cutout ⌀ ${Math.round(h.d_cm * 10)} mm ${h.far ? "on the right side" : h.both ? "on each side" : "on the left side"}, ${h.y_cm} cm from the top, ${h.x_cm} cm from the front`}</title>
          <circle cx={h.x_cm} cy={h.y_cm} r={h.d_cm / 2} className={`build-hole${h.far ? " layout-behind" : ""}`} pointerEvents={holeDrag.active ? "all" : undefined} onPointerDown={holeDrag.active ? holeDrag.down(h.group) : undefined} />
          <line x1={h.x_cm} x2={h.x_cm} y1={h.y_cm - 1.75} y2={h.y_cm + 1.75} className="build-hole-mark" pointerEvents={holeDrag.active ? "none" : undefined} />
          <line x1={h.x_cm - 1.75} x2={h.x_cm + 1.75} y1={h.y_cm} y2={h.y_cm} className="build-hole-mark" pointerEvents={holeDrag.active ? "none" : undefined} />
        </g>
      ))}
      {(cabinetSpotsOf(s)?.spots ?? [])
        .filter((x) => x.wall === "top" || x.wall === "bottom")
        .map((x, k) => (
          <line key={`lid-${k}`} x1={x.z / 10 - 2} x2={x.z / 10 + 2} y1={x.wall === "top" ? t / 2 : H - t / 2} y2={x.wall === "top" ? t / 2 : H - t / 2} className="build-hole-mark layout-behind">
            <title>{`${x.kind === "pr" ? "Passive radiator" : "Port"} in the ${x.wall}, ${Math.round(x.z / 5) / 2} cm from the front`}</title>
          </line>
        ))}
      {drivers.map((d, k) => (
        <g key={k} className="build-drv" style={{ ["--way" as string]: WAY_COLOR[d.w.role] }}>
          <title>{`${wayName(s, d.i)}: ${shapeText(d.shape)}`}</title>
          {d.secs
            .filter((x) => x.part !== "cone")
            .map((x) => (
              <polygon
                key={x.part}
                className={`build-drv-part${x.estimated ? " build-drv-est" : ""}`}
                points={`${x.z0 / 10},${d.y - x.r0 / 10} ${x.z1 / 10},${d.y - x.r1 / 10} ${x.z1 / 10},${d.y + x.r1 / 10} ${x.z0 / 10},${d.y + x.r0 / 10}`}
              />
            ))}
          {d.wall > d.back && (
            <>
              <line className="build-drv-gap" x1={d.back} x2={d.wall} y1={d.y} y2={d.y} />
              <text className="build-drv-dim build-drv-dim-clear" fontSize={1.5} x={(d.back + d.wall) / 2} y={labelY[k]} textAnchor="middle">{len(d.wall - d.back)}</text>
            </>
          )}
        </g>
      ))}
    </svg>
  );
}

/** The bandpass box being built (#840), when the speaker's box is one: from the lowest way's view. */
export function bandpassOfProject(project: AppState, mech?: ReadonlyMap<string, Mechanics | null>): BandpassBox | null {
  const first = allWays(canonical(project))[0];
  if (!first) return null;
  // No map: the cached sizes (bandpassBuildOf's default).
  return mech ? bandpassBuildOf(first, first.driverOrigin ? (mech.get(first.driverOrigin) ?? null) : null) : bandpassBuildOf(first);
}

/** A bandpass box's front (#840): the cabinet, the divider behind it (dashed) and the chambers' openings; the driver is inside. */
export function BandpassFront(props: { bp: BandpassBox }) {
  const { bp } = props;
  const cm = (mm: number) => mm / 10;
  const W = cm(bp.outside.width), H = cm(bp.outside.height);
  const yDiv = H - cm(bp.dividerTop);
  const t = cm(bp.outside.height - bp.dividerTop - bp.frontInside.height);
  return (
    <svg className="layout-baffle build-front" viewBox={`-1 -1 ${W + 2} ${H + 2}`} role="img" aria-label={`Front ${W} × ${H} cm of the bandpass box`}>
      <rect x={0} y={0} width={W} height={H} className="layout-board" />
      <line x1={t} x2={W - t} y1={yDiv + t / 2} y2={yDiv + t / 2} className="build-divider">
        <title>Divider: the front chamber above it, the rear one below; the driver is on it</title>
      </line>
      {bp.cut.holes
        .filter((h) => h.wall === "front")
        .flatMap((h, k) =>
          (h.at ?? []).map((a, j) =>
            h.diameter !== undefined ? (
              <circle key={`${k}-${j}`} cx={cm(a.x)} cy={cm(a.y)} r={cm(h.diameter) / 2} className="build-hole">
                <title>{`${h.name}, ${h.where.toLowerCase()}`}</title>
              </circle>
            ) : (
              <rect key={`${k}-${j}`} x={cm(a.x - h.width! / 2)} y={cm(a.y - h.height! / 2)} width={cm(h.width!)} height={cm(h.height!)} className="build-hole">
                <title>{`${h.name}, ${h.where.toLowerCase()}`}</title>
              </rect>
            ),
          ),
        )}
    </svg>
  );
}

/** A bandpass box from the side, cut through (#840): the rear chamber, the divider with the driver firing up, the front chamber and their openings. Front on the left. */
function BandpassSide(props: { bp: BandpassBox; shape: DriverShape; secs: ShapeSection[]; wall: number; name: string; color: string | undefined }) {
  const { bp, secs } = props;
  const { fmt } = useUnits();
  const len = (v: number) => fmt(v, "len", 1);
  const cm = (mm: number) => mm / 10;
  const t = cm(props.wall);
  const D = cm(bp.outside.depth), H = cm(bp.outside.height);
  // The divider's top face, down from the outside top.
  const yDiv = H - cm(bp.dividerTop);
  const rearH = cm(bp.rearInside.height), frontH = cm(bp.frontInside.height);
  const floor = H - t;
  // Openings on the front (a short stub of tube behind each) and through the divider.
  const holes = bp.cut.holes.filter((h) => h.name !== "Driver cutout");
  const port = (h: (typeof holes)[number]) => cm(h.height ?? h.diameter ?? 0);
  const x0 = bp.driverAt[0] ? cm(bp.driverAt[0].y) : D / 2;
  const back = Math.max(...secs.map((x) => x.z1));
  const gap = floor - (yDiv + cm(back));
  return (
    <svg className="build-side" viewBox={`-1 -1 ${D + 2} ${H + 2}`} role="img" aria-label={`Side section of the bandpass box, ${D} cm deep and ${H} cm tall`}>
      <rect x={0} y={0} width={D} height={H} className="build-shell" />
      <rect x={t} y={t} width={D - 2 * t} height={frontH} className="build-air">
        <title>{`Front chamber, ${bp.frontNet_l.toFixed(1)} L`}</title>
      </rect>
      <rect x={t} y={yDiv + t} width={D - 2 * t} height={rearH} className="build-air">
        <title>Rear chamber</title>
      </rect>
      <rect x={t} y={yDiv} width={D - 2 * t} height={t} className="build-panel">
        <title>Divider</title>
      </rect>
      {holes.map((h, k) =>
        /^Divider/.test(h.where) ? (
          (h.at ?? []).map((a, j) => <rect key={`${k}-${j}`} x={cm(a.y) - port(h) / 2} y={yDiv} width={port(h)} height={Math.min(rearH, 6)} className="build-port"><title>{`${h.name}: from the rear chamber into the front one`}</title></rect>)
        ) : (
          (h.at ?? []).slice(0, 1).map((a, j) => <rect key={`${k}-${j}`} x={0} y={cm(a.y) - port(h) / 2} width={Math.min(D - 2 * t, /^Passive/.test(h.name) ? t : D / 3)} height={port(h)} className="build-port"><title>{`${h.name}, ${h.where.toLowerCase()}`}</title></rect>)
        ),
      )}
      <g className="build-drv" style={{ ["--way" as string]: props.color }}>
        <title>{`${props.name}: ${shapeText(props.shape)}, on the divider, firing up`}</title>
        {secs
          .filter((x) => x.part !== "cone")
          .map((x) => (
            <polygon
              key={x.part}
              className={`build-drv-part${x.estimated ? " build-drv-est" : ""}`}
              points={`${x0 - x.r0 / 10},${yDiv + x.z0 / 10} ${x0 - x.r1 / 10},${yDiv + x.z1 / 10} ${x0 + x.r1 / 10},${yDiv + x.z1 / 10} ${x0 + x.r0 / 10},${yDiv + x.z0 / 10}`}
            />
          ))}
        {gap > 0 && (
          <>
            <line className="build-drv-gap" x1={x0} x2={x0} y1={yDiv + cm(back)} y2={floor} />
            <text className="build-drv-dim" fontSize={1.5} x={x0 + 0.8} y={(yDiv + cm(back) + floor) / 2} dominantBaseline="middle">{len(gap)}</text>
          </>
        )}
      </g>
    </svg>
  );
}

/** What the side panel's mounting fields change (#998, #999): a way's own Build fields, a PR group's, and the way to Boxes › Position. */
export interface MountApi {
  /** Way i's own volume fields (cutout, mount, flush, flange depth, displacement). */
  onWayVolume: (i: number, patch: Partial<AppState["volume"]>) => void;
  /** PR group k's mounting (on way `way`'s box; the lowest way's when not given). */
  onPrMount: (k: number, patch: Partial<PrMount>, way?: number) => void;
  /** The box's PR position (Boxes › Position's own setting, written from Build too: one setting, two places). */
  onPosition: (patch: ReturnType<typeof positionPatch>, way?: number) => void;
  /** A port row's or PR group's place (#1065): the box's own `vent` (group g's for a PR box), or its typed distance cleared. */
  onVent: (patch: VentPatch, way?: number, gesture?: "start" | "hold") => void;
}

/** Boxes › Position's choices: `name` in the menu, `short` in the field (its 136 px column). */
const POSITIONS: { at: PositionChoice; name: string; short: string }[] = [
  { at: "front", name: "Beside driver", short: "Beside" },
  { at: "back", name: "On the back", short: "Back" },
  { at: "sides", name: "Both sides", short: "Sides" },
  { at: "custom", name: "Further away by…", short: "Further" },
];

/**
 * One way's mounting (#998): its cutout, front or rear mount, flush, and the flange depth when a
 * flush recess needs it and the driver's data only estimates it. `noMount`: a cutout alone (an
 * infinite or open baffle's board, D9).
 */
export function WayMountFields(props: { project: AppState; way: number; mount: MountApi; noMount?: boolean; label?: string }) {
  const s = canonical(props.project);
  const view = viewOf(s, props.way);
  const v = view.volume;
  const mech = useMechanics([view.driverOrigin]);
  const m = view.driverOrigin ? mech.get(view.driverOrigin) : null;
  const shape = shapeOfWay(view, m);
  const rear = v.driverMount === "rear";
  const flush = !rear && v.driverFlush === true;
  const role = s.speaker.ways[props.way]?.role;
  const tweeter = props.way > 0 && (role === "tweeter" || role === "supertweeter");
  // What the cut list uses when nothing is typed: the datasheet's cutout, else one from the cone area (a tweeter's is typed).
  const fromData = m?.physical?.cutout_mm ?? (tweeter ? 0 : view.ts.sd_cm2 ? cutoutFromSd(view.ts.sd_cm2) : 0);
  const cut = v.driverCutout_mm > 0 ? v.driverCutout_mm : fromData;
  const set = (patch: Partial<AppState["volume"]>) => props.mount.onWayVolume(props.way, patch);
  const flangeEstimated = shape.estimated.includes("flange") || (v.driverFlange_mm ?? 0) > 0;
  return (
    <>
      <Num
        label={props.label ?? (rear ? "Rear cutout ⌀" : "Cutout ⌀")}
        q="mm"
        value={cut}
        min={0}
        zeroText="–"
        help="The hole for the driver, from its datasheet (often a little smaller than the frame). Rear mounted: its rear-mount cutout. Each way has its own."
        onChange={(x) => set({ driverCutout_mm: x })}
      />
      <IssueLine id={`cutout_small:${s.speaker.ways[props.way]?.id ?? props.way}`} />
      {!props.noMount && (
        <>
          <FieldRow label="Mount" help="Front: the frame sits on the front's outside face. Rear: the driver goes in from behind, through its rear-mount cutout (its whole body is then inside the box, so its displacement is worked out from its shape).">
            {(id) => (
              <Segmented
                id={id}
                label="Mount"
                value={rear ? "rear" : "front"}
                options={[
                  { value: "front", label: "Front" },
                  { value: "rear", label: "Rear" },
                ]}
                onChange={(x) => {
                  if (x === (rear ? "rear" : "front")) return;
                  if (x === "rear") track("build_option", { option: "mount_rear" });
                  set(mountPatch(view, m, x));
                }}
              />
            )}
          </FieldRow>
          {!rear && (
            <FieldRow label="Flush" help="Recess the frame into the front. Rout a recess as deep as the frame's flange, so the frame sits flush with the front (cleaner, and less edge diffraction).">
              {(id) => (
                <Switch
                  id={id}
                  checked={flush}
                  onChange={(on) => {
                    if (on) track("build_option", { option: "flush" });
                    set({ driverFlush: on ? true : undefined });
                  }}
                />
              )}
            </FieldRow>
          )}
          {flush && flangeEstimated && (
            <FieldRow label="Flange depth" hint="Estimated: not in this driver's data. Measure the flange and type it." help="How deep the recess is: the frame's flange, from the datasheet's drawing or measured.">
              {(id) => <NumberField id={id} value={v.driverFlange_mm} placeholder={String(Math.round(shape.flange * 10) / 10)} state={v.driverFlange_mm ? "typed" : "calculated"} unit="mm" positive onChange={(x) => set({ driverFlange_mm: x })} />}
            </FieldRow>
          )}
        </>
      )}
    </>
  );
}

/** The passive radiators' mounting (#999): their position as text with › to Boxes (D15), then each group's cutout, mount, flush and flange depth. */
export function PrMountFields(props: { project: AppState; mount: MountApi; way?: number }) {
  const s = canonical(props.project);
  const way = props.way ?? 0;
  const view = viewOf(s, way);
  const v = view.volume;
  const d = way ? speakerDesign(view, s.speaker.ways[way]?.inSpeaker) : linkedDesign(s);
  const groups = prGroupsOf(d);
  const placed = way ? [] : prPlacement(s);
  // Built in a Box-shaped cabinet: each group placed on its own wall (#1065).
  const builtHere = s.volume.shape === "box" && !!d && (d.kind === "pr" || d.kind === "vented");
  return (
    <>
      {d?.kind === "pr" && !builtHere && <PrPosition project={props.project} d={d} mount={props.mount} way={way} />}
      {groups.map((g, k) => {
        if (g.count === 0) return null;
        const m = prMountOf(v, k);
        const rear = m.mount === "rear";
        const set = (patch: Partial<PrMount>) => props.mount.onPrMount(k, patch, way);
        return (
          <div key={k} className="build-pr-group">
            <p className="layout-way">
              <span className="way-badge" style={{ "--way-color": "var(--muted)" } as CSSProperties} aria-hidden="true">P{k + 1}</span> {g.name || "Passive radiator"} × {g.count}
            </p>
            {builtHere && d ? <VentPlaceFields project={view} d={d} g={k} wayId={s.speaker.ways[way]?.id ?? ""} onVent={(p) => props.mount.onVent(p, way)} /> : placed[k] && <ValueRow label="Placed">{placed[k]}</ValueRow>}
            <Num
              label={rear ? "Rear cutout ⌀" : "Cutout ⌀"}
              q="mm"
              value={prCutoutOf(v, k, g)}
              min={0}
              help="The hole for each passive radiator of this group, from its datasheet (else worked out from its cone area)."
              onChange={(x) => set({ cutout_mm: x })}
            />
            <FieldRow label="Mount" help="Front: the frame sits on the front's outside face. Rear: the PR goes in from behind. A rear-mounted PR doesn't change the net volume here (there's no shape data for PRs).">
              {(id) => (
                <Segmented
                  id={id}
                  label="Mount"
                  value={rear ? "rear" : "front"}
                  options={[
                    { value: "front", label: "Front" },
                    { value: "rear", label: "Rear" },
                  ]}
                  onChange={(x) => {
                    if (x === "rear") trackOnce("pr_mount_rear", "build_option", { option: "pr_mount_rear" });
                    set({ mount: x === "rear" ? "rear" : undefined });
                  }}
                />
              )}
            </FieldRow>
            {rear && <Hint>The net volume doesn't change: PRs have no shape data, so their displacement stays as set under Inside parts.</Hint>}
            {!rear && (
              <FieldRow label="Flush" hint="Recess the frame into its panel." help="Rout a recess as deep as the PR's flange, so its frame sits flush.">
                {(id) => (
                  <Switch
                    id={id}
                    checked={m.flush === true}
                    onChange={(on) => {
                      if (on) trackOnce("pr_flush", "build_option", { option: "pr_flush" });
                      set({ flush: on ? true : undefined });
                    }}
                  />
                )}
              </FieldRow>
            )}
            {!rear && m.flush && (
              <FieldRow label="Flange depth" hint={m.flange_mm ? undefined : "Not in this PR's data: measure the flange and type it."} help="How deep the recess is: the PR's flange, measured.">
                {(id) => <NumberField id={id} value={m.flange_mm} placeholder="–" unit="mm" positive onChange={(x) => set({ flange_mm: x })} />}
              </FieldRow>
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * Where Build puts each PR group, as the cut list marks it (#999): "Sides · centre 232 mm from the
 * top, 209 mm from the front". Build centres them on a side or the back; on the front they follow
 * the layout. Read-only: the Position (and on the front, the drivers' places) decides it.
 */
function prPlacement(s: AppState): (string | undefined)[] {
  // A cabinet carrying other ways (#1818): its PRs go in the front or the back, as its drawings and cut list have them, not where the box alone would put them.
  let shared = false;
  try {
    const f = cabinetFront(s);
    shared = f.holes.length > 0 || f.chambers.length > 0;
  } catch {
    // No front to lay out: the box's own cut list says.
  }
  if (shared) {
    const out: (string | undefined)[] = [];
    for (const h of faceHolesOf(s)) if (h.kind === "pr" && h.way === 0) out[h.group] ??= h.on === "back" ? "Back" : "Front";
    return out;
  }
  const c = boxCutOf(s);
  if (!c) return [];
  const { cells } = cutoutCells(c, { len: (x) => String(Math.round(x)), unit: " mm" });
  const out: (string | undefined)[] = [];
  cells.forEach((cell, k) => {
    for (const e of cell) {
      if (!/^passive/i.test(e.hole.name)) continue;
      const g = e.hole.group ?? 0;
      const panel = c.panels[k]!.name.replace(/ \(.*\)$/, "");
      out[g] ??= [panel, e.where].filter(Boolean).join(" · ");
    }
  });
  // A row the front has no room for goes on the back in the drawings and the cut list (#1967): that wall, not the box alone's.
  for (const h of faceHolesOf(s)) if (h.kind === "pr" && h.on === "back" && out[h.group]?.startsWith("Front")) out[h.group] = "Back";
  return out;
}

/**
 * Where the PRs go (one position for every group): the same setting as Boxes › Position, so
 * changing it here moves them in the drawings, the cut list and the simulation alike. When they
 * don't fit where asked, where Build puts them and the Position that matches.
 */
function PrPosition(props: { project: AppState; d: Extract<DesignState, { kind: "pr" }>; mount: MountApi; way: number }) {
  const { d, way } = props;
  const choice = positionChoiceOf(d);
  const cur = POSITIONS.find((x) => x.at === choice) ?? POSITIONS[0]!;
  const move = choice === "custom" || way ? null : ventMoveOf(canonical(props.project));
  // The cut list only moves holes to the front, the back or both sides.
  const moveTo: PositionChoice = move ? (move.to === "side" ? "sides" : move.to === "back" ? "back" : "front") : "front";
  const moveName = move ? (POSITIONS.find((x) => x.at === moveTo)?.name ?? "") : "";
  return (
    <>
      <FieldRow label="Position" help="Where the passive radiators sit. It's the box's own setting (Boxes › Passive radiators › Position): changing it here or there is the same, and it changes the simulation (their distance from the cone) as well as the holes.">
        {() => (
          <MenuSelect
            label="Position"
            align="end"
            helpOptions={false}
            repick
            value={cur.at}
            display={cur.short}
            options={POSITIONS.map((x) => ({ value: x.at, label: x.name }))}
            onChange={(at) => props.mount.onPosition(positionPatch(d, at), way)}
          />
        )}
      </FieldRow>
      {choice === "custom" && <Num label="Distance" q="len" value={d.ventDistance_cm ?? 0} min={0} help="How far the passive radiators are from the cone." onChange={(x) => props.mount.onPosition(positionPatch(d, "custom", x), way)} />}
      {move && (
        <Notice
          tone="info"
          actions={
            <Button variant="ghost" size="sm" onClick={() => props.mount.onPosition(positionPatch(d, moveTo), way)}>
              Use “{moveName}”
            </Button>
          }
        >
          {move.count > 1 ? `${move.count} don't fit ${move.from}: Build puts them ${move.where}, and the charts follow.` : `One doesn't fit ${move.from}: Build puts it ${move.where}, and the charts follow.`}
        </Notice>
      )}
    </>
  );
}

/**
 * The lock over a front drawing's drag (Build › Views › Front): off, a touch on the drawing scrolls
 * the page and a tap only picks a driver; on, the drawing is outlined and dragging a driver moves it.
 * Its note while on is `MovingNote`, under the drawings.
 */
export function MoveDrivers(props: { on: boolean; onChange: (on: boolean) => void; holes?: boolean }) {
  return (
    <FieldRow label={props.holes ? "Move drivers and ports" : "Move drivers"} help={`Unlocks dragging the drivers on the front${props.holes ? ", and the ports or passive radiators on the wall each view shows (Front, Back, Side)" : ""}. Off, the drawing can't be changed by accident and a phone scrolls over it.`}>
      {(id) => <Switch id={id} checked={props.on} onChange={props.onChange} />}
    </FieldRow>
  );
}

/** While Move drivers is on: how it works, and Done. */
export function MovingNote(props: { onDone: () => void; holes?: boolean }) {
  return (
    <Notice actions={<Button size="sm" variant="secondary" onClick={props.onDone}>Done</Button>}>
      {props.holes
        ? "Moving drivers and ports: drag a driver, port or passive radiator to move it, in half-cm steps. A hole on the back moves in Back, one on a side in Side; one on the front or back also moves up and down in Side; on the top or bottom, type its position. Each drag is one undo step. Tap Done when finished."
        : "Moving drivers: drag a driver on the front to move it, in half-cm steps. Each drag is one undo step. Tap Done when finished."}
    </Notice>
  );
}

/**
 * Build › Views on a wide card: Front | Side section side by side at one scale (D1). Each column
 * is as wide as its drawing's viewBox, so a centimetre is the same size in both and their tops
 * line up; the Front's head carries Move drivers.
 * Where a table needs more than its drawing's share (a narrow card, a very deep cabinet), its
 * column takes it and the two scales differ (by up to about half, #1753).
 */
export function BuildSplit(props: { front: ReactNode; side: ReactNode; move: ReactNode; /** In place of the "Front" heading: a Front | Back choice (#1065). */ face?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState<string | undefined>(undefined);
  useLayoutEffect(() => {
    const svgs = ref.current ? [...ref.current.querySelectorAll<SVGSVGElement>(".build-view > svg")] : [];
    // Each column at least 45 % of the wider one: a very narrow (or very shallow) cabinet still leaves room for its heading and Move drivers. Never narrower than its table (#1753).
    const raw = svgs.map((x) => x.viewBox?.baseVal?.width ?? 0);
    const w = raw.map((x) => Math.max(x, 0.45 * Math.max(...raw)));
    const next = svgs.length === 2 && w[0]! > 0 && w[1]! > 0 ? `minmax(min-content, ${w[0]!.toFixed(2)}fr) minmax(min-content, ${w[1]!.toFixed(2)}fr)` : undefined;
    if (next !== cols) setCols(next);
  });
  return (
    <div ref={ref}>
      <Split kind="even" cols={cols}>
        <div className="build-view" role="group" aria-label={props.face ? "Front or back" : "Front"}>
          <div className="build-view-head">
            {props.face ?? <Subheading>Front</Subheading>}
            {props.move}
          </div>
          {props.front}
        </div>
        <div className="build-view" role="group" aria-label="Side section">
          <div className="build-view-head">
            <Subheading>Side section</Subheading>
          </div>
          {props.side}
        </div>
      </Split>
    </div>
  );
}
