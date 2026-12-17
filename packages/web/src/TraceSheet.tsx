import {
  addPoints,
  autoTrace,
  axisProblem,
  colorAt,
  colorDistance,
  erasePoints,
  impedanceWarnings,
  pickColour,
  responseWarnings,
  traceGaps,
  traceToCurve,
  tracedFile,
  warningText,
  type Axis,
  type Box,
  type Curve,
  type Point,
  type Rgb,
} from "@sbg/engine";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { track } from "./telemetry.ts";
import { dropImage, imageFromFile, isImage, isPdf, newestOnly, openPdf, TRACE_ACCEPT, type PdfDoc, type Rect, type TraceImage } from "./traceSource.ts";
import { Button, Disclosure, FieldRow, FileButton, Hint, Notice, NumberField, RadioCards, Readout, Segmented, Sheet, Switch } from "./ui/index.ts";
import "./trace.css";

export type TraceCurve = "spl" | "impedance";

/** A file the tracer made, as text: the calling sheet stores it like a loaded file. */
export interface TracedFile {
  name: string;
  kind: "frd" | "zma";
  text: string;
}

type Step = "source" | "axes" | "curve" | "check";
type Tool = "tap" | "add" | "erase";
type HandleId = "x1" | "x2" | "y1" | "y2" | "r1" | "r2";
interface Trace {
  rgb: Rgb;
  points: Point[];
}

const STEPS: { value: Step; label: string }[] = [
  { value: "source", label: "1 Source" },
  { value: "axes", label: "2 Axes" },
  { value: "curve", label: "3 Curve" },
  { value: "check", label: "4 Check" },
];
const CURVE_NAME: Record<TraceCurve, string> = { spl: "Response (dB)", impedance: "Impedance (Ω)" };
const hex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const fmtHz = (f: number) => (f >= 1000 ? `${+(f / 1000).toPrecision(3)} kHz` : `${Math.round(f)} Hz`);

/** Axes as most datasheets draw them, until the handles are moved: 20 Hz–20 kHz, 60–100 dB, 1–100 Ω. */
function defaultAxes(w: number, h: number) {
  return {
    x: { p1: 0.1 * w, v1: 20, p2: 0.9 * w, v2: 20000, log: true },
    left: { p1: 0.9 * h, v1: 60, p2: 0.1 * h, v2: 100, log: false },
    right: { p1: 0.9 * h, v1: 1, p2: 0.1 * h, v2: 100, log: true },
  };
}

/**
 * Datasheet curve tracer: a chart picture → .frd / .zma. Four steps in one sheet: the picture, its axes
 * (handles dragged onto gridlines, values typed; a second axis on the right for impedance), the curve
 * (tap it, then fix by hand) and a check. The picture never leaves the browser; only the curves are kept.
 */
export default function TraceSheet(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** For the file names: "<driver> traced.frd". */
  driverName: string;
  /** What may be traced here (a simulated way only needs the response). */
  curves: TraceCurve[];
  /** Where the files go, for the usage stats: a way's response data, or the charts' measured overlays. */
  use: "way-source" | "overlay";
  onUse: (files: TracedFile[]) => void;
}) {
  const [img, setImg] = useState<TraceImage | null>(null);
  const [step, setStep] = useState<Step>("source");
  const [error, setError] = useState<string | null>(null);
  const [x, setX] = useState<Axis>({ p1: 0, v1: 20, p2: 1, v2: 20000, log: true });
  const [left, setLeft] = useState<Axis>({ p1: 1, v1: 60, p2: 0, v2: 100, log: false });
  const [leftUnit, setLeftUnit] = useState<"db" | "ohm">(props.curves.includes("spl") ? "db" : "ohm");
  const [right, setRight] = useState<Axis | null>(null);
  const [target, setTarget] = useState<TraceCurve>(props.curves[0] ?? "spl");
  const [tool, setTool] = useState<Tool>("tap");
  const [tol, setTol] = useState(12);
  const [traces, setTraces] = useState<Partial<Record<TraceCurve, Trace>>>({});
  const [drag, setDrag] = useState<HandleId | "brush" | "crop" | null>(null);
  const [pdf, setPdf] = useState<PdfDoc | null>(null);
  const [page, setPage] = useState(1);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** The area being dragged round the chart (picture px), to crop to. */
  const [crop, setCrop] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => () => dropImage(img), [img]);
  useEffect(() => () => pdf?.close(), [pdf]);
  // Opening a file, a page or a crop: only the newest one lands (a slow PDF page can't cover a newer picture).
  const jobs = useState(newestOnly)[0];
  // The file open: its page thumbnails keep coming while a page or crop is picked, until another file opens.
  const files = useState(newestOnly)[0];
  useEffect(
    () => () => {
      jobs.drop();
      files.drop();
    },
    [jobs, files],
  );

  /** A new picture: axes back to their defaults, nothing traced. */
  const show = (next: TraceImage) => {
    const a = defaultAxes(next.pixels.width, next.pixels.height);
    setImg(next);
    setX(a.x);
    setLeft(leftUnit === "ohm" ? { ...a.right } : a.left);
    setRight(null);
    setTraces({});
    setCrop(null);
  };
  const run = async (job: (current: () => boolean) => Promise<void>) => {
    const current = jobs.start();
    setError(null);
    setBusy(true);
    try {
      await job(current);
    } catch (e) {
      if (!current()) return;
      setError((e as Error).message);
      track("import_failed", { kind: "trace", use: props.use === "way-source" ? "way-source" : "overlay-response", reason: "unreadable" });
    } finally {
      if (current()) setBusy(false);
    }
  };
  /** Shows a picture a job made, unless a newer job started meanwhile (then it's let go). */
  const land = (current: () => boolean, next: TraceImage) => {
    if (!current()) return dropImage(next);
    show(next);
  };
  const take = (f: Blob & { name?: string }) =>
    run(async (current) => {
      const open = files.start();
      if (isPdf(f)) {
        const doc = await openPdf(f);
        if (!current()) return doc.close();
        setPdf(doc);
        setPage(1);
        setThumbs([]);
        land(current, await doc.render(1));
        // Thumbnails one by one, so the first page is up at once.
        const t: string[] = [];
        for (let n = 1; n <= doc.pages && doc.pages > 1 && open(); n++) {
          t.push(await doc.thumb(n));
          if (open()) setThumbs([...t]);
        }
        return;
      }
      if (!isImage(f)) throw new Error(`${f.name ?? "This file"}: pick a PDF datasheet or a picture of the chart (PNG, JPG or WebP).`);
      setPdf(null);
      setThumbs([]);
      land(current, await imageFromFile(f));
    });
  const pickPage = (n: number) =>
    run(async (current) => {
      if (!pdf) return;
      setPage(n);
      land(current, await pdf.render(n));
    });
  const cropRect: Rect | null = crop && {
    x: Math.min(crop.x0, crop.x1) / (img?.pixels.width ?? 1),
    y: Math.min(crop.y0, crop.y1) / (img?.pixels.height ?? 1),
    w: Math.abs(crop.x1 - crop.x0) / (img?.pixels.width ?? 1),
    h: Math.abs(crop.y1 - crop.y0) / (img?.pixels.height ?? 1),
  };
  const cropOk = !!cropRect && cropRect.w > 0.05 && cropRect.h > 0.05;
  const doCrop = () =>
    run(async (current) => {
      if (img?.crop && cropRect && cropOk) land(current, await img.crop(cropRect));
    });

  // Paste a screenshot (Ctrl/⌘+V) while the sheet is open.
  useEffect(() => {
    if (!props.open) return;
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
      const f = item?.getAsFile();
      if (f) {
        e.preventDefault();
        void take(f);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [props.open, leftUnit]);

  /** The axis a curve is read against: impedance on the right when there is one. */
  const axisFor = (c: TraceCurve): Axis | null => {
    if (c === "spl") return leftUnit === "db" ? left : null;
    if (right) return right;
    return leftUnit === "ohm" ? left : null;
  };
  const available = props.curves.filter((c) => axisFor(c));
  const curveTarget: TraceCurve = available.includes(target) ? target : (available[0] ?? target);

  const w = img?.pixels.width ?? 1;
  const h = img?.pixels.height ?? 1;
  /** Where tracing looks: between the frequency handles (on the outermost labelled gridlines), a little past the level ones. */
  const box: Box = useMemo(() => {
    const ys = [left.p1, left.p2, ...(right ? [right.p1, right.p2] : [])];
    const [xa, xb] = [Math.min(x.p1, x.p2), Math.max(x.p1, x.p2)];
    const [ya, yb] = [Math.min(...ys), Math.max(...ys)];
    const ey = 0.05 * (yb - ya);
    return { x0: Math.max(0, xa), x1: Math.min(w - 1, xb), y0: Math.max(0, ya - ey), y1: Math.min(h - 1, yb + ey) };
  }, [x, left, right, w, h]);

  const problems = [axisProblem(x), axisProblem(left), right && axisProblem(right)].filter((p): p is string => !!p);
  const curveOf = (c: TraceCurve): Curve | null => {
    const t = traces[c];
    const a = axisFor(c);
    if (!t || !a || t.points.length < 2) return null;
    const cv = traceToCurve(t.points, x, a, c);
    return cv.f.length >= 2 ? cv : null;
  };
  const traced = available.filter((c) => curveOf(c));

  const toImg = (e: PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) * w) / r.width, ((e.clientY - r.top) * h) / r.height];
  };
  const moveHandle = (id: HandleId, p: number) => {
    if (id === "x1" || id === "x2") setX((a) => ({ ...a, [id === "x1" ? "p1" : "p2"]: Math.max(0, Math.min(w - 1, p)) }));
    else if (id === "y1" || id === "y2") setLeft((a) => ({ ...a, [id === "y1" ? "p1" : "p2"]: Math.max(0, Math.min(h - 1, p)) }));
    else setRight((a) => a && { ...a, [id === "r1" ? "p1" : "p2"]: Math.max(0, Math.min(h - 1, p)) });
  };
  const brush = Math.max(4, w / 80);
  const applyTool = (px: number, py: number, first: boolean) => {
    if (tool === "tap") {
      if (!first || !img) return;
      const bg = colorAt(img.pixels, box.x0 + 1, box.y0 + 1);
      const hit = pickColour(img.pixels, px, py, bg, Math.max(5, w / 200));
      if (!hit) return setError("No curve there: tap right on the line.");
      const points = autoTrace(img.pixels, hit.rgb, box, { seed: hit.at, tol: tol / 100, background: bg });
      if (!points.length) return setError("Couldn't follow a line from there: tap right on it, or raise Colour match.");
      setError(null);
      // A second tap on the same curve (past a label that ended the trace) adds to it; another colour starts over.
      setTraces((t) => {
        const cur = t[curveTarget];
        const same = cur && colorDistance(cur.rgb, hit.rgb) <= tol / 100;
        return { ...t, [curveTarget]: { rgb: same ? cur.rgb : hit.rgb, points: same ? addPoints(cur.points, points) : points } };
      });
    } else if (tool === "add") {
      setTraces((t) => {
        const cur = t[curveTarget] ?? { rgb: [0, 0, 0] as Rgb, points: [] };
        return { ...t, [curveTarget]: { ...cur, points: addPoints(cur.points, [[px, py]]) } };
      });
    } else {
      setTraces((t) => {
        const cur = t[curveTarget];
        return cur ? { ...t, [curveTarget]: { ...cur, points: erasePoints(cur.points, px, py, brush) } } : t;
      });
    }
  };
  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    if (!img || (step !== "curve" && step !== "source")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [px, py] = toImg(e);
    if (step === "source") {
      setDrag("crop");
      setCrop({ x0: px, y0: py, x1: px, y1: py });
      return;
    }
    setDrag("brush");
    applyTool(px, py, true);
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const [px, py] = toImg(e);
    if (drag === "crop") setCrop((c) => c && { ...c, x1: Math.max(0, Math.min(w, px)), y1: Math.max(0, Math.min(h, py)) });
    else if (drag === "brush") {
      if (tool !== "tap") applyTool(px, py, false);
    } else moveHandle(drag, drag.startsWith("x") ? px : py);
  };
  const onUp = () => setDrag(null);

  const handleKeys = (id: HandleId, cur: number) => (e: KeyboardEvent) => {
    const vertical = id.startsWith("x");
    const step = e.shiftKey ? 10 : 1;
    const d = (vertical ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 })[e.key as "ArrowLeft"] ?? 0;
    if (!d) return;
    e.preventDefault();
    moveHandle(id, cur + d * step);
  };

  const handle = (id: HandleId, a: Axis, which: 1 | 2, label: string) => {
    const p = which === 1 ? a.p1 : a.p2;
    const v = which === 1 ? a.v1 : a.v2;
    const vertical = id.startsWith("x");
    const unit = vertical ? (v >= 1000 ? ` kHz` : " Hz") : id.startsWith("r") || leftUnit === "ohm" ? " Ω" : " dB";
    const shown = vertical && v >= 1000 ? +(v / 1000).toPrecision(3) : +v.toPrecision(4);
    const fs = Math.max(10, w / 70);
    const tx = vertical ? p : id.startsWith("r") ? w - fs * 3 : fs * 3;
    const ty = vertical ? h - fs * 1.2 : p;
    return (
      <g
        key={id}
        className="trace-handle"
        data-axis={id.slice(0, 1)}
        tabIndex={step === "axes" ? 0 : -1}
        role="slider"
        aria-label={`${label}: ${shown}${unit}`}
        aria-orientation={vertical ? "horizontal" : "vertical"}
        aria-valuenow={Math.round(p)}
        aria-valuemin={0}
        aria-valuemax={Math.round(vertical ? w : h)}
        onKeyDown={handleKeys(id, p)}
        onPointerDown={(e) => {
          if (step !== "axes") return;
          e.stopPropagation();
          svgRef.current?.setPointerCapture(e.pointerId);
          setDrag(id);
        }}
      >
        {vertical ? (
          <>
            <line className="trace-hit" x1={p} x2={p} y1={0} y2={h} />
            <line x1={p} x2={p} y1={0} y2={h} />
          </>
        ) : (
          <>
            <line className="trace-hit" x1={0} x2={w} y1={p} y2={p} />
            <line x1={0} x2={w} y1={p} y2={p} />
          </>
        )}
        <g className="trace-pill" transform={`translate(${tx} ${ty})`}>
          <rect x={-fs * 2.8} y={-fs * 0.8} width={fs * 5.6} height={fs * 1.6} rx={fs * 0.8} />
          <text fontSize={fs} textAnchor="middle" dominantBaseline="central">
            {shown}
            {unit}
          </text>
        </g>
      </g>
    );
  };

  const next = (): Step | null => (step === "source" ? (img && !busy ? "axes" : null) : step === "axes" ? (problems.length ? null : "curve") : step === "curve" ? (traced.length ? "check" : null) : null);
  const back: Step | null = step === "axes" ? "source" : step === "curve" ? "axes" : step === "check" ? "curve" : null;
  const use = () => {
    if (!img) return;
    const files: TracedFile[] = [];
    for (const c of traced) {
      const cv = curveOf(c)!;
      const kind = c === "spl" ? "frd" : "zma";
      files.push({ name: `${props.driverName} traced.${kind}`, kind, text: tracedFile(cv, c, img.name) });
    }
    for (const f of files) track("import_done", { kind: "trace", use: props.use === "way-source" ? "way-source" : f.kind === "frd" ? "overlay-response" : "overlay-impedance" });
    props.onUse(files);
  };

  const nf = (label: string, value: number, set: (v: number) => void, unit: string) => (
    <FieldRow label={label}>{(id) => <NumberField id={id} value={value} unit={unit} onChange={(v) => v !== undefined && Number.isFinite(v) && set(v)} />}</FieldRow>
  );
  const leftUnitText = leftUnit === "db" ? "dB" : "Ω";
  const nextStep = next();
  const cur = traces[curveTarget];
  const curCurve = curveOf(curveTarget);

  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={props.title}
      className="trace-sheet"
      footer={
        <>
          <Hint>Nothing leaves your browser. The picture isn't saved, only the curves.</Hint>
          <span className="trace-actions">
            {back && (
              <Button variant="ghost" onClick={() => setStep(back)}>
                Back
              </Button>
            )}
            {step === "check" ? (
              <Button variant="primary" disabled={!traced.length} onClick={use}>
                Use {traced.length > 1 ? "both" : "it"}
              </Button>
            ) : (
              <Button variant={nextStep ? "primary" : "secondary"} disabled={!nextStep} onClick={() => nextStep && setStep(nextStep)}>
                Next
              </Button>
            )}
          </span>
        </>
      }
    >
      <figure className="trace-chart" data-step={step}>
        {img ? (
          <div className="trace-canvas" style={{ "--aspect": w / h } as CSSProperties}>
            <img src={img.url} alt={`${img.name}: the chart being traced`} draggable={false} />
            <svg ref={svgRef} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
              {available.map((c) =>
                (traces[c]?.points ?? []).map(([px, py], i) => (i % 2 === 0 ? <circle key={`${c}${i}`} className="trace-dot" data-curve={c} cx={px} cy={py} r={Math.max(1.5, w / 400)} /> : null)),
              )}
              {step === "source" && cropRect && (
                <rect className="trace-crop" x={cropRect.x * w} y={cropRect.y * h} width={cropRect.w * w} height={cropRect.h * h} />
              )}
              {step !== "source" && handle("x1", x, 1, "Left frequency handle")}
              {step !== "source" && handle("x2", x, 2, "Right frequency handle")}
              {step !== "source" && handle("y1", left, 1, `Bottom ${leftUnitText} handle`)}
              {step !== "source" && handle("y2", left, 2, `Top ${leftUnitText} handle`)}
              {step !== "source" && right && handle("r1", right, 1, "Bottom Ω handle (right axis)")}
              {step !== "source" && right && handle("r2", right, 2, "Top Ω handle (right axis)")}
            </svg>
          </div>
        ) : (
          <div className="trace-empty">
            <p>{busy ? "Opening…" : "Choose the maker's PDF datasheet or a picture of its chart, or paste a screenshot (Ctrl/⌘+V)."}</p>
          </div>
        )}
        {img && (
          <figcaption className="ui-hint">
            {step === "source" ? "Drag round the chart to crop to it: a PDF page is redrawn sharper." : step === "axes" ? "Drag each handle onto a labelled gridline, then type its value." : step === "curve" ? "Tap the curve to trace it; Add points and Erase fix it." : "Dots: the traced points."}
          </figcaption>
        )}
      </figure>

      <div className="trace-panel">
        <Segmented label="Step" value={step} options={STEPS} onChange={(s) => (s === "source" || img) && setStep(s)} />

        {step === "source" && (
          <>
            <FileButton accept={TRACE_ACCEPT} variant={img ? "secondary" : "primary"} onFile={(f) => void take(f)}>
              {img ? "Choose another file…" : "Choose a PDF or picture…"}
            </FileButton>
            <Hint>The maker's PDF datasheet, a PNG or JPG of its chart, or a screenshot of the page.</Hint>
            {thumbs.length > 1 && (
              <div className="trace-pages" role="group" aria-label="Pages">
                {thumbs.map((t, i) => (
                  <Button key={i} variant="ghost" aria-pressed={page === i + 1} aria-label={`Page ${i + 1}`} disabled={busy} onClick={() => void pickPage(i + 1)}>
                    <img src={t} alt="" />
                    <span>{i + 1}</span>
                  </Button>
                ))}
              </div>
            )}
            {img && (
              <>
                <Readout label="Picture" value={`${img.name} · ${w} × ${h} px`} />
                <Button disabled={!cropOk || busy} onClick={() => void doCrop()}>
                  Crop to this area
                </Button>
              </>
            )}
          </>
        )}

        {step === "axes" && (
          <>
            {nf("Left handle", x.v1, (v) => setX((a) => ({ ...a, v1: v })), "Hz")}
            {nf("Right handle", x.v2, (v) => setX((a) => ({ ...a, v2: v })), "Hz")}
            {props.curves.length > 1 && (
              <FieldRow label="Left axis">
                {(id) => (
                  <Segmented
                    id={id}
                    label="Left axis"
                    value={leftUnit}
                    options={[
                      { value: "db", label: "dB" },
                      { value: "ohm", label: "Ω" },
                    ]}
                    onChange={(u) => {
                      setLeftUnit(u);
                      setLeft((a) => (u === "ohm" ? { ...a, v1: 1, v2: 100, log: true } : { ...a, v1: 60, v2: 100, log: false }));
                      if (u === "ohm") setRight(null);
                    }}
                  />
                )}
              </FieldRow>
            )}
            {nf(`Top handle`, left.v2, (v) => setLeft((a) => ({ ...a, v2: v })), leftUnitText)}
            {nf(`Bottom handle`, left.v1, (v) => setLeft((a) => ({ ...a, v1: v })), leftUnitText)}
            {leftUnit === "ohm" && (
              <FieldRow label="Log ohm scale">{(id) => <Switch id={id} checked={left.log} onChange={(v) => setLeft((a) => ({ ...a, log: v }))} />}</FieldRow>
            )}
            {leftUnit === "db" && props.curves.includes("impedance") && (
              <FieldRow label="Impedance on a right-hand axis" help="Many datasheets draw response and impedance on one chart, with ohms on the right.">
                {(id) => <Switch id={id} checked={!!right} onChange={(v) => setRight(v ? defaultAxes(w, h).right : null)} />}
              </FieldRow>
            )}
            {right && (
              <>
                {nf("Right axis top", right.v2, (v) => setRight((a) => a && { ...a, v2: v }), "Ω")}
                {nf("Right axis bottom", right.v1, (v) => setRight((a) => a && { ...a, v1: v }), "Ω")}
                <FieldRow label="Log ohm scale">{(id) => <Switch id={id} checked={right.log} onChange={(v) => setRight((a) => a && { ...a, log: v })} />}</FieldRow>
              </>
            )}
            {problems.map((p) => (
              <Notice key={p} tone="warn">
                {p}.
              </Notice>
            ))}
          </>
        )}

        {step === "curve" && (
          <>
            {available.length > 1 && <Segmented label="What you're tracing" value={curveTarget} options={available.map((c) => ({ value: c, label: CURVE_NAME[c] }))} onChange={setTarget} />}
            <Readout
              label="Curve colour"
              value={
                cur ? (
                  <span className="trace-colour">
                    <span className="trace-swatch" style={{ "--swatch": hex(cur.rgb) } as CSSProperties} aria-hidden="true" />
                    {hex(cur.rgb)}
                  </span>
                ) : (
                  "Tap the curve on the chart"
                )
              }
            />
            <RadioCards
              legend="Tool"
              value={tool}
              onChange={setTool}
              options={[
                { value: "tap", title: "Tap curve", description: "Traces the whole line in the colour you tap. Start here." },
                { value: "add", title: "Add points", description: "Click where the trace missed: a crossing, a dashed bit, a label over the line." },
                { value: "erase", title: "Erase", description: "Drag over dots that jumped to a gridline or another curve." },
              ]}
            />
            <FieldRow label="Colour match" help="How close a pixel's colour must be to the curve's. Raise it for a faint or blurry scan, lower it when the trace jumps to another curve.">
              {(id) => <NumberField id={id} value={tol} unit="%" positive onChange={(v) => v && setTol(Math.min(50, Math.max(2, v)))} />}
            </FieldRow>
            <Readout label="Traced" value={curCurve ? `${fmtHz(curCurve.f[0]!)} – ${fmtHz(curCurve.f[curCurve.f.length - 1]!)} · ${cur!.points.length} points${traceGaps(curCurve).length ? ` · ${traceGaps(curCurve).length} gap${traceGaps(curCurve).length > 1 ? "s" : ""}` : " · no gaps"}` : "Nothing yet"} />
            <Disclosure title="Axes" value="set in step 2">
              <Hint>
                X {fmtHz(x.v1)} – {fmtHz(x.v2)}, {x.log ? "log" : "linear"} · Left {left.v1} – {left.v2} {leftUnitText}
                {right ? ` · Right ${right.v1} – ${right.v2} Ω` : ""}
              </Hint>
            </Disclosure>
            {available.length > 1 && curveTarget === "spl" && traces.spl && !traces.impedance && <Notice tone="info">Next: switch to Impedance and tap its curve. Both use these axes.</Notice>}
          </>
        )}

        {step === "check" &&
          traced.map((c) => {
            const cv = curveOf(c)!;
            // "No phase" is the tracer's own doing, said once below.
            const warns = (c === "spl" ? responseWarnings(cv) : impedanceWarnings(cv)).filter((x) => x.kind !== "no-phase").map((x) => warningText(x, c === "spl" ? "response" : "impedance"));
            const gaps = traceGaps(cv);
            return (
              <section key={c} className="trace-check">
                <Readout label={CURVE_NAME[c]} value={`${fmtHz(cv.f[0]!)} – ${fmtHz(cv.f[cv.f.length - 1]!)} · ${cv.f.length} points`} />
                {gaps.map(([a, b]) => (
                  <Notice key={a} tone="warn">
                    Nothing traced from {fmtHz(a)} to {fmtHz(b)}: the file joins the ends with a straight line. Go back and add points there.
                  </Notice>
                ))}
                {warns.map((t) => (
                  <Notice key={t} tone="warn">
                    {t}
                  </Notice>
                ))}
              </section>
            );
          })}
        {step === "check" && <Notice tone="info">Traced curves are approximate, and their phase is worked out from the curve (minimum phase).</Notice>}
        {error && <Notice tone="warn">{error}</Notice>}
      </div>
    </Sheet>
  );
}
