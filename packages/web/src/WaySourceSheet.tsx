import { defaultSpliceHz, impedanceWarnings, parseCurve, responseWarnings, warningText, type Curve } from "@sbg/engine";
import { Suspense, useEffect, useState } from "react";
import { WayBadge } from "./AddWaySheet.tsx";
import { fileId, putFiles } from "./fileStore.ts";
import { loadDriver, type LoadedDriver } from "./library.ts";
import { DEFAULT_SOURCE, type OffAxisSource, type WaySource, type WayXo } from "./speaker.ts";
import type { AppState } from "./state.ts";
import { curvesFromZip, responsesFromZip, type ZipPick } from "./zipCurves.ts";
import { polarRows, rowsReady, type PolarRow } from "./polarImport.ts";
import { Button, ButtonLink, Chip, FieldRow, FileButton, Hint, Notice, MenuSelect, NumberField, RadioCards, Sheet, Switch } from "./ui/index.ts";
import type { TracedFile } from "./TraceSheet.tsx";
import { isTraced } from "./traceSource.ts";
import { lazyChunk } from "./lazyChunk.ts";
import { ViewFallback } from "./ViewFallback.tsx";

const TraceSheet = lazyChunk(() => import("./TraceSheet.tsx"));


/** A file loaded in this sheet, not yet in the project. */
export interface LoadedFile {
  id: string;
  name: string;
  kind: "frd" | "zma";
  curve: Curve;
}

type On = "half" | "iec" | "speaker" | "box";

/**
 * A way's response data: simulated from its box (joined to the maker's FRD above a splice), the
 * maker's files, or the user's own measurements; what the FRD was measured on, and its timing.
 */
export function WaySourceSheet(props: {
  open: boolean;
  onClose: () => void;
  way: WayXo;
  name: string;
  /** The way's view (its driver, for the default splice and the maker's links). */
  view: AppState;
  /** The project's files (names for ids; `db` for the database's traced curves). */
  files: Record<string, { name: string; kind: "frd" | "zma"; db?: string }>;
  onUse: (source: WaySource, added: LoadedFile[]) => void;
  /** The driver has traced datasheet curves the way isn't using: put them back (#1085). */
  onUseCurves?: () => void;
  /** Open straight on the datasheet tracer. */
  trace?: boolean;
}) {
  const [src, setSrc] = useState<WaySource>(props.way.source);
  // The datasheet's curves while Measured is picked, to put back on leaving it.
  const [kept, setKept] = useState<{ frd: string | null; zma: string | null } | null>(null);
  const [added, setAdded] = useState<LoadedFile[]>([]);
  const [warn, setWarn] = useState<string[]>([]);
  const [driver, setDriver] = useState<LoadedDriver | null>(null);
  /** A polar set being checked before it goes in (null: the sheet's own page). */
  const [review, setReview] = useState<{ kind: OffAxisSource["kind"]; rows: PolarRow[]; skipped: string[]; from: string } | null>(null);
  const [mirror, setMirror] = useState(true);
  const [polarOn, setPolarOn] = useState<OffAxisSource["measuredOn"]>("speaker");
  const [tracing, setTracing] = useState(!!props.trace);
  useEffect(() => {
    if (!props.open) return;
    setReview(null);
    setSrc(props.way.source);
    setKept(null);
    setAdded([]);
    setWarn([]);
    setTracing(false);
    const id = props.view.driverOrigin;
    if (id) loadDriver(id).then(setDriver, () => setDriver(null));
    else setDriver(null);
  }, [props.open]);

  const sd = props.view.ts.sd_cm2;
  const ka = sd ? Math.round(defaultSpliceHz(sd)) : null;
  const nameOf = (id: string | null) => (id ? (added.find((a) => a.id === id)?.name ?? props.files[id]?.name ?? "a file") : null);
  /** A file picked for one slot; a maker's .zip fills both slots from what it holds. */
  const pickFile = async (f: File, kind: "frd" | "zma") => {
    if (!/\.zip$/i.test(f.name)) return void (await load(f.name, await f.text(), kind));
    let z: ZipPick;
    try {
      z = curvesFromZip(new Uint8Array(await f.arrayBuffer()));
    } catch {
      return setWarn([`${f.name}: couldn't open this ZIP. Unzip it and load the .frd and .zma.`]);
    }
    if (!z.frd && !z.zma) return setWarn([`${f.name}: no .frd or .zma inside.`]);
    const notes: string[] = [];
    if (z.frd) notes.push(...(await load(z.frd.name, z.frd.text, "frd")));
    if (z.zma) notes.push(...(await load(z.zma.name, z.zma.text, "zma")));
    if (z.others.length) notes.push(`${f.name}: used ${z.frd!.name} as the on-axis response; left out ${z.others.slice(0, 3).join(", ")}${z.others.length > 3 ? ` and ${z.others.length - 3} more` : ""}.`);
    setWarn(notes);
  };
  /** Loads one file's text into a slot; returns its warnings (also shown). */
  const load = async (name: string, text: string, kind: "frd" | "zma"): Promise<string[]> => {
    let curve: Curve;
    try {
      curve = parseCurve(text, kind === "frd" ? "spl" : "impedance", 10, { phase: true });
    } catch (e) {
      const w = [`${name}: ${(e as Error).message}.`];
      setWarn(w);
      return w;
    }
    const id = await fileId(text);
    await putFiles({ [id]: text });
    setAdded((a) => [...a.filter((x) => x.id !== id), { id, name, kind, curve }]);
    const w = (kind === "frd" ? responseWarnings(curve) : impedanceWarnings(curve)).map((x) => `${name}: ${warningText(x, kind === "frd" ? "response" : "impedance")}`);
    setWarn(w);
    setSrc((s) => ({
      ...s,
      [kind]: id,
      // A response with phase: its own phase on the driver's axis (makers' files, VituixCAD's way), or timed
      // on the listening axis when it was measured on this speaker; without phase, minimum phase.
      // A traced file's phase is minimum phase, made here.
      ...(kind === "frd" && s.kind !== "sim" ? { phase: !curve.phase || isTraced(name) ? "minimum" : s.measuredOn === "speaker" ? "timed" : "file" } : {}),
    }));
    return w;
  };
  /** The tracer's files go into the slots like loaded ones. */
  const takeTraced = async (files: TracedFile[]) => {
    setTracing(false);
    const notes: string[] = [];
    for (const f of files) notes.push(...(await load(f.name, f.text, f.kind)));
    setWarn(notes);
  };
  /** Off-axis files picked (several, or a .zip): read their names, then check them in the review. */
  const pickSet = async (fs: File[], kind: OffAxisSource["kind"]) => {
    const files: { name: string; text: string }[] = [];
    const skipped: string[] = [];
    for (const f of fs) {
      if (/\.zip$/i.test(f.name)) {
        try {
          const z = responsesFromZip(new Uint8Array(await f.arrayBuffer()));
          files.push(...z.responses);
          skipped.push(...z.skipped.map((n) => `${n}: an impedance file`));
        } catch {
          skipped.push(`${f.name}: couldn't open this ZIP`);
        }
      } else files.push({ name: f.name, text: await f.text() });
    }
    const r = await polarRows(files, kind === "maker" ? "hor" : null);
    // Horizontal first, then vertical, each from −180° up (rows without a plane or angle last).
    const order = (x: PolarRow) => (x.plane === null || x.deg === null ? 1e6 : (x.plane === "ver" ? 1000 : 0) + x.deg);
    setReview({ kind, rows: [...r.rows].sort((a, b) => order(a) - order(b)), skipped: [...skipped, ...r.skipped], from: fs.length === 1 ? `${fs[0]!.name} · ` : "" });
  };
  const loadSet = async () => {
    if (!review) return;
    await putFiles(Object.fromEntries(review.rows.map((r) => [r.id, r.text])));
    setAdded((a) => [...a.filter((x) => !review.rows.some((r) => r.id === x.id)), ...review.rows.map((r) => ({ id: r.id, name: r.name, kind: "frd" as const, curve: r.curve }))]);
    setSrc((s) => ({ ...s, offAxis: { kind: review.kind, files: review.rows.map((r) => ({ id: r.id, plane: r.plane!, deg: Math.round(r.deg!) })), mirror, measuredOn: polarOn } }));
    setReview(null);
  };
  const oa = src.offAxis;
  const oaKind: "sim" | OffAxisSource["kind"] = oa?.kind ?? "sim";
  const [wantKind, setWantKind] = useState<"sim" | OffAxisSource["kind"]>(oaKind);
  useEffect(() => setWantKind(props.way.source.offAxis?.kind ?? "sim"), [props.open, props.way.source.offAxis?.kind]);
  const isDb = (id: string | null | undefined) => !!id && !!props.files[id]?.db && !added.some((a) => a.id === id);
  const oaDb = !!oa && oa.kind === "maker" && oa.files.every((f) => isDb(f.id));
  const angles = (o: OffAxisSource) => {
    const hor = o.files.filter((f) => f.plane === "hor").map((f) => `${f.deg}°`);
    const ver = o.files.filter((f) => f.plane === "ver").map((f) => `${f.deg}°`);
    const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0]);
    return [hor.length ? `${list(hor)}, horizontal` : "", ver.length ? `${list(ver)}, vertical` : ""].filter(Boolean).join("; ");
  };
  const oaCount = oa && oaDb ? `From the datasheet: ${angles(oa)}` : oa ? `${oa.files.length} files · horizontal ${oa.files.filter((f) => f.plane === "hor").length}, vertical ${oa.files.filter((f) => f.plane === "ver").length}${oa.kind === "polar" ? ` · measured on ${oa.measuredOn === "speaker" ? "this speaker" : "half space"}` : ""}` : null;

  if (review) {
    const ready = rowsReady(review.rows);
    const shown = review.rows.length > 12 ? [...review.rows.slice(0, 6), null, ...review.rows.slice(-4)] : review.rows;
    const setRow = (id: string, patch: Partial<PolarRow>) => setReview((r) => r && { ...r, rows: r.rows.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    return (
      <Sheet
        open={props.open}
        onClose={() => setReview(null)}
        title={`${props.name} · ${review.kind === "polar" ? "polar set" : "maker's angles"}`}
        className="way-source"
        footer={
          <>
            <p className="hint">
              {review.rows.length} responses{ready.missing ? `: ${ready.missing} still need a plane or angle` : ""}
              {ready.duplicate ? `; ${ready.duplicate} share a plane and angle` : ""}
              {review.skipped.length ? `. ${review.skipped.length} skipped.` : "."}
            </p>
            <span className="add-way-actions">
              <Button onClick={() => setReview(null)}>Cancel</Button>
              <Button variant="primary" disabled={!ready.ok} onClick={() => void loadSet()}>
                Load {review.rows.length} files
              </Button>
            </span>
          </>
        }
      >
        <p className="add-way-sub">
          <WayBadge role={props.way.role} /> {review.from}
          {review.rows.length} files
        </p>
        <p className="hint">Each file's plane and angle, read from its name. Fix anything wrong before loading.</p>
        <div className="way-source-files">
          {shown.map((r) =>
            r === null ? (
              <p key="more" className="hint">
                … {review.rows.length - 10} more, read from their names
              </p>
            ) : (
              <div key={r.id} className="way-source-file polar-row">
                <span>
                  <b>{r.name}</b>
                  <small>{r.plane && r.deg !== null ? "From the name" : r.plane ? "The name has no angle: type it" : "The name has no plane: choose one"}</small>
                </span>
                <div className="polar-row-fields">
                  <MenuSelect<"hor" | "ver" | ""> label={`${r.name}: plane`} helpOptions={false} placeholder="Plane?" value={r.plane ?? ""} options={[{ value: "hor", label: "Horizontal" }, { value: "ver", label: "Vertical" }]} onChange={(v) => v && setRow(r.id, { plane: v })} />
                  <NumberField aria-label={`${r.name}: angle`} value={r.deg ?? undefined} unit="°" onChange={(v) => setRow(r.id, { deg: v === undefined || Math.abs(v) > 180 ? null : v })} />
                </div>
              </div>
            ),
          )}
          {review.skipped.map((w) => (
            <div key={w} className="way-source-file">
              <span>
                <b>{w.split(":")[0]}</b>
                <small>Skipped:{w.slice(w.indexOf(":") + 1)}</small>
              </span>
            </div>
          ))}
        </div>
        {review.kind === "polar" && (
          <>
            <FieldRow label="Missing angles" help="A symmetric driver: an angle that's only measured on one side is used for the other side too.">
              {(id) => <Switch id={id} checked={mirror} onChange={setMirror} />}
            </FieldRow>
            <p className="hint">Mirror the other side (a symmetric driver).</p>
            <FieldRow label="Measured on" help="This speaker: the files already have the cabinet's edges, so the cabinet model isn't added again. Half space: measured on a large baffle; this cabinet's edges are added.">
              {(id) => (
                <MenuSelect
                  id={id}
                  label="Measured on"
                  helpOptions={false}
                  value={polarOn}
                  options={[
                    { value: "speaker", label: "This speaker", short: "Speaker", description: "The files already have the cabinet's edges" },
                    { value: "half", label: "Half space", description: "Measured on a large baffle: this cabinet's edges are added" },
                  ]}
                  onChange={(v) => setPolarOn(v as OffAxisSource["measuredOn"])}
                />
              )}
            </FieldRow>
          </>
        )}
      </Sheet>
    );
  }

  const on: On = typeof src.measuredOn === "object" ? "box" : src.measuredOn;
  const box = typeof src.measuredOn === "object" ? src.measuredOn : { box_w_cm: 20, box_h_cm: 30 };
  const fileKind = src.kind !== "sim";
  const ready = !fileKind || !!src.frd;
  const makerLinks = (driver?.files ?? []).slice(0, 4);
  // The model alone ("SB26ST-C000-5"): the brand is on the line above.
  const full = props.view.driverName.trim() || "driver";
  const model = driver?.brand && full.startsWith(`${driver.brand} `) ? full.slice(driver.brand.length + 1) : full;
  const page = driver?.traced?.page;
  const tracedFrom = `Traced from the ${model} datasheet${page ? `, page ${page}` : ""}`;
  const dbFrd = isDb(src.frd);
  const dbZma = isDb(src.zma);
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={`${props.name} · response data`}
      className="way-source"
      footer={
        <>
          <p className="hint">The way's crossover parts stay as they are.</p>
          <span className="add-way-actions">
            <Button onClick={props.onClose}>Cancel</Button>
            <Button variant="primary" disabled={!ready} onClick={() => props.onUse(src, added)}>
              Use this
            </Button>
          </span>
        </>
      }
    >
      <p className="add-way-sub">
        <WayBadge role={props.way.role} /> {props.view.driverName.trim() || "Driver"}
      </p>
      <RadioCards
        legend="Response data"
        value={src.kind}
        options={[
          { value: "sim", title: "Simulated", description: "From this way's box, joined to the datasheet curve above the splice" },
          { value: "datasheet", title: "Datasheet", description: "Curves traced from the maker's datasheet, or the maker's FRD and ZMA files" },
          { value: "measured", title: "Measured", description: "Your own measurements of this driver" },
        ]}
        onChange={(k) => {
          const s = src;
          // Measured starts empty (#1253 item 3, T-058): the datasheet's curves stay with Datasheet
          // and Simulated, and come back on switching back to them.
          if (k === "measured" && s.kind !== "measured") {
            const db = { frd: isDb(s.frd) ? s.frd : null, zma: isDb(s.zma) ? s.zma : null };
            if (db.frd || db.zma) setKept(db);
            setSrc({ ...s, kind: k, measuredOn: "speaker", frd: db.frd ? null : s.frd, zma: db.zma ? null : s.zma });
          } else if (k !== "measured" && s.kind === "measured" && kept) setSrc({ ...s, kind: k, frd: s.frd ?? kept.frd, zma: s.zma ?? kept.zma });
          else setSrc({ ...s, kind: k });
        }}
      />

      {src.kind === "sim" && (
        <FieldRow label="Splice" help={`Where the box model hands over to the FRD. Default ka ≈ 1${ka ? ` (${ka} Hz for this cone)` : ""}: above it the model doesn't know the cone's breakup or beaming.`}>
          {(id) => <NumberField id={id} value={src.splice_hz ?? undefined} placeholder={ka ? String(ka) : "–"} unit="Hz" positive onChange={(v) => setSrc((s) => ({ ...s, splice_hz: v ?? null }))} />}
        </FieldRow>
      )}

      <div className="way-source-files">
        <span className="add-way-label">{src.kind === "sim" ? "Datasheet curve above the splice" : dbFrd || dbZma ? "Datasheet curves" : "Files"}</span>
        <div className="way-source-file">
          <span>
            <b>Response (FRD)</b>
            <small>{dbFrd ? tracedFrom : (nameOf(src.frd) ?? (src.kind === "sim" ? "None: the box model alone above the splice" : "Needed"))}</small>
            {isTraced(nameOf(src.frd)) && <Chip tone="warn">Traced · approximate</Chip>}
          </span>
          {isTraced(nameOf(src.frd)) && !dbFrd ? (
            <Button onClick={() => setTracing(true)}>Retrace…</Button>
          ) : (
            <FileButton accept=".frd,.txt,.csv,.zip" onFile={(f) => void pickFile(f, "frd")}>
              {src.frd ? "Replace…" : "Load FRD…"}
            </FileButton>
          )}
        </div>
        <div className="way-source-file">
          <span>
            <b>Impedance (ZMA)</b>
            <small>{dbZma ? (dbFrd ? "Traced from the same datasheet" : tracedFrom) : (nameOf(src.zma) ?? (src.kind === "sim" ? "From the box simulation" : "Optional: without it the network sees a resistor"))}</small>
            {isTraced(nameOf(src.zma)) && <Chip tone="warn">Traced · approximate</Chip>}
          </span>
          <FileButton accept=".zma,.txt,.csv,.zip" onFile={(f) => void pickFile(f, "zma")}>
            {src.zma ? "Replace…" : "Load ZMA…"}
          </FileButton>
        </div>
        {(dbFrd || dbZma) && (
          <Hint>
            Loaded with the driver.{" "}
            {driver?.traced?.url && (
              <ButtonLink href={driver.traced.url} target="_blank" rel="noreferrer" icon="external">
                Datasheet
              </ButtonLink>
            )}
          </Hint>
        )}
        {props.onUseCurves && !dbFrd && (
          <Hint>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                props.onUseCurves!();
                props.onClose();
              }}
            >
              Use the datasheet curves again
            </Button>
          </Hint>
        )}
        {src.kind !== "measured" && !isTraced(nameOf(src.frd)) && !props.onUseCurves && (
          <div className="way-source-file">
            <span>
              <b>No files from the maker?</b>
              <small>Trace {src.kind === "sim" ? "the response" : "both curves"} from the datasheet: PDF, image or a pasted screenshot</small>
            </span>
            <Button onClick={() => setTracing(true)}>Trace…</Button>
          </div>
        )}
        {makerLinks.length > 0 && (
          <p className="hint">
            Find them at the maker:{" "}
            {makerLinks.map((m, i) => (
              <ButtonLink key={i} href={m.url} target="_blank" rel="noreferrer" icon="external">
                {m.kind === "zip" ? "FRD + ZMA (zip)" : m.kind.toUpperCase()}
              </ButtonLink>
            ))}
            {makerLinks.some((m) => m.measured_on) && ` Measured on ${makerLinks.find((m) => m.measured_on)!.measured_on!.replace("-", " ")}.`}
          </p>
        )}
      </div>
      {warn.map((w) => (
        <Notice key={w} tone="warn">
          {w}
        </Notice>
      ))}
      {(isTraced(nameOf(src.frd)) || isTraced(nameOf(src.zma))) && (
        <Notice tone="info">Traced from the datasheet: phase is minimum phase. Swap in the maker's files or your own measurements when you have them.</Notice>
      )}
      {!!src.frd && !dbFrd && !isTraced(nameOf(src.frd)) && oaDb && <Notice tone="info">Response and impedance from your files. Off-axis still comes from the datasheet curves.</Notice>}

      {src.frd && (
        <>
          <FieldRow label="Measured on" help="What the FRD was measured on: its baffle is taken out before this speaker's baffle goes on (except “This speaker”, which already has it).">
            {(id) => (
              <MenuSelect
                id={id}
                label="Measured on"
                helpOptions={false}
                value={on}
                options={[
                  { value: "half", label: "Half space" },
                  { value: "iec", label: "IEC baffle" },
                  { value: "box", label: "A test box" },
                  { value: "speaker", label: "This speaker" },
                ]}
                onChange={(v) => setSrc((s) => ({ ...s, measuredOn: v === "box" ? box : v }))}
              />
            )}
          </FieldRow>
          {on === "box" && (
            <>
              <FieldRow label="Test box width">{(id) => <NumberField id={id} value={box.box_w_cm} unit="cm" positive onChange={(v) => v && setSrc((s) => ({ ...s, measuredOn: { ...box, box_w_cm: v } }))} />}</FieldRow>
              <FieldRow label="Test box height">{(id) => <NumberField id={id} value={box.box_h_cm} unit="cm" positive onChange={(v) => v && setSrc((s) => ({ ...s, measuredOn: { ...box, box_h_cm: v } }))} />}</FieldRow>
            </>
          )}
          {fileKind && (
            <FieldRow label="Phase" help="From the file: the file's own phase, measured on the driver's own axis (makers' files; VituixCAD works this way); the Layout places the driver. Timed on the listening axis: measured on this speaker from one mic position, so the phase has the time of flight and the Layout isn't added. Minimum: worked out from the level, and the Layout offset applies.">
              {(id) => (
                <MenuSelect
                  id={id}
                  label="Phase"
                  helpOptions={false}
                  value={src.phase}
                  options={[
                    { value: "file", label: "From the file" },
                    { value: "timed", label: "Timed on the listening axis" },
                    { value: "minimum", label: "Minimum phase" },
                  ]}
                  onChange={(v) => setSrc((s) => ({ ...s, phase: v }))}
                />
              )}
            </FieldRow>
          )}
        </>
      )}
      <RadioCards
        legend="Off-axis data"
        variant="card"
        value={wantKind}
        options={[
          { value: "sim", title: "Simulated", description: "A piston the size of the cone on this cabinet: edges, sides and back included" },
          { value: "maker", title: "Maker's angles", description: "The maker's off-axis FRDs, kept as they are; other angles from a piston fitted to them" },
          { value: "polar", title: "Polar set", description: "Your measurements every 10°, horizontal and vertical: several files or a .zip" },
        ]}
        onChange={(k) => {
          setWantKind(k);
          setSrc((s) => {
            if (k === "sim") return { ...s, offAxis: undefined };
            return s.offAxis?.kind === k ? s : { ...s, offAxis: undefined };
          });
        }}
      />
      {wantKind !== "sim" && (
        <div className="way-source-files">
          <div className="way-source-file">
            <span>
              <b>{wantKind === "polar" ? "Polar set" : "Maker's angles"}</b>
              <small>{oa && oa.kind === wantKind ? oaCount : wantKind === "polar" ? "None yet: every 10° in both planes, named by angle" : "None yet: e.g. the maker's 0°, 30° and 60° files"}</small>
              {oaDb && wantKind === "maker" && <Chip tone="warn">Traced · approximate</Chip>}
            </span>
            <FileButton accept=".frd,.txt,.zip" multiple onFiles={(fs) => void pickSet(fs, wantKind)}>
              {oa && oa.kind === wantKind ? "Replace…" : "Load set…"}
            </FileButton>
          </div>
          <p className="hint">Below the splice the simulated box is used at every angle.</p>
        </div>
      )}
      {src.kind !== props.way.source.kind && props.way.source.kind !== DEFAULT_SOURCE.kind && <p className="hint">Undo takes you back to the previous source.</p>}
      {tracing && (
        <ViewFallback>
        <Suspense fallback={null}>
          <TraceSheet
            open
            onClose={() => setTracing(false)}
            title={`${props.name} · trace from datasheet`}
            driverName={props.view.driverName.trim() || props.name}
            curves={src.kind === "sim" ? ["spl"] : ["spl", "impedance"]}
            use="way-source"
            onUse={(files) => void takeTraced(files)}
          />
        </Suspense>
        </ViewFallback>
      )}
    </Sheet>
  );
}
