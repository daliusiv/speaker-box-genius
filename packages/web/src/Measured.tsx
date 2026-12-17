import { Suspense, useRef, useState, type CSSProperties } from "react";
import { levelMatch, parseCurve, resampleCurve, thinCurve, type CurveKind } from "@sbg/engine";
import { Button, Card, FieldRow, FileButton, InlineText, Menu, MenuSelect, NumberField } from "./ui/index.ts";
import { relRefOf } from "./chartProps.ts";
import { lazyChunk } from "./lazyChunk.ts";
import { ViewFallback } from "./ViewFallback.tsx";
import type { Series } from "./LogChart.tsx";
import type { Design } from "./sim.ts";
import { MAX_MEASURED, type MeasuredCurve } from "./state.ts";

import { MEASURED_COLORS } from "./palette.ts";

const TraceSheet = lazyChunk(() => import("./TraceSheet.tsx"));

export { MEASURED_COLORS };
const DASH = "7 3";

export const measuredColor = (all: MeasuredCurve[], id: string) => MEASURED_COLORS[Math.max(0, all.findIndex((m) => m.id === id)) % MEASURED_COLORS.length]!;

/** Band where a design is usually flat, for matching levels: 1.5–6 × F3, within 40–400 Hz. */
function matchBand(d: Design): [number, number] {
  const f3 = d.result.summary.f3 ?? 40;
  return [Math.max(40, 1.5 * f3), Math.min(400, Math.max(80, 6 * f3))];
}

/**
 * Chart series for the measured curves of one kind, on the charts' frequency grid.
 * Relative SPL view: each response shares the 0 dB of the design it was matched to (or
 * the first design's).
 */
export function measuredSeries(all: MeasuredCurve[], kind: CurveKind, freq: Float64Array, designs: Design[], relative = false): Series[] {
  return all
    .filter((m) => m.on && m.kind === kind)
    .map((m) => {
      const y = resampleCurve(m, freq);
      if (kind === "spl") {
        const ref = relative ? ((() => { const d = designs.find((x) => x.design.id === m.matchTo) ?? designs[0]; return d ? relRefOf(d.result) : 0; })()) : 0;
        for (let i = 0; i < y.length; i++) y[i] = y[i]! + m.offset_db - ref;
      }
      return { label: `${m.name} (measured)`, color: measuredColor(all, m.id), dash: DASH, y, noRank: true };
    });
}

/** A measurement file as a curve to add to the others (thinned to 1/24 octave, 5 Hz–2 kHz); throws with the reason. */
export async function readMeasured(file: File, kind: CurveKind, all: MeasuredCurve[]): Promise<MeasuredCurve> {
  if (all.length >= MAX_MEASURED) throw new Error(`at most ${MAX_MEASURED} measurements`);
  const text = new TextDecoder("latin1").decode(await file.arrayBuffer());
  const c = thinCurve(parseCurve(text, kind), 24, 5, 2000);
  if (c.f.length < 2) throw new Error("no points between 5 Hz and 2 kHz");
  const used = new Set(all.map((m) => m.id));
  let n = 1;
  while (used.has(`m${n}`)) n++;
  return { id: `m${n}`, name: file.name.replace(/\.[^.]+$/, "").slice(0, 40), kind, on: true, f: c.f, v: c.v, offset_db: 0, matchTo: "" };
}

/** Level a response to a design (in its usual flat band), or why it can't be. */
function matchTo(m: MeasuredCurve, designs: Design[], designId: string): MeasuredCurve | string {
  const d = designs.find((x) => x.design.id === designId);
  if (!d) return m;
  const [lo, hi] = matchBand(d);
  const off = levelMatch(m, d.result.freq, d.result.spl, lo, hi);
  if (off === null) return `${m.name} doesn't cover ${Math.round(lo)}–${Math.round(hi)} Hz, where ${d.label} is matched: set the level by hand.`;
  return { ...m, offset_db: off, matchTo: designId };
}

/** Add a measurement file to the list (a response starts level-matched to the first design); throws with the reason. */
export async function addMeasured(file: File, kind: CurveKind, all: MeasuredCurve[], designs: Design[]): Promise<{ list: MeasuredCurve[]; message: string }> {
  let m = await readMeasured(file, kind, all);
  let note = "";
  if (kind === "spl" && designs[0]) {
    // Measurements are rarely calibrated: start level-matched to the first design.
    const r = matchTo(m, designs, designs[0].design.id);
    if (typeof r === "string") note = ` ${r}`;
    else m = r;
  }
  return { list: [...all, m], message: `Added ${file.name}.${note}` };
}

const MATCH_HELP =
  "Sets the measurement's level so it averages the same as the design where the design is usually flat (1.5–6 × its F3), so you compare shape, not loudness. " +
  "Ground-plane and far-field measurements compare directly; near-field cone and port measurements must be summed first (REW, VituixCAD), and in-room ones include the room.";

export function MeasuredCard(p: { measured: MeasuredCurve[]; designs: Design[]; onChange: (m: MeasuredCurve[]) => void }) {
  const [msg, setMsg] = useState("");
  const [tracing, setTracing] = useState(false);
  const pickSpl = useRef<{ open: () => void }>(null);
  const pickZma = useRef<{ open: () => void }>(null);
  const all = p.measured;
  const full = all.length >= MAX_MEASURED;
  const set = (id: string, patch: Partial<MeasuredCurve>) => p.onChange(all.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const match = (m: MeasuredCurve, designId: string) => matchTo(m, p.designs, designId);

  const add = async (file: File, kind: CurveKind) => {
    try {
      const r = await addMeasured(file, kind, all, p.designs);
      p.onChange(r.list);
      setMsg(r.message);
    } catch (e) {
      setMsg(`${file.name}: ${(e as Error).message}.`);
    }
  };

  const addMenu = (
    <Menu
      label="Add"
      icon="plus"
      variant="ghost"
      align="end"
      className="measured-add"
      ariaLabel="Add a measurement"
      disabled={full}
      items={[
        { label: "Response (.frd)", onSelect: () => pickSpl.current?.open() },
        { label: "Impedance (.zma)", onSelect: () => pickZma.current?.open() },
        { label: "Trace a chart…", description: "Read a curve off a datasheet chart (PDF or picture)", onSelect: () => setTracing(true) },
      ]}
    />
  );

  return (
    <Card title="Measured" actions={addMenu}>
      {/* The menu's file pickers: opened from its items, never shown. */}
      <span className="sr-only" aria-hidden="true">
        <FileButton accept=".frd,.txt,.csv" openRef={pickSpl} onFile={(f) => void add(f, "spl")}>
          Response
        </FileButton>
        <FileButton accept=".zma,.txt,.csv,.dat" openRef={pickZma} onFile={(f) => void add(f, "impedance")}>
          Impedance
        </FileButton>
      </span>
      <p className="hint">Your measurements (REW, ARTA, DATS, VituixCAD…) on the charts, dashed. They travel with the share link (1/24 octave, up to 2 kHz).</p>
      {tracing && (
        <ViewFallback>
        <Suspense fallback={null}>
          <TraceSheet
            open
            onClose={() => setTracing(false)}
            title="Trace a datasheet chart"
            driverName="Datasheet"
            curves={["spl", "impedance"]}
            use="overlay"
            onUse={(files) => {
              setTracing(false);
              // One after another: each add sees the list with the one before.
              void files.reduce(
                (prev, f) => prev.then((list) => addMeasured(new File([f.text], f.name), f.kind === "frd" ? "spl" : "impedance", list, p.designs).then((r) => (p.onChange(r.list), setMsg(r.message), r.list))),
                Promise.resolve(all),
              ).catch((e) => setMsg(`${(e as Error).message}.`));
            }}
          />
        </Suspense>
        </ViewFallback>
      )}
      {msg && (
        <p className="hint" role="status">
          {msg}
        </p>
      )}
      {all.map((m) => (
        <div key={m.id} className="measured-row">
          <div className="measured-head">
            <span className="swatch dashed" style={{ "--swatch-color": measuredColor(all, m.id) } as CSSProperties} aria-hidden="true" />
            <div className="measured-name">
              <InlineText value={m.name} aria-label="Measurement name" maxLength={40} onChange={(e) => set(m.id, { name: e.currentTarget.value })} />
              <span className="measured-kind">{m.kind === "spl" ? "Response" : "Impedance"}</span>
            </div>
            <Button
              variant="ghost"
              icon={m.on ? "eye" : "eyeOff"}
              label={`Show ${m.name} on the charts`}
              title={m.on ? "Showing on the charts: click to hide" : "Hidden from the charts: click to show"}
              aria-pressed={m.on}
              onClick={() => set(m.id, { on: !m.on })}
            />
            <Button variant="ghost" icon="close" label={`Remove ${m.name}`} onClick={() => p.onChange(all.filter((x) => x.id !== m.id))} />
          </div>
          {m.kind === "spl" && (
            <>
              <FieldRow label="Level" help="Added to the measurement in dB (uncalibrated measurements need this).">
                {(id) => <NumberField id={id} value={m.offset_db} unit="dB" onChange={(offset_db) => set(m.id, { offset_db: offset_db ?? 0 })} />}
              </FieldRow>
              {p.designs.length > 0 && (
                <FieldRow label="Match to" help={MATCH_HELP}>
                  {(id) => (
                    <MenuSelect<string>
                      id={id}
                      label="Match to"
                      helpOptions={false}
                      value={p.designs.some((d) => d.design.id === m.matchTo) ? m.matchTo : ""}
                      options={[{ value: "", label: "—" }, ...p.designs.map((d) => ({ value: d.design.id, label: d.label }))]}
                      onChange={(id) => {
                        if (!id) return set(m.id, { matchTo: "" });
                        const r = match(m, id);
                        if (typeof r === "string") setMsg(r);
                        else {
                          setMsg("");
                          p.onChange(all.map((x) => (x.id === m.id ? r : x)));
                        }
                      }}
                    />
                  )}
                </FieldRow>
              )}
            </>
          )}
        </div>
      ))}
    </Card>
  );
}
