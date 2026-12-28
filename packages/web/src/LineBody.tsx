import { useContext, useEffect, useRef, useState } from "react";
import { ChecksContext, IssueMark } from "./Checks.tsx";
import { Sparkle } from "./Logo.tsx";
import type { AlignmentDriver, DriverInput, SimulationOptions } from "@sbg/engine";
import { Choose, Fixed, JobProgress, Num } from "./components.tsx";
import { ampVoltsOf, lineFoldOf, lineLength, lineVolume } from "./sim.ts";
import { startSearch } from "./search.ts";
import { frontHorn, makePreset, presetFor, SHOWN_PRESETS, rankLines, tuneLine, type LineBest, type LineCompare, type LineGoal, type PresetId } from "./lineopt.ts";
import type { LineDesign, LineSection } from "./state.ts";
import { foldShapes, type FoldDriver } from "./foldShapes.ts";
import { fromHornresp, toHornresp, type HornrespImport } from "./hornresp.ts";
import { LineProfileView } from "./LineProfile.tsx";
import { CompareTypesWindow } from "./CompareTypesWindow.tsx";
import { ActionRow, Button, Disclosure, FieldRow, FileButton, Frame, Hint, Menu, MenuSelect, Notice, Readout, Section, Segmented, Stack, Subheading, Switch, TextArea, HelpText } from "./ui/index.ts";

export type ImportedDriver = NonNullable<HornrespImport["driver"]> & { drivers?: HornrespImport["drivers"] };

/** Export the design as a Hornresp record, or read one in. */
function HornrespPanel(p: {
  d: LineDesign;
  driver: DriverInput | null;
  sim: SimulationOptions;
  drivers: number;
  onDesign: (patch: Partial<LineDesign>) => void;
  onImportDriver?: (x: ImportedDriver) => void;
}) {
  const [mode, setMode] = useState<"export" | "import">("export");
  const [text, setText] = useState("");
  const [useDriver, setUseDriver] = useState(true);
  const [result, setResult] = useState<{ ok: boolean; lines: string[] } | null>(null);
  // Across the whole driver bank, as the app drives it (one driver's Re was wrong for several).
  const eg = p.driver ? ampVoltsOf(p.driver, p.sim) : 2.83;
  const out = p.driver
    ? toHornresp(p.d, p.driver, { eg, drivers: p.drivers, wiring: p.sim.wiring, name: p.d.name, pmax: p.driver.pe_w, xmax_mm: p.driver.xmax_mm, sim: p.sim })
    : "Enter the driver's parameters first.";
  const download = () => {
    if (typeof out === "string") return;
    const url = URL.createObjectURL(new Blob([out.text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${p.d.name.replace(/[^\w\- ]+/g, "").trim() || "line"}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const read = (raw: string) => {
    const r = fromHornresp(raw, p.d);
    if (typeof r === "string") return setResult({ ok: false, lines: [r] });
    p.onDesign(r.design);
    const used = !!(r.driver && useDriver && p.onImportDriver);
    if (used) p.onImportDriver!({ ...r.driver!, ...(r.drivers ? { drivers: r.drivers } : {}) });
    const count = r.drivers
      ? used
        ? `Set to ${r.drivers.count} drivers in ${r.drivers.wiring}, as in the record.`
        : `The record has ${r.drivers.count} drivers in ${r.drivers.wiring}: set the same count to compare.`
      : null;
    setResult({
      ok: true,
      lines: [
        `Read ${r.design.sections?.length ?? 0} section${r.design.sections?.length === 1 ? "" : "s"} (${r.design.end === "horn" ? "front-loaded horn" : r.design.end === "tapped" ? "tapped horn" : r.design.end === "port" ? "line with a port" : "line"})${used ? " and the driver" : ""}.`,
        ...(count ? [count] : []),
        ...(r.rg ? [`The record has Rg = ${r.rg} Ω: set System → Settings → Amp + cable to ${r.rg} Ω to compare.`] : []),
        ...r.warnings,
      ],
    });
  };
  return (
    <Section icon="file" title="Hornresp" value={mode === "export" ? "Export a record" : "Import a record"}>
      <Stack gap="3">
        <FieldRow label="Hornresp">
          {(id) => (
            <Segmented
              id={id}
              label="Hornresp"
              value={mode}
              options={[
                { value: "export", label: "Export" },
                { value: "import", label: "Import" },
              ]}
              onChange={setMode}
            />
          )}
        </FieldRow>
        {mode === "export" ? (
          typeof out === "string" ? (
            <Notice tone="warn">{out}</Notice>
          ) : (
            <>
              <HelpText text={`A Hornresp record of this design and driver at ${eg.toFixed(2)} V. In Hornresp: File → Import. If your version won't take it, every value is listed below to type in.`} />
              <ActionRow>
                <Button size="sm" icon="download" onClick={download}>
                  Download .txt
                </Button>
                <Button size="sm" variant="ghost" icon="copy" onClick={() => void navigator.clipboard?.writeText(out.text)}>
                  Copy
                </Button>
              </ActionRow>
              {out.warnings.map((w) => (
                <HelpText key={w} text={w} />
              ))}
              <Disclosure title="Values to type in" value={`${out.rows.length} values`}>
                <table className="cut-table hr-values">
                  <tbody>
                    {out.rows.map((r, i) => (
                      <tr key={i}>
                        <td>{r.key}</td>
                        <td className="num">{r.value}</td>
                        <td className="hint">{r.note ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Disclosure>
            </>
          )
        ) : (
          <>
            <Hint>Paste a Hornresp record (from File → Export, or from a forum post), or open its .txt file. It replaces this design.</Hint>
            <TextArea code rows={6} value={text} placeholder="ID = …" aria-label="Hornresp record" onChange={(e) => setText(e.currentTarget.value)} />
            {p.onImportDriver && <FieldRow label="Use the record's driver too">{(id) => <Switch id={id} checked={useDriver} onChange={setUseDriver} />}</FieldRow>}
            <ActionRow>
              <Button size="sm" disabled={!text.trim()} onClick={() => read(text)}>
                Read record
              </Button>
              <FileButton
                variant="ghost"
                accept=".txt,text/plain"
                onFile={async (f) => {
                  const t = new TextDecoder("latin1").decode(await f.arrayBuffer());
                  setText(t);
                  read(t);
                }}
              >
                Open .txt…
              </FileButton>
            </ActionRow>
            {result?.lines.map((l, i) => (result.ok && i === 0 ? <Hint key={i}>{l}</Hint> : <Notice key={i} tone="warn">{l}</Notice>))}
          </>
        )}
      </Stack>
    </Section>
  );
}

const f1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(1));
const C = 343;
const r1 = (x: number) => Math.round(x * 10) / 10;
const MAX_SECTIONS = 4;

/** The unfolded line, closed end on the left: height follows the area, stuffing hatched. */
function LineDrawing({ d }: { d: LineDesign }) {
  const W = 400;
  const H = 134;
  const mid = 70;
  const x0 = 16;
  const span = W - 2 * x0 - (d.end === "port" ? 30 : 0);
  const L = Math.max(lineLength(d), 1);
  const areas = [d.closedArea_cm2, ...d.sections.map((x) => x.endArea_cm2)];
  const maxA = Math.max(...areas, 1);
  const half = (a: number) => (Math.sqrt(Math.max(a, 0)) / Math.sqrt(maxA)) * 42;
  // Sample each section along its taper.
  const pts: { x: number; a: number; fill: number }[] = [];
  let pos = 0;
  let start = d.closedArea_cm2;
  for (const s of d.sections) {
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const a = s.taper === "conical" ? (Math.sqrt(start) + (Math.sqrt(s.endArea_cm2) - Math.sqrt(start)) * t) ** 2 : s.taper === "exponential" ? start * (s.endArea_cm2 / start) ** t : start + (s.endArea_cm2 - start) * t;
      pts.push({ x: x0 + ((pos + t * s.length_cm) / L) * span, a, fill: s.fill_kgm3 });
    }
    pos += s.length_cm;
    start = s.endArea_cm2;
  }
  const top = pts.map((p) => `${p.x},${mid - half(p.a)}`).join(" ");
  const bottom = [...pts].reverse().map((p) => `${p.x},${mid + half(p.a)}`).join(" ");
  // Stuffed sections as their own hatched polygons.
  const stuffed: string[] = [];
  for (let s = 0; s < d.sections.length; s++) {
    if (!(d.sections[s]!.fill_kgm3 > 0)) continue;
    const part = pts.slice(s * 13, s * 13 + 13);
    stuffed.push(`${part.map((p) => `${p.x},${mid - half(p.a)}`).join(" ")} ${[...part].reverse().map((p) => `${p.x},${mid + half(p.a)}`).join(" ")}`);
  }
  const at = (cm: number) => {
    const x = x0 + (Math.min(cm, L) / L) * span;
    let j = 0;
    while (j < pts.length - 1 && pts[j]!.x < x) j++;
    return { x, y: mid - half(pts[j]!.a) };
  };
  const rear = at(d.driverAt_cm);
  const tap = d.end === "tapped" ? at(d.tapAt_cm) : null;
  const portH = d.end === "port" ? Math.min(half(areas.at(-1)!), Math.max(3, half(Math.PI * (d.portDiameter_cm / 2) ** 2))) : 0;
  return (
    <svg className="line-drawing" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The line, unfolded: closed end on the left, mouth on the right">
      <defs>
        <pattern id="line-fill" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" className="line-hatch" />
        </pattern>
      </defs>
      <polygon points={`${top} ${bottom}`} className="line-body" />
      {stuffed.map((p, k) => (
        <polygon key={k} points={p} fill="url(#line-fill)" />
      ))}
      <line x1={x0} y1={mid - half(d.closedArea_cm2)} x2={x0} y2={mid + half(d.closedArea_cm2)} className="line-closed" />
      {d.end === "port" && <rect x={x0 + span} y={mid - portH} width={30} height={2 * portH} className="line-port" />}
      <rect x={rear.x - 8} y={rear.y - 7} width={16} height={7} className="line-driver" />
      {/* Far enough in for the whole label: a horn's is 2.5 × as long. */}
      <text x={Math.max(rear.x, d.end === "horn" ? 70 : x0 + 28)} y={rear.y - 10} textAnchor="middle" className="line-label">
        {tap ? "driver rear" : d.end === "horn" ? "driver + chambers" : "driver"}
      </text>
      {tap && (
        <>
          <rect x={tap.x - 8} y={tap.y - 7} width={16} height={7} className="line-driver tap" />
          <text x={Math.min(Math.max(tap.x, x0 + 28), W - 30)} y={tap.y - 10} textAnchor="middle" className="line-label">
            front tap
          </text>
        </>
      )}
      <text x={x0} y={H - 2} className="line-label">
        {d.end === "horn" ? "throat" : "closed"}
      </text>
      <text x={W - x0} y={H - 2} textAnchor="end" className="line-label">
        {d.end === "port" ? "port" : "mouth"}
      </text>
    </svg>
  );
}

/** Side view of the folded box: runs front (left) to back, dividers, driver and mouth. */
export function FoldDrawing({ d, wall_mm, driverCutout, driver }: { d: LineDesign; wall_mm: number; driverCutout?: number; driver?: FoldDriver }) {
  let f;
  try {
    f = lineFoldOf(d, wall_mm, driverCutout);
  } catch {
    return null;
  }
  if (!(f.outside.height > 0 && f.outside.depth > 0)) return null;
  const shapes = foldShapes(f, wall_mm, driver);
  const m = 30;
  return (
    <svg className="fold-drawing" viewBox={`${-m} ${-m} ${f.outside.depth + 2 * m} ${f.outside.height + 2 * m}`} role="img" aria-label="Side view of the folded line: front on the left">
      {shapes.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={Math.max(r.w, 1)} height={Math.max(r.h, 1)} className={r.kind === "driver" ? "line-driver" : `fold-${r.kind}`} />
      ))}
    </svg>
  );
}

const STUFFING: { value: string; label: string; description?: string; density: number }[] = [
  { value: "0", label: "None", density: 0 },
  { value: "4", label: "Light", description: "4 kg/m³ of polyester", density: 4 },
  { value: "8", label: "Medium", description: "8 kg/m³ of polyester", density: 8 },
  { value: "12", label: "Heavy", description: "12 kg/m³ of polyester", density: 12 },
  { value: "custom", label: "Custom…", description: "Your own density", density: NaN },
];

function SectionEditor(p: { s: LineSection; index: number; canRemove: boolean; onChange: (s: LineSection) => void; onRemove: () => void }) {
  const { s } = p;
  const level = STUFFING.find((x) => x.density === s.fill_kgm3)?.value ?? "custom";
  const [custom, setCustom] = useState(level === "custom");
  return (
    <div className="line-section">
      <ActionRow align="between">
        <Subheading level={4}>Section {p.index + 1}</Subheading>
        {p.canRemove && <Button variant="ghost" size="sm" icon="close" label={`Remove section ${p.index + 1}`} onClick={p.onRemove} />}
      </ActionRow>
      <div>
        <Num help="Length of this section, along its centre." label="Length" q="len" value={s.length_cm} min={1} onChange={(length_cm) => p.onChange({ ...s, length_cm })} />
        <Num label="End area" unit="cm²" value={s.endArea_cm2} min={1} title="Cross-section at the end of this section (it tapers from the previous one)" onChange={(endArea_cm2) => p.onChange({ ...s, endArea_cm2 })} />
        <Choose<LineSection["taper"]> help="How the area changes along this section: linear (one wall slopes), conical (both ways), or exponential (a horn flare)."
          helpOptions={false}
          label="Taper"
          value={s.taper}
          options={[
            { value: "linear", label: "Linear", description: "One wall slopes" },
            { value: "conical", label: "Conical", description: "Both ways" },
            { value: "exponential", label: "Exponential", description: "A horn flare" },
          ]}
          onChange={(taper) => p.onChange({ ...s, taper })}
        />
        <Choose help="Fibre stuffing in this section: light 4, medium 8, heavy 12 kg/m³ of polyester. It damps the line's higher resonances (smoother response) at a little cost in bass."
          helpOptions={false}
          label="Stuffing"
          value={custom ? "custom" : level}
          options={STUFFING.map(({ value, label, description }) => ({ value, label, description }))}
          onChange={(v) => {
            if (v === "custom") return setCustom(true);
            setCustom(false);
            p.onChange({ ...s, fill_kgm3: Number(v) });
          }}
        />
        {custom && <Num label="Density" unit="kg/m³" value={s.fill_kgm3} min={0} title="Polyester fibre" onChange={(fill_kgm3) => p.onChange({ ...s, fill_kgm3 })} />}
      </div>
    </div>
  );
}

export function LineBody(p: {
  design: LineDesign;
  onChange: (d: LineDesign) => void;
  driver: DriverInput | null;
  sim: SimulationOptions;
  align: AlignmentDriver | null;
  drivers: number;
  /** Simulated tuning and peak velocity at the mouth or port, from the charts' run. */
  fb: number | null;
  exitVelocity: number | null;
  /** The chuffing line (displayed convention), and whether speeds are shown as RMS. */
  portLimit: number;
  rms: boolean;
  /** Port compression in an MLTL's port, when switched on. */
  compression?: { db: number; f: number } | null;
  /** Displacement of all the drivers (litres), from the volume calculator. */
  driverDisp_l: number;
  wall_mm: number;
  /** The driver's own cutout (mm); 0 when it isn't known. */
  driverCutout_mm: number;
  onImportDriver?: (x: ImportedDriver) => void;
}) {
  const d = p.design;
  const checks = useContext(ChecksContext);
  const [msg, setMsg] = useState("");
  // Any edit makes the line Custom: the card shows a preset's name only until a value changes (#1345 item 54).
  const set = (patch: Partial<LineDesign>, fromPreset?: string) => {
    const next: LineDesign = { ...d, ...patch, preset: fromPreset };
    if (!fromPreset) delete next.preset;
    p.onChange({ ...next, vb_l: r1(lineVolume(next)) });
  };
  const L = lineLength(d);
  const volume = lineVolume(d);

  const tune = (base: LineDesign = d, target = base.targetFb) => {
    if (!p.driver) return setMsg("Enter the driver's parameters first.");
    const r = tuneLine(p.driver, base, target, p.sim, p.wall_mm);
    if (typeof r === "string") {
      setMsg(r);
      if (base !== d) set(base); // keep the preset, untuned
      return;
    }
    setMsg("");
    set({ ...r, targetFb: target });
  };

  const preset = (id: PresetId) => {
    if (!p.driver) return setMsg("Enter the driver's parameters first.");
    const label = SHOWN_PRESETS.find((x) => x.id === id)?.label;
    const made = makePreset(id, p.driver, d, p.sim, p.align, p.drivers, p.wall_mm, p.driverCutout_mm);
    if (typeof made === "string") {
      // Keep the untuned preset so there's something to adjust.
      const base = presetFor(id, d, p.driver, p.align, p.drivers, p.driverCutout_mm);
      if (typeof base !== "string") set({ ...base, name: d.name }, label);
      return setMsg(made);
    }
    setMsg("");
    set({ ...made, name: d.name }, label);
  };

  // The running search (best line or compare types), stopped when the design changes or the card goes.
  const stopLine = useRef<(() => void) | null>(null);
  useEffect(() => () => stopLine.current?.(), []);
  // "Best line": search driver position and stuffing, then retune the length.
  const [best, setBest] = useState<{ goal: LineGoal; result: LineBest | null; busy: boolean; done?: number; total?: number } | null>(null);
  useEffect(() => {
    stopLine.current?.();
    setBest(null);
    if (cmpOpenRef.current) closeCmpRef.current();
  }, [d]);
  const findBest = (goal: LineGoal) => {
    if (!p.driver) return;
    const driver = p.driver;
    setBest({ goal, result: null, busy: true });
    stopLine.current?.();
    stopLine.current = startSearch(
      { kind: "bestLine", driver, design: d, sim: p.sim, goal, wall_mm: p.wall_mm },
      {
        step: (s) => s.kind === "bestLine" && setBest({ goal, result: s.result, busy: false }),
        progress: (done, total) => setBest((b) => (b?.busy ? { ...b, done, total } : b)),
        done: () => {},
        error: (message) => {
          setBest(null);
          setMsg(`Couldn't search: ${message}`);
        },
      },
    );
  };
  const stopBest = () => {
    stopLine.current?.();
    stopLine.current = null;
    setBest(null);
  };
  const useBest = (r: LineBest) => {
    if (!p.driver) return;
    const tuned = r.retuned ? r.design : tuneLine(p.driver, r.design, d.targetFb, p.sim, p.wall_mm);
    setBest(null);
    if (typeof tuned === "string") {
      setMsg(`${r.summary} Couldn't retune afterwards: ${tuned}`);
      set(r.design);
      return;
    }
    setMsg("");
    set(tuned);
  };

  // "Which type suits this driver?": every preset made, tuned and simulated, one per tick.
  const [cmp, setCmp] = useState<{ rows: LineCompare[]; done: boolean; tried?: number; total?: number } | null>(null);
  const cmpKey = JSON.stringify([p.driver, p.drivers, p.sim, p.wall_mm, p.driverCutout_mm]);
  useEffect(() => {
    stopLine.current?.();
    setCmp(null);
    if (cmpOpenRef.current) closeCmpRef.current();
  }, [cmpKey]);
  const compare = () => {
    if (!p.driver) return;
    const driver = p.driver;
    const rows: LineCompare[] = [];
    setCmp({ rows: [], done: false });
    // The search is shared: a best-line search still running stops here, so its progress goes too.
    if (best?.busy) setBest(null);
    stopLine.current?.();
    stopLine.current = startSearch(
      { kind: "compare", presets: SHOWN_PRESETS.map((x) => x.id), driver, design: d, sim: p.sim, align: p.align, drivers: p.drivers, wall_mm: p.wall_mm, cutout_mm: p.driverCutout_mm },
      {
        step: (s) => {
          if (s.kind !== "compare") return;
          rows.push(s.row);
          setCmp((c) => ({ ...c, rows: [...rows], done: false }));
        },
        progress: (tried, total) => setCmp((c) => (c && !c.done ? { ...c, tried, total } : c)),
        done: () => setCmp({ rows: rankLines(rows, driver.xmax_mm, p.portLimit * (p.rms ? Math.SQRT2 : 1)), done: true }),
        error: (message) => {
          setCmp(null);
          setCmpOpen(false);
          setMsg(`Couldn't compare: ${message}`);
        },
      },
    );
  };
  // Stop keeps the types already tried, ranked.
  const stopCompare = () => {
    stopLine.current?.();
    stopLine.current = null;
    const rows = cmp?.rows ?? [];
    if (rows.length > 0 && p.driver) setCmp({ rows: rankLines(rows, p.driver.xmax_mm, p.portLimit * (p.rms ? Math.SQRT2 : 1)), done: true });
    else {
      // Nothing done yet: the window closes, so focus goes back to Compare types as on Close.
      setCmp(null);
      setCmpOpen(false);
    }
  };
  const useRow = (r: LineCompare) => {
    if (!r.design) return;
    setMsg("");
    set({ ...r.design, name: d.name, id: d.id, on: d.on });
  };
  // The results live in their own window: closing it (or Apply) stops a running search and keeps nothing.
  const [cmpOpen, setCmpOpen] = useState(false);
  const closeCmp = () => {
    stopLine.current?.();
    stopLine.current = null;
    setCmp(null);
    setCmpOpen(false);
  };
  // Read by the effects above, so their dependencies stay the design and the driver.
  const cmpOpenRef = useRef(false);
  cmpOpenRef.current = cmpOpen;
  const closeCmpRef = useRef(closeCmp);
  closeCmpRef.current = closeCmp;
  // Back to the button when the window closes (it was disabled while the search ran, so the dialog can't restore it).
  const compareBtn = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !cmpOpen) compareBtn.current?.focus();
    wasOpen.current = cmpOpen;
  }, [cmpOpen]);

  const setSection = (i: number, s: LineSection) => set({ sections: d.sections.map((x, k) => (k === i ? s : x)) });
  // A new section splits the last one in half, so the line keeps its length and shape.
  const addSection = () => {
    const last = d.sections.at(-1)!;
    const start = d.sections.length > 1 ? d.sections.at(-2)!.endArea_cm2 : d.closedArea_cm2;
    const half = r1(last.length_cm / 2);
    set({
      sections: [
        ...d.sections.slice(0, -1),
        { ...last, length_cm: half, endArea_cm2: r1((start + last.endArea_cm2) / 2) },
        { ...last, length_cm: r1(last.length_cm - half) },
      ],
    });
  };

  // Checks
  const notes: { warn: boolean; text: string }[] = [];
  const sd = (p.driver?.sd_cm2 ?? 0) * p.drivers;
  const areaAt = (x: number) => {
    let pos = 0;
    let start = d.closedArea_cm2;
    for (const s of d.sections) {
      if (x <= pos + s.length_cm) return start + (s.endArea_cm2 - start) * ((x - pos) / s.length_cm);
      pos += s.length_cm;
      start = s.endArea_cm2;
    }
    return start;
  };
  const horn = d.end === "horn";
  if (horn && sd > 0) {
    const cr = sd / d.closedArea_cm2;
    if (cr > 4) notes.push({ warn: true, text: `Compression ratio ${cr.toFixed(1)}:1 (cone area ÷ throat): above about 4:1 the air at the throat distorts at high levels. Widen the throat.` });
    // Mouth size: normalised circumference (half space) at the flare cutoff.
    const s1 = d.closedArea_cm2;
    const s2 = d.sections.at(-1)!.endArea_cm2;
    const exp = d.sections.length === 1 && d.sections[0]!.taper === "exponential";
    if (exp && s2 > s1) {
      const fc = (C * Math.log(s2 / s1)) / (4 * Math.PI * (L / 100));
      const cir = (2 * Math.PI * Math.sqrt((2 * s2) / 1e4 / Math.PI)) / (C / fc);
      notes.push({ warn: cir < 0.7, text: `Flare cutoff ${fc.toFixed(0)} Hz; the mouth's circumference is ${cir.toFixed(2)} × the wavelength there (half space)${cir < 0.7 ? ": the mouth is small for this cutoff, so the response ripples. A bigger mouth or a higher cutoff." : "."}` });
    }
  }
  if (!horn && sd > 0 && areaAt(d.driverAt_cm) < 0.6 * sd) {
    notes.push({ warn: true, text: `The line is narrower where the driver sits (${Math.round(areaAt(d.driverAt_cm))} cm²) than the cone (${Math.round(sd)} cm²): the cone needs room behind it.` });
  }
  if (d.driverAt_cm >= L) notes.push({ warn: true, text: "The driver is past the mouth: move it along the line." });
  if (d.end === "tapped" && !(d.tapAt_cm > d.driverAt_cm && d.tapAt_cm < L)) {
    notes.push({ warn: true, text: "The front tap must sit between the driver's rear and the mouth." });
  }
  if (p.exitVelocity !== null && p.exitVelocity > p.portLimit) {
    notes.push({ warn: true, text: `Air speed at the ${d.end === "port" ? "port" : "mouth"} reaches ${p.exitVelocity.toFixed(1)} m/s (over ${p.portLimit}): ${d.end === "port" ? "a wider or flared port" : "a wider mouth"}, or less power.` });
  }
  if (p.compression && p.compression.db >= 0.3) {
    notes.push({ warn: p.compression.db >= 1.5, text: `Port compression: about −${p.compression.db.toFixed(1)} dB around ${p.compression.f.toFixed(0)} Hz at this power (approximate).` });
  }
  if (p.fb === null && p.driver && !horn) notes.push({ warn: false, text: "The tuning isn't in the charts' range (no clear impedance dip)." });

  // Driver cutout for the fold's fit checks: its own, as Build takes it, else from its cone area.
  const cutout = p.driverCutout_mm > 0 ? p.driverCutout_mm : p.driver ? Math.round(1.12 * 2 * Math.sqrt(p.driver.sd_cm2 / Math.PI) * 10) : undefined;
  const fold = (() => {
    try {
      return lineFoldOf(d, p.wall_mm, cutout);
    } catch {
      return null;
    }
  })();

  // The fold's rows in Checks: what each one's id ends in.
  const lineId = `${checks?.wayId ?? ""}:${d.id}`;
  const foldRows = (checks?.issues ?? []).flatMap((i) => (i.id.startsWith(`line_fold:${lineId}:`) ? [i.id.split(":").at(-1)!] : []));

  const working = cmp !== null && !cmp.done;
  return (
    <>
      <div className="bx-body">
        <Stack gap="3">
          <FieldRow label="Preset">
            {(id) => (
              <MenuSelect<PresetId | "">
                id={id}
                label="Preset"
                align="end"
                disabled={!p.driver}
                helpOptions={false}
                repick
                value={SHOWN_PRESETS.find((x) => x.label === d.preset)?.id ?? ""}
                display={SHOWN_PRESETS.find((x) => x.label === d.preset)?.label ?? "Custom"}
                options={SHOWN_PRESETS.map((x) => ({ value: x.id, label: x.label, description: x.title }))}
                onChange={(id) => id && preset(id)}
              />
            )}
          </FieldRow>
          <LineDrawing d={d} />
          <div>
            <Choose<LineDesign["end"]> help="Open line (TL, TQWT), ported: a mass-loaded line with a port (MLTL), tapped horn (both sides of the cone in the line) or front horn (front-loaded)."
              helpOptions={false}
              label="Type"
              value={d.end}
              options={[
                { value: "open", label: "Open line", description: "TL, TQWT" },
                { value: "port", label: "Ported line", description: "A mass-loaded line with a port (MLTL)" },
                { value: "tapped", label: "Tapped horn", short: "Tapped", description: "Both sides of the cone in the line" },
                { value: "horn", label: "Front horn", description: "Front-loaded" },
              ]}
              onChange={(end) =>
                set({
                  end,
                  ...(end === "tapped" && !(d.tapAt_cm > d.driverAt_cm && d.tapAt_cm < L) ? { tapAt_cm: r1((d.driverAt_cm + L) / 2) } : {}),
                  ...(end === "horn" ? { driverAt_cm: 0, ...(d.mouth === "back" ? { mouth: "front" as const } : {}) } : {}),
                })
              }
            />
            <Num
              label={horn ? "Throat" : "Closed end"}
              unit="cm²"
              value={d.closedArea_cm2}
              min={1}
              title={horn ? "Throat area, where the throat chamber opens into the horn" : "Cross-section at the closed end"}
              onChange={(closedArea_cm2) => set({ closedArea_cm2 })}
            />
            {horn && (
              <>
                <Num label="Rear vol" unit="L" value={d.rearChamber_l} min={0.1} title="Sealed chamber behind the driver" onChange={(rearChamber_l) => set({ rearChamber_l })} />
                <Num label="Throat vol" unit="L" value={d.throatChamber_l} min={0} title="Air between the cone and the throat (0 = none); with the throat it sets the top-end roll-off" onChange={(throatChamber_l) => set({ throatChamber_l })} />
              </>
            )}
            {!horn && <Num label={d.end === "tapped" ? "Rear at" : "Driver at"} q="len" value={d.driverAt_cm} min={0} title={d.end === "tapped" ? "Where the driver's rear opens into the line, from the closed end" : "Driver centre, from the closed end"} onChange={(driverAt_cm) => set({ driverAt_cm })} />}
            {d.end === "tapped" && <Num label="Front tap" q="len" value={d.tapAt_cm} min={0} title="Where the driver's front opens into the line, from the closed end" onChange={(tapAt_cm) => set({ tapAt_cm })} />}
            {d.end === "port" && (
              <>
                <Num help="Inside diameter of the port at the mouth of the line." label="Port Ø" q="len" value={d.portDiameter_cm} min={0.5} onChange={(portDiameter_cm) => set({ portDiameter_cm })} />
                <Num help="Physical length of the port at the mouth. Longer tunes lower." label="Port length" q="len" value={d.portLength_cm} min={0} onChange={(portLength_cm) => set({ portLength_cm })} />
                <Num label="Flare r" q="len" value={d.portFlare_cm} min={0} title="Round-over radius at both ends of the port (0 = straight)" onChange={(portFlare_cm) => set({ portFlare_cm })} />
              </>
            )}
            <Choose<LineDesign["mouth"]> helpOptions={false} help={`Where the mouth is relative to the driver: beside it on the front, on the back${fold ? ` (${Math.round(fold.outside.depth / 10)} cm further)` : ""}, or further away by a distance you set. A mouth on the back reaches you later, which changes how it adds up with the cone.`}
              label="Mouth"
              value={d.mouth}
              options={[
                { value: "front", label: "Front", description: "Beside the driver on the front" },
                ...(horn ? [] : [{ value: "back" as const, label: "Back", description: `On the back${fold ? ` (${Math.round(fold.outside.depth / 10)} cm further)` : ""}` }]),
                { value: "custom", label: "Other…", description: "Further away by a distance you set" },
              ]}
              onChange={(mouth) => set({ mouth })}
            />
            {d.mouth === "custom" && <Num label="Extra" q="len" value={d.mouthDistance_cm} min={0} title="How much further the mouth is from the listener than the driver (with SPL from radiated power: how far apart they are, as Hornresp's Acoustic Path Length)" onChange={(mouthDistance_cm) => set({ mouthDistance_cm })} />}
          </div>

          {d.sections.map((s, i) => (
            <SectionEditor key={i} s={s} index={i} canRemove={d.sections.length > 1} onChange={(x) => setSection(i, x)} onRemove={() => set({ sections: d.sections.filter((_, k) => k !== i) })} />
          ))}
          {d.sections.length < MAX_SECTIONS && (
            <ActionRow>
              <Button size="sm" variant="ghost" icon="plus" onClick={addSection}>
                Split into another section
              </Button>
            </ActionRow>
          )}

          <div>
            <Fixed label="Length" unit="cm" value={f1(L)} title="Total length along the centre of the line" />
            <Fixed
              label="Volume"
              unit="L"
              value={f1(volume - p.driverDisp_l)}
              title={`Inside volume ${f1(volume)} L${horn ? " (horn and both chambers)" : ""}, less ${f1(p.driverDisp_l)} L for the driver${p.drivers > 1 ? "s" : ""} (port excluded)`}
            />
            {!horn && (
              <Num
                label="Fb"
                unit="Hz"
                value={p.fb === null ? 0 : Math.round(p.fb * 10) / 10}
                zeroText="–"
                min={5}
                commit="done"
                help="Tuning: the impedance dip between the first two peaks. Type the tuning you want and the line is rescaled for it (driver, tap and sections follow); a ported line sizes its port instead."
                onChange={(x) => x > 0 && tune(d, x)}
              />
            )}
          </div>
          {horn && (
            <Stack gap="2">
              <Num label="Cutoff" unit="Hz" value={d.targetFb} min={5} title="Flare cutoff of the exponential horn" onChange={(targetFb) => set({ targetFb })} />
              <ActionRow align="end">
                <Button
                  size="sm"
                  disabled={!p.driver}
                  title="Redesign the horn for this cutoff: throat ½ cone area, mouth and length for the cutoff, chambers from the driver"
                  onClick={() => p.driver && set({ ...frontHorn(d, p.driver, p.drivers, d.targetFb, p.driverCutout_mm), name: d.name })}
                >
                  <Sparkle />
                  Size the horn
                </Button>
              </ActionRow>
            </Stack>
          )}
          <Stack gap="2">
            <div className="line-tools">
              <Button
                ref={compareBtn}
                size="sm"
                disabled={!p.driver || working}
                onClick={() => {
                  compare();
                  setCmpOpen(true);
                }}
                title="Make every preset for this driver, tune it and compare size, bass, smoothness, excursion and mouth speed at this power"
              >
                Compare types
              </Button>
              {!horn && (
                <Menu
                  label="Find best line"
                  variant="secondary"
                  align="end"
                  disabled={!p.driver || best?.busy}
                  items={[
                    { label: "Smoothest", description: "Driver position and stuffing for the smoothest response (keeping the bass), then the length retuned", onSelect: () => findBest("smooth") },
                    { label: "Deepest", description: "Driver position and stuffing for the deepest bass (keeping it fairly smooth), then the length retuned", onSelect: () => findBest("deep") },
                  ]}
                />
              )}
            </div>
          </Stack>
          {!horn && (
            <Stack gap="2">
              {best?.busy && <JobProgress label="Trying driver positions and stuffing" done={best.done ?? 0} total={best.total ?? 0} onStop={stopBest} stopTitle="Stop" />}
              {best && !best.busy && !best.result && <Notice tone="warn">No combination gave a usable response for this line.</Notice>}
              {best?.result && (
                <Frame className="line-best-result">
                  <Stack gap="2">
                    <Subheading
                      level={4}
                      action={
                        <Button size="sm" variant="secondary" onClick={() => useBest(best.result!)}>
                          Use it
                        </Button>
                      }
                    >
                      {best.result.better ? (best.goal === "smooth" ? "Smoothest line" : "Deepest line") : `Already about as ${best.goal === "smooth" ? "smooth" : "deep"} as these settings allow.`}
                    </Subheading>
                    <div>
                      {best.result.driverText !== null && <Readout label="Driver" value={best.result.driverText} />}
                      <Readout label="Stuffing" value={best.result.stuffingText} />
                      <Readout label="F3" value={`${f1(best.result.score.f3)} Hz`} note={best.result.before ? `now ${f1(best.result.before.f3)}` : undefined} />
                      <Readout label="Ripple" value={`${f1(best.result.score.ripple)} dB`} note={best.result.before ? `now ${f1(best.result.before.ripple)}` : undefined} />
                    </div>
                    <Hint>
                      {best.result.tried} tried. The length is retuned to {d.targetFb} Hz when used.
                    </Hint>
                  </Stack>
                </Frame>
              )}
            </Stack>
          )}
          {msg && <Notice tone="warn">{msg}</Notice>}
          <CompareTypesWindow
            open={cmpOpen && cmp !== null}
            rows={cmp?.rows ?? []}
            done={cmp?.done ?? false}
            progressLabel={`Sizing and tuning ${SHOWN_PRESETS[cmp?.rows.length ?? 0]?.label ?? "the types"}`}
            tried={cmp?.tried}
            total={cmp?.total}
            portLimit={p.portLimit}
            onStop={stopCompare}
            onApply={(r) => {
              useRow(r);
              closeCmp();
            }}
            onClose={closeCmp}
          />
          {notes.map((n) => (n.warn ? <Notice key={n.text} tone="warn">{n.text}</Notice> : <Hint key={n.text}>{n.text}</Hint>))}
          <HelpText
            text={`Simulated as a one-dimensional duct, like Hornresp: lengths along the centre of the ${horn ? "horn" : "line"}; bends are not modelled. Stuffing is the least certain part of any line simulation; treat its effect as a guide. Checked against Hornresp (SPL, impedance, excursion, air speed). ${!horn ? `A plain quarter wave of this length would be ${(C / ((4 * Math.max(L, 1)) / 100)).toFixed(0)} Hz.` : ""}`.trim()}
          />
        </Stack>
      </div>
      <Section
        icon="box"
        title="Fold it into a box"
        value={fold ? `${Math.round(fold.outside.width / 10)} × ${Math.round(fold.outside.height / 10)} × ${Math.round(fold.outside.depth / 10)} cm` : undefined}
        // Checks works these out from the project (checksBuild lineFoldIssues, #900); here their markers (#1345 item 38).
        markBefore={foldRows.length ? foldRows.map((k) => <IssueMark key={k} id={`line_fold:${lineId}:${k}`} />) : undefined}
      >
        <div className="fold-row">
          <FoldDrawing d={d} wall_mm={p.wall_mm} driverCutout={cutout} />
          <Stack gap="2">
            <div>
              <Num label="Inside width" q="len" value={d.fold.width_cm} min={1} title="Width of the line inside (the box's inside width)" onChange={(width_cm) => set({ fold: { ...d.fold, width_cm } })} />
              <Num label="Folds" value={d.fold.folds} min={0} title="Number of dividers (runs − 1)" onChange={(folds) => set({ fold: { ...d.fold, folds: Math.max(0, Math.min(8, Math.round(folds))) } })} />
            </div>
            {fold && (
              <Hint>
                Outside {Math.round(fold.outside.width / 10)} × {Math.round(fold.outside.height / 10)} × {Math.round(fold.outside.depth / 10)} cm (W × H × D), {p.wall_mm} mm walls · {fold.runs.length} run
                {fold.runs.length === 1 ? "" : "s"} · mouth on the {fold.mouth.panel} at the {fold.mouth.at}
                {fold.horn
                  ? ` · driver section on top: rear chamber ${Math.round(fold.horn.rear / 10)} cm and throat chamber ${Math.round(fold.horn.throat / 10)} cm tall, the driver on a motor board between them firing down`
                  : ""}
                . Panels, dividers and holes: Build → Cut list.
              </Hint>
            )}
            {fold?.tapLinedUp_mm !== undefined && Math.abs(fold.tapLinedUp_mm / 10 - d.tapAt_cm) >= 1 && (
              <ActionRow>
                <Button size="sm" onClick={() => set({ tapAt_cm: r1(fold.tapLinedUp_mm! / 10) })} title="Move the front tap so it's level with the rear across the divider the driver mounts on">
                  Line up the tap ({r1(fold.tapLinedUp_mm / 10)} cm)
                </Button>
              </ActionRow>
            )}
          </Stack>
        </div>
      </Section>
      <Section icon="air" title="Pressure and air speed inside">
        <LineProfileView d={d} driver={p.driver} sim={p.sim} fb={p.fb} portLimit={p.portLimit} rms={p.rms} />
      </Section>
      <HornrespPanel d={d} driver={p.driver} sim={p.sim} drivers={p.drivers} onDesign={(patch) => set(patch)} onImportDriver={p.onImportDriver} />
    </>
  );
}
