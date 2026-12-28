import { useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import type { Part } from "@sbg/engine";
import { partValue } from "./partsList.ts";
import { isBsc, PART_NAME, partRefs } from "./crossoverPreset.ts";
import type { WayXo } from "./speaker.ts";
import { WAY_COLOR } from "./wayStyle.ts";

/**
 * The drawing's spacing. Full size is the roomy drawing; compact (the default, #1500) packs the
 * same parts closer so a 4-part way fits a phone with the 12 px text floor kept.
 */
type Geometry = { step: number; bot: number; lead: number; after: number; tail: number };
const geometry = (compact: boolean, drivers: number): Geometry =>
  compact ? { step: 44, bot: 78, lead: 26, after: 16, tail: drivers > 1 ? 40 : 22 } : { step: 56, bot: 96, lead: 30, after: 20, tail: 50 };
/** A part's values one per line, without the coil's DCR (so a network's label stays inside its step). */
const valueLines = (p: Part) => partValue(p).replace(/ \([^)]*\)/g, "").split(" · ");
/** Roughly how wide a value line is drawn at the schematic's 9 px type. */
const textW = (t: string) => t.length * 5;
const TOP = 18;

/**
 * Which of a part's fields on its way card a value line of the schematic is (the field's label in
 * `PartRow`'s `aria-label`, "<ref> <label>"): "6.56 mH" → inductance.
 */
export function valueLineField(line: string): "resistance" | "inductance" | "capacitance" | null {
  if (line.endsWith("mH")) return "inductance";
  if (line.endsWith("µF")) return "capacitance";
  if (line.endsWith("Ω")) return "resistance";
  return null;
}

/** What a click on the schematic asks for: part `k` of the way, and the field of the value line clicked (none: the part's first field). */
export type PartPick = (k: number, field: ReturnType<typeof valueLineField>) => void;

/** One part's symbol between (x1,y1) and (x2,y2) (horizontal or vertical), with its reference and value. */
function Symbol(props: { p: Part; ref_: string; x1: number; y1: number; x2: number; y2: number; step: number; active: boolean; label: string; onPick?: ((field: ReturnType<typeof valueLineField>) => void) | undefined }) {
  const { p, x1, y1, x2, y2 } = props;
  const vert = x1 === x2;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  // Drawn horizontally around (0,0), then turned for a shunt part.
  const body = (() => {
    if (p.kind === "R") return <rect x={-10} y={-4} width={20} height={8} />;
    if (p.kind === "C")
      return (
        <>
          <line x1={-3} y1={-8} x2={-3} y2={8} />
          <line x1={3} y1={-8} x2={3} y2={8} />
        </>
      );
    if (p.kind === "L") return <path d="M-12 0 a3 3 0 0 1 6 0 a3 3 0 0 1 6 0 a3 3 0 0 1 6 0 a3 3 0 0 1 6 0" fill="none" />;
    return (
      <>
        <rect x={-12} y={-6} width={24} height={12} strokeDasharray="2 2" />
        <text x={0} y={3} textAnchor="middle" fontSize={7}>
          {isBsc(p) ? "BSC" : PART_NAME[p.kind]}
        </text>
      </>
    );
  })();
  const gap = p.kind === "C" ? 3 : p.kind === "R" ? 10 : 12;
  const pick = props.onPick;
  const className = `xo-sch-part${p.off ? " off" : ""}${props.active ? " active" : ""}`;
  const lines = valueLines(p);
  return (
    <g
      className={className}
      {...(pick
        ? {
            role: "button",
            tabIndex: 0,
            "aria-label": props.label,
            onClick: () => pick(null),
            onKeyDown: (e: KeyboardEvent) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              pick(null);
            },
          }
        : {})}
    >
      {/* A wider target than the thin symbol: the part's whole step. */}
      {pick && <rect className="xo-sch-hit" x={vert ? mx - 12 : x1} y={vert ? y1 : y1 - 18} width={vert ? props.step - 6 : x2 - x1} height={vert ? y2 - y1 : 40} />}
      {vert ? (
        <>
          <line x1={x1} y1={y1} x2={x1} y2={my - gap} />
          <line x1={x1} y1={my + gap} x2={x1} y2={y2} />
        </>
      ) : (
        <>
          <line x1={x1} y1={y1} x2={mx - gap} y2={y1} />
          <line x1={mx + gap} y1={y1} x2={x2} y2={y1} />
        </>
      )}
      <g transform={`translate(${mx} ${my})${vert ? " rotate(90)" : ""}`}>{body}</g>
      <text x={vert ? mx + 10 : mx} y={vert ? my - 2 : y1 - 10} textAnchor={vert ? "start" : "middle"} className="xo-sch-ref">
        {props.ref_}
      </text>
      {lines.map((line, k) => (
        <text
          key={k}
          x={vert ? mx + 10 : mx}
          y={(vert ? my + 9 : y1 + 18) + k * 9}
          textAnchor={vert ? "start" : "middle"}
          className="xo-sch-value"
          {...(pick && lines.length > 1
            ? {
                onClick: (e: MouseEvent) => {
                  e.stopPropagation();
                  pick(valueLineField(line));
                },
              }
            : {})}
        >
          {line}
        </text>
      ))}
    </g>
  );
}

/**
 * Extra room before each part: a part in line with three values writes its third beside the values of
 * a part across just before it, so the drawing widens there by what would overlap (#1719 item 2). Two
 * parts across side by side (a Zobel after a coil): the first one's values are clear of the second's symbol.
 */
function roomBefore(parts: readonly Part[], g: Geometry): number[] {
  const mid = (TOP + g.bot) / 2;
  return parts.map((p, k) => {
    const before = parts[k - 1];
    if (before?.pos !== "shunt") return 0;
    let room = 0;
    if (p.pos === "shunt") {
      const half = p.kind === "R" ? 4 : p.kind === "L" ? 3 : p.kind === "C" ? 8 : 6;
      return Math.max(0, Math.ceil(10 + Math.max(...valueLines(before).map(textW)) + 4 - (g.step - half)));
    }
    valueLines(p).forEach((a, i) =>
      valueLines(before).forEach((b, j) => {
        // Lines less than a type size apart: the first from the shunt part's right, the other centred on its own step.
        if (Math.abs(TOP + 18 + i * 9 - (mid + 9 + j * 9)) < 9) room = Math.max(room, 10 + textW(b) + 4 - (g.step - textW(a) / 2));
      }),
    );
    return Math.ceil(room);
  });
}

/** Where the driver is drawn: after the parts, with room for a last shunt part's values. */
function driverX(parts: readonly Part[], g: Geometry): number {
  const last = parts[parts.length - 1];
  // A shunt part's values are written to its right: leave room for them before the driver.
  const room = last?.pos === "shunt" ? Math.max(0, ...valueLines(last).map(textW)) + 10 - g.step / 2 : 0;
  return g.lead + roomBefore(parts, g).reduce((a, b) => a + b, 0) + parts.length * g.step + g.after + Math.max(0, room);
}

/** The drawing's on-screen width: 4/3 of its viewBox, so its 9 px type is the 12 px floor. */
const drawnWidth = (w: number) => Math.round((w * 4) / 3);

/** How wide (px) a way's clickable schematic is drawn, full size or compact. */
export const schematicWidth = (parts: readonly Part[], drivers: number, compact: boolean): number => {
  const g = geometry(compact, drivers);
  return drawnWidth(driverX(parts, g) + g.tail);
};

/**
 * A way's network as a ladder schematic: series parts along the top, shunt parts down to the return.
 * With `onPart` each part is a button (System → Ways' Schematic chart, #1273); `active` draws one part
 * in the accent colour (the part whose field has focus on its way card).
 */
export function Schematic(props: { parts: Part[]; role: WayXo["role"]; name: string; drivers: number; onPart?: PartPick; active?: number | null; compact?: boolean }) {
  const refs = partRefs(props.parts);
  const on = props.onPart;
  const g = geometry(props.compact ?? false, props.drivers);
  const step = g.step;
  const bot = g.bot;
  const mid = (TOP + bot) / 2;
  const room = roomBefore(props.parts, g);
  let x = g.lead;
  const items = props.parts.map((p, k) => {
    const common = { p, ref_: refs[k]!, step: step, active: props.active === k, label: `${props.name} ${refs[k]}: ${partValue(p)}`, onPick: on ? (field: ReturnType<typeof valueLineField>) => on(k, field) : undefined };
    if (p.pos === "series") {
      const from = x;
      x += room[k]!;
      const el = (
        <g key={k}>
          {room[k]! > 0 && <line x1={from} y1={TOP} x2={x} y2={TOP} className="xo-sch-wire" />}
          <Symbol {...common} x1={x} y1={TOP} x2={x + step} y2={TOP} />
        </g>
      );
      x += step;
      return el;
    }
    const from = x;
    x += room[k]!;
    const sx = x + step / 2;
    const el = (
      <g key={k}>
        <line x1={from} y1={TOP} x2={x + step} y2={TOP} className="xo-sch-wire" />
        <circle cx={sx} cy={TOP} r={2} className="xo-sch-node" />
        <Symbol {...common} x1={sx} y1={TOP} x2={sx} y2={bot} />
        <circle cx={sx} cy={bot} r={2} className="xo-sch-node" />
      </g>
    );
    x += step;
    return el;
  });
  const dx = driverX(props.parts, g);
  return (
    <svg
      className={on ? "xo-schematic picks" : "xo-schematic"}
      viewBox={`0 0 ${dx + g.tail} ${bot + 20}`}
      fontSize={9}
      // With buttons inside, the drawing is a group of them; without, one picture.
      {...(on ? { role: "group", "aria-label": `${props.name} network` } : { role: "img", "aria-label": `${props.name} network: ${props.parts.map((p, k) => `${refs[k]} ${p.pos === "series" ? "in line" : "across"} ${partValue(p)}`).join(", ") || "no parts"}` })}
      style={on ? ({ "--sch-w": `${drawnWidth(dx + g.tail)}px` } as CSSProperties) : undefined}
    >
      <g className="xo-sch-wire">
        <circle cx={14} cy={TOP} r={4} />
        <circle cx={14} cy={bot} r={4} />
        <line x1={18} y1={TOP} x2={g.lead} y2={TOP} />
        <line x1={18} y1={bot} x2={dx} y2={bot} />
        <line x1={x} y1={TOP} x2={dx} y2={TOP} />
        <line x1={dx} y1={TOP} x2={dx} y2={mid - 11} />
        <line x1={dx} y1={mid + 11} x2={dx} y2={bot} />
      </g>
      <text x={14} y={TOP - 8} textAnchor="middle" className="xo-sch-ref">
        +
      </text>
      {items}
      <g className="xo-sch-driver" style={{ "--way-color": WAY_COLOR[props.role] } as CSSProperties}>
        <rect x={dx - 4} y={mid - 11} width={8} height={22} />
        <path d={`M${dx + 4} ${mid - 11} L${dx + 16} ${mid - 21} L${dx + 16} ${mid + 21} L${dx + 4} ${mid + 11} Z`} />
      </g>
      {props.drivers > 1 && (
        <text x={dx + 20} y={mid + 3} className="xo-sch-value">
          ×{props.drivers}
        </text>
      )}
    </svg>
  );
}

/**
 * The part whose field has focus on a way card (System → Ways), so the Schematic chart can draw it in
 * the accent colour. Kept here, outside React state, since the way cards and the charts sit in
 * different parts of the page.
 */
type Focused = { wayId: string; k: number } | null;
let focused: Focused = null;
const listeners = new Set<() => void>();
export function setFocusedPart(next: Focused) {
  if (focused?.wayId === next?.wayId && focused?.k === next?.k) return;
  focused = next;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useFocusedPart = (): Focused => useSyncExternalStore(subscribe, () => focused, () => null);
