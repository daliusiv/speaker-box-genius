/**
 * Build › Views for ports and passive radiators (#1065): the Back view (as seen from behind, so
 * its from-left reads as you mark the back panel, D15), dragging a hole row on the face it's cut
 * in (Front, Back, Side section) while Move is on, and the holes' table under the drawings.
 */
import { useRef } from "react";
import { half, useHoleDrag } from "./holeDrag.ts";
import { cabinetSpotsOf, faceHolesOf } from "./preview3d.ts";
import { prShape } from "./driverMechanics.ts";
import { linkedDesign } from "./sim.ts";
import { canonical } from "./speaker.ts";
import { frontOf } from "./SpeakerBuild.tsx";
import { Stack, ValueRow } from "./ui/index.ts";
import { useUnits } from "./units.ts";
import { prGroupsOf } from "./prMounting.ts";
import { shownPlaceOf, WALL_NAME, wallFieldNames } from "./ventPlace.ts";
import type { AppState } from "./state.ts";
import type { VentPatch } from "./VentPlaceFields.tsx";

/** The Back view: the back panel as seen from behind, its ports and PRs, the drivers on the front dashed (mirrored). */
export function BuildBack(props: { project: AppState; editing?: boolean; onVent?: (patch: VentPatch, way: number, gesture: "start" | "hold") => void }) {
  const s = canonical(props.project);
  const { W, H, ways } = frontOf(s);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useHoleDrag(svg, s, "back", props.editing ? props.onVent : undefined);
  const holes = faceHolesOf(s).filter((h) => h.on === "back");
  return (
    <svg ref={svg} className={`layout-baffle build-front${props.editing ? " editing" : ""}`} viewBox={`-1 -1 ${W + 2} ${H + 2}`} role="img" aria-label={`Back ${W} × ${H} cm, seen from behind${holes.length ? ", with its holes" : ""}`} onPointerMove={drag.move} onPointerUp={drag.up} onPointerCancel={drag.up}>
      <rect x={0} y={0} width={W} height={H} className="layout-board" />
      {ways.map((r, k) => {
        const ys = r.drivers > 1 ? [r.placement.y_cm - r.placement.spacing_cm / 2, r.placement.y_cm + r.placement.spacing_cm / 2] : [r.placement.y_cm];
        return ys.map((y, j) => (
          <g key={`d${k}-${j}`} className="layout-chamber">
            <circle cx={W - r.placement.x_cm} cy={y} r={r.frame_cm}>
              <title>{`${r.name}, on the front`}</title>
            </circle>
          </g>
        ));
      })}
      {holes.map((h, k) => {
        const x = W - h.x_cm;
        const can = drag.active && h.way === 0;
        const title = `${h.kind === "pr" ? "Passive radiator" : "Port"}, ⌀ ${Math.round(h.d_cm * 10)} mm, ${half(x)} cm from the left seen from behind, ${half(h.y_cm)} cm from the top`;
        return h.slot ? (
          <rect key={k} x={x - h.slot.w_cm / 2} y={h.y_cm - h.slot.h_cm / 2} width={h.slot.w_cm} height={h.slot.h_cm} className="layout-port" onPointerDown={can ? drag.down(h.group) : undefined}>
            <title>{title}</title>
          </rect>
        ) : (
          <circle key={k} cx={x} cy={h.y_cm} r={h.kind === "pr" ? prShape(h.d_cm * 10, s.volume.wall_mm).frame / 20 : h.d_cm / 2} className={h.kind === "pr" ? "layout-pr" : "layout-port"} onPointerDown={can ? drag.down(h.group) : undefined}>
            <title>{title}</title>
          </circle>
        );
      })}
    </svg>
  );
}

/** Under the drawings: each port row or PR group, its wall and where its centre is on that wall (D15). */
export function HolePlaces(props: { project: AppState }) {
  const s = canonical(props.project);
  const { fmt } = useUnits();
  const d = linkedDesign(s);
  if (s.volume.shape !== "box" || !d || (d.kind !== "vented" && d.kind !== "pr") || !cabinetSpotsOf(s)) return null;
  const groups = d.kind === "pr" ? prGroupsOf(d).map((g, k) => ({ k, name: d.extra.length ? `PR ${k + 1}` : "Passive radiators", count: g.count })) : [{ k: 0, name: d.count > 1 ? `Ports × ${d.count}` : "Port", count: d.count }];
  const rows = groups.filter((g) => g.count > 0).map((g) => ({ ...g, at: shownPlaceOf(s, d, g.k) })).filter((g) => g.at);
  if (!rows.length) return null;
  const len = (cm: number) => fmt(cm, "len", 1);
  return (
    <Stack gap="1">
      {rows.map((r) => {
        const [a, b] = wallFieldNames(r.at!.wall);
        return <ValueRow key={r.k} label={`${r.name} · ${WALL_NAME[r.at!.wall].toLowerCase()}`}>{`${len(r.at!.x_cm)} ${a.toLowerCase()}, ${len(r.at!.y_cm)} ${b.toLowerCase()}`}</ValueRow>;
      })}
    </Stack>
  );
}
