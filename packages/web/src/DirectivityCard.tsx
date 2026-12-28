/**
 * System's off-axis charts, one view each (#1021): Power & DI (CTA-2034 curves, DIs on the right
 * scale), Directivity horizontal and vertical (level against frequency and angle, 3 dB bands
 * relative to on axis), Off-axis curves (a few angles).
 */
import { polarKey } from "@sbg/engine";
import { useContext, useEffect, useMemo, type CSSProperties, type ReactNode } from "react";
import { useNarrow } from "./components.tsx";
import { ChartTitleMenu, LogChart, type Series } from "./LogChart.tsx";
import { beamwidth, type DirectivityResult } from "./speakerDirectivity.ts";
import { track } from "./telemetry.ts";

export type DirectivityView = "spin" | "hor" | "ver" | "off";
/** Each view's chart id (figure[data-chart]) and title. */
export const DIRECTIVITY_CHARTS: Record<DirectivityView, { id: string; title: string }> = {
  spin: { id: "system-spin", title: "Power & DI" },
  hor: { id: "system-dir-hor", title: "Directivity horizontal" },
  ver: { id: "system-dir-ver", title: "Directivity vertical" },
  off: { id: "system-off-axis", title: "Off-axis curves" },
};

/** Spinorama colours; line styles tell them apart too. */
export const SPIN = { on: "var(--fg)", lw: "#7fb6dc", er: "#e2b25a", sp: "#e0695e", pir: "#b59ad8" };
/** 3 dB bands from 0 (bright) to −30 dB (dark): viridis stops, lightness falling with level. */
export const BANDS = ["#fde725", "#b5de2b", "#6ece58", "#35b779", "#1f9e89", "#26828e", "#31688e", "#3e4989", "#482878", "#440154"];
const bandOf = (rel: number) => (rel >= 0 ? BANDS[0]! : BANDS[Math.min(9, Math.floor(-rel / 3))]!);
const OFF_ANGLES = [0, 10, 20, 30, 40, 60, 90];

const kHz = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);

export function DirectivityCard(props: {
  view: DirectivityView;
  hidden?: boolean;
  result: DirectivityResult | null;
  busy: boolean;
  depth_cm: number;
  baffle: { width_cm: number; height_cm: number };
  /** An open baffle's board or frame with its size ("Board 45 × 100 cm"), named instead of the cabinet. */
  board?: string | null;
  /** dB over the 2.83 V curves (System's level, #791) and its caption ("500 W"); default 2.83 V. */
  levelDb?: number;
  levelText?: string;
}) {
  const tab = props.view;
  const { id: chartId, title: viewTitle } = DIRECTIVITY_CHARTS[tab];
  const phone = useNarrow("(max-width: 767px)");
  const titleMenu = useContext(ChartTitleMenu);
  // The off-axis charts' usage event, as before the split: once when System's Power & DI mounts.
  useEffect(() => {
    if (tab === "spin") track("chart_viewed", { chart: "directivity" });
  }, [tab]);
  const d = props.result;
  const freq = useMemo(() => (d ? Float64Array.from(d.f) : new Float64Array()), [d]);
  const head = titleMenu ? titleMenu(chartId, viewTitle) : <span className="chart-title">{viewTitle}</span>;
  const note = (
    <p className="hint directivity-note">
      {props.board ?? `Cabinet ${props.baffle.width_cm} × ${props.baffle.height_cm} × ${props.depth_cm} cm`}. Sound power from the horizontal and vertical planes, as VituixCAD. Each driver: a piston the size of its cone on the {props.board ? "board. The open baffle's back wave isn't in these charts yet" : "cabinet"}.
      {props.busy && " Working out…"}
    </p>
  );
  if (!d) {
    return (
      <figure className="chart" hidden={props.hidden} data-chart={chartId} data-title={viewTitle}>
        <div className="chart-main">
          <figcaption className="ui-card-head" data-bleed>
            <span className="chart-head">{head}</span>
          </figcaption>
          <p className="hint directivity-note">{props.busy ? "Working out the speaker in every direction (a few seconds)…" : "Nothing to show: no way can be simulated yet."}</p>
        </div>
      </figure>
    );
  }
  if (tab === "hor" || tab === "ver") return <PolarMap d={d} plane={tab} head={head} chartId={chartId} hidden={props.hidden} note={note} phone={phone} />;
  const s = d.spin;
  const lift = props.levelDb ?? 0;
  const F = (a: ArrayLike<number>) => Float64Array.from(a, (v) => v + lift);
  let series: Series[];
  let rightTicks: { value: number; label: string }[] | undefined;
  let yMin: number;
  let yMax: number;
  if (tab === "spin") {
    // The DIs sit on the right scale: 0 dB at the chart's floor.
    const top = Math.ceil((Math.max(...s.onAxis.filter((_, k) => d.f[k]! > 100)) + lift + 5) / 10) * 10;
    yMax = top;
    yMin = top - 60;
    const di = (a: number[]) => Float64Array.from(a, (v) => yMin + v);
    series = [
      { label: "Sound power DI", color: SPIN.sp, y: di(s.soundPowerDI), dash: "2 3", thin: true, noRank: true },
      { label: "Early reflections DI", color: SPIN.er, y: di(s.earlyReflectionsDI), dash: "2 3", thin: true, noRank: true },
      { label: "Sound power", color: SPIN.sp, y: F(s.soundPower) },
      { label: "Early reflections", color: SPIN.er, y: F(s.earlyReflections) },
      { label: "Predicted in-room", color: SPIN.pir, y: F(s.predictedInRoom), dash: "6 3" },
      { label: "Listening window", color: SPIN.lw, y: F(s.listeningWindow) },
      { label: "On axis", color: SPIN.on, y: F(s.onAxis) },
    ];
    rightTicks = [0, 5, 10, 15].map((v) => ({ value: yMin + v, label: v === 0 ? "DI 0" : String(v) }));
  } else {
    const peak = Math.max(...OFF_ANGLES.flatMap((a) => [...d.curves[polarKey("hor", a)]!.filter((_, k) => d.f[k]! > 100)])) + lift;
    yMax = Math.ceil((peak + 3) / 6) * 6;
    yMin = yMax - 48;
    // Further off axis = darker (the polar map's bands), so the order reads without the legend.
    series = OFF_ANGLES.map((a, i) => ({ label: a ? `${a}° horizontal` : "On axis", color: i === 0 ? "var(--fg)" : BANDS[Math.min(9, i + 1)]!, y: F(d.curves[polarKey("hor", a)]!), ...(i ? { thin: true } : {}) }));
  }
  const key =
    tab === "spin" && !phone ? (
      <p className="hint spin-key">
        {[
          ["On axis", SPIN.on, "solid"],
          ["Listening window", SPIN.lw, "solid"],
          ["Early reflections", SPIN.er, "solid"],
          ["Sound power", SPIN.sp, "solid"],
          ["Predicted in-room", SPIN.pir, "dashed"],
          ["Directivity index (right scale)", "var(--muted)", "dotted"],
        ].map(([n, c, st]) => (
          <span key={n}>
            <span className="spin-key-line" data-line={st} style={{ "--c": c } as CSSProperties} aria-hidden="true" />
            {n}
          </span>
        ))}
      </p>
    ) : undefined;
  return (
    <LogChart
      title={tab === "spin" ? "Power & DI: spinorama (CTA-2034)" : "Off-axis curves: horizontal (right side)"}
      shortTitle={viewTitle}
      hidden={props.hidden}
      unit="dB"
      freq={freq}
      series={series}
      yMin={yMin}
      yMax={yMax}
      yStep={tab === "spin" ? 10 : 6}
      rightTicks={rightTicks}
      detail={`${props.levelText ?? "2.83 V"}, scaled to 1 m`}
      after={
        <>
          {key}
          {note}
        </>
      }
      rowHeading="Curve"
      noPeak
      chartId={chartId}
    />
  );
}

/** Level against frequency and angle, relative to on axis, in 3 dB bands. */
function PolarMap(props: { d: DirectivityResult; plane: "hor" | "ver"; head: ReactNode; chartId: string; hidden?: boolean; note: ReactNode; phone: boolean }) {
  const { d, plane, phone } = props;
  const W = phone ? 640 : 828;
  const H = phone ? 470 : 380;
  const fsz = phone ? 19.4 : 11;
  const pad = phone ? { l: 62, r: 8, t: 30, b: 34 } : { l: 48, r: 12, t: 30, b: 28 };
  const PW = W - pad.l - pad.r;
  const PH = H - pad.t - pad.b;
  const lo = 20;
  const hi = 20000;
  const xOf = (f: number) => pad.l + (Math.log(f / lo) / Math.log(hi / lo)) * PW;
  const angles: number[] = [];
  for (let a = -180; a <= 180; a += 10) angles.push(a);
  const dy = PH / angles.length;
  const on = d.curves[polarKey("hor", 0)]!;
  // Every other grid point is plenty for the map's cells.
  const ks = d.f.map((_, k) => k).filter((k) => k % 2 === 0);
  const cells = angles.flatMap((a, ai) => {
    const c = d.curves[polarKey(plane, a)]!;
    const y = pad.t + PH - (ai + 1) * dy;
    return ks.map((k, n) => {
      const x0 = n === 0 ? pad.l : (xOf(d.f[k]!) + xOf(d.f[ks[n - 1]!]!)) / 2;
      const x1 = n === ks.length - 1 ? pad.l + PW : (xOf(d.f[k]!) + xOf(d.f[ks[n + 1]!]!)) / 2;
      return <rect key={`${a}:${k}`} x={x0} y={y} width={x1 - x0 + 0.5} height={dy + 0.5} fill={bandOf(c[k]! - on[k]!)} />;
    });
  });
  const ticks = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  const title = plane === "hor" ? "Directivity: horizontal" : "Directivity: vertical";
  const bw = [1000, 3000, 10000].map((hz) => `±${beamwidth(d, plane, hz)}° at ${kHz(hz)}`);
  return (
    <figure className="chart" hidden={props.hidden} data-chart={props.chartId} data-title={title}>
      <div className="chart-main">
        <figcaption className="ui-card-head" data-bleed>
          <span className="chart-head">{props.head}</span>
        </figcaption>
        <div className="chart-body">
          <svg style={{ "--tick-size": `${fsz}px` } as CSSProperties} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: level relative to on axis, 3 dB bands, −6 dB beamwidth ${bw.join(", ")}`}>
            <g>{cells}</g>
            {ticks.map((t, i) => (
              <g key={t}>
                <line className="grid" x1={xOf(t)} x2={xOf(t)} y1={pad.t} y2={pad.t + PH} strokeOpacity={0.35} />
                <text className="tick" x={xOf(t)} y={H - 8} textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}>
                  {t >= 1000 ? `${t / 1000}k` : t}
                </text>
              </g>
            ))}
            {[-180, -120, -60, 0, 60, 120, 180].map((a) => {
              const y = pad.t + PH - ((a + 180) / 360) * PH;
              return (
                <g key={a}>
                  <line className="grid" x1={pad.l} x2={pad.l + PW} y1={y} y2={y} strokeOpacity={0.35} />
                  <text className="tick" x={pad.l - 6} y={y + fsz / 3} textAnchor="end">
                    {a > 0 ? `+${a}°` : `${a}°`}
                  </text>
                </g>
              );
            })}
            <text className="tick chart-detail" x={W - pad.r} y={pad.t - 8} textAnchor="end">
              dB re on axis · {plane === "hor" ? "+ = right, seen from the front" : "+ = up"}
            </text>
          </svg>
        </div>
        <div className="polar-bar">
          <span className="hint">0 dB</span>
          <span className="polar-bar-cells" aria-hidden="true">
            {BANDS.map((c) => (
              <span key={c} style={{ "--c": c } as CSSProperties} />
            ))}
          </span>
          <span className="hint">−30 dB · 3 dB steps</span>
        </div>
        <p className="hint directivity-note">−6 dB beamwidth: {bw.join(" · ")}.</p>
        {props.note}
      </div>
    </figure>
  );
}
