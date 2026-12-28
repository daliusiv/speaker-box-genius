import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { IssueLine } from "./Checks.tsx";
import { buildCutOf, cutForSpeakers, cutListIssues, defaultBuildWhat, driverHardwareLines, type CutPort } from "./buildCut.ts";
import { freecadMacro, layoutSheets, piecesOf, type CutList, type Layout } from "@sbg/engine";
import { Choose, Num, REPO } from "./components.tsx";
import { Icon } from "./Icon.tsx";
import { Card, FieldRow, Hint, InlineFields, InlineSep, Menu, MenuSelect, Notice, Split, DRAWING_MAX_PX, SPLIT_ASIDE_PX, SPLIT_AT, Stack, Subheading, type MenuItem } from "./ui/index.ts";
import { cutoutCells } from "./cutoutCells.ts";
import { prMountOf } from "./prMounting.ts";
import { isLayoutWarning } from "./layoutWarnings.ts";
import { foldDriverOf, prShape, shapeOfWay, useMechanics } from "./driverMechanics.ts";
import { offCabinetWays } from "./chamber.ts";
import type { DriverShape } from "@sbg/engine";
import { trackOnce } from "./telemetry.ts";
import { actingFactor, lineLength, lineSegmentsOf, linkedDesign, volumeFor, type Design } from "./sim.ts";
import { useUnits } from "./units.ts";
import { canonical, viewOf, wayName } from "./speaker.ts";
import { buildQty, encodeStateShort, type AppState, type DesignState, type LineDesign, type VentedDesign } from "./state.ts";
import { qrSvg } from "./qrDraw.ts";
import { FoldDrawing } from "./LineBody.tsx";
import { roundGrams, stuffFactor, stuffable, stuffingInstruction } from "./stuffing.ts";
import { downloadMacro, freecadFor, macroFileName, pairNote } from "./freecadExport.ts";
import { designProgram, headroomCell } from "./chartProps.ts";
import { fmtCrest, signalLabel, type SideHeadroom } from "./programSignal.ts";
import { useNotify } from "./notify.ts";
import { projectName } from "./formats/project.ts";
import { onlyInUse } from "./variants.ts";

const KIND: Record<DesignState["kind"], string> = { sealed: "Sealed", vented: "Ported", pr: "Passive radiator", bandpass: "Bandpass", line: "Transmission line", ib: "Infinite baffle", ob: "Open baffle" };


/** "18 1/4" style inches to the nearest 1/16. */
function inches(mm: number): string {
  const sixteenths = Math.round((mm / 25.4) * 16);
  const whole = Math.floor(sixteenths / 16);
  let n = sixteenths % 16;
  let d = 16;
  while (n > 0 && n % 2 === 0) {
    n /= 2;
    d /= 2;
  }
  return n === 0 ? `${whole}"` : whole === 0 ? `${n}/${d}"` : `${whole} ${n}/${d}"`;
}

/** Save & Export's Build items that run here (formats/build.ts). */
export type BuildExportId = "workshop-pack" | "cut-list" | "freecad";

/**
 * Build sheet for the box in the volume calculator: panels, holes, port and how it
 * all lays out on stock sheets, with a print view. Boxes and car wedges.
 */
export function BuildSheet(props: {
  state: AppState;
  designs: Design[];
  driverName: string;
  driverSd_cm2?: number;
  onChange: (v: AppState["volume"]) => void;
  /** A multi-way speaker's workshop pack: its pages (front and side, crossover, response) printed before the cut list. */
  pack?: () => HTMLElement | null;
  /** The layout warnings (fit, room, divider…), for Views (#996): their issue ids and the notes. */
  onLayout?: (x: { issues: string[]; notes: string[] }) => void;
  /** A phone: Export at the card's foot instead of its head. */
  phone?: boolean;
  /** What to build (a line's id, or "box") when App keeps it (buildCut.ts); else this card keeps its own. */
  what?: string;
  onWhat?: (what: string) => void;
  /** An export asked for from Save & Export (#1128): run once per `n`, as its Export menu item does; then `onRan`. */
  run?: { what: BuildExportId; n: number };
  onRan?: () => void;
}) {
  const s = props.state;
  const v = s.volume;
  const set = <K extends keyof AppState["volume"]>(k: K, val: AppState["volume"][K]) => props.onChange({ ...v, [k]: val });
  // The driver's sizes (#837): rear-mount cutout, recess, bolt holes, weight.
  const mech = useMechanics([s.driverOrigin]);
  // Every way's driver data (#998): their rear-mount cutouts and flush recesses on the front.
  const wayMech = useMechanics(canonical(s).speaker.ways.map((_, k) => viewOf(canonical(s), k).driverOrigin));
  const shape = shapeOfWay(s, s.driverOrigin ? mech.get(s.driverOrigin) : null);
  const rear = v.driverMount === "rear";
  const flush = !rear && v.driverFlush === true;
  const { system } = useUnits();
  const len = (mm: number) => (system === "imperial" ? inches(mm) : `${Math.round(mm)}`);
  const lenUnit = system === "imperial" ? "" : " mm";
  const d = linkedDesign(s);
  // What to build: the calculator's box, or one of the transmission lines folded into a box.
  const lines = s.designs.filter((x): x is LineDesign => x.kind === "line");
  // The speaker's woofer box is a line: build it by default (#874 D1); the calculator's box stays in the list.
  // App keeps the choice (#900: Checks reads the same cut list); on its own, this card does.
  const [ownWhat, setOwnWhat] = useState<string>(() => defaultBuildWhat(s));
  const what = props.what ?? ownWhat;
  const setWhat = props.onWhat ?? setOwnWhat;
  const notify = useNotify();
  const [macroMsg, setMacroMsg] = useState("");
  const line = lines.find((x) => x.id === what) ?? null;
  // FreeCAD macro of the calculator's enclosure (not of a folded line).
  // Named for the project, as every export is (T-086).
  const macroName = projectName(s) || "Speaker box";
  // One cabinet: every hole where Layout puts it and the chambers inside (set below, once the cut list is known).
  let cabinet: Parameters<typeof freecadFor>[3] = null;
  const freecad = async (cut: CutList | null) => {
    // The slot port walls come from the 3D view's code (its own chunk).
    const inside = line || v.shape !== "box" ? [] : (await import("./preview3d.ts")).boxInsidePieces(s);
    // A bandpass box: its own panel table (the divider and its holes).
    const m = bp ? { text: freecadMacro(bp.set, { name: macroName, notes: ["The divider is in the group (inside the cavity); the drivers' cutouts are in it.", ...pairNote(buildQty(s))] }), fileName: macroFileName(macroName) } : freecadFor(v, cut, macroName, cabinet, inside, buildQty(s));
    if (typeof m === "string") return setMacroMsg(m);
    downloadMacro(m);
    // A download says so, as the other exports do (T-074): also when Save & Export ran it with Build closed.
    notify(`Saved ${m.fileName}.`);
    setMacroMsg("FreeCAD macro downloaded ✓ Run it in FreeCAD (Macro → Macros… → Execute): it builds every panel and checks the inside volume.");
  };
  const freecadItem = (cut: CutList | null): MenuItem => ({ label: "FreeCAD macro", icon: <Icon name="cad" />, onSelect: () => void freecad(cut) });
  // Save & Export's Build items: what each runs, set below with the menu it mirrors (none: not offered there).
  const exportRun = useRef<((what: BuildExportId) => Promise<void> | void) | null>(null);
  exportRun.current = null;
  const runN = props.run?.n;
  const ranN = useRef<number | undefined>(undefined);
  useEffect(() => {
    // Once per ask (StrictMode runs a new effect twice); asks count from 1 again after each.
    if (runN === undefined || !props.run) return void (ranN.current = undefined);
    if (ranN.current === runN) return;
    ranN.current = runN;
    const go = exportRun.current;
    const { what } = props.run;
    // Once this effect is over: the PDF draws its part names again for the paper (flushSync), which can't be done inside one.
    void Promise.resolve().then(() => go?.(what)).finally(() => props.onRan?.());
  }, [runN]);

  // The PDF of the sheet: a copy laid out with the print rules (pdfExport.ts).
  const sheetRef = useRef<HTMLDivElement>(null);
  /** Set only while the PDF's copy is taken: the drawing width its part names are sized for. */
  const [paperPx, setPaperPx] = useState<number | null>(null);
  /** The sheet row (Custom focuses its W field). */
  const sheetRef2 = useRef<HTMLDivElement>(null);
  const print = async (withPack = false) => {
    if (!sheetRef.current) return;
    document.getElementById("print-root")?.remove();
    const root = document.createElement("div");
    root.id = "print-root";
    const pages = withPack ? props.pack?.() : null;
    if (pages) {
      const copy = pages.cloneNode(true) as HTMLElement;
      copy.hidden = false;
      root.appendChild(copy);
    }
    // The copy's part names are sized for the paper, not for how wide the drawing is on this screen.
    flushSync(() => setPaperPx(paperWidth(sheetRef.current!)));
    root.appendChild(sheetRef.current.cloneNode(true));
    flushSync(() => setPaperPx(null));
    // The printed copy: one column, without the settings fields (the sizes are in its lines and tables).
    root.querySelectorAll(".ui-field, .ui-inline-fields-wrap, .build-hole-fields, .bd-actions").forEach((e) => e.remove());
    // A QR code to this exact design, so the printout leads back to the live simulation; other crossover variants stay out, as in a shared link (#587).
    const url = location.origin + location.pathname + "#" + (await encodeStateShort(onlyInUse(s)));
    const slot = root.querySelector(".build-qr");
    if (pages) root.querySelectorAll(".build-qr").forEach((q, k) => k > 0 && q.remove());
    if (slot) {
      try {
        slot.innerHTML = qrSvg(url, 130) + "<span>Scan for the live design</span>";
      } catch {
        slot.remove();
      }
    }
    // Kept (hidden) until the next export. A real .pdf of the same pages (#1252), saved like the other exports; its writer loads only now.
    document.body.appendChild(root);
    try {
      const { savePrintView } = await import("./pdfExport.ts");
      notify(`Saved ${await savePrintView(root, projectName(s), !!pages)}.`);
    } catch {
      // Its code or font didn't load (no connection, a blocked request), or the PDF couldn't be drawn.
      notify("Couldn't make the PDF. Try again.");
    }
  };

  const chooser =
    lines.length > 0 ? (
      <>
        <Choose<string> help="Which box the cut list is for: the volume calculator's box, or a folded line or horn."
          helpOptions={false}
          label="What to build"
          value={line ? line.id : "box"}
          options={[{ value: "box", label: "Box", description: "The box in the volume calculator" }, ...lines.map((x) => ({ value: x.id, label: x.name, description: x.end === "horn" ? "Folded horn" : "Folded line" }))]}
          onChange={setWhat}
        />
      </>
    ) : null;

  const wedge = !line && v.shape === "wedge";
  if (!line && v.shape !== "box" && !wedge) {
    exportRun.current = (w) => (w === "freecad" ? freecad(null) : undefined);
    return (
      <Card title="Cut list" flush>
        <div className="bd-body">
          {chooser}
          <p className="hint">The cut list is for boxes and car wedges: choose Box or Car wedge under Shape{lines.length ? ", or pick a transmission line above" : ""}. Export has a FreeCAD model of this shape (the wall as one solid and the air inside, with its volume checked).</p>
          <div className="bd-actions">
            <Menu label="Export" variant="primary" icon="download" align="end" items={[freecadItem(null)]} />
          </div>
          {macroMsg && <p className="hint">{macroMsg}</p>}
        </div>
      </Card>
    );
  }

  const cut = buildCutOf(s, what, mech, wayMech, props.driverSd_cm2);
  if (cut.kind === "nofold") {
    return (
      <Card title="Cut list" flush>
        <div className="bd-body">
          {chooser}
          <Notice tone="warn">This line can't be folded with these settings: check its sections and the fold width.</Notice>
        </div>
      </Card>
    );
  }
  if (cut.kind === "wedge_error") {
    return (
      <Card title="Cut list" flush>
        <div className="bd-body">
          {chooser}
          <Notice tone="warn">This wedge can't be built as entered: {cut.message} Check it under Outside size.</Notice>
        </div>
      </Card>
    );
  }
  if (cut.kind !== "cut") return null;
  const { c, fold, lineCab, bp, front, wayShape, drivers, driverCutout, prGroups, port, morePorts } = cut;
  cabinet = cut.cabinet;
  // How many speakers are built (#1127): every quantity listed, and the sheets, are for all of them.
  const n = buildQty(s);
  const all = cutForSpeakers(c, n);
  const viewOfWay = (i: number) => viewOf(s, i);
  // Checks gets these from App (#900): the same cut list, worked out whether or not this card is on the page.
  const cutIssues = cutListIssues(cut, s);
  const layout: Layout = layoutSheets(piecesOf(all), v.sheetW_mm, v.sheetH_mm, v.kerf_mm);
  const vol = volumeFor(s, d);
  const sim = line ? props.designs.find((x) => x.design.id === line.id) : d ? props.designs.find((x) => x.design.id === d.id) : undefined;
  const outside = lineCab ? lineCab.outside : fold ? fold.outside : bp ? bp.outside : { width: v.width_cm * 10, height: v.height_cm * 10, depth: v.depth_cm * 10 };
  // A wedge's depth: top and bottom.
  const depthText = (u: string) => (wedge ? `${len(v.topDepth_cm * 10)}/${len(outside.depth)}${u}` : `${len(outside.depth)}${u}`);
  // Two or more ways with a port: each line says whose (#1751).
  const portWay = (way: number) => ((port ? 1 : 0) + morePorts.length > 1 ? `${wayName(s, way)}: ` : "");
  // The cut list as plain text (Markdown-friendly), for a message, a forum post or a notes app.
  const copyList = () => {
    const u = lenUnit.trim() || "in";
    const lines = [
      // Named for the project, as the other exports are (T-074), not for the box.
      `Cut list for ${projectName(s)}: outside ${len(outside.width)} × ${len(outside.height)} × ${depthText("")} ${u} (W × H × D${wedge ? " top/bottom" : ""}), ${len(v.wall_mm)} ${u} walls`,
      "",
      `| Part | Qty | Size (${u}) |`,
      "|---|---:|---:|",
      ...all.panels.map((p) => `| ${p.name}${p.note ? ` (${p.note})` : ""} | ${p.qty} | ${len(p.a)} × ${len(p.b)} |`),
      ...all.holes.map((h) => `- ${h.qty} × ${holeName(h).toLowerCase()}: ${holeSize(h)} (${holeWhere(h)})`),
      ...(port && port.length > 0 ? [c.fold ? `- ${portWay(0)}${n} × slot, ${len(c.fold.path)} ${u} along its centre line, folded: ${c.fold.text}` : `- ${portWay(0)}${port.count * n} × port ${port.slot ? "channel" : "tube"}, ${len(port.length)} ${u} long`] : []),
      ...morePorts.filter((p) => p.port.length > 0).map((p) => `- ${portWay(p.way)}${p.port.count * n} × port ${p.port.slot ? "channel" : "tube"}, ${len(p.port.length)} ${u} long`),
    ];
    void navigator.clipboard?.writeText(lines.join("\n")).then(
      () => notify("Cut list copied as a Markdown table."),
      () => notify("Couldn't copy: your browser blocked the clipboard."),
    );
  };
  // With other ways on the front, this way's own holes are named for it ("Woofer cutout").
  const holeName = (h: CutList["holes"][number]) => (front.holes.length && h.name === "Driver cutout" ? `${wayName(s, s.speaker.viewWay ?? 0)} cutout` : h.name);
  const holeSize = (h: CutList["holes"][number]) => (h.diameter === 0 ? "size from its datasheet" : h.diameter !== undefined ? `⌀ ${len(h.diameter)}${lenUnit}` : `${len(h.width!)} × ${len(h.height!)}${lenUnit}`);
  const holeWhere = (h: CutList["holes"][number]) => {
    if (!h.at?.length) return h.where.toLowerCase();
    // On the divider: across from the outside left, back from the outside front.
    if (/^Divider/.test(h.where)) return `${h.where.toLowerCase()}, centre${h.at.length > 1 ? "s" : ""} ${h.at.map((p) => `${len(p.x)} from the left and ${len(p.y)}`).join("; ")}${lenUnit} from the front`;
    if (h.wall === "top" || h.wall === "bottom") return `${h.where.toLowerCase()}, centre${h.at.length > 1 ? "s" : ""} ${h.at.map((p) => len(p.x)).join(" and ")}${lenUnit} from the left, ${h.at.map((p) => len(p.y)).join(" and ")}${lenUnit} from the front`;
    const centres = `centre${h.at.length > 1 ? "s" : ""} ${h.at.map((p) => len(p.y)).join(" and ")}${lenUnit} from the top`;
    // On a side: and how far back from the front.
    const back =
      h.wall === "left" || h.wall === "right"
        ? `, ${h.at.map((p) => len(p.x)).join(" and ")}${lenUnit} from the front`
        : h.at.some((p) => Math.abs(p.x - outside.width / 2) > 2)
          ? `, ${h.at.map((p) => len(p.x)).join(" and ")}${lenUnit} from the left`
          : "";
    return `${h.where.toLowerCase()}, ${centres}${back}`;
  };

  // Bolt holes from the datasheet and the drivers' weight with the panels as MDF, 750 kg/m³ (#837); every way's (#1133).
  const panelKg = c.area_m2 * (v.wall_mm / 1000) * 750;
  const hardware = driverHardwareLines(s, mech, wayMech, panelKg, len, lenUnit);
  // Closed-row values: the holes (and port) and how the panels fit on the sheets.
  const cuts = c.holes.reduce((a, h) => a + h.qty, 0);
  const sheetValue = `${layout.sheets.length} ${layout.sheets.length === 1 ? "sheet" : "sheets"} · ${Math.round(layout.used * 100)} % used`;
  const exportItems: MenuItem[] = [
    ...(props.pack ? [{ label: "Workshop pack (PDF)", icon: <Icon name="print" />, onSelect: () => void print(true) }] : []),
    { label: props.pack ? "Cut list only (PDF)" : "PDF", icon: <Icon name="print" />, onSelect: () => void print() },
    { label: "Copy cut list", icon: <Icon name="copy" />, onSelect: copyList },
    ...(line ? [] : [freecadItem(c)]),
  ];
  exportRun.current = (w) => (w === "workshop-pack" ? (props.pack ? print(true) : undefined) : w === "cut-list" ? print() : line ? undefined : freecad(c));
  const exportMenu = <Menu label="Export" variant="primary" icon="download" align="end" items={exportItems} />;

  // The Cutouts column (#997, D18): each part's holes; a flush driver's recess joins its cell.
  const driverWord = front.holes.length ? wayName(s, s.speaker.viewWay ?? 0).toLowerCase() : undefined;
  // Each part's cell is that part's holes (one cabinet's); holes on no listed part are counted for every speaker.
  const { cells } = cutoutCells(c, { len, unit: lenUnit }, { driverName: driverWord, frontWidth: outside.width });
  const { loose } = cutoutCells(all, { len, unit: lenUnit }, { driverName: driverWord, frontWidth: outside.width });
  // A flush driver's or PR's recess joins its cell (D18): the frame + 1 mm, as deep as the flange.
  const recessText = (sh: DriverShape) => `recess ${"d" in sh.frame ? `⌀${len(sh.frame.d + 1)}` : `${len(sh.frame.w + 1)} × ${len(sh.frame.h + 1)}`} × ${len(sh.flange)}${lenUnit}${sh.estimated.includes("frame") || sh.estimated.includes("flange") ? " (estimated)" : ""}`;
  const recessOf = (h: CutList["holes"][number]): string | null => {
    if (/^driver cutout/i.test(h.name)) return flush ? recessText(shape) : null;
    if (/^passive radiator/i.test(h.name)) {
      const k = h.group ?? 0;
      const m = prMountOf(v, k);
      if (!m.flush || m.mount === "rear" || !h.diameter) return null;
      const frame = prShape(h.diameter, v.wall_mm).frame;
      return `recess ⌀${len(frame + 1)} × ${m.flange_mm ? `${len(m.flange_mm)}${lenUnit}` : "depth: measure the flange"}`;
    }
    const fh = front.holes.find((x) => `${x.name} cutout` === h.name);
    if (!fh) return null;
    const { view, shape: sh } = wayShape(fh.way);
    return view.volume.driverFlush && view.volume.driverMount !== "rear" ? recessText(sh) : null;
  };
  // Ways with a box of their own aren't in this cut list (#1000).
  const off = offCabinetWays(s);
  const ownBoxes = [...off.own].map((k) => wayName(s, k));
  const unplaced = [...off.unplaced].map((k) => wayName(s, k));
  const rows = all.panels;
  const estimated = (v.driverCutout_mm === 0 && driverCutout > 0) || prGroups.some((g, k) => g.count > 0 && !(prMountOf(v, k).cutout_mm > 0));
  // Assembly (#997): what to set or fit once the panels are cut.
  // A straight or bent port to cut: its tubes (or channels), their length and, round, the inside and flare.
  const portText = (p: CutPort, vd: VentedDesign | null) => (
    <>
      {p.bent ? (
        <>
          {p.count * n} × port tube in two lengths, <b>{len(p.bent.leg1)}{lenUnit}</b> and <b>{len(p.bent.leg2)}{lenUnit}</b> centre-line, joined by{" "}
          <b>{p.count * n} × 90° elbow</b>
          {vd ? ` for ⌀ ${len(vd.diameter_cm * 10)}${lenUnit} tube` : ""}
        </>
      ) : (
        <>
          {p.count * n} × port {p.slot ? "channel" : "tube"}, cut to <b>{len(p.length)}{lenUnit}</b> long
        </>
      )}
      {!p.slot && vd && <span className="hint"> (inside ⌀ {len(vd.diameter_cm * 10)}{lenUnit}{vd.flare_cm > 0 ? `, flared ${len(vd.flare_cm * 10)}${lenUnit} radius at both ${p.bent ? "open " : ""}ends` : ""})</span>}
    </>
  );
  const assembly: ReactNode[] = [
    ...(port && port.length > 0
      ? [
          <li key="port">
            {portWay(0)}
            {c.fold ? (
              <>
                {n} × slot, <b>{len(c.fold.path)}{lenUnit}</b> along its centre line (folded: {c.fold.boards.length} slot walls)
              </>
            ) : (
              portText(port, !line && d?.kind === "vented" ? d : null)
            )}
            {line?.end === "port" && <span className="hint"> (inside ⌀ {len(line.portDiameter_cm * 10)}{lenUnit}{line.portFlare_cm > 0 ? `, flared ${len(line.portFlare_cm * 10)}${lenUnit} radius at both ends` : ""})</span>}
          </li>,
        ]
      : []),
    ...morePorts.filter((p) => p.port.length > 0).map((p) => (
      <li key={`port${p.way}`}>
        {portWay(p.way)}
        {portText(p.port, p.d)}
      </li>
    )),
    ...(fold
      ? fold.runs.slice(0, -1).map((r, k) => (
          <li key={`div${k}`}>
            Divider {k + 1}: its face <b>{len(fold!.runs.slice(0, k + 1).reduce((a, x) => a + x.depth, 0) + k * v.wall_mm)}{lenUnit}</b> {fold!.horn ? "in front of the inside of the back" : "behind the inside of the front"}, leaving a {len(fold!.gaps[k]!)}
            {lenUnit} gap at the {r.down ? "bottom" : "top"}
          </li>
        ))
      : []),
    ...(line?.end === "horn" && fold?.horn
      ? [
          <li key="horn">
            Driver section: the motor board sits {len(fold.horn.rear)}{lenUnit} below the inside of the top (the rear chamber above it must be sealed); the throat board {len(fold.horn.throat)}{lenUnit} below the motor board, its {len(fold.horn.slot)}{lenUnit} slot along the back opening into the horn. The horn's dividers hang from the throat board, not the top of the box. Fit the driver before closing the rear chamber, or make the top removable.
          </li>,
        ]
      : []),
    ...(line?.end === "tapped" && fold?.driverOnDivider
      ? [
          <li key="tapped">
            Tapped horn: the driver mounts on divider {fold.driverOnDivider.index + 1}, its rear in run {fold.driverOnDivider.index + 1} and its front facing run {fold.driverOnDivider.index + 2} (the tap). Fit it before closing the box, or make the side panel removable for access.
          </li>,
        ]
      : []),
    ...(!line && d && stuffable(d.kind) && stuffingInstruction(d.stuffing, d.kind, vol.net_l) ? [<li key="stuff">Stuffing: {stuffingInstruction(d.stuffing, d.kind, vol.net_l)}.</li>] : []),
    ...(line && line.sections.some((x) => x.fill_kgm3 > 0)
      ? [
          <li key="stuffline">
            Stuffing:{" "}
            {lineSegmentsOf(line)
              .map((x, k) => (x.fill_kgm3! > 0 ? `section ${k + 1} at ${x.fill_kgm3} kg/m³ (about ${roundGrams((x.fill_kgm3! * x.length_cm * (x.startArea_cm2 + x.endArea_cm2)) / 2 / 1000)} g)` : null))
              .filter(Boolean)
              .join(", ")}
            , loosely and evenly.
          </li>,
        ]
      : []),
    ...(s.isobaric ? [<li key="iso">Isobaric: the second driver of each pair mounts on an inner baffle, face to face or behind the first.</li>] : []),
  ];
  // Layout warnings (fit, room, divider…) go to Views (#996); the rest stay at the foot of this card.
  const viewIssueIds = cutIssues.filter((i) => isLayoutWarning(i.detail)).map((i) => i.id);
  const footIssues = cutIssues.filter((i) => !isLayoutWarning(i.detail));
  const viewNotes = c.notes.filter(isLayoutWarning);
  const footNotes = c.notes.filter((n) => !isLayoutWarning(n));
  // Sheet presets (D5): named for the unit system; a size that matches none is Custom.
  const preset = SHEETS.find((p) => p.w === v.sheetW_mm && p.h === v.sheetH_mm) ?? null;
  const sheetName = (p: (typeof SHEETS)[number]) => (system === "imperial" ? p.imperial : p.metric);
  const specText = `${len(outside.width)} × ${len(outside.height)} × ${depthText(lenUnit)} outside · ${len(v.wall_mm)}${lenUnit} walls · ${
    wedge ? "sides cover the whole outside, the rest fits between" : fold && fold.runs.length > 1 ? "dividers run the full width" : "front and back full size, sides fit inside"
  }${n > 1 ? ` · ${n} speakers` : ""}`;
  const specFull = `Outside ${len(outside.width)} × ${len(outside.height)} × ${depthText(lenUnit)} (W × H × D${wedge ? ", top/bottom" : ""}), ${len(v.wall_mm)}${lenUnit} walls. ${
    wedge
      ? `The sides cover the whole outside; top, bottom, back and baffle fit between them. ${v.joinery === "miter" ? "Mitred corners: sizes are to the long points." : "Butt joints: one bevel setting for every sloped edge."}${v.slopeWall_mm !== null && v.slopeWall_mm !== v.wall_mm ? ` Sloped panel ${len(v.slopeWall_mm)}${lenUnit} thick.` : ""}`
      : `Front and back cover the full size, top and bottom fit between them, the sides fit inside all four.${bp ? " The divider fits inside the sides, front and back." : ""}`
  }${fold && fold.runs.length > 1 ? " Dividers run the full inside width, glued between the sides, alternately from the top and the bottom; set each as listed under Assembly." : ""}`;

  const table = (
    <div className="cut-table-wrap">
    <table className="cut-table">
      <thead>
        <tr>
          <th>Part</th>
          <th className="num">Qty</th>
          <th className="num">Size{lenUnit}</th>
          <th>Cutouts</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p, k) => {
          const cell = k < cells.length ? cells[k]! : [];
          return (
            <tr key={p.name}>
              <td className="cut-name">
                {p.name}
                {p.note && <span className="hint cut-sub">{p.note}</span>}
              </td>
              <td className="num">{p.qty}</td>
              <td className="num">
                {len(p.a)} × {len(p.b)}
              </td>
              <td className="cut-holes" data-empty={cell.length === 0 || undefined}>
                {cell.length === 0 ? (
                  "–"
                ) : (
                  cell.map((e, j) => (
                    <div key={j} className="cut-hole">
                      {e.text}
                      {recessOf(e.hole) ? ` · ${recessOf(e.hole)}` : ""}
                      {e.where && <Hint>{e.where}</Hint>}
                    </div>
                  ))
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );

  return (
    <Card title="Cut list" flush actions={props.phone ? undefined : exportMenu} help={[{ label: "Cut list", text: specFull }]}>
      <div className="build-sheet" ref={sheetRef}>
        <div className="bd-body">
          <Split kind="aside" className="cut-split">
            <Stack gap="2">
              {chooser}
              <div className="print-only build-title">
                <div>
                  <h2>Speaker Box Genius: build sheet</h2>
                  <p>{new Date().toLocaleDateString()}</p>
                </div>
                <div className="build-qr" />
              </div>
              {/* The summary sentence only prints (D11): the cut list PDF and the workshop pack. */}
              <p className="print-only build-summary">
                {line ? (
                  <>
                    <b>{line.name}</b>
                    {line.end === "horn" || line.name.toLowerCase().startsWith("transmission line") ? "" : " (transmission line)"}
                    {line.end === "tapped" ? ", a tapped horn," : line.end === "port" ? ", mass-loaded," : line.end === "horn" ? ", a front-loaded horn," : ""} with {s.drivers} × {props.driverName || "driver"}
                    {line.end === "horn" ? `, flare cutoff ${Math.round(line.targetFb)} Hz` : sim?.result.summary.fb ? `, tuned to ${sim.result.summary.fb.toFixed(1)} Hz` : ""}. {line.end === "horn" ? "Horn" : "Line"} {Math.round(lineLength(line))} cm long, folded into {fold!.runs.length} run
                    {fold!.runs.length === 1 ? "" : "s"}.
                  </>
                ) : d ? (
                  <>
                    <b>{d.name}</b>
                    {d.name.toLowerCase().startsWith(KIND[d.kind].toLowerCase()) ? "" : ` (${KIND[d.kind].toLowerCase()})`} with {drivers} × {props.driverName || "driver"}
                    {sim?.result.summary.fb ? `, tuned to ${sim.result.summary.fb.toFixed(1)} Hz` : ""}
                    {sim?.result.summary.f3 ? `, F3 ${sim.result.summary.f3.toFixed(1)} Hz` : ""}. Net volume {vol.net_l.toFixed(1)} L
                    {actingFactor(s, d) !== 1 ? ` (acts as ${(vol.net_l * actingFactor(s, d)).toFixed(1)} L with ${stuffFactor(d) !== 1 ? "stuffing" : "Qa"})` : ""}.
                    {bp ? ` That's the rear chamber, below the divider; the driver on the divider fires up into the ${bp.frontNet_l.toFixed(1)} L front chamber above it.` : ""}
                  </>
                ) : (
                  <>The box in the volume calculator. Choose a design under “Used by” to add its port or passive radiators.</>
                )}
                {front.chambers.map((ch) => (
                  <span key={ch.way}>
                    {" "}
                    {wayName(s, ch.way)} chamber ({ch.shape === "shelf" ? "shelf" : "box inside the box"}) for {viewOfWay(ch.way).drivers} × {viewOfWay(ch.way).driverName || "driver"}, {ch.net_l.toFixed(1)} L.
                  </span>
                ))}
                {front.holes.filter((h) => !h.chamber).map((h) => (
                  <span key={h.way}> {h.name} on the front.</span>
                ))}
              </p>
              <p className="print-only hint">{specFull}</p>
              {sim && s.settings.signal.program && <ProgramLine sim={sim} signal={s.settings.signal} />}
              {line && (
                <div className="build-fold">
                  <FoldDrawing d={line} wall_mm={v.wall_mm} driverCutout={driverCutout > 0 ? driverCutout : undefined} driver={foldDriverOf(s, s.driverOrigin ? mech.get(s.driverOrigin) : null)} />
                  <span className="hint">
                    {line.end === "horn"
                      ? "Side view, front on the left: the driver section on top (rear chamber, motor board, throat chamber, throat board with the slot at the back), the horn folded below and the mouth on the front."
                      : `Side view, front on the left: dividers, driver and the ${line.end === "port" ? "port" : "mouth"} on the back.`}
                  </span>
                </div>
              )}
              {/* One string, not text pieces: a page the browser translates swaps text nodes (#406). */}
              <Hint className="build-spec">{specText}</Hint>
              {hardware.weight && <Hint>{hardware.weight}</Hint>}
              {ownBoxes.map((n) => (
                <Hint key={n}>{`The ${n}'s own box isn't in this cut list.`}</Hint>
              ))}
              {unplaced.map((n) => (
                <Hint key={n}>{`The ${n}'s cutout isn't in this cut list: Build puts it on a Box cabinet only.`}</Hint>
              ))}
              {table}
              {loose.length > 0 && (
                <ul className="build-list">
                  {loose.map((e, k) => (
                    <li key={k}>
                      {e.text}
                      {e.where ? ` (${e.where})` : null}
                    </li>
                  ))}
                </ul>
              )}
              {hardware.bolts.map((b) => (
                <Hint key={b}>{b}</Hint>
              ))}
              {estimated && <Hint>Cutouts from the cone area are estimates: check the datasheet before cutting.</Hint>}
              {c.fold && (
                <Notice tone="info">
                  <b>The slot folds.</b> {c.fold.text} Its centre line is {len(c.fold.path)}
                  {lenUnit}
                  {c.fold.path > (port?.length ?? 0) + 1 ? ` (${len(c.fold.path - (port?.length ?? 0))}${lenUnit} longer than the port, as its end turns under the top)` : ""}. A slot along walls usually
                  tunes a little low: fit the last slot wall last, check the impedance dip, and trim {c.fold.boards[0]!.name.toLowerCase()} a little at a time if it&apos;s low.
                </Notice>
              )}
              {assembly.length > 0 && (
                <>
                  <Subheading>Assembly</Subheading>
                  <ul className="build-list build-assembly">{assembly}</ul>
                </>
              )}
            </Stack>
            <Stack gap="2" className="build-sheets" aria-label="Sheet layout">
              <div ref={sheetRef2}>
                <InlineFields aria-label="Sheets">
                  <FieldRow label="Sheet" help="The board size you cut from. 8 × 4 ft (2440 × 1220 mm) is the usual plywood and MDF sheet; Custom keeps the size you type.">
                    {() => (
                      <MenuSelect<number>
                        label="Sheet"
                        align="start"
                        helpOptions={false}
                        repick
                        value={preset ? SHEETS.indexOf(preset) : -1}
                        display={preset ? sheetName(preset) : "Custom"}
                        options={[...SHEETS.map((p, i) => ({ value: i, label: `${sheetName(p)} · ${len(p.w)} × ${len(p.h)}${lenUnit || " in"}` })), { value: -1, label: "Custom" }]}
                        onChange={(i) => {
                          const p = SHEETS[i];
                          if (!p) return sheetRef2.current?.querySelector<HTMLInputElement>("input")?.focus();
                          trackOnce("sheet_preset", "build_option", { option: "sheet_preset" });
                          props.onChange({ ...v, sheetW_mm: p.w, sheetH_mm: p.h });
                        }}
                      />
                    )}
                  </FieldRow>
                  <Num help="Width of the sheets you cut from (e.g. 2440 × 1220 mm boards). Used to lay out the panels." label="W" q="mm" value={v.sheetW_mm} min={100} onChange={(x) => set("sheetW_mm", x)} />
                  <InlineSep>×</InlineSep>
                  <Num help="Height of the sheets you cut from." label="H" q="mm" value={v.sheetH_mm} min={100} onChange={(x) => set("sheetH_mm", x)} />
                  <Num help="Width of the saw cut, left between panels on the sheet layout." label="Kerf" q="mm" value={v.kerf_mm} min={0} max={20} onChange={(x) => set("kerf_mm", x)} />
                </InlineFields>
              </div>
              <p className="build-usage">
                {layout.sheets.length === 0 ? (
                  <>
                    <b>No panel fits</b> on a {len(v.sheetW_mm)} × {len(v.sheetH_mm)}{lenUnit} sheet: use bigger sheets.
                  </>
                ) : (
                  <>
                    <b>{sheetValue.split(" · ")[0]}</b> · {system === "imperial" ? `${(all.area_m2 * 10.7639).toFixed(1)} ft²` : `${all.area_m2.toFixed(2)} m²`} of panels · <b>{Math.round(layout.used * 100)} %</b> used
                    {layout.tooBig.length > 0 && ` Too big for one sheet: ${layout.tooBig.join(", ")}.`}
                  </>
                )}
              </p>
              <p className="print-only hint">{`${len(v.sheetW_mm)} × ${len(v.sheetH_mm)}${lenUnit} sheets, ${len(v.kerf_mm)}${lenUnit} saw kerf.`}</p>
              {layout.sheets.length > 0 && (
                <Stack gap="2" className="build-sheet-grid">
                  {layout.sheets.map((sheet, k) => (
                    <SheetDrawing key={k} index={k} sheet={sheet} w={v.sheetW_mm} h={v.sheetH_mm} labelsFor={paperPx} />
                  ))}
                </Stack>
              )}
            </Stack>
          </Split>
          {(footNotes.length > 0 || footIssues.length > 0) && (
            <Stack gap="2" className="build-foot-warn">
              {footNotes.length > 0 && (
                <Notice tone="info">
                  <ul className="build-warn">
                    {footNotes.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              {footIssues.map((i) => (
                <IssueLine key={i.id} id={i.id} />
              ))}
            </Stack>
          )}
          <ReportLayout issues={viewIssueIds} notes={viewNotes} onLayout={props.onLayout} />
          <p className="print-only hint">Check every size against your own parts before cutting. Made with Speaker Box Genius ({REPO}).</p>
        </div>
      </div>
      {(props.phone || (!line && macroMsg)) && (
        <div className="bd-body bd-foot">
          {props.phone && <div className="bd-actions">{exportMenu}</div>}
          {!line && macroMsg && <Hint>{macroMsg}</Hint>}
        </div>
      )}
    </Card>
  );
}

/** Hands the cut list's layout warnings to Views (#996) while the card is on the page. */
function ReportLayout(props: { issues: string[]; notes: string[]; onLayout?: (x: { issues: string[]; notes: string[] }) => void }) {
  const key = [...props.issues, "|", ...props.notes].join("\n");
  useEffect(() => {
    props.onLayout?.({ issues: props.issues, notes: props.notes });
  }, [key]);
  useEffect(() => () => props.onLayout?.({ issues: [], notes: [] }), []);
  return null;
}

/** Sheet sizes (D5): 8 × 4 ft is the default; named in the unit system shown. */
const SHEETS = [
  { w: 2440, h: 1220, metric: "8 × 4 ft", imperial: "8 × 4 ft" },
  { w: 2500, h: 1250, metric: "2500 × 1250", imperial: "2500 × 1250 mm" },
  { w: 1525, h: 1525, metric: "5 × 5 ft", imperial: "5 × 5 ft" },
] as const;

/** The build sheet's headroom line, with Program on: the signal, the target and each side's headroom. */
function ProgramLine({ sim, signal }: { sim: Design; signal: AppState["settings"]["signal"] }) {
  const p = designProgram(sim, signal);
  const side = (h: SideHeadroom, name: string) => {
    const c = headroomCell(h);
    return c ? `${c.main} ${name} (${c.at}, ${c.why})` : `– ${name}`;
  };
  return (
    <p className="hint build-program">
      Headroom on {signalLabel(signal)} (crest factor {fmtCrest(signal.crest_dB)} dB) vs {signal.target_dB !== null ? `${fmtCrest(signal.target_dB)} dB` : "the drive"}, from F3 up:{" "}
      {side(p.peak, "on peaks")}, {side(p.avg, "on average")}.
    </p>
  );
}

/** Smallest label on screen (--text-xs): a name that can't be drawn this big in its piece is left out. */
const SHEET_LABEL_PX = 12;

/**
 * The drawing width the PDF's part names are sized for: the sheets' column, and beside the table
 * its least width. A wide screen draws the sheet bigger, which would print the names too small.
 * Not on the page (Save & Export with Build closed, #1803): that least width too, so the names are there.
 */
function paperWidth(sheet: HTMLElement): number {
  const column = sheet.querySelector(".build-sheets")?.clientWidth ?? 0;
  const beside = (sheet.querySelector(".ui-split")?.clientWidth ?? 0) >= SPLIT_AT.aside;
  return beside || column === 0 ? SPLIT_ASIDE_PX : column;
}

/**
 * One sheet of the layout. The drawing scales with the panel, so each label's size is worked out in
 * screen pixels: 12 px, or left out when the name doesn't fit its piece at that size. A drawing at
 * its height limit (a tall sheet) makes such a name smaller instead, so every part has one (#1804).
 * `labelsFor` sizes them for a drawing that many pixels wide instead (the PDF's copy).
 */
function SheetDrawing(props: { index: number; sheet: Layout["sheets"][number]; w: number; h: number; labelsFor: number | null }) {
  const ref = useRef<SVGSVGElement>(null);
  const [onScreen, setOnScreen] = useState(0);
  const [atLimit, setAtLimit] = useState(false);
  const scale = props.labelsFor !== null ? props.labelsFor / (props.w + 20) : onScreen;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      setOnScreen(el.clientWidth / (props.w + 20));
      setAtLimit(el.clientHeight >= DRAWING_MAX_PX - 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [props.w]);
  return (
    <svg ref={ref} className="sheet-svg" style={{ "--sheet-ratio": (props.w + 20) / (props.h + 20) } as CSSProperties} viewBox={`-10 -10 ${props.w + 20} ${props.h + 20}`} role="img" aria-label={`Sheet ${props.index + 1} layout`}>
      <rect x={0} y={0} width={props.w} height={props.h} className="sheet-bg" />
      {props.sheet.map((p) => {
        const fits = Math.min(p.h / 2, p.w / (0.62 * Math.max(4, p.name.length)));
        const least = scale > 0 ? SHEET_LABEL_PX / scale : 0;
        return (
          <g key={p.name}>
            <title>{p.name}</title>
            <rect x={p.x} y={p.y} width={p.w} height={p.h} className="sheet-piece" />
            {scale > 0 && (fits >= least || (atLimit && props.labelsFor === null)) && (
              <text x={p.x + p.w / 2} y={p.y + p.h / 2} className="sheet-label" textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(least, fits)}>
                {p.name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
