/**
 * Build for a speaker whose woofer box isn't a plain box (#874): the folded transmission line (or
 * horn) and, in later parts, an open baffle's board and frame and an infinite baffle's mounting
 * board. Their Front and Side views and the left card; a box is the volume calculator's.
 */
import { cutForSpeakers } from "./buildCut.ts";
import { cutoutCells } from "./cutoutCells.ts";
import { WayMountFields, type MountApi } from "./SpeakerBuild.tsx";
import { foldShapes } from "./foldShapes.ts";
import { obBoardAt, shapeSections, type CutList } from "@sbg/engine";
import { useRef, type PointerEvent } from "react";
import { boardOf, boardTyped, builtFront, driverCentres, tlCabinet } from "./buildKind.ts";
import { foldDriverOf, mountOf, shapeOfWay, useMechanics } from "./driverMechanics.ts";
import { cutoutFromSd } from "./placement.ts";
import { allWays, canonical, wayName } from "./speaker.ts";
import type { AppState, IbDesign, LineDesign, ObDesign } from "./state.ts";
import { Card, FieldRow, Hint, NumberField, Segmented, ValueRow } from "./ui/index.ts";
import { WAY_COLOR } from "./wayStyle.ts";

const EMPTY = "This line can't be folded with these settings: check its sections and the fold width on the Boxes tab.";

const FOLD_CLASS: Partial<Record<string, string>> = { outer: "build-shell", inner: "build-air", divider: "build-panel", mouth: "build-port", chamber: "build-chamber" };

/** The folded line from the side, cut through: boards, the driver and the mouth. Front on the left. */
export function TlSide(props: { project: AppState; line: LineDesign }) {
  const s = canonical(props.project);
  const view = allWays(s)[0]!;
  const mech = useMechanics([view.driverOrigin]);
  const cab = tlCabinet(s, props.line);
  if (!cab) return <Hint className="build-empty">{EMPTY}</Hint>;
  const { fold: f } = cab;
  const T = s.volume.wall_mm / 10;
  // Chambers above the line (D6) push the fold down by `top`.
  const top0 = cab.top / 10;
  const D = cab.outside.depth / 10, H = cab.outside.height / 10;
  const drv = foldDriverOf(view, view.driverOrigin ? mech.get(view.driverOrigin) : null);
  const shapes = foldShapes(f, s.volume.wall_mm, drv).map((r) => ({ ...r, x: r.x / 10, y: r.y / 10 + top0, w: r.w / 10, h: r.h / 10 }));
  // Room round it for the driver's frame and the mouth, which reach past the outside.
  const top = Math.min(0, ...shapes.map((r) => r.y)) - 2;
  const bottom = Math.max(H, ...shapes.map((r) => r.y + r.h)) + 2;
  const left = Math.min(0, ...shapes.map((r) => r.x)) - 2;
  const right = Math.max(D, ...shapes.map((r) => r.x + r.w)) + 2;
  return (
    <svg className="build-side" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} role="img" aria-label={`Side section of the folded line, ${Math.round(D)} cm deep and ${Math.round(H)} cm tall`}>
      {cab.chambers.length > 0 && <rect x={0} y={0} width={D} height={top0 + T} className="build-shell" />}
      {cab.chambers.map((ch) => {
        const y = ch.y / 10, h = ch.h / 10;
        const r = (ch.cutout / 10) * 0.55;
        return (
          <g key={ch.way} style={{ ["--way" as string]: WAY_COLOR[s.speaker.ways[ch.way]!.role] }}>
            <rect x={T} y={y} width={D - 2 * T} height={h} className="build-chamber">
              <title>{`${ch.name} chamber, ${ch.vb_l} L, above the line`}</title>
            </rect>
            {!(ch.way === cab.chambers.at(-1)!.way) && <rect x={T} y={y + h} width={D - 2 * T} height={T} className="build-panel" />}
            <rect x={-0.6} y={y + h / 2 - r} width={0.6 + Math.min(D / 3, r)} height={2 * r} className="build-drv-part build-drv-est">
              <title>{`${ch.name} driver`}</title>
            </rect>
          </g>
        );
      })}
      <g style={{ ["--way" as string]: WAY_COLOR[s.speaker.ways[0]!.role] }}>
        {shapes.map((r, i) =>
          r.kind === "driver" ? (
            <rect key={i} x={r.x} y={r.y} width={Math.max(r.w, 0.1)} height={Math.max(r.h, 0.1)} className="build-drv-part build-drv-est">
              <title>{`${wayName(s, 0)}: frame ${Math.round(drv.frame)} mm, ${Math.round(drv.depth)} mm deep`}</title>
            </rect>
          ) : (
            <rect key={i} x={r.x} y={r.y} width={Math.max(r.w, 0.1)} height={Math.max(r.h, 0.1)} className={FOLD_CLASS[r.kind] ?? "build-panel"} />
          ),
        )}
      </g>
    </svg>
  );
}

/** A way's driver circle on a front: its cutout (or one from Sd) plus a frame's margin, cm. */
const frameR = (view: AppState) => {
  const cut = view.volume.driverCutout_mm > 0 ? view.volume.driverCutout_mm : cutoutFromSd(view.ts.sd_cm2 ?? 50);
  return cut / 20 + 1;
};

/** The folded line's front: its outside, every way's driver, and the mouth when it opens on the front. */
export function TlFront(props: { project: AppState; line: LineDesign; pick: number; onPick: (i: number) => void }) {
  const s = canonical(props.project);
  const cab = tlCabinet(s, props.line);
  if (!cab) return <Hint className="build-empty">{EMPTY}</Hint>;
  const { fold: f } = cab;
  const t = s.volume.wall_mm / 10;
  const top = cab.top / 10;
  const W = cab.outside.width / 10, H = cab.outside.height / 10;
  const views = allWays(s);
  // The woofer where the line puts it (the simulation's place), a chambered way on its chamber, the others where Layout does.
  const front = builtFront(s)!;
  const mh = f.mouth.height / 10;
  return (
    <svg className="layout-baffle build-front" viewBox={`-1 -1 ${W + 2} ${H + 2}`} role="img" aria-label={`Front ${W.toFixed(1)} × ${H.toFixed(1)} cm of the folded line`}>
      <rect x={0} y={0} width={W} height={H} className="layout-board" />
      {cab.chambers.map((ch) => (
        <line key={ch.way} x1={0} x2={W} y1={(ch.y + ch.h) / 10 + t / 2} y2={(ch.y + ch.h) / 10 + t / 2} className="build-divider">
          <title>{`Board under the ${ch.name.toLowerCase()} chamber`}</title>
        </line>
      ))}
      {f.mouth.panel === "front" && (
        <rect x={t} y={f.mouth.at === "top" ? top + t : H - t - mh} width={W - 2 * t} height={mh} className="layout-port">
          <title>{`Mouth ${(W - 2 * t).toFixed(1)} × ${mh.toFixed(1)} cm`}</title>
        </rect>
      )}
      <Drivers s={s} views={views} front={front} pick={props.pick} down={(i) => () => props.onPick(i)} />
    </svg>
  );
}

/** Left card for a folded line: its outside size and the fold fields (the line's own, as on the Boxes tab). */
export function TlCard(props: { project: AppState; line: LineDesign; onLine: (d: LineDesign) => void; mount?: MountApi }) {
  const cab = tlCabinet(props.project, props.line);
  const o = cab?.outside;
  const fold = props.line.fold;
  return (
    <Card title="Folded line">
      <ValueRow label="Outside size">{o ? `${(o.width / 10).toFixed(1)} × ${(o.height / 10).toFixed(1)} × ${(o.depth / 10).toFixed(1)} cm` : "—"}</ValueRow>
      <FieldRow label="Fold width" help="Inside width of the line: the box's inside width.">
        {(id) => <NumberField id={id} value={fold.width_cm} unit="cm" positive onChange={(v) => v && props.onLine({ ...props.line, fold: { ...fold, width_cm: v } })} />}
      </FieldRow>
      <FieldRow label="Folds">{(id) => <NumberField id={id} value={fold.folds} positive onChange={(v) => v && props.onLine({ ...props.line, fold: { ...fold, folds: Math.max(1, Math.round(v)) } })} />}</FieldRow>
      {props.mount && <WayMountFields project={props.project} way={0} mount={props.mount} />}
      <Hint>The line's sections and tuning are on the Boxes tab. The cut list can still build the volume calculator's box instead.</Hint>
    </Card>
  );
}

const half = (v: number) => Math.round(v * 2) / 2;

type MoveFn = (i: number, at: { x_cm: number; y_cm: number }, gesture: "start" | "hold") => void;

/** Drag a way's driver on a board drawing (W × H cm): picks it, and sends each move (half-cm steps; one undo step per drag). */
function useBoardDrag(W: number, H: number, onPick: (i: number) => void, onMove?: MoveFn, editing?: boolean) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ way: number; moved: boolean } | null>(null);
  const toCm = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x_cm: Math.max(0, Math.min(W, half(((e.clientX - r.left) / r.width) * W))), y_cm: Math.max(0, Math.min(H, half(((e.clientY - r.top) / r.height) * H))) };
  };
  // Locked (Move drivers off): a tap only picks, and the page scrolls over the drawing.
  const down = (way: number) => (e: PointerEvent) => {
    if (!editing) return onPick(way);
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    onPick(way);
    drag.current = { way, moved: false };
  };
  const move = (e: PointerEvent) => {
    const g = drag.current;
    if (!g || !onMove) return;
    onMove(g.way, toCm(e), g.moved ? "hold" : "start");
    g.moved = true;
  };
  const up = () => {
    drag.current = null;
  };
  return { svg, down, move, up };
}

/**
 * An open baffle's board from the front (#874): the frame's side walls at its edges and every way's
 * driver. Dragging a driver moves it: the woofer's place is the open baffle's own (D3).
 */
export function ObFront(props: { project: AppState; ob: ObDesign; pick: number; onPick: (i: number) => void; onMove?: MoveFn; editing?: boolean }) {
  const s = canonical(props.project);
  const d = props.ob;
  const W = d.w_cm, H = d.h_cm, t = d.t_cm;
  const views = allWays(s);
  const front = builtFront(s)!;
  const { svg, down, move, up } = useBoardDrag(W, H, props.onPick, props.onMove, props.editing);
  return (
    <svg ref={svg} className={`layout-baffle build-front${props.editing ? " editing" : ""}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Open baffle ${W} × ${H} cm`} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <rect x={0} y={0} width={W} height={H} className="layout-board" />
      {d.frame !== "flat" && (
        <>
          <rect x={0} y={0} width={t} height={H} className="build-ob-wall">
            <title>Side wall</title>
          </rect>
          <rect x={W - t} y={0} width={t} height={H} className="build-ob-wall">
            <title>Side wall</title>
          </rect>
        </>
      )}
      <Drivers s={s} views={views} front={front} pick={props.pick} down={down} />
    </svg>
  );
}

/** An open baffle from the side, cut through the drivers: the side wall (U/H), the board (at the front, or mid-way for H), the drivers. Front on the left. */
export function ObSide(props: { project: AppState; ob: ObDesign }) {
  const s = canonical(props.project);
  const d = props.ob;
  const views = allWays(s);
  const mech = useMechanics(views.map((w) => w.driverOrigin));
  const t = d.t_cm;
  const H = d.h_cm;
  const b = obBoardAt({ frame: d.frame, depth: d.depth_cm, thickness: t });
  const D = b.depth;
  // Front on the left: the board's front face at D - x1 from the left.
  const z = D - b.x1;
  const front = builtFront(s)!;
  const m = Math.max(4, H * 0.04);
  return (
    <svg className="build-side" viewBox={`${-m - 3} ${-m} ${D + 2 * m + H * 0.3} ${H + 2 * m}`} role="img" aria-label={`Side of the open baffle, ${D} cm deep`}>
      {d.frame !== "flat" && (
        <rect x={0} y={0} width={D} height={H} className="build-ob-side">
          <title>{`Side wall ${D} × ${H} cm`}</title>
        </rect>
      )}
      <rect x={z} y={0} width={t} height={H} className="build-panel">
        <title>{`Board ${d.w_cm} × ${H} cm, ${Math.round(t * 10)} mm`}</title>
      </rect>
      {views.map((view, i) => {
        const secs = shapeSections(shapeOfWay(view, view.driverOrigin ? mech.get(view.driverOrigin) : null), mountOf(view, t * 10));
        return driverCentres(front, i, view.drivers).map(({ y }, j) => (
          <g key={`${i}-${j}`} className="build-drv" style={{ ["--way" as string]: WAY_COLOR[s.speaker.ways[i]!.role] }} transform={`translate(${z} 0)`}>
            <title>{wayName(s, i)}</title>
            <Silhouette secs={secs} y={y} />
          </g>
        ));
      })}
      <text className="build-drv-dim" fontSize={H * 0.035} x={D + 2} y={H / 2} dominantBaseline="middle">
        {d.frame === "flat" ? "open behind" : d.frame === "h" ? "open front and back" : "open back"}
      </text>
    </svg>
  );
}

const FRAMES: { value: ObDesign["frame"]; label: string }[] = [
  { value: "flat", label: "Flat" },
  { value: "u", label: "U" },
  { value: "h", label: "H" },
];

/** Left card for an open baffle: its board and frame, the same fields (and state) as the Boxes tab (D4). */
export function ObCard(props: { ob: ObDesign; onOb: (d: ObDesign) => void; project?: AppState; mount?: MountApi }) {
  const d = props.ob;
  const set = (patch: Partial<ObDesign>) => props.onOb({ ...d, ...patch });
  return (
    <Card title="Board">
      <FieldRow label="Frame" help="Flat: a plain board. U: the board at the front of a frame open at the back. H: the board mid-way in a frame open front and back.">
        {(id) => <Segmented id={id} label="Frame" value={d.frame} options={FRAMES} onChange={(frame) => set({ frame })} />}
      </FieldRow>
      <FieldRow label="Width">{(id) => <NumberField id={id} value={d.w_cm} unit="cm" positive onChange={(v) => v && set({ w_cm: v, x_cm: Math.min(d.x_cm, v * 0.99) })} />}</FieldRow>
      <FieldRow label="Height">{(id) => <NumberField id={id} value={d.h_cm} unit="cm" positive onChange={(v) => v && set({ h_cm: v, y_cm: Math.min(d.y_cm, v * 0.99) })} />}</FieldRow>
      {d.frame !== "flat" && <FieldRow label="Depth" help="Front edge to back edge of the frame.">{(id) => <NumberField id={id} value={d.depth_cm} unit="cm" positive onChange={(v) => v && set({ depth_cm: v })} />}</FieldRow>}
      <FieldRow label="Thickness">{(id) => <NumberField id={id} value={Math.round(d.t_cm * 100) / 10} unit="mm" positive onChange={(v) => v && set({ t_cm: v / 10 })} />}</FieldRow>
      {props.project && props.mount && <WayMountFields project={props.project} way={0} mount={props.mount} noMount label={`${wayName(canonical(props.project), 0)} cutout ⌀`} />}
      <Hint>To drag a driver, turn on Move drivers on the front. The same board as the Boxes tab.</Hint>
    </Card>
  );
}

/** Build's cut list for a board (an open baffle; an infinite baffle's mounting board): summary, parts, holes. */
export function BoardCutList(props: { title: string; cut: CutList | null; speakers?: number }) {
  // A pair (#1151): every quantity is for both.
  const c = props.cut && cutForSpeakers(props.cut, props.speakers ?? 1);
  // The Cutouts column (#997): each board's holes and where to mark them; one column, no sheet layout.
  const { cells, loose } = c ? cutoutCells(c, { len: (x) => String(Math.round(x)), unit: " mm" }) : { cells: [], loose: [] };
  return (
    <Card title="Cut list" flush help={[{ label: "Cut list", text: props.title }]}>
      <div className="build-sheet">
        <div className="bd-body">
          {!c ? (
            <Hint>This board can't be built as entered: check its width, height and thickness.</Hint>
          ) : (
            <>
              <div className="cut-table-wrap">
                <table className="cut-table">
                  <thead>
                    <tr>
                      <th>Part</th>
                      <th className="num">Qty</th>
                      <th className="num">Size mm</th>
                      <th>Cutouts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.panels.map((p, k) => (
                      <tr key={p.name}>
                        <td className="cut-name">
                          {p.name}
                          {p.note && <span className="hint cut-sub">{p.note}</span>}
                        </td>
                        <td className="num">{p.qty}</td>
                        <td className="num">
                          {Math.round(p.a)} × {Math.round(p.b)}
                        </td>
                        <td className="cut-holes" data-empty={cells[k]!.length === 0 || undefined}>
                          {cells[k]!.length === 0 ? (
                            "–"
                          ) : (
                            cells[k]!.map((e, j) => (
                              <div key={j} className="cut-hole">
                                {e.text}
                                {e.where && <Hint>{e.where}</Hint>}
                              </div>
                            ))
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {loose.length > 0 && (
                <ul className="build-holes">
                  {loose.map((e, k) => (
                    <li key={k}>
                      {e.text}
                      {e.where ? `: ${e.where}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

/** How much wall the infinite baffle's drawings show round the mounting board (cm). */
const WALL_CM = 8;

/** The wall's hatching, for the infinite baffle's drawings. */
function WallHatch(props: { id: string }) {
  return (
    <defs>
      <pattern id={props.id} width="2" height="2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="2" className="build-wall-hatch" />
      </pattern>
    </defs>
  );
}

/** An infinite baffle's mounting board set into the wall, from the front (#874 D2): drag a driver to move it (Layout). */
export function IbFront(props: { project: AppState; pick: number; onPick: (i: number) => void; onMove?: MoveFn; editing?: boolean }) {
  const s = canonical(props.project);
  const { width_cm: W, height_cm: H } = boardOf(s);
  const views = allWays(s);
  const front = builtFront(s)!;
  const { svg, down, move, up } = useBoardDrag(W, H, props.onPick, props.onMove, props.editing);
  const m = WALL_CM;
  return (
    <svg ref={svg} className={`layout-baffle build-front${props.editing ? " editing" : ""}`} viewBox={`${-m} ${-m} ${W + 2 * m} ${H + 2 * m}`} role="img" aria-label={`Mounting board ${W} × ${H} cm in the wall`} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <WallHatch id="ib-wall-front" />
      <rect x={-m} y={-m} width={W + 2 * m} height={H + 2 * m} fill="url(#ib-wall-front)">
        <title>The wall</title>
      </rect>
      <rect x={0} y={0} width={W} height={H} className="layout-board" />
      <Drivers s={s} views={views} front={front} pick={props.pick} down={down} />
    </svg>
  );
}

/** An infinite baffle's board in the wall, from the side: the wall, the board, the drivers and what's behind them. Front on the left. */
export function IbSide(props: { project: AppState; ib: IbDesign }) {
  const s = canonical(props.project);
  const views = allWays(s);
  const mech = useMechanics(views.map((w) => w.driverOrigin));
  const H = boardOf(s).height_cm;
  const t = Math.max(0.1, s.volume.wall_mm / 10);
  const front = builtFront(s)!;
  const m = WALL_CM;
  const behind = Math.max(20, H * 0.5);
  const space = props.ib.rear === "space";
  return (
    <svg className="build-side" viewBox={`-6 ${-m - 2} ${behind + t + 12} ${H + 2 * m + 4}`} role="img" aria-label="Side of the mounting board in the wall">
      <WallHatch id="ib-wall-side" />
      <rect x={-2} y={-m} width={t + 4} height={m} fill="url(#ib-wall-side)" />
      <rect x={-2} y={H} width={t + 4} height={m} fill="url(#ib-wall-side)" />
      {space && (
        <rect x={t + 2} y={-m} width={behind} height={H + 2 * m} className="build-space">
          <title>The sealed space behind</title>
        </rect>
      )}
      <rect x={0} y={0} width={t} height={H} className="build-panel">
        <title>{`Mounting board, ${s.volume.wall_mm} mm`}</title>
      </rect>
      {views.map((view, i) => {
        const secs = shapeSections(shapeOfWay(view, view.driverOrigin ? mech.get(view.driverOrigin) : null), mountOf(view, s.volume.wall_mm));
        return driverCentres(front, i, view.drivers).map(({ y }, j) => (
          <g key={`${i}-${j}`} className="build-drv" style={{ ["--way" as string]: WAY_COLOR[s.speaker.ways[i]!.role] }}>
            <title>{wayName(s, i)}</title>
            <Silhouette secs={secs} y={y} />
          </g>
        ));
      })}
      <text className="build-drv-dim" fontSize={Math.max(1.6, H * 0.04)} x={t + 4} y={-m + 3}>
        {space ? "sealed space behind" : "open to the room behind"}
      </text>
    </svg>
  );
}

/** Left card for an infinite baffle: the mounting board (Layout's baffle size) and its thickness. */
export function IbCard(props: { project: AppState; onBaffle: (p: Partial<AppState["baffle"]>) => void; onWall: (mm: number) => void; mount?: MountApi }) {
  const s = canonical(props.project);
  // A side typed keeps the other as it shows: from then on the board is as set.
  const board = boardOf(s);
  return (
    <Card title="Mounting board">
      <FieldRow label="Width">{(id) => <NumberField id={id} value={board.width_cm} unit="cm" positive onChange={(v) => v && props.onBaffle(boardTyped(s, { width_cm: v }))} />}</FieldRow>
      <FieldRow label="Height">{(id) => <NumberField id={id} value={board.height_cm} unit="cm" positive onChange={(v) => v && props.onBaffle(boardTyped(s, { height_cm: v }))} />}</FieldRow>
      <FieldRow label="Thickness">{(id) => <NumberField id={id} value={s.volume.wall_mm} unit="mm" positive onChange={(v) => v && props.onWall(v)} />}</FieldRow>
      {props.mount && <WayMountFields project={props.project} way={0} mount={props.mount} noMount label={`${wayName(s, 0)} cutout ⌀`} />}
      <Hint>The board goes into a hole in the wall, floor or ceiling, sealed all round. Drag a driver on the front.</Hint>
    </Card>
  );
}

/** Every way's driver(s) on a built front: circles of the frame's size, an MTM's two spaced up and down. */
function Drivers(props: { s: AppState; views: AppState[]; front: { at: { x: number; y: number }[]; spacing: number[] }; pick: number; down: (i: number) => (e: PointerEvent) => void }) {
  const { s, views, front } = props;
  return (
    <>
      {views.flatMap((v, i) =>
        driverCentres(front, i, v.drivers).map((p, j) => (
          <circle key={`${i}-${j}`} cx={p.x} cy={p.y} r={frameR(v)} className={`layout-driver${i === props.pick ? " on" : ""}`} style={{ ["--way" as string]: WAY_COLOR[s.speaker.ways[i]!.role] }} onPointerDown={props.down(i)}>
            <title>{wayName(s, i)}</title>
          </circle>
        )),
      )}
    </>
  );
}

/** A driver's outline from the side (shapeSections, mm): flange, basket, magnet, centred at height y (cm). */
function Silhouette(props: { secs: ReturnType<typeof shapeSections>; y: number }) {
  const { y } = props;
  return (
    <>
      {props.secs
        .filter((x) => x.part !== "cone")
        .map((x) => (
          <polygon key={x.part} className={`build-drv-part${x.estimated ? " build-drv-est" : ""}`} points={`${x.z0 / 10},${y - x.r0 / 10} ${x.z1 / 10},${y - x.r1 / 10} ${x.z1 / 10},${y + x.r1 / 10} ${x.z0 / 10},${y + x.r0 / 10}`} />
        ))}
    </>
  );
}
