import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { pointLabelLeft, pointLabelY } from "./chartLabels.ts";

/**
 * Shared crosshair: hovering any chart shows the cursor and the values at that
 * frequency on every chart. Only the charts re-render as it moves.
 */
/**
 * Curves to play down: a design's label (and its parts, "Name · cone", "Name: …") listed here is
 * drawn faint, the rest bold. Used for the comparison driver's curves, behind the main driver's.
 */
export const ChartEmphasis = createContext<readonly string[]>([]);
const fadedBy = (faded: readonly string[], label: string) =>
  faded.some((f) => label === f || label.startsWith(`${f} `) || label.startsWith(`${f}:`));

const Crosshair = createContext<{ f: number | null; set: (f: number | null) => void } | null>(null);

export function CrosshairProvider({ children }: { children: ReactNode }) {
  const [f, set] = useState<number | null>(null);
  // On touch screens the values stay after a tap; tapping anywhere outside a chart clears them.
  // The legend table counts as the chart: on a phone it scrolls sideways to show the cursor's columns.
  useEffect(() => {
    if (f === null) return;
    const clear = (e: globalThis.PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("figure.chart svg, figure.chart .legend-wrap")) set(null);
    };
    addEventListener("pointerdown", clear);
    return () => removeEventListener("pointerdown", clear);
  }, [f]);
  return <Crosshair.Provider value={{ f, set }}>{children}</Crosshair.Provider>;
}

export interface Series {
  label: string;
  color: string;
  y: Float64Array | null;
  /** SVG dash pattern, e.g. "6 4", for measured or reference curves. */
  dash?: string;
  /** Short tag shown in the colour dot (a driver's letter), for the phone readout. */
  tag?: string;
  /** A secondary curve (e.g. one part of a design's output): drawn thinner and fainter. */
  thin?: boolean;
  /** This curve's own limit: where it runs above it, a red glow is drawn behind it. */
  over?: number;
  /**
   * Judge `over`, `deepOver` and `deepFloor` against this curve instead of `y` (one value per
   * point): e.g. a cone's excursion while its velocity is shown, so the glow marks the same frequencies.
   */
  judge?: Float64Array;
  /** Below this frequency the limit is `deepOver` instead (a tuned box's deep bass, graded). */
  deepBelow?: number;
  deepOver?: number;
  /** Below this frequency nothing is checked (no glow). */
  deepFloor?: number;
  /**
   * The legend's peak is taken from this frequency up (the summary's own floor, `peakFloorOf`): below it
   * nothing is checked, so a higher value there isn't the curve's peak. Guide stills keep the whole curve.
   */
  peakFrom?: number;
  /**
   * Below `peakFrom`, the legend's peak is marked red only past `over`, and not below `floor` (Hz): the
   * summary's deep-bass allowance, for a curve whose glow doesn't have it (`deepOver` gives both).
   */
  peakDeep?: { over: number; floor: number };
  /** A short note per point, shown in the hover readout (e.g. what limits the design there). */
  notes?: readonly string[];
  /** Per-point text for the chart's own legend columns (Props.columns), by column. */
  cols?: readonly (readonly string[])[];
  /** Left out when marking the leader (e.g. a measurement, which isn't a box to choose). */
  noRank?: boolean;
  /** Drawn faint (opacity 0.35) but still in the legend: a reference or inactive curve. */
  fade?: boolean;
  /** Per-design values for Props.summary's columns (one each, not read at the cursor): e.g. headroom. */
  summary?: readonly SummaryCell[];
}

/** One value in a summary column: "+3.2 dB", where ("@ 28 Hz") and why ("port speed"), and how it reads. */
export interface SummaryCell {
  main: string;
  at?: string;
  why?: string;
  tone?: "ok" | "warn" | "over";
}

/**
 * A strip under the plot, one row per design: which of several kinds applies at
 * each frequency (e.g. what limits the maximum SPL), coloured by kind.
 */
export interface Ribbon {
  label: string;
  color: string;
  /** One kind per frequency point; kinds missing from `ribbonKinds` are left blank. */
  kinds: readonly string[];
  /** A comparison curve's row: an outlined marker, as its curve is dashed. */
  hollow?: boolean;
  /** Draw the label as text in the row's left margin (instead of a swatch). */
  showLabel?: boolean;
}

export { OVER_RED } from "./palette.ts";
import { OVER_RED, curveOpacity } from "./palette.ts";
import { InfoPopover } from "./components.tsx";
import { Menu, type MenuItem } from "./ui/index.ts";
import { ChartLegend, type LegendRow } from "./ChartLegend.tsx";
import { BASE_H, BASE_W, drawWidth, fitOrShort, fitText, freqTicks, plotHeight, useExportWidth, useViewHeight } from "./chartSize.ts";

/** A labelled dot on the plot (e.g. each design's F3). */
export interface Point {
  f: number;
  y: number;
  color: string;
  label: string;
  /** The curve it belongs to, so it fades with it (see ChartEmphasis). */
  of?: string;
}

/** A labelled vertical line at one frequency (e.g. a passive radiator's notch). */
export interface Marker {
  f: number;
  label: string;
  color: string;
}

export interface Limit {
  value: number;
  label: string;
  color: string;
  /**
   * A limit that changes with frequency, one value per point of `freq` (e.g. Xmax as a velocity,
   * ω·Xmax): drawn as a curve in place of a level line, and `value` is not used.
   */
  curve?: Float64Array;
  /** On a phone, lift the label clear of the curves, at the end where it stays nearer its line (up to two lines of text; past that it stays on its line): for a line they settle on (the efficiency chart's η0). */
  labelClear?: boolean;
}

/** A shaded horizontal band between two values across the whole chart (a caution zone under a limit). */
export interface Band {
  from: number;
  to: number;
  label: string;
  /** A shorter label for a plot the full one doesn't fit (it shows on hover). */
  short?: string;
  color: string;
  /** Edges that change with frequency (one value per point of `freq`), in place of `from` and `to`. */
  fromCurve?: Float64Array;
  toCurve?: Float64Array;
}

/** A shaded stretch of frequencies, top to bottom (where the data is missing or only approximate). */
export interface Span {
  from: number;
  to: number;
  label: string;
  /** The full text on hover, when `label` is a short form. */
  title?: string;
  /** A shorter label for a narrow span (its colour says whose it is): used rather than cutting `label` off. */
  short?: string;
  color: string;
}

/** A shaded band from the left edge up to `below` Hz, with its own limit drawn across it only. */
export interface Zone {
  below: number;
  value: number;
  label: string;
  color: string;
  /** A limit that changes with frequency (one value per point of `freq`), in place of `value`. */
  curve?: Float64Array;
}

/** A curve's lowest finite value (its in-range end, for a limit that rises with frequency). */
const lowest = (c: Float64Array) => c.reduce((m, v) => (Number.isFinite(v) && v < m ? v : m), Infinity);

export type LogChartProps = Props;

interface Props {
  title: string;
  unit: string;
  freq: Float64Array;
  series: Series[];
  limits?: Limit[];
  zones?: Zone[];
  bands?: Band[];
  spans?: Span[];
  markers?: Marker[];
  points?: Point[];
  /** Write each point's label beside its dot (default). Off: dots only; the shared picture, which has no cursor, keeps them. */
  pointLabels?: boolean;
  ribbons?: Ribbon[];
  ribbonKinds?: Record<string, { label: string; color: string }>;
  yMin?: number;
  yMax?: number;
  /** Fixed spacing of the y grid (e.g. 6 dB); otherwise a round step is chosen. */
  yStep?: number;
  /** Lines the limits draw (default red, dashed); "guide" draws them faint, for reference levels. */
  limitStyle?: "limit" | "guide";
  /** Controls shown in the caption beside the title (e.g. a view switch). */
  actions?: ReactNode;
  digits?: number;
  /** Values in the readout to this many significant figures instead of a fixed `digits` (small and large values alike). */
  sig?: number;
  /**
   * Which value leads at the tapped frequency, marked in the readout: "high" (SPL), "low"
   * (excursion, port speed) or "zero" (closest to zero: group delay). None: no marker.
   */
  best?: "high" | "low" | "zero";
  /** The chart's name in its header (the full title is the image's label, the info box's heading and the forum image's caption). */
  shortTitle?: string;
  /** What the curves are drawn at (drive, distance, peak or RMS …): a muted note in the plot's top margin. */
  detail?: string;
  /** A shorter `detail` for a plot the full one doesn't fit (it shows on hover). */
  detailShort?: string;
  /** Hidden charts stay rendered (the forum image can still use them). */
  hidden?: boolean;
  /** Names the chart for jumping to it (figure[data-chart]). */
  chartId?: string;
  /** Include this chart in the forum image. */
  forum?: boolean;
  /** Edit mode: these handles can be dragged, and the hover readout pauses. */
  handles?: ChartHandle[];
  /** A line under the caption (before the plot). */
  below?: ReactNode;
  /** Edit mode's controls: right after the plot and its limits strip, before the legend table. */
  after?: ReactNode;
  /** Edit mode: caption, plot and `after` sit together in a tinted, outlined zone inside the card. */
  zone?: boolean;
  /** A note at the card's foot (e.g. "the cone barely moves at this power"): part of the card, so cards side by side line up. */
  foot?: ReactNode;
  /** Notes and caveats, behind an (i) button beside the title instead of text under the chart. */
  info?: ReactNode;
  /** The chart's own legend columns (each series' `cols`, at the cursor), after Peak. */
  columns?: string[];
  /** Heading of the notes column (each series' `notes` at the cursor); default "Note". */
  noteLabel?: string;
  /** The legend's peak is taken from here up (a floor below which a peak means little). */
  peakFrom?: number;
  /** No Peak column (a chart whose top value says nothing, e.g. a phase). */
  noPeak?: boolean;
  /**
   * Columns of one value per design (each series' `summary`) in place of Peak, in the legend and the
   * hover box (e.g. headroom on peaks / on average), with a line over the legend saying what they are.
   */
  summary?: { headings: string[]; tipHeadings?: string[]; caption?: string };
  /** One point to ring and label on the plot (e.g. the least headroom of all the boxes). */
  worst?: { f: number; y: number; label: string; tone: "ok" | "warn" | "over" };
  /** The handle picked (tapped, clicked or focused), or null when the plot itself is tapped. */
  onSelect?: (id: string | null) => void;
  /** The picked handle, drawn ringed. */
  selected?: string | null;
  /** Edit mode: the plot itself was tapped (no handle near), at this frequency and value. */
  onPlotTap?: (f: number, y: number) => void;
  /** Least number of ribbon rows to leave room for, so the chart doesn't jump as ribbons come and go. */
  ribbonReserve?: number;
  /**
   * Drawn once, not live (a guide page, built ahead of time): sized for this many screen pixels
   * across instead of measuring itself, no hover hint, and a cursor only where `at` puts it.
   */
  still?: { width: number; at?: number };
  /** The legend's first column heading (default "Enclosure"). */
  /** Labels on a second scale at the right edge, at these values of the chart's own scale (e.g. a DI drawn with an offset). */
  rightTicks?: readonly { value: number; label: string }[];
  rowHeading?: string;
}

/** A point on the chart that can be dragged (edit mode): a box's tuning, an EQ point. */
export interface ChartHandle {
  id: string;
  f: number;
  y: number;
  color: string;
  shape: "diamond" | "dot" | "triangle";
  /** "x": slides along the frequency axis only; "xy": anywhere. */
  axes: "x" | "xy";
  /** What it is, for screen readers and the bubble ("Ported: tuning"). */
  label: string;
  /** The current value(s), shown in the bubble while dragging and read out by screen readers. */
  text: string;
  /** Called with the frequency and value under the pointer; the first call of a gesture has start set. */
  onDrag: (f: number, y: number, start: boolean) => void;
  /** Mouse wheel over the handle (EQ: Q). */
  onWheel?: (up: boolean) => void;
  /** Delete / Backspace on the focused handle (EQ: remove the point). */
  onRemove?: () => void;
}

/** Plot height on phones: nearly 4:3, where the chart is the main thing on screen. */
const TALL_H = 470;
/** A touch drag moves a handle this much per unit the finger moves (fine control on phones). */
const TOUCH_GAIN = 1 / 3;
/**
 * Margins around the plot, grown with the text scale k on narrow screens. The top margin holds
 * the unit (above the y labels) and the cursor's frequency badge.
 */
const padOf = (k: number, tall: boolean) =>
  tall
    ? { l: 34 + 14 * (k - 1), r: 6 + 6 * (k - 1), t: 26 * k, b: 20 + 12 * (k - 1) }
    : { l: 48 + 22 * (k - 1), r: 12 + 16 * (k - 1), t: 30 + 12 * (k - 1), b: 28 + 14 * (k - 1) };
const X_TICKS = [10, 20, 30, 50, 100, 200, 300, 500, 1000, 2000, 5000, 10000, 20000];
/** A y label. Phones' lean margin fits about three digits, so thousands become "1.5k". */
/** A number's minus as the typographic minus (U+2212), the one the guides and legends use. */
export const minus = (t: string) => t.replace(/^-/, "−");

/** A tick label's width in em (Inter's figures are up to 0.63 em, a point or comma ≈ 0.3). */
const labelEm = (t: string) => [...t].reduce((w, c) => w + (c === "." || c === "," ? 0.3 : 0.63), 0);

/** The same for a long unit (semibold); 0.6 em for the rest. */
const UNIT_EM: Record<string, number> = { "%": 0.87, X: 0.7, m: 0.9, " ": 0.28, "/": 0.38 };

export const tickLabel = (v: number, tall: boolean) =>
  minus(tall && Math.abs(v) >= 1000 ? `${Number((v / 1000).toFixed(2))}k` : String(Number(v.toFixed(6))));

function niceStep(range: number, lines = 5): number {
  const raw = range / lines;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
}

/**
 * Desktop: draws a chart's title as a menu of charts (its slot can show any chart). Given the
 * chart's id and its name; none on phones, where the charts have tabs.
 */
export const ChartTitleMenu = createContext<((chartId: string, name: string) => ReactNode) | null>(null);

/** A chart title that is a menu of charts (the way tabs' slots, System's). */
export function ChartPick(props: { label: string; items: MenuItem[] }) {
  return <Menu label={props.label} ariaLabel={`Chart: ${props.label}`} variant="ghost" className="chart-pick" items={props.items} />;
}

/** A chart's plain title, for a chart not in a slot. */
export const ChartTitleText = (props: { name: string }) => <span className="chart-title">{props.name}</span>;

import { shortName } from "./shortName.ts";
export { shortName };

/** Line chart with a logarithmic frequency axis, horizontal limit lines and a hover readout. */
export function LogChart({
  title,
  unit,
  freq,
  series,
  limits = [],
  zones = [],
  bands = [],
  spans = [],
  markers = [],
  points = [],
  pointLabels = true,
  ribbons = [],
  ribbonKinds = {},
  yMin,
  yMax,
  yStep,
  limitStyle = "limit",
  actions,
  digits = 1,
  sig,
  best,
  shortTitle,
  detail,
  detailShort,
  hidden,
  chartId,
  forum,
  handles = [],
  below,
  after,
  zone,
  foot,
  info,
  columns = [],
  noteLabel = "Note",
  peakFrom,
  noPeak = false,
  summary,
  worst,
  onSelect,
  selected,
  onPlotTap,
  ribbonReserve = 0,
  still,
  rowHeading = "Enclosure",
  rightTicks,
}: Props) {
  const clipId = useId();
  const shared = useContext(Crosshair);
  const titleMenu = useContext(ChartTitleMenu);
  const [ownF, setOwnF] = useState<number | null>(still?.at ?? null);
  const hoverF = shared ? shared.f : ownF;
  const setHoverF = shared ? shared.set : setOwnF;
  // A chart is drawn as wide as its box (text and lines keep their size), at least 640 units.
  // In a narrower box the 640-unit drawing is shrunk to fit, so text and lines grow by k to stay
  // readable (about 11 px on screen). Still images keep the 640 drawing.
  const svgRef = useRef<SVGSVGElement>(null);
  const [boxW, setBoxW] = useState(() => (still ? still.width : BASE_W));
  useEffect(() => {
    const el = svgRef.current;
    if (!el || still || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const w = e?.contentRect.width ?? 0;
      // Hidden charts measure 0: keep the last width.
      if (w > 0) setBoxW(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const viewH = useViewHeight();
  const exportW = useExportWidth();
  const W = still ? BASE_W : exportW ?? drawWidth(boxW);
  const k = exportW !== null ? 1 : Math.min(2, Math.max(1, BASE_W / boxW));
  // data-base-* keep the desktop sizes for the forum image export.
  const fs = (px: number) => ({ style: { fontSize: `${px * k}px` }, "data-base-fs": `${px}px` });
  const sw = (w: number) => ({ strokeWidth: w * k, "data-base-sw": w });
  // Phone-sized (shrunk well below its 640 units): taller, with lean margins.
  const tall = k > 1.3;
  // Still images and the forum image keep the 640 chart's shape; live charts fit the window.
  const H = tall ? TALL_H : still ? BASE_H : exportW !== null ? Math.round((W * BASE_H) / BASE_W) : plotHeight(W, viewH);
  const PAD0 = padOf(k, tall);
  // A second scale on the right (e.g. directivity index) needs room for its labels.
  const PAD1 = rightTicks?.length ? { ...PAD0, r: PAD0.r + 24 * k } : PAD0;
  const PH = H - PAD1.t - PAD1.b;

  // Y range from the data and the limit lines
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    if (!s.y) continue;
    for (const v of s.y) {
      if (Number.isFinite(v)) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  }
  // A limit that rises with frequency keeps its low end in view (as a level line keeps all of it); the rest may run off the top.
  for (const l of limits) {
    const v = l.curve ? lowest(l.curve) : l.value;
    if (!Number.isFinite(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v * 1.1);
  }
  for (const z of zones) {
    const v = z.curve ? lowest(z.curve) : z.value;
    if (Number.isFinite(v)) hi = Math.max(hi, v * 1.1);
  }
  for (const b of bands) {
    const v = b.toCurve ? lowest(b.toCurve) : b.to;
    if (Number.isFinite(v)) hi = Math.max(hi, v * 1.1);
  }
  if (!Number.isFinite(lo)) {
    lo = 0;
    hi = 1;
  }
  if (yMin !== undefined) lo = yMin;
  if (yMax !== undefined) hi = yMax;
  if (hi - lo < 1e-9) hi = lo + 1;
  // Taller desktop plots get more y lines (about every 50 px); stills and phones keep five.
  const step = yStep ?? niceStep(hi - lo, still || tall ? 5 : Math.max(5, Math.round((H - PAD1.t - PAD1.b) / 50)));
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const yTicks: number[] = [];
  // At most 200 lines: a curve of huge or broken values (a box with no air left) must not loop forever.
  if (Number.isFinite(step) && step > 0) for (let v = lo, n = 0; v <= hi + step / 2 && n < 200; v += step, n++) yTicks.push(v);
  // Phones' lean left margin fits about three digits: a wider label ("0.25") widens it to fit (#1508).
  const PAD = tall ? { ...PAD1, l: Math.max(PAD1.l, 6 + Math.max(0, ...yTicks.slice(1).map((v) => labelEm(tickLabel(v, tall)))) * 12 * k) } : PAD1;
  const PW = W - PAD.l - PAD.r;
  // A long unit ("% Xmax"; "× ρc/S" on a phone) that is wider than the margin starts at the chart's edge instead, whole (#1997).
  const unitW = unit && unit.length > 5 ? [...unit].reduce((w, c) => w + (UNIT_EM[c] ?? 0.6), 0) * 12 * k : 0;
  const unitWide = unitW > PAD.l - 6;

  const fMin = freq[0] ?? 10;
  const fMax = freq[freq.length - 1] ?? 500;
  const lx = Math.log(fMax / fMin);
  const xOf = (f: number) => PAD.l + (Math.log(f / fMin) / lx) * PW;
  const yOf = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * PH;
  /** A per-frequency curve as a path (up to `upTo` Hz), held to a little outside the plot (the plot clips it). */
  const curvePath = (c: Float64Array, reverse = false, upTo = Infinity) => {
    const pts: string[] = [];
    for (let n = 0; n < c.length; n++) {
      const i = reverse ? c.length - 1 - n : n;
      if (freq[i]! > upTo || !Number.isFinite(c[i]!)) continue;
      const y = Math.max(PAD.t - PH, Math.min(PAD.t + 2 * PH, yOf(c[i]!)));
      pts.push(`${xOf(freq[i]!).toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.length ? `M${pts.join("L")}` : "";
  };
  const editing = handles.length > 0;
  // The handle being dragged (or focused from the keyboard): its bubble shows.
  const [active, setActive] = useState<string | null>(null);
  // A handle focused from the keyboard (not by a tap or click): its readout shows, as when dragging.
  const [keyFocus, setKeyFocus] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const readout = dragging ?? keyFocus;
  const movedRef = useRef(false);
  // A touch drag moves the handle by the finger's movement, slowed (TOUCH_GAIN), from where the
  // handle was: it doesn't jump under the fingertip, and small moves are possible on a phone.
  const touchDrag = useRef<{ x: number; y: number; hx: number; hy: number } | null>(null);
  // The wheel over a handle (EQ: its Q) mustn't scroll the page too, which needs a
  // non-passive listener; React's onWheel can't prevent the scroll.
  const handlesRef = useRef(handles);
  handlesRef.current = handles;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const id = (e.target as Element | null)?.closest?.("[data-handle]")?.getAttribute("data-handle");
      const h = id ? handlesRef.current.find((x) => x.id === id) : undefined;
      if (!h?.onWheel) return;
      e.preventDefault();
      h.onWheel(e.deltaY < 0);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  /** Pointer position → chart coordinates (frequency, value), kept inside the plot. */
  const toData = (e: { clientX: number; clientY: number }, svg: SVGSVGElement) => {
    const rect = svg.getBoundingClientRect();
    const px = Math.min(W - PAD.r, Math.max(PAD.l, ((e.clientX - rect.left) / rect.width) * W));
    const py = Math.min(PAD.t + PH, Math.max(PAD.t, ((e.clientY - rect.top) / rect.height) * (H + (ribbonsHeight ?? 0))));
    return fromPlot(px, py);
  };
  /** Plot coordinates (viewBox units, kept inside the plot) → chart coordinates. */
  const fromPlot = (px: number, py: number) => {
    const x = Math.min(W - PAD.r, Math.max(PAD.l, px));
    const y = Math.min(PAD.t + PH, Math.max(PAD.t, py));
    return { f: fMin * Math.exp(((x - PAD.l) / PW) * lx), y: lo + (1 - (y - PAD.t) / PH) * (hi - lo) };
  };
  let ribbonsHeight: number | undefined;

  // Index of the sweep point nearest the crosshair frequency (in log terms).
  let hover: number | null = null;
  if (hoverF !== null && freq.length > 0 && hoverF >= fMin * 0.999 && hoverF <= fMax * 1.001) {
    hover = 0;
    for (let i = 1; i < freq.length; i++) if (Math.abs(Math.log(freq[i]! / hoverF)) < Math.abs(Math.log(freq[hover]! / hoverF))) hover = i;
  }

  // Frequency labels: the fixed set on still images; live charts label as many as their width
  // has room for (phones too: their shrunk drawing scales the text up by k, so labels need more room).
  const xGrid = still
    ? { labels: X_TICKS.filter((f) => f >= fMin && f <= fMax), minor: [] as number[] }
    : freqTicks(fMin, fMax, PW / Math.log10(fMax / fMin), k);
  // Labels at the plot's edges are anchored inside it (end / start), which pulls them towards their
  // neighbour: drop the edge label when it would touch the next one in.
  {
    const span = (f: number) => {
      const x = xOf(f);
      const w = (f >= 1000 ? `${Number((f / 1000).toPrecision(3))}k` : String(f)).length * 7.6 * k;
      return x > W - PAD.r - 12 * k ? [x - w, x] : x < PAD.l + 12 * k ? [x, x + w] : [x - w / 2, x + w / 2];
    };
    const ls = xGrid.labels;
    if (ls.length > 2 && span(ls.at(-1)!)[0]! < span(ls.at(-2)!)[1]! + 4 * k) xGrid.labels = ls.slice(0, -1);
    if (xGrid.labels.length > 2 && span(xGrid.labels[1]!)[0]! < span(xGrid.labels[0]!)[1]! + 4 * k) xGrid.labels = xGrid.labels.slice(1);
  }

  /**
   * A curve's limit at each point, as the app checks it: none below `deepFloor`, `deepOver` in a
   * tuned box's deep-bass zone, else `over`. The glow, the legend's red values and the summary agree.
   */
  const limitOf =
    (over: number, deepBelow?: number, deepOver?: number, deepFloor?: number) =>
    (i: number): number =>
      deepFloor !== undefined && freq[i]! < deepFloor ? Infinity : deepBelow !== undefined && deepOver !== undefined && freq[i]! < deepBelow ? deepOver : over;
  /** The parts of a curve above `limit`, as a path (for the over-limit glow). */
  const overPathOf = (y: Float64Array, over: number, deepBelow?: number, deepOver?: number, deepFloor?: number, judge?: Float64Array) => {
    const limit = limitOf(over, deepBelow, deepOver, deepFloor);
    // What's judged against the limit: the curve itself, or the one it was worked out from.
    const j = judge ?? y;
    let d = "";
    let pen = false;
    for (let i = 0; i < y.length; i++) {
      const v = y[i]!;
      const prev = i > 0 ? j[i - 1]! : NaN;
      const next = i + 1 < y.length ? j[i + 1]! : NaN;
      // Include the neighbours of over-limit points so the glow reaches the crossing.
      const on = Number.isFinite(v) && (j[i]! > limit(i) || prev > limit(i - 1) || next > limit(i + 1));
      if (!on) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${xOf(freq[i]!).toFixed(1)},${yOf(Math.min(v, hi + (hi - lo))).toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  const pathOf = (y: Float64Array) => {
    let d = "";
    let pen = false;
    // Far outside the axis range (a notch's group delay, say) the curve is left out rather
    // than drawn as a cliff to the edge of the chart and back.
    const far = hi - lo;
    for (let i = 0; i < y.length; i++) {
      const v = y[i]!;
      if (!Number.isFinite(v) || v < lo - far || v > hi + far) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${xOf(freq[i]!).toFixed(1)},${yOf(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  /** The highest the curves reach (the least y) between two x positions. */
  const curveTopIn = (x1: number, x2: number) => {
    let top = Infinity;
    for (const s of visible)
      s.y!.forEach((v, i) => {
        const x = xOf(freq[i]!);
        if (x >= x1 && x <= x2 && Number.isFinite(v)) top = Math.min(top, yOf(v));
      });
    return top;
  };
  /** A zone's label: a curved limit's sits at the top, under the first line (where other curved limits put theirs). */
  const zoneLabel = (z: Zone) => (
    <text className="limit-label" x={PAD.l + 4} y={z.curve ? PAD.t + 28 * k : yOf(z.value) - 4} textAnchor="start" fill={z.color} {...fs(12)}>
      {z.label}
    </text>
  );
  /** Phones only: a wide plot's curves leave the label room. */
  const clearOf = (l: Limit) => tall && !still && l.labelClear;
  /** A level limit's label, on its line. */
  const levelLabel = (l: Limit, li: number) => {
    // Guides alternate ends so labels of nearby levels (−3 / −6 dB) don't overlap.
    let left = limitStyle === "guide" && li % 2 === 0 && !editing;
    let y = yOf(l.value) - 4;
    let size: { style: CSSProperties } = fs(12);
    if (clearOf(l)) {
      const w = l.label.length * 6.2 * k + 4;
      const near = y;
      const [atLeft, atRight] = [PAD.l, W - PAD.r - w].map((x) => Math.max(PAD.t + 12 * k, Math.min(y, curveTopIn(x, x + w) - 6 * k)));
      left = atLeft! > atRight!;
      y = left ? atLeft! : atRight!;
      // No room within two lines of its line at either end: on the line, over the curves, its halo as wide
      // for the phone's text as elsewhere so they don't show between the letters (#1872).
      if (near - y > 24 * k) {
        y = near;
        size = { ...size, style: { ...size.style, strokeWidth: 5 * k } };
      }
    }
    return (
      <text
        className={limitStyle === "guide" ? "limit-label guide-label" : "limit-label"}
        x={left ? PAD.l + 4 : W - PAD.r - 4}
        y={y}
        textAnchor={left ? "start" : "end"}
        fill={l.color}
        {...size}
      >
        {l.label}
      </text>
    );
  };
  const bandText = (b: Band) => (still || !b.short ? b.label : fitOrShort(b.label, b.short, (PW - 8) / (6.2 * k)));
  const detailText = detail ? fitOrShort(detail, detailShort, (PW - 10 - (unitWide ? Math.max(0, unitW + 6 * k - PAD.l) : 0)) / (6.2 * k)) : "";

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (editing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    if (px < PAD.l || px > W - PAD.r) return setHoverF(null);
    setHoverF(fMin * Math.exp(((px - PAD.l) / PW) * lx));
  };

  const visible = series.filter((s) => s.y);
  // Decimals shown for a value: fixed, or enough for `sig` significant figures (at most 4).
  const decimals = (v: number) =>
    sig === undefined || !Number.isFinite(v) || v === 0 ? digits : Math.min(4, Math.max(0, sig - 1 - Math.floor(Math.log10(Math.abs(v)))));
  // The leader at the tapped frequency (ties at the shown precision all lead); only with two or more to rank.
  const leaders = (() => {
    const out = new Set<string>();
    if (!best || hover === null) return out;
    const ranked = visible.filter((s) => !s.thin && !s.noRank && Number.isFinite(s.y![hover]!));
    if (ranked.length < 2) return out;
    const score = (s: Series) => {
      const v = Number(s.y![hover]!.toFixed(decimals(s.y![hover]!)));
      return best === "high" ? v : best === "low" ? -v : -Math.abs(v);
    };
    const top = Math.max(...ranked.map(score));
    for (const s of ranked) if (score(s) === top) out.add(s.label);
    return out;
  })();
  const mark = best === "high" ? "▲" : best === "low" ? "▼" : "◆";
  const markTitle = best === "high" ? "Highest here" : best === "low" ? "Lowest here" : "Closest to zero here";
  const faded = useContext(ChartEmphasis);

  // Legend rows: value at the cursor, peak (and where), the chart's own columns, then notes.
  const num = (v: number) => {
    const t = v.toFixed(decimals(v));
    return /^-0(\.0+)?$/.test(t) ? t.slice(1) : minus(t); // never "-0.0"
  };
  const withUnit = (v: number) => (unit && unit.length <= 4 ? `${num(v)} ${unit}` : num(v));
  const fHz = (f: number) => `${f.toFixed(f < 100 ? 1 : 0)} Hz`;
  const hasNotes = visible.some((s) => s.notes);
  const legendColumns = [...columns, ...(hasNotes ? [noteLabel] : [])];
  const designLabels = new Set(visible.filter((s) => !s.thin).map((s) => s.label));
  const legendRows: LegendRow[] = visible.map((s) => {
    const y = s.y!;
    let pk = -Infinity;
    let pkF = NaN;
    const from = peakFrom ?? (still ? undefined : s.peakFrom);
    for (let i = 0; i < y.length; i++) {
      if (from !== undefined && freq[i]! < from) {
        // The floor between two points: the value there counts too, as the summary's peaks have it.
        const next = freq[i + 1];
        if (next === undefined || next <= from) continue;
        const v = y[i]! + (Math.log(from / freq[i]!) / Math.log(next / freq[i]!)) * (y[i + 1]! - y[i]!);
        if (Number.isFinite(v) && v > pk) {
          pk = v;
          pkF = from;
        }
        continue;
      }
      if (Number.isFinite(y[i]!) && y[i]! > pk) {
        pk = y[i]!;
        pkF = freq[i]!;
      }
    }
    const v = hover === null ? NaN : y[hover]!;
    // Red where the curve is over its limit where the app checks it (as the glow): a peak below
    // the checked range (no high-pass filter, under 20 Hz) isn't a failure.
    // A curve judged on another (`judge`, e.g. velocity on its excursion) is red where that one is over.
    const limit = s.over === undefined ? null : limitOf(s.over, s.deepBelow, s.deepOver, s.deepFloor);
    const judged = s.judge ?? y;
    const peakLimit = s.over !== undefined && s.peakDeep && !still ? limitOf(s.over, s.peakFrom, s.peakDeep.over, s.peakDeep.floor) : limit;
    const overAnywhere = peakLimit !== null && judged.some((q, i) => Number.isFinite(q) && q > peakLimit(i));
    const cut = s.label.lastIndexOf(" · ");
    const parent = s.thin && cut > 0 && designLabels.has(s.label.slice(0, cut)) ? s.label.slice(0, cut) : undefined;
    return {
      key: s.label,
      label: parent ? s.label : shortName(s.label),
      color: s.color,
      dash: s.dash,
      // A part folds under its design's row, which shows the short name ("PR", "TL").
      parent: parent ? shortName(parent) : undefined,
      at: Number.isFinite(v) ? withUnit(v) : "–",
      atOver: limit !== null && hover !== null && Number.isFinite(v) && judged[hover]! > limit(hover),
      lead: leaders.has(s.label) ? { mark, title: markTitle } : undefined,
      summary: summary ? (s.summary ?? []) : undefined,
      peak: noPeak || summary || !Number.isFinite(pk) ? undefined : { main: withUnit(pk), sub: `@ ${fHz(pkF)}`, over: overAnywhere },
      cols: [...columns.map((_, ci) => (hover === null ? "" : (s.cols?.[ci]?.[hover] ?? ""))), ...(hasNotes ? [hover === null ? "" : (s.notes?.[hover] ?? "")] : [])],
      faint: faded.length > 0 && fadedBy(faded, s.label),
    };
  });

  const hasPeakTip = legendRows.some((r) => r.peak);
  // Columns of numbers (e.g. "vs loudest"): right-aligned in the hover box.
  const numCols = legendColumns.map((_, ci) => legendRows.some((r) => /^[−-]?\d/.test(r.cols[ci] ?? "")));

  // Limit strip under the plot: one row per design, then a legend of the kinds shown.
  const ROW = 11 * k;
  const usedKinds = Object.keys(ribbonKinds).filter((kind) => ribbons.some((r) => r.kinds.includes(kind)));
  const ribbonRows = ribbonReserve > 0 ? Math.max(ribbons.length, ribbonReserve) : ribbons.length;
  // The key wraps onto another line when it would run past the plot's right edge (phones, long labels).
  const KEY_LINE = 16 * k;
  const keyAt: { kind: string; x: number; line: number }[] = [];
  // A labelled ribbon names itself at the start of the key line (12 px doesn't fit left of the plot on a phone).
  const rowLabel = ribbons.find((r) => r.showLabel)?.label;
  {
    let x = PAD.l + (rowLabel ? rowLabel.length * 6.2 * k + 12 * k : 0);
    let line = 0;
    for (const kind of usedKinds) {
      const w = 16 * k + ribbonKinds[kind]!.label.length * 6.2 * k;
      if (x > PAD.l && x + w > W - PAD.r) {
        x = PAD.l;
        line++;
      }
      keyAt.push({ kind, x, line });
      x += w + 14 * k;
    }
  }
  const keyLines = keyAt.length > 0 ? keyAt[keyAt.length - 1]!.line + 1 : 1;
  const ribbonH = ribbonRows > 0 ? 8 * k + ribbonRows * ROW + 20 * k + (keyLines - 1) * KEY_LINE : 0;
  ribbonsHeight = ribbonH;
  const edge = (i: number) =>
    i <= 0 ? PAD.l : i >= freq.length ? W - PAD.r : (xOf(freq[i - 1]!) + xOf(freq[i]!)) / 2;
  const runsOf = (kinds: readonly string[]) => {
    const out: { kind: string; from: number; to: number }[] = [];
    for (let i = 0; i < kinds.length; ) {
      let j = i;
      while (j + 1 < kinds.length && kinds[j + 1] === kinds[i]) j++;
      if (ribbonKinds[kinds[i]!]) out.push({ kind: kinds[i]!, from: edge(i), to: edge(j + 1) });
      i = j + 1;
    }
    return out;
  };

  return (
    <figure className={`chart${editing ? " editing" : ""}`} hidden={hidden} data-chart={chartId} data-forum={forum ? "" : undefined} data-title={still ? undefined : title}>
      <div className={zone ? "edit-zone" : "chart-main"}>
      <figcaption className={zone ? undefined : "ui-card-head"} data-bleed={zone ? undefined : true}>
        <span className="chart-head">
        {/* One line: the chart's name; what it's drawn at sits in the plot's top margin. */}
        {!still && titleMenu && chartId ? (
          titleMenu(chartId, shortTitle ?? title)
        ) : still || !shortTitle ? (
          <span className="chart-title">{title}</span>
        ) : (
          <span className="chart-title" title={title} data-full-title={title}>
            {shortTitle}
          </span>
        )}
        {info && !still && (
          <InfoPopover label={title}>
            {shortTitle && shortTitle !== title && <p className="info-title">{title}</p>}
            {info}
          </InfoPopover>
        )}
        </span>
        {actions && !still && <span className="chart-actions">{actions}</span>}
        {!still && editing && <span className="chart-hint muted">Drag the handles</span>}
      </figcaption>
      {below}
      {editing && (
        // What the handle being dragged (or focused from the keyboard) is set to, on its own line
        // above the plot: over the plot it covered the very curve (and handle) being dragged.
        // The line is always there in edit mode and never wraps, so the plot doesn't move
        // under the finger when a drag starts or the text gets longer.
        <div className="handle-readout" role="status">
          {readout !== null &&
            handles
              .filter((h) => h.id === readout)
              .map((h) => (
                <span key={h.id} className="handle-readout-row">
                  <b>{h.label}</b>
                  <span className="handle-readout-value">{h.text}</span>
                </span>
              ))}
        </div>
      )}
      {/* The values float over the plot, on the side away from the cursor, so nothing
          around the chart moves while you hover or drag (the caption never changes size). */}
      <div className="chart-body">
      {hover !== null && (
        // A new element on each side, not one that jumps across: a jump counts as a layout shift (#490).
        <div
          key={xOf(freq[hover]!) > W / 2 ? "left" : "right"}
          className="chart-tip"
          role="status"
          style={
            xOf(freq[hover]!) > W / 2
              ? { left: `${((PAD.l + 6) / W) * 100}%`, top: `${((PAD.t + 4) / (H + ribbonH)) * 100}%` }
              : { right: `${((PAD.r + 6) / W) * 100}%`, top: `${((PAD.t + 4) / (H + ribbonH)) * 100}%` }
          }
        >
          <table className="tip-table">
            <thead>
              <tr>
                <th scope="col">{legendColumns.length > 0 || hasPeakTip || summary ? rowHeading : ""}</th>
                <th scope="col" className="legend-at on">
                  {fHz(freq[hover]!)}
                </th>
                {/* Everything the legend under the chart has (that legend is hidden on desktop). */}
                {hasPeakTip && (
                  <th scope="col" className="num">
                    Peak
                  </th>
                )}
                {summary &&
                  (summary.tipHeadings ?? summary.headings).map((h) => (
                    <th scope="col" key={h} className="num">
                      {h}
                    </th>
                  ))}
                {legendColumns.map((c, ci) => (
                  <th scope="col" key={c} className={numCols[ci] ? "num" : undefined}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {legendRows.map((r) => (
                <tr key={r.key} className={`${r.parent ? "part" : ""}${r.faint ? " faint" : ""}`}>
                  <th scope="row">
                    <span className="legend-swatch" style={{ background: r.color }} aria-hidden="true" />
                    {r.parent ? r.label.slice(r.label.lastIndexOf(" · ") + 3) : r.label}
                  </th>
                  <td className={`legend-val${r.atOver ? " over" : ""}`}>
                    {r.at}
                    {r.lead && <span className="lead" title={r.lead.title}> {r.lead.mark}</span>}
                  </td>
                  {hasPeakTip && (
                    <td className={`tip-peak${r.peak?.over ? " over" : ""}`}>
                      {r.peak ? (
                        <>
                          {r.peak.main} <span className="muted">{r.peak.sub}</span>
                        </>
                      ) : (
                        "–"
                      )}
                    </td>
                  )}
                  {summary &&
                    summary.headings.map((h, ci) => {
                      const c = r.summary?.[ci];
                      return (
                        <td key={h} className="tip-peak" data-tone={c?.tone}>
                          {c ? (
                            <>
                              {c.main} {c.at && <span className="muted">{c.at}</span>}
                            </>
                          ) : (
                            "–"
                          )}
                        </td>
                      );
                    })}
                  {legendColumns.map((c, ci) => (
                    <td key={c} className={`legend-note${numCols[ci] ? " num" : ""}`}>
                      {r.cols[ci] || "–"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H + ribbonH}`}
        role="img"
        aria-label={title}
        onPointerMove={(e) => {
          if (!editing) return onMove(e);
          const h = handles.find((x) => x.id === dragging);
          if (!h) return;
          const t = touchDrag.current;
          let p;
          if (t) {
            const scale = W / e.currentTarget.getBoundingClientRect().width;
            p = fromPlot(t.hx + (e.clientX - t.x) * scale * TOUCH_GAIN, t.hy + (e.clientY - t.y) * scale * TOUCH_GAIN);
          } else p = toData(e, e.currentTarget);
          h.onDrag(p.f, h.axes === "xy" ? p.y : h.y, !movedRef.current);
          movedRef.current = true;
        }}
        onPointerDown={(e) => {
          if (!editing) return onMove(e);
          // The handle nearest the pointer, within a finger's reach (so overlapping handles
          // are still easy to pick apart).
          const rect = e.currentTarget.getBoundingClientRect();
          const scale = rect.width / W;
          let best: ChartHandle | null = null;
          let bestD = 26;
          for (const h of handles) {
            if (h.f < fMin || h.f > fMax) continue;
            const hx = rect.left + xOf(h.f) * scale;
            const hy = rect.top + yOf(Math.min(hi, Math.max(lo, h.y))) * scale;
            const d = Math.hypot(e.clientX - hx, e.clientY - hy);
            if (d < bestD) {
              bestD = d;
              best = h;
            }
          }
          if (!best) {
            onSelect?.(null);
            if (onPlotTap) {
              const p = toData(e, e.currentTarget);
              onPlotTap(p.f, p.y);
            }
            return;
          }
          onSelect?.(best.id);
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          movedRef.current = false;
          touchDrag.current =
            e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY, hx: xOf(best.f), hy: yOf(Math.min(hi, Math.max(lo, best.y))) };
          setDragging(best.id);
          setActive(best.id);
        }}
        onPointerUp={() => {
          touchDrag.current = null;
          setDragging(null);
        }}
        onPointerCancel={() => {
          touchDrag.current = null;
          setDragging(null);
        }}
        // Edit mode: a drag that starts on the plot never turns into a page scroll (it cancelled
        // handle drags on phones); the page still scrolls above and below the chart.
        style={ribbons.some((r) => r.showLabel) || editing ? { overflow: ribbons.some((r) => r.showLabel) ? "visible" : undefined, touchAction: editing ? "none" : undefined } : undefined}
        // A finger lifting also "leaves"; keep the values up after a tap (a tap elsewhere clears them).
        onPointerLeave={(e) => e.pointerType === "mouse" && setHoverF(null)}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={PAD.l} y={PAD.t} width={PW} height={PH} />
          </clipPath>
        </defs>

        {/* grid */}
        {xGrid.minor.map((f) => (
          <line key={`m${f}`} className="grid minor" x1={xOf(f)} x2={xOf(f)} y1={PAD.t} y2={PAD.t + PH} />
        ))}
        {xGrid.labels.map((f) => (
          <g key={f}>
            <line className="grid" x1={xOf(f)} x2={xOf(f)} y1={PAD.t} y2={PAD.t + PH} />
            <text
              className="tick"
              x={xOf(f)}
              y={H - 8}
              // At the plot's edges, keep the label inside the chart.
              textAnchor={xOf(f) > W - PAD.r - 12 * k ? "end" : xOf(f) < PAD.l + 12 * k ? "start" : "middle"}
              {...fs(12)}
            >
              {f >= 1000 ? `${Number((f / 1000).toPrecision(3))}k` : f}
            </text>
          </g>
        ))}
        {/* On phones the lowest y label would sit on the first frequency label: leave it out. */}
        {yTicks.filter((v) => !(tall && v === yTicks[0])).map((v) => (
          <g key={v}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={yOf(v)} y2={yOf(v)} />
            <text className="tick" x={PAD.l - 6} y={yOf(v) + 4 * k} textAnchor="end" {...fs(12)}>
              {tickLabel(v, tall)}
            </text>
          </g>
        ))}
        {rightTicks?.map((t) => (
          <text key={`r${t.value}`} className="tick" x={W - PAD.r + 6 * k} y={yOf(t.value) + 4 * k} textAnchor="start" {...fs(12)}>
            {t.label}
          </text>
        ))}
        {/* Units at the plot's outer corners: the value's above the y labels, Hz beside the first frequency. */}
        {unit && (
          <text className="tick unit-label" x={unitWide ? 0 : PAD.l - 6} y={PAD.t - 12 * k} textAnchor={unitWide ? "start" : "end"} {...fs(12)}>
            {unit}
          </text>
        )}
        <text className="tick unit-label" x={PAD.l - 6} y={H - 8} textAnchor="end" {...fs(12)}>
          Hz
        </text>
        {/* What the curves are drawn at, on the unit's line at the right (faded while the cursor's badge is near). */}
        {detail && !still && (
          <text
            className="tick chart-detail"
            x={W - PAD.r}
            y={PAD.t - 8 * k}
            textAnchor="end"
            opacity={hover !== null && xOf(freq[hover]!) > W - PAD.r - (detail.length * 6.2 + 50) * k ? 0.2 : undefined}
            {...fs(12)}
          >
            {detailText}
            {detailText !== detail && <title>{detail}</title>}
          </text>
        )}

        <g clipPath={`url(#${clipId})`}>
          {spans.map((sp, si) => {
            const x1 = Math.max(PAD.l, xOf(Math.max(sp.from, fMin)));
            const x2 = Math.min(W - PAD.r, xOf(Math.min(sp.to, fMax)));
            if (x2 <= x1) return null;
            // The label may run on past its span up to where the next span's label starts.
            const next = Math.min(W - PAD.r, ...spans.map((o) => Math.max(PAD.l, xOf(Math.max(o.from, fMin)))).filter((x) => x > x1));
            const room = (next - x1 - 8) / (6.2 * k);
            // Too narrow for even the short label: no label (a cut-off word reads as a different one).
            const text = sp.label.length <= room || !sp.short ? fitText(sp.label, room) : sp.short.length <= room ? sp.short : "";
            return (
              <g key={`span-${si}`}>
                <rect className="span" x={x1} y={PAD.t} width={x2 - x1} height={H - PAD.t - PAD.b} fill={sp.color} opacity={0.1} />
                {text && next - x1 > 60 && (
                  <text className="limit-label" x={x1 + 4} y={H - PAD.b - 6} textAnchor="start" fill={sp.color} {...fs(12)}>
                    <title>{sp.title ?? sp.label}</title>
                    {text}
                  </text>
                )}
              </g>
            );
          })}
          {bands.map((b, bi) => (
            <g key={`band-${bi}`}>
              {b.fromCurve && b.toCurve ? (
                <path className="band" d={`${curvePath(b.toCurve)}${curvePath(b.fromCurve, true).replace(/^M/, "L")}Z`} fill={b.color} opacity={0.12} />
              ) : (
                <rect className="band" x={PAD.l} y={yOf(b.to)} width={W - PAD.l - PAD.r} height={Math.max(0, yOf(b.from) - yOf(b.to))} fill={b.color} opacity={0.12} />
              )}
              {b.label && (
                <text className="limit-label" x={PAD.l + 4} y={b.fromCurve ? PAD.t + 28 * k : yOf(b.from) - 4} textAnchor="start" fill={b.color} {...fs(12)}>
                  {bandText(b)}
                  {bandText(b) !== b.label && <title>{b.label}</title>}
                </text>
              )}
            </g>
          ))}
          {zones.map((z, zi) => {
            const x2 = Math.min(W - PAD.r, Math.max(PAD.l, xOf(z.below)));
            if (x2 <= PAD.l) return null;
            return (
              <g key={`zone-${zi}`}>
                <rect x={PAD.l} y={PAD.t} width={x2 - PAD.l} height={PH} fill={z.color} opacity={0.08} />
                {z.curve ? (
                  <path className="limit" d={curvePath(z.curve, false, z.below)} fill="none" stroke={z.color} {...sw(1.5)} />
                ) : (
                  <line className="limit" x1={PAD.l} x2={x2} y1={yOf(z.value)} y2={yOf(z.value)} stroke={z.color} {...sw(1.5)} />
                )}
                {still && zoneLabel(z)}
              </g>
            );
          })}
          {limits
            .filter((l) => l.curve)
            .map((l, li) => {
              const c = l.curve!;
              // The label sits where the curve leaves the top of the plot (or at its right end).
              let at = -1;
              for (let i = 0; i < c.length; i++) if (Number.isFinite(c[i]!) && yOf(c[i]!) >= PAD.t + 14 * k) at = i;
              const right = at >= 0 && xOf(freq[at]!) > PAD.l + PW / 3;
              return (
                <g key={`curve-${l.label}-${li}`}>
                  <path className="limit" d={curvePath(c)} fill="none" stroke={l.color} {...sw(1.5)} />
                  {at >= 0 && l.label && (
                    <text
                      className="limit-label"
                      x={xOf(freq[at]!) + (right ? -6 : 6) * k}
                      y={yOf(c[at]!) - 4 * k}
                      textAnchor={right ? "end" : "start"}
                      fill={l.color}
                      {...fs(12)}
                    >
                      {l.label}
                    </text>
                  )}
                </g>
              );
            })}
          {limits.filter((l) => !l.curve).map((l, li) => (
            <g key={`${l.label}-${l.value}-${li}`}>
              <line
                className={limitStyle === "guide" ? "guide" : "limit"}
                x1={PAD.l}
                x2={W - PAD.r}
                y1={yOf(l.value)}
                y2={yOf(l.value)}
                stroke={l.color}
                {...sw(limitStyle === "guide" ? 1 : 1.5)}
              />
              {!clearOf(l) && levelLabel(l, li)}
            </g>
          ))}
          {markers
            .filter((m) => m.f >= fMin && m.f <= fMax)
            .map((m, i) => (
              // Unlabelled markers (System's crossover points, #993) share the label "": the frequency keeps them apart.
              <g key={`${m.label}@${m.f}-${i}`}>
                <line className="marker" x1={xOf(m.f)} x2={xOf(m.f)} y1={PAD.t} y2={PAD.t + PH} stroke={m.color} {...sw(1)} />
                <text className="marker-label" x={xOf(m.f) + 4 * k} y={PAD.t + 14 * k + i * 14 * k} fill={m.color} {...fs(12)}>
                  {m.label}
                </text>
              </g>
            ))}
          {visible.map((s) =>
            s.over !== undefined ? (
              <path
                key={`over-${s.label}`}
                className="over-glow"
                d={overPathOf(s.y!, s.over, s.deepBelow, s.deepOver, s.deepFloor, s.judge)}
                fill="none"
                stroke={OVER_RED}
                strokeLinecap="round"
                strokeLinejoin="round"
                {...sw(7)}
              />
            ) : null,
          )}
          {visible.map((s) => {
            const faint = faded.length > 0 && fadedBy(faded, s.label);
            const bold = faded.length > 0 && !faint;
            return (
              <path
                key={s.label}
                className={s.fade ? "fade" : undefined}
                d={pathOf(s.y!)}
                fill="none"
                stroke={s.color}
                strokeDasharray={s.dash}
                // A compared driver's curves stay readable; other faded curves (focus fades included) recede.
                opacity={curveOpacity({ faint, dash: s.dash, thin: s.thin })}
                {...sw(s.thin ? 1.3 : bold ? 2.8 : 2.5)}
              />
            );
          })}
          {/* Over the curves, on the labels' own halo: a curve can't cross the text out (#1720, #1755). */}
          {!still && zones.map((z, zi) => (xOf(z.below) > PAD.l ? <g key={`zone-label-${zi}`}>{zoneLabel(z)}</g> : null))}
          {limits.filter((l) => !l.curve).map((l, li) => (clearOf(l) ? <g key={`label-${l.label}-${li}`}>{levelLabel(l, li)}</g> : null))}
          {points
            .filter((pt) => pt.f >= fMin && pt.f <= fMax && Number.isFinite(pt.y))
            .map((pt, i) => {
              const x = xOf(pt.f);
              const w = (6 + labelEm(pt.label) * 12) * k;
              const left = pointLabelLeft(x, w, PAD.l + PW);
              return (
                <g key={`${pt.label}-${i}`} className="chart-point" opacity={pt.of && faded.length > 0 && fadedBy(faded, pt.of) ? 0.3 : undefined}>
                  <circle cx={x} cy={yOf(pt.y)} r={4 * k} fill={pt.color} stroke="var(--card)" {...sw(1.5)} />
                  {(pointLabels || exportW !== null) && (
                    <text
                      className="point-label"
                      x={x + (left ? -6 : 6) * k}
                      y={pointLabelY(yOf(pt.y), i, k, PAD.t + PH, left ? curveTopIn(x - w, x) : curveTopIn(x, x + w))}
                      textAnchor={left ? "end" : "start"}
                      fill={pt.color}
                      {...fs(12)}
                    >
                      {pt.label}
                    </text>
                  )}
                </g>
              );
            })}
          {worst && worst.f >= fMin && worst.f <= fMax && Number.isFinite(worst.y) && (
            <g className="chart-worst" data-tone={worst.tone}>
              <circle cx={xOf(worst.f)} cy={yOf(worst.y)} r={5 * k} fill="none" {...sw(1.5)} />
              <text
                className="worst-label"
                x={xOf(worst.f) + (xOf(worst.f) > PAD.l + PW * 0.75 ? -8 : 8) * k}
                y={yOf(worst.y) + 16 * k}
                textAnchor={xOf(worst.f) > PAD.l + PW * 0.75 ? "end" : "start"}
                {...fs(12)}
              >
                {worst.label}
              </text>
            </g>
          )}
          {hover !== null && (
            <g className="cursor">
              <line className="cursor" x1={xOf(freq[hover]!)} x2={xOf(freq[hover]!)} y1={PAD.t} y2={PAD.t + PH} {...sw(1)} strokeDasharray={`${4 * k} ${4 * k}`} />
              {visible.map((s) =>
                Number.isFinite(s.y![hover!]!) ? (
                  <circle
                    key={s.label}
                    className="cursor-dot"
                    cx={xOf(freq[hover!]!)}
                    cy={yOf(s.y![hover!]!)}
                    r={4 * k}
                    fill={s.color}
                    {...sw(1.5)}
                  />
                ) : null,
              )}
            </g>
          )}
        </g>
        {hover !== null && <CursorBadge x={xOf(freq[hover]!)} top={PAD.t} left={PAD.l} right={W - PAD.r} k={k} label={`${freq[hover]!.toFixed(freq[hover]! < 100 ? 1 : 0)} Hz`} fs={fs} />}

        {handles
          .filter((h) => h.f >= fMin && h.f <= fMax)
          .map((h) => {
            const x = xOf(h.f);
            const y = yOf(Math.min(hi, Math.max(lo, h.y)));
            const r = (dragging === h.id ? 9 : 7) * k;
            const nudge = (df: number, dy: number) => {
              h.onDrag(Math.min(fMax, Math.max(fMin, h.f * df)), h.axes === "xy" ? h.y + dy : h.y, false);
            };
            return (
              <g
                key={h.id}
                className={`handle${dragging === h.id ? " dragging" : ""}${selected === h.id ? " selected" : ""}`}
                tabIndex={0}
                role="slider"
                aria-label={h.label}
                aria-valuetext={h.text}
                onFocus={(e) => {
                  setActive(h.id);
                  if (e.currentTarget.matches(":focus-visible")) setKeyFocus(h.id);
                  onSelect?.(h.id);
                }}
                onBlur={() => {
                  setActive((a) => (a === h.id ? null : a));
                  setKeyFocus((a) => (a === h.id ? null : a));
                }}
                onKeyDown={(e) => {
                  if ((e.key === "Delete" || e.key === "Backspace") && h.onRemove) {
                    e.preventDefault();
                    h.onRemove();
                    return;
                  }
                  const big = e.shiftKey;
                  const f = big ? 1.1 : 1.01;
                  const d = big ? 2 : 0.5;
                  const keys: Record<string, [number, number]> = { ArrowLeft: [1 / f, 0], ArrowRight: [f, 0], ArrowUp: [1, d], ArrowDown: [1, -d] };
                  const step = keys[e.key];
                  if (!step || (h.axes === "x" && step[1] !== 0)) return;
                  e.preventDefault();
                  nudge(step[0], step[1]);
                }}
                data-handle={h.id}
              >
                {/* A finger-sized target around a small mark. */}
                <circle className="handle-hit" cx={x} cy={y} r={22 * k} />
                {h.axes === "xy" && <line className="handle-stem" x1={x} x2={x} y1={yOf(Math.min(hi, Math.max(lo, 0)))} y2={y} stroke={h.color} {...sw(1.5)} />}
                {h.shape === "triangle" ? (
                  <path className="handle-mark" d={`M${x} ${y - r * 1.3}L${x + r * 1.3} ${y + r * 1}L${x - r * 1.3} ${y + r * 1}Z`} fill={h.color} {...sw(2)} />
                ) : h.shape === "diamond" ? (
                  <path className="handle-mark" d={`M${x} ${y - r * 1.3}L${x + r * 1.3} ${y}L${x} ${y + r * 1.3}L${x - r * 1.3} ${y}Z`} fill={h.color} {...sw(2)} />
                ) : (
                  <circle className="handle-mark" cx={x} cy={y} r={r} fill={h.color} {...sw(2)} />
                )}
              </g>
            );
          })}

        {ribbons.length > 0 && (
          <g className="ribbons">
            {ribbons.map((r, row) => {
              const y = H + 6 * k + row * ROW;
              return (
                <g key={r.label}>
                  <title>{r.label}</title>
                  {r.showLabel ? null : r.hollow ? (
                    <rect x={PAD.l - 11.4 * k} y={y + 0.6 * k} width={5.8 * k} height={5.8 * k} rx={1.2 * k} fill="none" stroke={r.color} strokeWidth={1.2 * k} opacity={0.9} />
                  ) : (
                    <rect x={PAD.l - 12 * k} y={y} width={7 * k} height={7 * k} rx={1.5 * k} fill={r.color} opacity={0.9} />
                  )}
                  {runsOf(r.kinds).map((run) => (
                    <rect
                      key={run.from}
                      x={run.from}
                      y={y}
                      width={Math.max(0.5, run.to - run.from)}
                      height={7 * k}
                      fill={ribbonKinds[run.kind]!.color}
                      opacity={0.9}
                    />
                  ))}
                </g>
              );
            })}
            {rowLabel && (
              <text className="tick ribbon-label" x={PAD.l} y={H + 6 * k + ribbonRows * ROW + 11 * k} {...fs(12)}>
                {rowLabel}
              </text>
            )}
            {keyAt.map(({ kind, x, line }) => {
              const { label, color } = ribbonKinds[kind]!;
              const y = H + 6 * k + ribbonRows * ROW + 10 * k + line * KEY_LINE;
              return (
                <g key={kind}>
                  <rect x={x} y={y - 7 * k} width={9 * k} height={9 * k} rx={1.5 * k} fill={color} opacity={0.9} />
                  <text className="tick" x={x + 14 * k} y={y + 1 * k} {...fs(12)}>
                    {label}
                  </text>
                </g>
              );
            })}
          </g>
        )}
      </svg>
      </div>
      {after}
      </div>
      {/* The legend: every curve, its value at the cursor, its peak and the chart's own columns. A
          table, not a live region: it read out every chart's whole legend, run together, on any change (T-055). */}
      <div className={still ? undefined : "legend-below"}>
        <ChartLegend
          atHeading={hover === null ? null : `@ ${fHz(freq[hover]!)}`}
          peakHeading="Peak"
          columns={legendColumns}
          rows={legendRows}
          rowHeading={rowHeading}
          {...(summary ? { summaryHeadings: summary.headings, caption: summary.caption } : {})}
        />
      </div>
      {/* For screen readers, this chart's own short line: the values at the cursor as it moves. */}
      <p className="sr-only" aria-live="polite">
        {hover === null ? "" : `${fHz(freq[hover]!)}: ${legendRows.filter((r) => !r.parent && r.at !== "–").map((r) => `${r.label} ${r.at}`).join(", ")}`}
      </p>
      {foot && !still && <div className="chart-foot">{foot}</div>}
    </figure>
  );
}

/**
 * The cursor's value on the x axis, as a teal pill pinned to the top of the cursor line,
 * kept inside the plot's width.
 */
export function CursorBadge(p: {
  x: number;
  top: number;
  left: number;
  right: number;
  k: number;
  label: string;
  fs: (px: number) => object;
}) {
  const w = (p.label.length * 6.6 + 14) * p.k;
  const h = 18 * p.k;
  const cx = Math.min(p.right - w / 2, Math.max(p.left + w / 2, p.x));
  return (
    <g className="cursor-badge" aria-hidden="true">
      <rect x={cx - w / 2} y={p.top - h - 3 * p.k} width={w} height={h} rx={h / 2} />
      <text x={cx} y={p.top - 3 * p.k - h / 2 + 4 * p.k} textAnchor="middle" {...p.fs(12)}>
        {p.label}
      </text>
    </g>
  );
}
