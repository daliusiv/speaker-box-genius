import {
  abs,
  eqResponse,
  highPassResponse,
  lowPassResponse,
  STANDARD_AIR,
  programEquilibrium,
  pinkWeights,
  reAt,
  airAt,
  WINISD_AIR,
  baffleStepDb,
  lineNetwork,
  foldLine,
  type LineInput,
  type Air,
  type Baffle,
  netVolume,
  type VolumeInput,
  roomGainDb,
  simulate,
  FLARED_THROAT,
  transitionFrequency,
  bankResistance,
  voltsPerRootWatt,
  DEFAULT_END_CORRECTION,
  solveTs,
  type DriverInput,
  type SimulationOptions,
  type EqStage,
  type EnclosureInput,
  type PortInput,
  type Shape,
  type SimulationResult,
  type SolveResult,
  type VolumeResult,
  semiActive,
  transientResponse,
  solveWedge,
  type WedgeDims,
  type WedgeField,
  type WedgeSolve,
  ladderTwoPort,
  foldDisplacement,
  dividerRun,
} from "@sbg/engine";
import { isCovered, spaceVolume } from "./sections.ts";
import { prTotal, shapeOf, volumeInputOf } from "./volumeInput.ts";
export { prTotal, shapeOf, volumeInputOf };
import type { AppState, DesignKind, DesignState, LineDesign, PortFields, PrDesign, PrGroupState, Settings } from "./state.ts";
import { compareView, DEFAULT_STATE, MAX_SIZE_CM } from "./state.ts";
import { chamberDeductions } from "./chamber.ts";
import { slotFoldOf } from "./slotFold.ts";
export { slotFoldOf };
import { allWays, boxVolumeOf, canonical, passiveOfNetwork, speakerDesign } from "./speaker.ts";
import { frontMinimum, placements, wayFrameCm } from "./placement.ts";
import { crestOf } from "./programSignal.ts";
import { cutWallOf } from "./ventCut.ts";
import { qaGain, stuffFactor, stuffable, stuffingEffect } from "./stuffing.ts";

export { KIND_COLORS } from "./palette.ts";
import { KIND_COLORS } from "./palette.ts";

export const KIND_LABEL = { sealed: "Sealed", vented: "Ported", pr: "Passive radiators", bandpass: "Bandpass", line: "Transmission line", ib: "Infinite baffle", ob: "Open baffle" } as const;

/** An open baffle's frame, as the folded card and the summary table name it. */
export const OB_FRAME = { flat: "Flat board", h: "H-frame", u: "U-frame" } as const;

export { COMPARE_DASH } from "./palette.ts";
import { COMPARE_DASH } from "./palette.ts";

/** A short name for the comparison driver in labels ("RSS315HF-4" from "Dayton Audio RSS315HF-4"). */
export const compareShort = (name: string, brand: string) => {
  const n = name.trim();
  const rest = brand && n.startsWith(brand) ? n.slice(brand.length).trim() : n;
  // The model number names a driver best ("18 Sound 8NTLS2000" → "8NTLS2000").
  const model = rest.split(/\s+/).find((w) => /\d/.test(w) && /[a-z]/i.test(w));
  const out = model ?? rest;
  return out.length > 18 ? `${out.slice(0, 17)}…` : out || "comparison";
};

/** A driver name's closing parenthetical note, "(edited)" in "Dayton Audio RSS265HF-4 (edited)". */
const nameNote = (name: string) => /\([^()]+\)$/.exec(name.trim())?.[0];

export function colorOf(s: AppState, id: string): string {
  const i = s.designs.findIndex((d) => d.id === id);
  if (i < 0) return KIND_COLORS.sealed[0]!;
  const kind = s.designs[i]!.kind;
  const shades = KIND_COLORS[kind];
  const nth = s.designs.slice(0, i).filter((d) => d.kind === kind).length;
  return shades[nth % shades.length]!;
}

export interface Design {
  design: DesignState;
  /** Name for charts and tables ("Ported", or "Ported vs RSS315HF" for the comparison run). */
  label: string;
  /** Line style: dashed for the comparison driver. */
  dash?: string;
  /** The same box with the comparison driver (drawn faint and dashed). */
  compare?: boolean;
  color: string;
  /** Net volume as built (a bandpass's rear chamber). */
  vb_l: number;
  /** The volume it acts as, when stuffing makes that differ from vb_l. */
  acting_l?: number;
  /**
   * With room or cabin gain on: the F3 of the box's response with that gain, which the chart's
   * F3 dots show in place of the box's own (the summary's F3 stays the box's own, as WinISD gives
   * it). Null when the gain keeps it from falling 3 dB in range.
   */
  f3Room?: number | null;
  /** System → Settings → Voice coil → Heated by the drive: where this design's coil settled (the result is at that temperature). */
  coil?: HeatedCoil;
  result: SimulationResult;
}


export function portOf(v: Omit<PortFields, "count" | "targetFb"> & { flare_cm?: number }, length_cm = v.length_cm): PortInput {
  return v.shape === "slot"
    ? { shape: "slot", width_cm: v.slotWidth_cm, height_cm: v.slotHeight_cm, length_cm }
    : { shape: "round", diameter_cm: v.diameter_cm, length_cm, ...(v.flare_cm! > 0 ? { flare_cm: v.flare_cm } : {}) };
}

/** Net volume of the calculator's box, with deductions for the design it feeds (if any). */
export function volumeFor(s: AppState, d: DesignState | undefined): VolumeResult {
  // One cabinet for every way: the way's own space in it (sections.ts).
  const own = spaceVolume(s, d);
  if (own) return own;
  return netVolume({
    ...volumeInputOf(s, d),
    // One cabinet: chambers for other ways built inside this box.
    chambers: chamberDeductions(s),
  });
}


export const linkedDesign = (s: AppState) => s.designs.find((d) => d.id === s.volume.link);

/**
 * The project as Build will build it: one way whose box in the speaker isn't linked to the cabinet
 * yet (Build links and sizes it when opened, #772) is taken in the cabinet Build would size for
 * it, not in the calculator's unlinked default box. Else `s` itself. So a project just opened
 * from the Design assistant has no cut-list rows about a box nobody sized (#1106), and System's
 * baffle step, diffraction and directivity are worked out on the cabinet Build makes (#1189).
 */
export function asBuilt(s: AppState): AppState {
  const c = canonical(s);
  if ((c.speaker?.ways.length ?? 0) > 1) return s;
  const d = speakerDesign(c, c.speaker?.ways[0]?.inSpeaker);
  if (!d || d.kind === "line" || d.kind === "ib" || d.kind === "ob" || s.volume.link === d.id) return s;
  return { ...s, volume: linkVolume(s, d.id) };
}

/**
 * The calculator's box as a new project has it: nobody has sized it or placed a driver on its
 * front. A typed size is kept as typed, and so is the default with a driver placed on it (a
 * v1.4.0 link with Baffle step on opens with v1.4.0's curves).
 */
const untouchedBox = (s: AppState) => {
  const v = s.volume;
  const d = DEFAULT_STATE.volume;
  if (!(v.link === "none" && v.shape === "box" && d.shape === "box" && v.width_cm === d.width_cm && v.height_cm === d.height_cm && v.depth_cm === d.depth_cm)) return false;
  return (s.speaker?.ways ?? []).every((w) => w.x_cm == null && w.y_cm == null);
};

/**
 * The cabinet the baffle step, diffraction and directivity are worked out on: the speaker's own,
 * or, for one way whose box is still the untouched default (not linked, not sized, no driver placed), the
 * one Build would make for its box (asBuilt), so the charts don't move when Build is first opened
 * (#1189). Only the cabinet's size: the way's box is simulated at its own Vb as before.
 * A bandpass's driver is inside, so its cabinet stays as entered.
 */
export const systemCabinet = (s: AppState): AppState["volume"] => (untouchedBox(s) && !inBandpass(s) ? asBuilt(s).volume : s.volume);

const inBandpass = (s: AppState) => {
  const c = canonical(s);
  return speakerDesign(c, c.speaker?.ways[0]?.inSpeaker)?.kind === "bandpass";
};

/**
 * Link the volume calculator to a design (or unlink it with "none"). Linking first sizes the
 * box for the design's own volume (same proportions), so the design's Vb and tuning don't jump
 * to whatever size the calculator held before.
 */
export function linkVolume(s: AppState, id: string): AppState["volume"] {
  const d = s.designs.find((x) => x.id === id);
  if (!d || id === "none") return { ...s.volume, link: "none" };
  if (s.volume.link === id) return s.volume;
  const dims = dimensionsFor(s, d, d.vb_l, "keep");
  return { ...(dims ?? s.volume), link: id };
}

/**
 * A speaker of two or more ways with its cabinet built for the woofer's box in the speaker (#772,
 * #1049): linked to that box (sized for it first, so its volume stays) whenever it isn't. Run on
 * every change and on load, so System's baffle, diffraction and levels always use the cabinet Build
 * will make; opening Build changes nothing. One way is left alone (Build links it when opened). A line, an infinite baffle or an open baffle builds its own cabinet.
 * Returns `s` itself when nothing changes.
 */
export function linkCabinet(s: AppState): AppState {
  const c = canonical(s);
  // One way keeps its own flow (decisions: its box volume follows the cabinet, so Build links it when opened).
  if ((c.speaker?.ways.length ?? 0) < 2) return s;
  const d = speakerDesign(c, c.speaker?.ways[0]?.inSpeaker);
  if (!d || d.kind === "line" || d.kind === "ib" || d.kind === "ob" || c.volume.link === d.id) return s;
  // One cabinet for every way: the solver sizes it (sections.ts fitCabinet); the link only says which box it is.
  if (isCovered(c)) return { ...s, volume: { ...s.volume, link: d.id } };
  const volume = linkVolume(c, d.id);
  return volume === c.volume ? s : { ...s, volume };
}

/**
 * The Vb a line shows (#1286 item 10, T-045): its air less the drivers, as its card's Volume and
 * every other box's Vb do (the line itself is simulated from its geometry). Other designs: `built`.
 */
export function shownVbOf(s: AppState, d: DesignState, built = builtVbOf(s, d)): number {
  if (d.kind !== "line") return built;
  return Math.max(0, built - s.volume.driverDisp_l * s.drivers * (s.isobaric ? 2 : 1));
}

/** A design's net volume as built: the calculator's result if it is linked, else its own field. */
export function builtVbOf(s: AppState, d: DesignState): number {
  if (d.kind === "line") return lineVolume(d);
  // One cabinet for every way: each way is simulated in its box's Vb; Build sizes its space for it (Checks says where it can't).
  if (s.speaker && s.speaker.ways.length > 1 && "vb_l" in d && isCovered(s)) return d.vb_l;
  // A cabinet whose deductions use up all its air: simulate the least box there is, not 0 or less (Checks says why).
  return s.volume.link === d.id ? Math.max(MIN_BUILT_VB_L, volumeFor(s, d).net_l) : d.vb_l;
}

/** The least net volume a box is simulated with when the cabinet leaves it none (litres). */
export const MIN_BUILT_VB_L = 0.01;

/**
 * How many times bigger a design's box acts than it is built: its stuffing's gain, or (no
 * stuffing, System → Settings → "Qa makes the box bigger") the gain of Settings' Qa, VituixCAD's way.
 * Stuffing wins: its gain is the same physics, so it never counts twice.
 */
export function actingFactor(s: AppState, d: DesignState): number {
  if (d.kind === "line") return 1;
  const f = stuffFactor(d);
  if (f !== 1) return f;
  if (s.settings.qaVolume && (d.kind === "sealed" || d.kind === "vented" || d.kind === "pr")) return qaGain(lossesFor(s, d).qa);
  return 1;
}

/** The volume a design acts as, which the simulation and tuning use: the built volume, scaled by its stuffing (or Qa). */
export function vbOf(s: AppState, d: DesignState): number {
  return builtVbOf(s, d) * actingFactor(s, d);
}

/** What enclosureOf needs from Settings: Qa's volume gain on bandpass chambers, and the port-length vent delay. */
/**
 * Where Build cuts a box's port or PRs gives its distance from the cone (#1065): ventPlace.ts
 * registers that here when it loads (it needs the cut list and the cabinet plan, which import this
 * module, so it can't be imported from here). Every entry that simulates (the app, its workers,
 * headless) imports ventPlace.ts; without it a box counts its wall alone.
 */
let ventDistancesOf: ((s: AppState, d: DesignState, mode?: "on-axis" | "power") => number[] | null) | null = null;
let ventSpacingsOf: ((s: AppState, d: DesignState) => number[][] | null) | null = null;
export function useVentPlacement(fn: typeof ventDistancesOf, spacings?: typeof ventSpacingsOf): void {
  ventDistancesOf = fn;
  ventSpacingsOf = spacings ?? null;
}

export function enclosureOptsOf(s: AppState): EnclosureOpts {
  const place = ventDistancesOf;
  const apart = ventSpacingsOf;
  return {
    ...(place ? { ventDistances: (d: DesignState) => place(s, d) } : {}),
    ...(apart && s.settings.lineSpl === "power" ? { ventSpacings: (d: DesignState) => apart(s, d) } : {}),
    qaVolume: s.settings.qaVolume,
    portLength: s.settings.ventPlacement === "portLength" ? { endCorrection: endCorrectionOf(s), driverSd_cm2: s.ts.sd_cm2 } : undefined,
  };
}

/** Box losses for a design: Settings', with the box's own Ql (if any) and the Qa its stuffing sets. */
export function lossesFor(s: AppState, d: DesignState): Settings["losses"] {
  if (!stuffable(d.kind)) return s.settings.losses;
  const qa = stuffingEffect(d.stuffing, d.kind).qa;
  const ql = d.ql;
  if (qa === null && ql === undefined) return s.settings.losses;
  return { ...s.settings.losses, ...(ql !== undefined ? { ql } : {}), ...(qa !== null ? { qa } : {}) };
}

/** Hornresp's air: c = 344 m/s, ρ = 1.205 kg/m³. */
export const HORNRESP_AIR: Air = { rho: 1.205, c: 344 };
export const airOf = (s: AppState): Air =>
  s.settings.air === "winisd"
    ? WINISD_AIR
    : s.settings.air === "hornresp"
      ? HORNRESP_AIR
      : s.settings.air === "custom"
        ? airAt(s.settings.airConditions)
        : STANDARD_AIR;

/** Chuffing guideline, in whichever convention (peak or RMS) the user chose to display: the default of the setting. */
export const PORT_LIMIT = 17;
/** The chuffing line in use (System → Settings → Ports), in the displayed convention. */
export const portLimitOf = (s: Pick<AppState, "settings">): number => (s.settings.portLimit_ms > 0 ? s.settings.portLimit_ms : PORT_LIMIT);

/** Air distortion limit (HD2, %): the default of the setting. */
export const AIR_LIMIT = 10;
/** The air distortion limit in use (System → Settings → Limits), % HD2. */
export const airLimitOf = (s: Pick<AppState, "settings">): number => (s.settings.airLimit_pct > 0 ? s.settings.airLimit_pct : AIR_LIMIT);
/** Polytropic exponent of the box air for each fill (1.4 adiabatic, empty; heavy fill tends towards 1.0, isothermal). */
export const AIR_FILL_N: Record<AppState["settings"]["airFill"], number> = { empty: 1.4, lined: 1.3, filled: 1.2, packed: 1.1 };
/** Whether a design encloses air behind the cone: No box (open rear) and open baffle don't. */
export const hasBoxAir = (d: Pick<Design, "design">): boolean => !(d.design.kind === "ib" && d.design.rear === "open") && d.design.kind !== "ob";
/**
 * Whether a design has air the Air distortion chart can show: a box's air spring or a line's path.
 * No box (open rear) and open baffle have none; the engine gives them all zeros.
 */
export const hasAirDistortion = (d: Pick<Design, "design" | "result">): boolean => !!d.result.airHd2 && hasBoxAir(d);
/** Above this compression (ΔV/Vb) the air distortion estimate loosens; above twice it, it's outside the model. */
export const AIR_COMPRESSION_CAUTION = 0.1;

/**
 * Dual voice coil: factors that turn the entered Re (and Le) and Qes into the values for
 * the coils as wired. Per coil (other coil open) Re1, Bl1, Qes1; both coils driven:
 * parallel → Re1/2, Bl1, Qes1/2; series → 2·Re1, 2·Bl1, Qes1/2. Fs, Qms, Vas don't change.
 */
export function dvcFactors(s: AppState): { re: number; qes: number } {
  if (!s.dvc.on) return { re: 1, qes: 1 };
  const reOne = { one: 1, parallel: 2, series: 0.5 }[s.dvc.entered];
  const qesOne = s.dvc.entered === "one" ? 1 : 2;
  return { re: reOne * (s.dvc.wired === "parallel" ? 0.5 : 2), qes: qesOne * 0.5 };
}

/** Room / cabin gain settings in engine form, or null when off. */
export function roomGainOf(s: AppState) {
  const g = s.roomGain;
  if (g.mode === "curve") return g.curve && g.curve.f.length >= 2 ? { curve: { f: g.curve.f, v: g.curve.v } } : null;
  if (g.mode === "off" || !(g.length_cm > 0)) return null;
  return { f0: transitionFrequency(g.length_cm / 100, airOf(s).c), slopeDbPerOct: g.slope, maxDb: g.max_db };
}

export function solveDriver(s: AppState): SolveResult {
  return solveTs(s.ts, 0.03, airOf(s));
}

/** The solved driver in the form the alignment helpers need, or null if incomplete. */
export function alignmentDriver(solved: SolveResult, s: AppState) {
  const v = solved.values;
  if (solved.missing.length > 0) return null;
  // An isobaric pair has the same Fs and Qs with half the Vas.
  // No Ql: the textbook presets are the lossless alignments. The WinISD-style ones (the default)
  // come from WinISD's own curves, which need Re (as wired) for its 0.1 Ω amplifier resistance.
  // The amplifier's Rg in series with each driver's coil (#1580), so a preset's Qtc is the one the
  // summary shows for one driver at any Rg. Per driver as WinISD's wizard takes it: with several
  // drivers the simulation shares Rg between them (N·Rg each in parallel), the presets don't, so
  // the default (0.1 Ω) sizes every count's boxes as WinISD does.
  const dvc = dvcFactors(s);
  const rg = s.settings.rg > 0 ? s.settings.rg : 0;
  return {
    fs: v.fs!,
    qms: v.qms!,
    qes: v.qes! * dvc.qes,
    vas_l: v.vas_l! / (s.isobaric ? 2 : 1),
    ...(v.re && v.re > 0 ? { re: v.re * dvc.re } : {}),
    rg,
    style: s.settings.alignments,
  };
}

/** The line's pieces for the engine: each section runs from the previous end area to its own. */
export function lineSegmentsOf(d: LineDesign): LineInput["segments"] {
  let start = d.closedArea_cm2;
  return d.sections.map((x) => {
    const seg = { length_cm: x.length_cm, startArea_cm2: start, endArea_cm2: x.endArea_cm2, taper: x.taper, fill_kgm3: x.fill_kgm3 };
    start = x.endArea_cm2;
    return seg;
  });
}

export const lineLength = (d: LineDesign) => d.sections.reduce((a, x) => a + x.length_cm, 0);

/** Folded layout of a line design (lengths in mm). */
export function lineFoldOf(d: LineDesign, wall_mm: number, driverCutout?: number) {
  return foldLine({
    segments: lineSegmentsOf(d),
    width: d.fold.width_cm * 10,
    folds: d.fold.folds,
    wall: wall_mm,
    driverAt_mm: d.end === "horn" ? 0 : d.driverAt_cm * 10,
    driverCutout,
    port: d.end === "port" ? { holeDiameter: (d.portDiameter_cm + 2 * d.portFlare_cm) * 10, length: d.portLength_cm * 10 } : undefined,
    ...(d.end === "tapped" ? { tap_mm: d.tapAt_cm * 10 } : {}),
    ...(d.end === "horn" ? { horn: { rear_l: d.rearChamber_l, throat_l: d.throatChamber_l } } : {}),
  });
}

/** Engine input for a line design. */
export function lineInputOf(d: LineDesign, wall_mm = 18): LineInput {
  const L = lineLength(d);
  let mouthDistance = 0;
  if (d.mouth === "custom") mouthDistance = d.mouthDistance_cm;
  else if (d.mouth === "back" && d.end !== "horn") {
    try {
      mouthDistance = lineFoldOf(d, wall_mm).outside.depth / 10;
    } catch {
      mouthDistance = 0;
    }
  }
  // A tapped horn's driver leaves room for its front tap before the mouth, and the tap is held
  // between the two: a tap typed past the mouth (or before the driver) would throw in the engine
  // and the box would vanish from the charts without a word (#1229).
  const driverAt = d.end === "horn" ? 0 : Math.min(Math.max(0, d.driverAt_cm), L - (d.end === "tapped" ? 0.3 : 0.1));
  return {
    kind: "line",
    segments: lineSegmentsOf(d),
    driverAt_cm: driverAt,
    ...(d.end === "tapped" ? { tap_cm: Math.min(Math.max(d.tapAt_cm, driverAt + 0.1), L - 0.1) } : {}),
    ...(d.end === "horn" ? { frontLoaded: { rear_l: Math.max(0.01, d.rearChamber_l), throat_l: Math.max(0, d.throatChamber_l) } } : {}),
    ...(d.end === "port"
      ? { port: { shape: "round" as const, diameter_cm: d.portDiameter_cm, length_cm: d.portLength_cm, ...(d.portFlare_cm > 0 ? { flare_cm: d.portFlare_cm } : {}) } }
      : {}),
    ...(mouthDistance > 0 ? { mouthDistance_cm: mouthDistance } : {}),
  };
}

/** Inside volume of a line design (litres), port excluded; a horn's chambers included. */
export function lineVolume(d: LineDesign): number {
  try {
    const chambers = d.end === "horn" ? Math.max(0, d.rearChamber_l) + Math.max(0, d.throatChamber_l) : 0;
    return lineNetwork(lineInputOf(d)).volume_l + chambers;
  } catch {
    return 0;
  }
}

/**
 * How far a box's port or (first group of) PRs (a 6th-order parallel box: its rear opening from
 * the front one) is from the cone, cm; 0 = side by side. With the project: where Build cuts it, in
 * the SPL mode's sense (ventPlace.ts, #1065); with the volume alone: the asked wall's estimate.
 */
export function ventDistanceOf(d: DesignState, volume?: AppState["volume"], s?: AppState): number {
  if (d.kind === "bandpass") return d.order === "6p" ? (d.ventDistance_cm ?? 0) : 0;
  if (d.kind !== "vented" && d.kind !== "pr") return 0;
  if (s && ventDistancesOf) return ventDistancesOf(s, d)?.[0] ?? 0;
  if (d.ventAt === "custom") return d.ventDistance_cm ?? 0;
  const wall = d.vent?.wall ?? "front";
  if (wall === "front") return 0;
  const depth = backDepthOf(d, volume) ?? 0;
  return wall === "back" ? depth : depth / 2;
}

/** The wall the cut list is asked to put a box's port row (or first PR group) on (undefined: beside the driver). */
export const askedWallOf = (d: DesignState | null | undefined) => cutWallOf(d, 0);

/** The outside depth a port on the back panel sits from the cone, when the calculator is linked to this box. */
export function backDepthOf(d: DesignState, volume?: AppState["volume"]): number | null {
  if (!volume || volume.link !== d.id) return null;
  if (volume.shape === "box") return volume.depth_cm;
  if (volume.shape === "wedge") return (volume.depth_cm + volume.topDepth_cm) / 2;
  return null;
}

export type EnclosureOpts = {
  /** Each PR group's (a port row: one) distance from the cone, cm (ventPlace.ts); absent: the asked wall's estimate. */
  ventDistances?: (d: DesignState) => number[] | null;
  /** A PR box's groups' spacing in pairs, cm (ventPlace.ts; radiated-power SPL only). */
  ventSpacings?: (d: DesignState) => number[][] | null;
  qaVolume?: boolean;
  portLength?: { endCorrection: number; driverSd_cm2?: number };
};

export function enclosureOf(d: DesignState, vb: number, losses: Settings["losses"], wall_mm = 18, volume?: AppState["volume"], opts?: EnclosureOpts): EnclosureInput {
  const { ql, qa, qp } = losses;
  const placed = opts?.ventDistances?.(d) ?? null;
  let dv = placed ? (placed[0] ?? 0) : ventDistanceOf(d, volume);
  // PR groups at their own distances (#994): sent only when they differ from group 1's.
  const groupDist = placed && placed.length > 1 && placed.some((x) => x !== placed[0]) ? placed : null;
  // Radiated power: the groups' real spacing in pairs (#1076).
  const spacing = d.kind === "pr" && d.extra.length && placed ? (opts?.ventSpacings?.(d) ?? null) : null;
  // "Port length" placement (VituixCAD, D16): only for a port or PRs on the front with no typed distance. Vented: a side-by-side port is heard later by its physical
  // length (no end correction: that fits VituixCAD's group delay for four port lengths within 0.07 ms).
  // Passive radiator: VituixCAD (measured) delays it by the centre spacing of driver and PR side by
  // side, (Dd + Dpr) / 2 with D = 2 sqrt(Sd / pi), whatever the PR count. With mixed PR groups the largest Sd is used.
  if (opts?.portLength && dv === 0 && !groupDist && (d.kind === "vented" || d.kind === "pr") && !d.ventAt && (d.vent?.wall ?? "front") === "front") {
    if (d.kind === "vented") dv = portOf(d).length_cm;
    else {
      const sdd = opts.portLength.driverSd_cm2;
      const sdp = Math.max(d.params.sd_cm2, ...d.extra.map((g) => g.params.sd_cm2));
      if (sdd !== undefined && sdd > 0 && Number.isFinite(sdd) && sdp > 0 && Number.isFinite(sdp)) {
        dv = (Math.sqrt(sdd / Math.PI) + Math.sqrt(sdp / Math.PI));
      }
    }
  }
  const at = dv > 0 ? { ventDistance_cm: dv } : {};
  switch (d.kind) {
    case "line":
      return lineInputOf(d, wall_mm);
    case "sealed":
      return { kind: "sealed", vb_l: vb, ql, qa };
    case "ib":
      // The rear space's leak is never heard (engine); an open rear has no box at all.
      return d.rear === "open" ? { kind: "infinite-baffle" } : { kind: "infinite-baffle", rear_l: vb, ql, qa };
    case "ob":
      return { kind: "open-baffle", frame: d.frame, w_cm: d.w_cm, h_cm: d.h_cm, x_cm: d.x_cm, y_cm: d.y_cm, t_cm: d.t_cm, ...(d.frame === "flat" ? {} : { depth_cm: d.depth_cm }) };
    case "vented":
      return { kind: "vented", vb_l: vb, port: portOf(d), portCount: d.count, ql, qa, qp, ...at };
    case "pr":
      return {
        kind: "passive-radiator",
        vb_l: vb,
        pr: d.params,
        prCount: d.count,
        addedMass_g: d.addedMass_g,
        extraPrs: d.extra.map((g, k) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g, ...(groupDist ? { ventDistance_cm: groupDist[k + 1] ?? dv } : {}) })),
        ...(spacing ? { groupSpacing_cm: spacing } : {}),
        ql,
        qa,
        ...at,
      };
    case "bandpass": {
      // Each chamber has its own losses when the design sets them; otherwise both use Settings.
      const fl = d.losses?.front ?? losses;
      const rl = d.losses?.rear ?? losses;
      // Qa's volume gain (Settings), per chamber: sealed/vented/pr get theirs through vbOf.
      const g = (q: number) => (opts?.qaVolume ? qaGain(q) : 1);
      const rearVb = vb * g(rl.qa);
      const frontVb = d.frontVb_l * g(fl.qa);
      return {
        kind: "bandpass",
        rear:
          d.order === "4"
            ? { vb_l: rearVb, ql: rl.ql, qa: rl.qa }
            : d.rearOpening === "pr"
              ? { vb_l: rearVb, prs: groupsOf(d.rearPrs), ql: rl.ql, qa: rl.qa }
              : { vb_l: rearVb, port: portOf(d.rear), portCount: d.rear.count, ...rl },
        front:
          d.frontOpening === "pr"
            ? { vb_l: frontVb, prs: groupsOf(d.frontPrs), ql: fl.ql, qa: fl.qa }
            : { vb_l: frontVb, port: portOf(d.front), portCount: d.front.count, ...fl },
        rearPortTo: d.order === "6s" ? "front" : "outside",
        qicl: d.losses?.qicl ?? 100,
        ...at,
      };
    }
  }
}

/** The driver as the engine sees it (DVC wiring and coil model applied). Needs a complete solve. */
export function driverInputOf(s: AppState, solved: SolveResult): DriverInput {
  const t = solved.values;
  const k = dvcFactors(s);
  return {
    fs: t.fs!,
    qms: t.qms!,
    qes: t.qes! * k.qes,
    vas_l: t.vas_l!,
    re: t.re! * k.re,
    sd_cm2: t.sd_cm2!,
    le_mh: s.settings.inductance ? s.le_mh * k.re : 0,
    // L2 and R2 are coil impedances too, so they scale with DVC wiring like Re and Le.
    ...(s.settings.inductance && s.l2_mh > 0 && s.r2_ohm > 0 ? { l2_mh: s.l2_mh * k.re, r2_ohm: s.r2_ohm * k.re } : {}),
    // Frequency-dependent damping is mechanical: DVC wiring doesn't touch it.
    ...(s.fdd && s.fdd.ams_mm_per_n > 0 ? { fdd: s.fdd } : {}),
    // The semi-inductance model's parts are coil impedances too.
    ...(s.settings.inductance && semiActive(s.semi)
      ? {
          semi: {
            leb_mh: s.semi.leb_mh * k.re,
            le_mh: s.semi.le_mh * k.re,
            ke: s.semi.ke * k.re,
            rss_ohm: s.semi.rss_ohm * k.re,
            ...(s.semi.re_ohm && s.semi.re_ohm > 0 ? { re_ohm: s.semi.re_ohm * k.re } : {}),
          },
        }
      : {}),
    // 0 = not known (an imported driver without them).
    xmax_mm: s.xmax_mm > 0 ? s.xmax_mm : undefined,
    pe_w: s.pe_w > 0 ? s.pe_w : undefined,
  };
}

/** The port end correction in use (System → Settings → Ports): K × the equivalent diameter. */
export const endCorrectionOf = (s: Pick<AppState, "settings">): number => s.settings.endCorrection ?? DEFAULT_END_CORRECTION;

/** Whether any design that's on is an open baffle. */
export const hasOpenBaffle = (s: Pick<AppState, "designs">) => s.designs.some((d) => d.on && d.kind === "ob");

/** Whether every design that's on is an open baffle (none boxed): the baffle step has nothing to act on. */
export const onlyOpenBaffles = (s: Pick<AppState, "designs">) => hasOpenBaffle(s) && s.designs.every((d) => !d.on || d.kind === "ob");

/** Shown where the baffle step or Driver curve would act on an open baffle. */
export const OB_BAFFLE_HINT = "Open baffle: no baffle step; the dipole model covers it.";

/**
 * How every design is driven and simulated (drive level, wiring, filters, air…), without EQ.
 * `search`: for runs over many boxes (assistant, presets, fits), where the box air's distortion
 * is worked out only if it counts in Max SPL.
 */
/** The frequency range of a multi-way speaker's way's own charts (null: a 1-way project's bass range). */
function rangeOfWay(s: AppState): { fMin: number; fMax: number; points: number } | null {
  const role = s.speaker.ways[s.speaker.viewWay ?? 0]?.role;
  // A subwoofer plays only the bass, in any number of ways: it keeps a 1-way project's bass range.
  if (role === "subwoofer") return null;
  if (role === "tweeter" || role === "supertweeter") return { fMin: 100, fMax: 20000, points: 400 };
  if (role === "mid") return { fMin: 20, fMax: 20000, points: 500 };
  if (role === "midbass") return { fMin: 10, fMax: 5000, points: 450 };
  // A full-range driver plays (nearly) everything, alone or not.
  if (role === "fullrange") return { fMin: 10, fMax: 20000, points: 500 };
  // The woofer of a 2-way or more: up through its crossover too (above its splice the chart marks the box model as approximate).
  if (role && (s.speaker.ways.length ?? 0) > 1) return { fMin: 10, fMax: 20000, points: 500 };
  return null;
}

type Network = NonNullable<SimulationOptions["network"]>;
const networks = new Map<string, Network>();
/**
 * The shown way's network as Hornresp's and the SPICE netlist's four passive branches, for their
 * exports; null with no parts or when it doesn't fit them (passiveOfNetwork).
 */
export function passiveForExport(s: AppState) {
  return passiveOfNetwork(s.speaker.ways[s.speaker.viewWay ?? 0]?.network ?? []);
}

/**
 * The shown way's crossover network as a two-port (its parts, switched-off ones left out), or null
 * with none: a way's own charts are its driver through its crossover, at any number of ways.
 * Cached by the parts, so dragging a box's volume doesn't rebuild it.
 */
export function wayNetworkOf(s: AppState): Network | null {
  const parts = s.speaker.ways[s.speaker.viewWay ?? 0]?.network.filter((p) => !p.off) ?? [];
  if (!parts.length) return null;
  const key = JSON.stringify(parts);
  let n = networks.get(key);
  if (!n) {
    n = ladderTwoPort(parts);
    if (networks.size >= 32) networks.delete(networks.keys().next().value!);
    networks.set(key, n);
  }
  return n;
}

export function simOptionsOf(s: AppState, search = false) {
  // One amplifier, one voltage (#791): an upper way's watts are the lowest way's voltage.
  const shared = s.speaker?.viewWay ? speakerVoltsOf(s) : null;
  return {
    rg: s.settings.rg,
    endCorrection: endCorrectionOf(s),
    power: shared ?? (s.drive === "volts" ? s.volts : s.power),
    convention: shared !== null || s.drive === "volts" ? ("volts" as const) : undefined,
    drivers: s.drivers,
    wiring: s.wiring,
    isobaric: s.isobaric ? { coils: s.isoCoils } : null,
    // A multi-way speaker's upper ways play far above the bass: their charts span their own range.
    ...(rangeOfWay(s) ?? {
      fMin: 10,
      // The baffle step and its ripple, or port pipe resonances, sit higher up than the bass: show up to 1 kHz then.
      // So do an open baffle's dipole peak and first null.
      fMax: s.baffle.on || s.settings.portModel === "pipe" || hasOpenBaffle(s) ? 1000 : 500,
      points: s.baffle.on || s.settings.portModel === "pipe" || hasOpenBaffle(s) ? 400 : 300,
    }),
    highPass: s.highPass.on ? { type: s.highPass.type, order: s.highPass.order, freq: s.highPass.freq } : null,
    lowPass: lowPassOf(s),
    air: airOf(s),
    // The limit is in the displayed convention; the engine works in peak.
    portVelocityLimit: s.settings.velocity === "rms" ? portLimitOf(s) * Math.SQRT2 : portLimitOf(s),
    portCompression: s.settings.portCompression,
    // Always worked out for boxes (it changes nothing else); counted in Max SPL only when set.
    airDistortion:
      search && !s.settings.airInMaxSpl ? null : { threshold: airLimitOf(s) / 100, limit: s.settings.airInMaxSpl, n: AIR_FILL_N[s.settings.airFill] },
    splFrom: s.settings.lineSpl === "power" ? ("power" as const) : undefined,
    portModel: s.settings.portModel === "pipe" ? ("pipe" as const) : undefined,
    leakage: s.settings.leakage === "absorbed" ? ("absorbed" as const) : undefined,
    f3From: s.settings.f3From === "peak" ? ("peak" as const) : undefined,
    driveModel: s.settings.driveModel,
    coneLoad: s.settings.coneLoad === "piston" ? ("piston" as const) : undefined,
    coilTemp_C: s.settings.coilMode === "fixed" && s.settings.coilTemp_C > 20 ? s.settings.coilTemp_C : undefined,
    thermalLimit: s.settings.thermalLimit === "nominal" ? undefined : s.settings.thermalLimit,
    thermal: thermalOf(s),
    // Coil limit + program: the coil's temperature depends on the signal, so the engine needs the crest.
    ...(s.settings.thermalLimit === "coil" && s.settings.signal.program ? { crest_dB: crestOf(s.settings.signal) } : {}),
    // The Power chart and the heated coil: where the power goes, and the coil's loop (not for searches).
    ...(search ? {} : { powerBreakdown: true }),
    amp:
      s.settings.ampVolts > 0 || s.settings.ampAmps > 0 || s.settings.ampWatts > 0
        ? {
            ...(s.settings.ampVolts > 0 ? { volts: s.settings.ampVolts } : {}),
            ...(s.settings.ampAmps > 0 ? { amps: s.settings.ampAmps } : {}),
            ...(s.settings.ampWatts > 0 ? { watts: s.settings.ampWatts } : {}),
          }
        : null,
  };
}

/** The driver's reference efficiency η0 = 4π²·fs³·Vas / (c³·Qes) (half space), or null without those values. */
export function eta0Of(v: { fs?: number; vas_l?: number; qes?: number }, c: number): number | null {
  if (!(v.fs! > 0 && v.vas_l! > 0 && v.qes! > 0)) return null;
  return (4 * Math.PI ** 2 * v.fs! ** 3 * (v.vas_l! / 1000)) / (c ** 3 * v.qes!);
}

/** The coil's thermal model for the engine: R_th typed in (else from Pe), T_max, the air around it. */
export function thermalOf(s: AppState): { rth?: number; tmax_C: number; ambient_C: number } {
  return { ...(s.rth_k_w > 0 ? { rth: s.rth_k_w } : {}), tmax_C: s.tmax_C, ambient_C: s.settings.ambient_C };
}

/** A design's heated coil (System → Settings → Voice coil → Heated by the drive): where it settles on the drive's pink noise. */
export interface HeatedCoil {
  tempC: number;
  /** The coil couldn't settle (capped at 400 °C). */
  runaway: boolean;
  /** Re cold and hot (Ω, the bank's coil as one: an isobaric pair counts as one). */
  re20: number;
  reHot: number;
  /** Output lost against a cold coil, averaged over the heating band (dB, ≤ 0). */
  compressionDb: number;
}

/**
 * Every box with the main driver, then (when comparing) every box again with the comparison
 * driver, flagged `compare`. Lookups by design id find the main run first.
 */
export function runDesigns(s: AppState, solved: SolveResult): Design[] {
  const main = runFor(s, solved, false);
  const view = compareView(s);
  if (!view || main.length === 0) return main;
  const cmp = runFor(view, solveDriver(view), true);
  // "Box · driver" for both, so every legend says which driver a curve is.
  // With different counts or wiring, say so: "2 × RSS265HF-4", "2 × … in series".
  const counted = view.drivers !== s.drivers || view.wiring !== s.wiring;
  const tag = (x: AppState, name: string) => (counted && x.drivers > 1 ? `${x.drivers} × ${name}${x.wiring === "series" ? " in series" : ""}` : name);
  let mine = tag(s, compareShort(s.driverName, s.driverBrand));
  let theirs = tag(view, compareShort(view.driverName, view.driverBrand));
  if (theirs === mine) {
    // The same model twice (a sample against its datasheet, an edited copy): each name's own
    // closing note ("(edited)", "(measured)", "(Fs +15 %)") tells them apart, else "(compare)".
    const a = nameNote(s.driverName), b = nameNote(view.driverName);
    if (a && a !== b) mine = `${mine} ${a}`;
    theirs = `${theirs} ${b && b !== a ? b : "(compare)"}`;
  }
  return [
    ...main.map((d) => ({ ...d, label: `${d.design.name} · ${mine}` })),
    ...cmp.map((d) => ({ ...d, label: `${d.design.name} · ${theirs}`, dash: COMPARE_DASH, compare: true })),
  ];
}

/** A box's response for a preset preview: relative SPL (dB, 0 = its passband) from 10 to 200 Hz and its F3. */
export interface PresetPreview {
  freq: number[];
  db: number[];
  f3: number | null;
}

/**
 * The response a design would have, for the Preset picker's mini curves: the same simulation as
 * the charts (this driver, Settings), but the box alone — no EQ, high-pass, passive parts, baffle step or room
 * gain — so the curves compare the boxes themselves. Null while the driver is incomplete.
 */
export function presetPreview(s: AppState, solved: SolveResult, d: DesignState): PresetPreview | null {
  if (solved.missing.length > 0) return null;
  const vb = builtVbOf(s, d) * actingFactor(s, d);
  if (!(vb > 0) && d.kind !== "ob") return null; // an open baffle has no box
  try {
    const r = simulate(driverInputOf(s, solved), enclosureOf(d, vb, lossesFor(s, d), s.volume.wall_mm, s.volume, enclosureOptsOf(s)), { ...simOptionsOf(s), eq: [], highPass: null, lowPass: null, passive: null });
    const freq: number[] = [];
    const db: number[] = [];
    r.freq.forEach((f, i) => {
      if (f < 10 || f > 200) return;
      freq.push(f);
      db.push(r.spl[i]! - r.summary.f3RefSpl);
    });
    return { freq, db, f3: r.summary.f3 };
  } catch {
    return null;
  }
}

/** One design's impulse and step response (peak scaled to ±1), for the time chart. */
export interface Transient {
  label: string;
  color: string;
  dash?: string;
  t_ms: Float64Array;
  impulse: Float64Array;
  step: Float64Array;
}

/**
 * Impulse and step response of each box that's on (the box alone: no baffle step or room gain),
 * with EQ and the high-pass filter. SPL from radiated power, like Hornresp, so the top end falls
 * as a real cone's does instead of a point source's. 48 kHz, up to 20 kHz.
 */
export function transientsOf(s: AppState, solved: SolveResult, designs: Design[]): Transient[] {
  if (solved.missing.length > 0) return [];
  const driver = driverInputOf(s, solved);
  const opts = { ...simOptionsOf(s), network: wayNetworkOf(s) };
  const out: Transient[] = [];
  for (const x of designs) {
    if (x.compare) continue;
    const d = x.design;
    const vb = vbOf(s, d);
    const eq = s.eq
      .filter((e) => e.on && (e.target === "all" || e.target === d.id))
      .map(({ id: _id, on: _on, target: _t, ...stage }) => stage as EqStage);
    try {
      const r = transientResponse(driver, enclosureOf(d, vb, lossesFor(s, d), s.volume.wall_mm, s.volume, enclosureOptsOf(s)), { ...opts, eq, splFrom: "power", pathMode: s.settings.lineSpl }, { length: 16384 });
      out.push({ label: x.label, color: x.color, ...(x.dash ? { dash: x.dash } : {}), ...r });
    } catch {
      // Mid-edit: leave it out.
    }
  }
  return out;
}

function runFor(s: AppState, solved: SolveResult, isCompare: boolean): Design[] {
  if (solved.missing.length > 0) return [];
  const driver = driverInputOf(s, solved);
  // The way's own charts: its driver through its crossover parts (the engine uses the one-way
  // passive parts instead while those are on). Not in simOptionsOf: a two-port can't go to a worker.
  const opts = { ...simOptionsOf(s), network: wayNetworkOf(s) };
  const out: Design[] = [];
  for (const d of s.designs) {
    if (!d.on) continue;
    const built = builtVbOf(s, d);
    const vb = built * actingFactor(s, d);
    if (!(vb > 0) && d.kind !== "ob") continue; // an open baffle has no box
    const eq = s.eq
      .filter((e) => e.on && (e.target === "all" || e.target === d.id))
      .map(({ id: _id, on: _on, target: _t, ...stage }) => stage as EqStage);
    try {
      // System → Settings → SPL applies to every design: in front of the box (default, like WinISD) or from radiated power (like Hornresp).
      const encl = enclosureOf(d, vb, lossesFor(s, d), s.volume.wall_mm, s.volume, enclosureOptsOf(s));
      let result = simulate(driver, encl, { ...opts, eq });
      let coil: HeatedCoil | null = null;
      const eq0 = heatedBy(s, result);
      if (eq0) {
        // The design again with the coil where the drive heats it, at the volts shown for the drive
        // (the cold coil's, #1694): the same volts System plays every way at.
        const parts = result.coilParts!;
        result = simulate(driver, encl, { ...opts, eq, coilTemp_C: eq0.tempC, coldWatts: true });
        coil = { tempC: eq0.tempC, runaway: eq0.runaway, re20: parts.re20, reHot: reAt(parts.re20, eq0.tempC), compressionDb: bandMean(result.freq, eq0.compressionDb, s.settings.heatBand) };
      }
      if (s.settings.velocity === "rms") {
        if (result.portVelocity) result.portVelocity = result.portVelocity.map((v) => v / Math.SQRT2);
        if (result.rearPortVelocity) result.rearPortVelocity = result.rearPortVelocity.map((v) => v / Math.SQRT2);
      }
      // An open baffle radiates into full space with its own edges: no baffle step on top.
      const step = d.kind === "ob" ? null : baffleOf(s, driver.sd_cm2);
      if (step) {
        const db = baffleCache(result.freq, step);
        result.spl = result.spl.map((v, i) => v + db[i]!);
        result.maxSpl = result.maxSpl.map((v, i) => v + db[i]!);
        if (result.programSpl) result.programSpl = result.programSpl.map((v, i) => v + db[i]!);
        result.ceilings = liftCeilings(result.ceilings, db);
        if (result.parts) result.parts = { cone: result.parts.cone.map((v, i) => v + db[i]!), mouth: result.parts.mouth.map((v, i) => v + db[i]!) };
        if (result.splSideBySide) result.splSideBySide = result.splSideBySide.map((v, i) => v + db[i]!);
      }
      const room = roomGainOf(s);
      let f3Room: number | null | undefined;
      if (room) {
        const lift = result.freq.map((f) => roomGainDb(f, room));
        // The F3 in the room or car: the box's own response (no baffle step) plus the gain.
        const ref = result.summary.f3RefSpl;
        const rel = result.spl.map((v, i) => v - (step ? baffleCache(result.freq, step)[i]! : 0) + lift[i]! - ref);
        f3Room = (d.kind === "line" ? lowEdge(result.freq, rel) : minus3Points(result.freq, rel, d.kind === "bandpass"))[0] ?? null;
        result.spl = result.spl.map((v, i) => v + lift[i]!);
        result.maxSpl = result.maxSpl.map((v, i) => v + lift[i]!);
        if (result.programSpl) result.programSpl = result.programSpl.map((v, i) => v + lift[i]!);
        result.ceilings = liftCeilings(result.ceilings, lift);
        if (result.parts) result.parts = { cone: result.parts.cone.map((v, i) => v + lift[i]!), mouth: result.parts.mouth.map((v, i) => v + lift[i]!) };
        if (result.splSideBySide) result.splSideBySide = result.splSideBySide.map((v, i) => v + lift[i]!);
      }
      out.push({
        design: d,
        label: d.name,
        compare: isCompare || undefined,
        color: colorOf(s, d.id),
        vb_l: shownVbOf(s, d, built),
        ...(vb !== built ? { acting_l: vb } : {}),
        ...(f3Room !== undefined ? { f3Room } : {}),
        ...(coil ? { coil } : {}),
        result,
      });
    } catch {
      // Invalid input mid-edit: skip this design until the numbers make sense again.
    }
  }
  return out;
}

/** Where the drive heats the coil of a cold simulation (its coilParts); null unless Settings heats it and the driver has a thermal model. */
function heatedBy(s: AppState, cold: SimulationResult, scale = 1): ReturnType<typeof programEquilibrium> {
  const parts = cold.coilParts;
  return s.settings.coilMode === "heated" && parts?.thermal ? programEquilibrium(parts, cold.freq, parts.thermal, s.settings.heatBand, scale) : null;
}

/**
 * System's heated coil (#1662): the options that simulate a way (`v`: its view) with its coil where
 * the drive heats it through its crossover network and EQ, as its own tab does. `gain`: the way's
 * level trim (×), which scales its drive. Empty when Settings doesn't heat the coil, or without Pe or R_th.
 */
export function heatedCoilOpts(v: AppState, driver: DriverInput, box: EnclosureInput, eq: EqStage[], gain = 1): Pick<SimulationOptions, "coilTemp_C" | "coldWatts"> {
  if (v.settings.coilMode !== "heated") return {};
  // On the tab's own grid, so one way with no trim settles at the tab's temperature exactly.
  const cold = simulate(driver, box, { ...simOptionsOf(v, true), coilParts: true, network: wayNetworkOf(v), eq });
  const at = heatedBy(v, cold, gain);
  return at ? { coilTemp_C: at.tempC, coldWatts: true } : {};
}

/** The mean of a curve over a band (log-frequency weights, as pink noise), dB. */
function bandMean(freq: ArrayLike<number>, y: ArrayLike<number>, band: readonly [number, number]): number {
  const w = pinkWeights(freq, band);
  if (!w) return 0;
  let m = 0;
  for (let i = 0; i < w.length; i++) m += w[i]! * y[i]!;
  return m;
}

/** Max SPL's two ceilings moved by the same dB as maxSpl (baffle step, room or cabin gain). */
function liftCeilings(c: SimulationResult["ceilings"], db: ArrayLike<number>): SimulationResult["ceilings"] {
  return { ...c, avgSpl: c.avgSpl.map((v, i) => v + db[i]!), peakSpl: c.peakSpl.map((v, i) => v + db[i]!) };
}

/** The front baffle for the baffle step, or null when it's off or the size is unusable. */
export function baffleOf(s: AppState, sd_cm2?: number): Baffle | null {
  return s.baffle.on ? baffleGeometry(s, sd_cm2) : null;
}

/**
 * The front baffle and the driver's place on it, whether or not Baffle step is on the charts (the
 * Driver curve window uses it either way): a box-shaped cabinet's front (for one way whose box is
 * still the untouched default, the cabinet Build would make for it, #1189), else the typed size;
 * null when the size is unusable.
 */
export function baffleGeometry(s: AppState, sd_cm2?: number): Baffle | null {
  const { w, h } = frontSize(s);
  if (!(w > 0 && h > 0)) return null;
  const p = driverPlace(s, w, h);
  return {
    width: w / 100,
    height: h / 100,
    x: Math.min(w, Math.max(0, p.x_cm)) / 100,
    y: Math.min(h, Math.max(0, p.y_cm)) / 100,
    sd_cm2,
    c: airOf(s).c,
  };
}

/** The front the baffle step is worked out on (cm): a box-shaped cabinet's (systemCabinet), else Baffle step's typed size. */
export function frontSize(s: AppState): { w: number; h: number } {
  const v = systemCabinet(s);
  return v.shape === "box" ? { w: v.width_cm, h: v.height_cm } : { w: s.baffle.width_cm, h: s.baffle.height_cm };
}

/**
 * Where the shown way's driver sits on the front (cm from the left and top): its place in Build →
 * Front, else the default layout (centred, highest way at the top).
 */
export function driverPlace(s: AppState, w: number, h: number): { x_cm: number; y_cm: number } {
  const k = s.speaker.viewWay ?? 0;
  const sd = allWays(s).map((x) => x.ts.sd_cm2 ?? 50);
  const p = placements(s, sd, { width_cm: w, height_cm: h })[k];
  return p ? { x_cm: p.x_cm, y_cm: p.y_cm } : { x_cm: w / 2, y_cm: h / 2 };
}

/** Is the driver centre off Baffle step's baffle (on or past an edge)? */
export function driverOffBaffle(s: AppState): boolean {
  const { w, h } = frontSize(s);
  const p = driverPlace(s, w, h);
  return p.x_cm <= 0 || p.x_cm >= w || p.y_cm <= 0 || p.y_cm >= h;
}

/** The baffle step (dB) at these frequencies, or null when it's off. */
export function baffleDbFor(s: AppState, freq: Float64Array, sd_cm2?: number): Float64Array | null {
  const b = baffleOf(s, sd_cm2);
  return b ? baffleCache(freq, b) : null;
}

// The step only depends on the baffle and frequencies: compute it once per change.
let lastBaffle: { key: string; db: Float64Array } | null = null;
function baffleCache(freq: Float64Array, b: Baffle): Float64Array {
  const key = JSON.stringify([b, freq.length, freq[0], freq[freq.length - 1]]);
  if (lastBaffle?.key !== key) lastBaffle = { key, db: baffleStepDb(freq, b) };
  return lastBaffle.db;
}

/** Number of passive radiators in a PR design, all groups together. */

const groupsOf = (gs: PrGroupState[]) => gs.map((g) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g }));

/** What each entry of a result's prGroups is, in the same order: for chart labels and CSV columns. */
export function prGroupLabels(d: DesignState): string[] {
  if (d.kind === "pr") return [d.prName, ...d.extra.map((g) => g.prName)];
  if (d.kind !== "bandpass") return [];
  const out: string[] = [];
  const add = (where: string, gs: PrGroupState[]) =>
    gs.forEach((g) => out.push(gs.length > 1 ? `${where} PRs, ${g.prName}` : `${where} PRs`));
  if (d.frontOpening === "pr") add("front", d.frontPrs);
  if (d.order !== "4" && d.rearOpening === "pr") add("rear", d.rearPrs);
  return out;
}

/** Every PR travel limit used by a design, for redlines (`mech`: the maker's Xmech, no linear Xmax published). */
export function prLimits(d: DesignState): { mm: number; mech: boolean }[] {
  const ps =
    d.kind === "pr"
      ? [d.params, ...d.extra.map((g) => g.params)]
      : d.kind === "bandpass"
        ? [...(d.frontOpening === "pr" ? d.frontPrs : []), ...(d.order !== "4" && d.rearOpening === "pr" ? d.rearPrs : [])].map((g) => g.params)
        : [];
  return ps.map((p) => ({ mm: p.xmax_mm, mech: !!p.xmech }));
}

/** Each PR group's cone area (cm²), in the engine's group order (as prLimits). */
export function prAreas(d: DesignState): number[] {
  const ps =
    d.kind === "pr"
      ? [d.params, ...d.extra.map((g) => g.params)]
      : d.kind === "bandpass"
        ? [...(d.frontOpening === "pr" ? d.frontPrs : []), ...(d.order !== "4" && d.rearOpening === "pr" ? d.rearPrs : [])].map((g) => g.params)
        : [];
  return ps.map((p) => p.sd_cm2);
}

/** Every PR Xmax used by a design, for redlines. */
export function prXmaxes(d: DesignState): number[] {
  return prLimits(d).map((l) => l.mm);
}

/** PR groups of a design in engine form (first group + extras). */
export const prGroupsOf = (d: PrDesign) => [
  { pr: d.params, count: d.count, addedMass_g: d.addedMass_g },
  ...d.extra.map((g) => ({ pr: g.params, count: g.count, addedMass_g: g.addedMass_g })),
];

/**
 * Worst passive radiator excursion of a design from `fMin` up: the group that comes
 * closest to (or furthest past) its own Xmax, so one figure can be shown and flagged.
 */
export function prPeak(r: SimulationResult, fMin: number, fMax = Infinity): { mm: number; xmax: number | null; over: boolean } | null {
  if (!r.prGroups) return null;
  let best: { mm: number; xmax: number | null; ratio: number } | null = null;
  for (const g of r.prGroups) {
    const m = peakAbove(g.excursionMm, r.freq, fMin, fMax) ?? 0;
    const ratio = g.xmax_mm ? m / g.xmax_mm : 0;
    if (!best || ratio > best.ratio || (ratio === best.ratio && m > best.mm)) best = { mm: m, xmax: g.xmax_mm, ratio };
  }
  return best && { mm: best.mm, xmax: best.xmax, over: best.xmax !== null && best.mm > best.xmax };
}

/** A limit a design can go over, and the chart that shows it. */
export type LimitKind = "xmax" | "pr" | "port" | "air";
export const LIMIT_CHART: Record<LimitKind, "excursion" | "pr" | "port" | "air"> = { xmax: "excursion", pr: "pr", port: "port", air: "air" };
export const LIMIT_NAME: Record<LimitKind, string> = { xmax: "Xmax", pr: "PR Xmax", port: "Port speed", air: "Air distortion" };

const peakAbove = (a: Float64Array | null | undefined, freq: Float64Array, fMin: number, fMax = Infinity) => {
  if (!a) return null;
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    if (freq[i]! >= fMin && freq[i]! < fMax && a[i]! > m) m = a[i]!;
    // The band's lower edge between two points: the value there too (log-f interpolation), so a
    // coarse grid (the design assistant's) grades the same as the app's fine one, where
    // excursion climbs fast below a box's tuning.
    if (i > 0 && freq[i - 1]! < fMin && freq[i]! > fMin && fMin < fMax) {
      const t = Math.log(fMin / freq[i - 1]!) / Math.log(freq[i]! / freq[i - 1]!);
      m = Math.max(m, a[i - 1]! + t * (a[i]! - a[i - 1]!));
    }
  }
  return m;
};

/**
 * Deep bass, for a tuned box (ported, PR, bandpass, line) with no high-pass filter: below
 * DEEP_SPLIT × its tuning the cone unloads and excursion runs away, but music has little
 * energy there. Down to DEEP_FLOOR_HZ the cone may reach DEEP_ALLOW × Xmax (the usual
 * damage margin) before it counts as over; past Xmax there is graded "deep bass" (amber),
 * not a failure. Below the floor there's no music to check.
 */
export const DEEP_SPLIT = 0.7;
export const DEEP_ALLOW = 2;
export const DEEP_FLOOR_HZ = 20;

/**
 * Lowest frequency any limit is checked at (Hz): 10 Hz with a high-pass filter (the filter is
 * modelled, so what's below it is real), else DEEP_FLOOR_HZ for every box, sealed included,
 * or the design's own F3 when that's lower: a box built to play below 20 Hz is checked there.
 * (A sealed box used to be checked from 15 Hz while ported and PR boxes were checked from
 * 20 Hz, so sealed boxes failed on bass the others were never asked to play.)
 */
export function checkFromHz(highPassOn: boolean, f3?: number | null): number {
  if (highPassOn) return 10;
  return f3 !== undefined && f3 !== null && f3 > 0 ? Math.max(10, Math.min(DEEP_FLOOR_HZ, f3)) : DEEP_FLOOR_HZ;
}

/** Where a design's deep-bass zone starts (Hz), or null (sealed, a high-pass filter, a very low tuning). */
export function deepSplitOf(r: SimulationResult, highPassOn: boolean): number | null {
  // A 4th-order bandpass box's sealed rear chamber holds the cone below its band, as a sealed
  // box's does: no runaway to grade (its band also starts well below the front tuning).
  if (r.summary.fc !== undefined && r.summary.fb !== undefined && r.summary.fbRear === undefined) return null;
  // A 6th-order bandpass box has two tunings: its band starts at the lower one.
  const fb = r.summary.fb !== undefined && r.summary.fbRear !== undefined ? Math.min(r.summary.fb, r.summary.fbRear) : r.summary.fb;
  return !highPassOn && fb !== undefined && DEEP_SPLIT * fb > DEEP_FLOOR_HZ ? DEEP_SPLIT * fb : null;
}

/** A design against its limits at the drive simulated. */
export interface Limits {
  /** Peak cone excursion (mm) above the deep-bass zone (or the whole range checked). */
  x: number | null;
  xpr: { mm: number; xmax: number | null; over: boolean } | null;
  /** Peak port air speed (m/s). */
  vp: number | null;
  /** A flared port whose throat sets its grade (#1110): the throat's speed (m/s), counted against FLARED_THROAT × the line. Null otherwise. */
  vpThroat: number | null;
  /** Peak air distortion (HD2 %), when modelled. */
  hd2: number | null;
  over: LimitKind[];
  /** Past Xmax only in the deep-bass zone (within DEEP_ALLOW × Xmax): where, how far, and the drive scale that keeps it within. */
  deep: { below_hz: number; x_mm: number; scale: number } | null;
  /**
   * No high-pass: the cone's peak under the checked range (10 Hz up to the floor), when it passes
   * Xmax. Nothing stops it there, so it is shown beside the peak, not counted in it; red past 2 × Xmax.
   */
  below: { mm: number; at_hz: number; floor_hz: number; red: boolean } | null;
  /** Drive scale (amplitude, ≤ 1) that keeps every limit (1 when nothing is over). */
  safeScale: number;
  /** How far towards each limit (1 = at it, 0 = no such limit), the deep-bass zone at its allowance. */
  ratios: Record<LimitKind, number>;
}

/** A drive scaled in amplitude, in the user's unit: "15 W" or "8.7 V". */
export function driveAt(s: Pick<AppState, "drive" | "power" | "volts">, scale: number): string {
  if (s.drive === "volts") return `${(s.volts * scale).toPrecision(2)} V`;
  const w = s.power * scale * scale;
  return `${w >= 10 ? Math.round(w) : Number(w.toPrecision(2))} W`;
}

/**
 * Room for a straight port inside the box (cm): the longest inside dimension (from the volume
 * calculator, else a cube of this volume, the safe case), less one port diameter (or slot
 * height) of air between the port's inner end and the opposite wall.
 */
export function portRoom_cm(vb_l: number, clearance_cm: number, internalMax_cm: number | null = null): number {
  return (internalMax_cm ?? Math.cbrt(vb_l * 1000)) - clearance_cm;
}

/**
 * Where a design's cone and PR peaks are taken from (Hz): the top of its deep-bass zone when it has one,
 * else `checkFromHz`. The summary and the excursion charts' legends share it, so they give the same peak.
 */
export const peakFloorOf = (r: SimulationResult, highPassOn: boolean) => deepSplitOf(r, highPassOn) ?? checkFromHz(highPassOn, r.summary.f3);

/**
 * Peak port air speed in the checked band (from checkFromHz up, the band's lower edge included):
 * the one number the summary table, the port chips and Checks all show (#902).
 */
export function portPeaks(r: SimulationResult, highPassOn: boolean): { front: number | null; rear: number | null } {
  const fMin = checkFromHz(highPassOn, r.summary.f3);
  return { front: peakAbove(r.portVelocity, r.freq, fMin), rear: peakAbove(r.rearPortVelocity, r.freq, fMin) };
}

/** How much faster than the chuffing line a flared port's throat may run: the engine's, so Max SPL and Checks share one rule (#1227). */
export { FLARED_THROAT };

/**
 * One rule for a port's air speed against the chuffing line (#1110), used by Checks and the Design
 * assistant alike: a port flared at both ends is judged at its mouths (`vp`, the speed there), but
 * its narrow throat (`throatRatio` × faster) still roars and compresses, so the throat may not pass
 * FLARED_THROAT × the line either. `ratio` is how far past the limit (1 = at it); `at` says which
 * end set it ("throat" only when the throat does); `throat` is the throat's speed.
 */
export function portGrade(vp: number, throatRatio: number | undefined, limit: number): { ratio: number; at: "flares" | "throat" | null; throat: number | null } {
  const atMouths = vp / limit;
  if (!throatRatio || throatRatio <= 1) return { ratio: atMouths, at: null, throat: null };
  const throat = vp * throatRatio;
  const atThroat = throat / (FLARED_THROAT * limit);
  return atThroat > atMouths ? { ratio: atThroat, at: "throat", throat } : { ratio: atMouths, at: "flares", throat };
}

/**
 * A design's peaks and which limits they cross: cone Xmax, the passive radiators' Xmax, the
 * port's chuffing line (`portLimit`, in the convention of the result's port speeds). From checkFromHz: 10 Hz with a high-pass filter, else 20 Hz (or the design's F3, if lower), except
 * a tuned box's deep-bass zone (deepSplitOf), which is graded instead (see DEEP_SPLIT).
 */
/** `airLimit` (% HD2): the air's distortion (box or line) counts only where a caller passes its limit. */
export function limitsOf(r: SimulationResult, xmax_mm: number, highPassOn: boolean, portLimit = PORT_LIMIT, airLimit = Infinity): Limits {
  const fMin = checkFromHz(highPassOn, r.summary.f3);
  const split = deepSplitOf(r, highPassOn);
  const lo = peakFloorOf(r, highPassOn);
  const x = peakAbove(r.excursionMm, r.freq, lo);
  const xpr = prPeak(r, lo);
  const { front: vpFront, rear: vpRear } = portPeaks(r, highPassOn);
  const vp = vpFront === null ? vpRear : Math.max(vpFront, vpRear ?? 0);
  // The front port (a flared one is judged at its throat too, #1110); a bandpass box's rear port as it is.
  const front = vpFront === null ? null : portGrade(vpFront, r.summary.portThroatRatio, portLimit);
  const rearRatio = vpRear === null ? 0 : vpRear / portLimit;
  const byThroat = front !== null && front.at === "throat" && front.ratio > rearRatio;
  // Air distortion (when modelled): grows with the drive's amplitude, like excursion.
  const hd2 = peakAbove(r.airHd2, r.freq, fMin);
  const xDeep = split ? peakAbove(r.excursionMm, r.freq, DEEP_FLOOR_HZ, split) : null;
  const prDeep = split ? prPeak(r, DEEP_FLOOR_HZ, split) : null;
  // How far past each limit (1 = at it): the worst sets the safe drive.
  const ratios = [
    // Xmax 0 = not known (an imported driver without it): no cone limit.
    x !== null && xmax_mm > 0 ? x / xmax_mm : 0,
    xDeep !== null && xmax_mm > 0 ? xDeep / (DEEP_ALLOW * xmax_mm) : 0,
    xpr?.xmax ? xpr.mm / xpr.xmax : 0,
    prDeep?.xmax ? prDeep.mm / (DEEP_ALLOW * prDeep.xmax) : 0,
    Math.max(front?.ratio ?? 0, rearRatio),
    hd2 !== null ? hd2 / airLimit : 0,
  ];
  const over: LimitKind[] = [];
  if (ratios[0]! > 1 || ratios[1]! > 1) over.push("xmax");
  if (ratios[2]! > 1 || ratios[3]! > 1) over.push("pr");
  if (ratios[4]! > 1) over.push("port");
  if (ratios[5]! > 1) over.push("air");
  // Deep bass: past Xmax (cone or PR) in the zone, but within the allowance.
  const deepRatio = Math.max(xDeep !== null && xmax_mm > 0 ? xDeep / xmax_mm : 0, prDeep?.xmax ? prDeep.mm / prDeep.xmax : 0);
  const deep =
    split && deepRatio > 1 && !over.includes("xmax") && !over.includes("pr")
      ? { below_hz: split, x_mm: xDeep ?? 0, scale: 1 / deepRatio }
      : null;
  let below: Limits["below"] = null;
  if (!highPassOn && xmax_mm > 0 && r.excursionMm) {
    let mm = 0, at = 0;
    r.freq.forEach((f, i) => {
      const v = r.excursionMm![i]!;
      if (f >= 10 && f < fMin && v > mm) [mm, at] = [v, f];
    });
    if (mm > xmax_mm) below = { mm, at_hz: at, floor_hz: fMin, red: mm > DEEP_ALLOW * xmax_mm };
  }
  const by: Record<LimitKind, number> = { xmax: Math.max(ratios[0]!, ratios[1]!), pr: Math.max(ratios[2]!, ratios[3]!), port: ratios[4]!, air: ratios[5]! };
  return { x, xpr: xpr && { ...xpr, over: ratios[2]! > 1 || ratios[3]! > 1 }, vp, vpThroat: byThroat ? front!.throat : null, hd2, over, deep, below, safeScale: Math.min(1, 1 / Math.max(...ratios, 1e-9)), ratios: by };
}

/** The subsonic high-pass the summary offers (24 dB/oct Butterworth): 0.8 × the lowest tuning (else F3) among these boxes, whole Hz, 10 Hz at least. */
export function subsonicHz(results: Pick<SimulationResult, "summary">[]): number {
  const t = results.map((r) => r.summary.fb ?? r.summary.f3).filter((v): v is number => typeof v === "number" && v > 0);
  return t.length ? Math.max(10, Math.round(0.8 * Math.min(...t))) : 18;
}

/**
 * The subsonic high-passes Checks' fix tries (#914): subsonicHz first (0.8 × the lowest tuning),
 * then 0.9 × and the tuning itself. A filter a little higher can keep the whole drive where the
 * lowest one still needs the drive turned down.
 */
export function subsonicCandidates(results: Pick<SimulationResult, "summary">[]): number[] {
  const t = results.map((r) => r.summary.fb ?? r.summary.f3).filter((v): v is number => typeof v === "number" && v > 0);
  if (!t.length) return [subsonicHz(results)];
  const low = Math.min(...t);
  return [...new Set([0.8, 0.9, 1].map((k) => Math.max(10, Math.round(k * low))))];
}

/**
 * The amplifier's voltage (RMS, across the whole driver bank) the simulation drives with: the
 * set volts, or the watts turned into volts as simulate() does (the bank's Re after DVC, isobaric
 * pairing and wiring). What a Hornresp record's Eg must be for its curves to match the app's.
 */
export function ampVoltsOf(driver: DriverInput, o: Pick<SimulationOptions, "power" | "convention" | "isobaric" | "drivers" | "wiring" | "rg" | "coilTemp_C" | "driveModel" | "passive" | "network">): number {
  const power = o.power ?? 1;
  if (o.convention === "volts") return power;
  return Math.sqrt(power) * voltsPerRootWatt(driver, o);
}

/**
 * The speaker's amplifier voltage for its watts (#791): the lowest way's V = √(P·Re), as its own
 * tab converts them, so every way (and System) hears one amplifier. Null in volts mode, for a
 * single way (its own tab converts), or when the lowest way has no complete T/S.
 */
export function speakerVoltsOf(s: AppState): number | null {
  if (s.drive === "volts" || (s.speaker?.ways.length ?? 0) < 2) return null;
  const c = canonical(s);
  const solved = solveDriver(c);
  if (solved.missing.length) return null;
  const o = simOptionsOf(c);
  const v = ampVoltsOf(driverInputOf(c, solved), { ...o, network: wayNetworkOf(c) });
  return Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * The amplifier voltage System's charts are at (#791): the volts, or the watts as the lowest way
 * turns them into volts; √(8·P) (8 Ω) when no way has T/S yet.
 */
export function systemVoltsOf(s: AppState): number {
  if (s.drive === "volts") return s.volts;
  const c = canonical(s);
  const solved = solveDriver(c);
  if (!solved.missing.length) {
    const v = ampVoltsOf(driverInputOf(c, solved), { ...simOptionsOf(c), network: wayNetworkOf(c) });
    if (Number.isFinite(v) && v > 0) return v;
  }
  return Math.sqrt(8 * s.power);
}

/**
 * The R in V = √(P·R): volts² per watt as the simulation turns watts into volts (the driver
 * bank's Re, System → Settings → Watts), with the lowest way's driver on every tab (one amplifier,
 * #791). Null without a complete driver.
 */
export function driveOhms(s0: AppState): number | null {
  const s = canonical(s0);
  const solved = solveDriver(s);
  if (solved.missing.length > 0) return null;
  const o = { ...simOptionsOf(s), network: wayNetworkOf(s) };
  const r = voltsPerRootWatt(driverInputOf(s, solved), { drivers: o.drivers, wiring: o.wiring, isobaric: o.isobaric, rg: o.rg, coilTemp_C: o.coilTemp_C, driveModel: o.driveModel, network: o.network }) ** 2;
  return r > 0 ? r : null;
}

/**
 * The W / V switch's tooltip with the numbers in it: "250 W = 39.4 V into 6.2 Ω …", and what 1 W is
 * here, since 1 W only equals 2.83 V into 8 Ω. The plain rule without a complete driver.
 */
export function driveMathText(s: AppState): string {
  const r = driveOhms(s);
  if (r === null) return "Watts: V = √(P·R) with R the driver's Re, like WinISD. Volts: a fixed voltage, like the 2.83 V datasheets quote.";
  const p = s.drive === "volts" ? (s.volts * s.volts) / r : s.power;
  const v = s.drive === "volts" ? s.volts : Math.sqrt(s.power * r);
  const fmt = (x: number) => String(Number(x.toPrecision(3)));
  const one = Math.sqrt(r);
  const near = Math.abs(one - 2.83) <= 0.01 * 2.83;
  return `${fmt(p)} W = ${fmt(v)} V into ${fmt(r)} Ω (V = √(P·R), R from the driver's Re, like WinISD). 1 W is ${fmt(one)} V here${near ? "" : `, not 2.83 V (that's 1 W into 8 Ω only)`}.`;
}

/**
 * The same drive in the other unit, as the simulation converts it (V = √(P·R), R the whole
 * driver bank's Re): switching W ↔ V keeps the charts where they are. Null without a complete
 * driver. The other unit's stored value is kept when it already matches (within 1 %), so
 * switching back and forth doesn't drift by rounding.
 */
export function switchDrive(s0: AppState, to: "watts" | "volts"): Pick<AppState, "drive" | "power" | "volts"> {
  if (s0.drive === to) return { drive: to, power: s0.power, volts: s0.volts };
  const s = canonical(s0);
  const r = driveOhms(s0);
  if (r === null) return { drive: to, power: s.power, volts: s.volts };
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.01 * Math.max(a, b);
  if (to === "volts") {
    const v = Math.sqrt(s.power * r);
    return { drive: to, power: s.power, volts: near(v, s.volts) ? s.volts : Math.min(100, Math.max(0.1, Number(v.toPrecision(3)))) };
  }
  const p = (s.volts * s.volts) / r;
  return { drive: to, volts: s.volts, power: near(p, s.power) ? s.power : Math.min(10000, Math.max(1, Math.round(p * 10) / 10)) };
}

/**
 * What the amplifier sees across the whole driver bank (after DVC, isobaric pairing and
 * wiring): the cold Re the simulation uses, and the nominal impedance scaled the same way.
 * Null without a complete driver.
 */
export function amplifierLoad(s: AppState, solved: SolveResult): { re: number; nominal: number } | null {
  if (solved.missing.length > 0 || !(solved.values.re! > 0)) return null;
  const re = bankResistance(driverInputOf(s, solved), { drivers: s.drivers, wiring: s.wiring, isobaric: s.isobaric ? { coils: s.isoCoils } : null });
  if (!(re > 0)) return null;
  return { re, nominal: s.nominal_ohms * (re / solved.values.re!) };
}

/** Every way a subwoofer: the speaker a receiver's or plate amplifier's low-pass feeds (#1111). */
export const subOnly = (s: Pick<AppState, "speaker">): boolean => (s.speaker?.ways.length ?? 0) > 0 && s.speaker.ways.every((w) => w.role === "subwoofer");

/** The input low-pass when it applies (on, and a subwoofer-only speaker), as the engine takes it; else null. */
export function lowPassOf(s: Pick<AppState, "speaker" | "lowPass">): { type: AppState["lowPass"]["type"]; order: number; freq: number } | null {
  const lp = s.lowPass;
  return lp?.on && subOnly(s) ? { type: lp.type, order: lp.order, freq: lp.freq } : null;
}

/** The power rating of the whole driver bank (W): each driver's Pe times the drivers, as the thermal limit counts it. 0 when unknown. */
export const ratedPowerOf = (s: AppState): number => (s.pe_w > 0 ? Math.min(10000, Math.round(s.pe_w * s.drivers)) : 0);

/**
 * One way with a known rating: the drive's amplitude scale at the rated power (√(rated / watts
 * now), volts counted as the power they give), for Checks' "Clean up to" (#1109). Undefined
 * on a multi-way speaker, without a Pe, or with no drive.
 */
export function ratedScaleOf(s: AppState): number | undefined {
  const r = ratedDriveOf(s);
  return r ? Math.sqrt(r.rated / r.watts) : undefined;
}

/**
 * The drive's amplitude scale at the amplifier's limits (System → Settings → Limits → Amplifier), for
 * Checks' "Clean up to": what design `id` asks of it now, after the filters and EQ (a boost asks for
 * more volts than the drive says), against its volts, amps and watts, over the range Checks looks at.
 * The volts come from the drive itself, not back from max SPL: with the limit in coil temperature the
 * output there is also down by the hot coil's loss, which isn't the amplifier's. The current and power
 * use the impedance at max SPL, as the Max SPL chart does. Undefined with no limit set, and on a
 * multi-way speaker (as ratedScaleOf).
 */
export function ampScaleOf(s: AppState, r: SimulationResult, id: string): number | undefined {
  const { ampVolts, ampAmps, ampWatts } = s.settings;
  if ((s.speaker?.ways.length ?? 1) > 1 || !(ampVolts > 0 || ampAmps > 0 || ampWatts > 0)) return undefined;
  const lo = checkFromHz(s.highPass.on, r.summary.f3);
  const lowPass = lowPassOf(s);
  const eq = s.eq.filter((e) => e.on && (e.target === "all" || e.target === id)).map(({ id: _id, on: _on, target: _t, ...stage }) => stage as EqStage);
  let scale = Infinity;
  for (let i = 0; i < r.freq.length; i++) {
    const f = r.freq[i]!;
    if (f < lo) continue;
    const gain = (s.highPass.on ? abs(highPassResponse(s.highPass, f)) : 1) * (lowPass ? abs(lowPassResponse(lowPass, f)) : 1) * (eq.length ? abs(eqResponse(eq, f)) : 1);
    const now = r.summary.volts * gain;
    if (!(now > 0)) continue;
    if (ampVolts > 0) scale = Math.min(scale, ampVolts / now);
    const max = r.ampAtMax.volts[i]!;
    if (!(max > 0)) continue;
    if (ampAmps > 0) scale = Math.min(scale, ampAmps / (r.ampAtMax.amps[i]! * (now / max)));
    if (ampWatts > 0 && r.ampAtMax.watts[i]! > 0) scale = Math.min(scale, (Math.sqrt(ampWatts / r.ampAtMax.watts[i]!) * max) / now);
  }
  return scale > 0 && Number.isFinite(scale) ? scale : undefined;
}

/** One way with a known rating: the drive in watts (volts counted as the power they give, as the Rated button does) and the rated power. Null otherwise. */
export function ratedDriveOf(s: AppState): { watts: number; rated: number } | null {
  if ((s.speaker?.ways.length ?? 1) > 1) return null;
  const rated = ratedPowerOf(s);
  const watts = s.drive === "watts" ? s.power : switchDrive(s, "watts").power;
  return rated > 0 && watts > 0 ? { watts, rated } : null;
}

/**
 * When the drive is about 1 W (3 W or less, in watts or volts: 2.83 V into a 4 Ω driver is about 2.5 W) and well under
 * the driver's rating, the excursion and port-speed charts sit far below their red lines: the
 * watts it amounts to and the rating, so the charts can say so. Null otherwise.
 */
export function lowDrive(s: AppState): { watts: number; rated: number } | null {
  const watts = s.drive === "watts" ? s.power : switchDrive(s, "watts").power;
  if (!(watts > 0) || watts > 3) return null;
  const rated = ratedPowerOf(s);
  if (rated > 0 && rated < 5 * watts) return null;
  return { watts, rated };
}

/** The drive level as people read it: "100 W" or "2.83 V". */
export const driveLabel = (s: Pick<AppState, "drive" | "power" | "volts">) => (s.drive === "volts" ? `${s.volts} V` : `${s.power} W`);
/** ", voice coil at 100 °C" when the coil is simulated hot; empty when cold. */
export const coilLabel = (s: Pick<AppState, "settings">) =>
  s.settings.coilMode === "heated" ? ", coil heated by the drive" : s.settings.coilMode === "fixed" && s.settings.coilTemp_C > 20 ? `, voice coil at ${s.settings.coilTemp_C} °C` : "";

/** Golden-ratio box proportions (width : height : depth), a common choice to spread standing waves. */
const GOLDEN = { w: 1, h: 1.618, d: 0.618 };

/**
 * Outside dimensions that give a design the target box volume (the calculator's
 * net volume, after every deduction). The shape is
 * scaled as a whole, keeping its proportions, or for a box set to golden-ratio
 * proportions first; a cylinder can instead keep its diameter and change only its length. Wall thickness and deductions stay as they are. Null when no
 * size reaches the target (deductions alone exceed it).
 */
export function dimensionsFor(
  s: AppState,
  d: DesignState | undefined,
  target_l: number,
  proportions: "keep" | "golden" | "length" = "keep",
  fit = true,
): AppState["volume"] | null {
  const v0 = s.volume;
  let base = v0;
  if (proportions === "golden" && v0.shape === "box") {
    const unit = Math.cbrt(v0.width_cm * v0.height_cm * v0.depth_cm / (GOLDEN.w * GOLDEN.h * GOLDEN.d));
    base = { ...v0, width_cm: unit * GOLDEN.w, height_cm: unit * GOLDEN.h, depth_cm: unit * GOLDEN.d };
  }
  // A tube keeps its diameter (tubes come in set sizes): only its length changes.
  const scaled = (k: number): AppState["volume"] => proportions === "length" && v0.shape === "cylinder" ? { ...base, height_cm: base.height_cm * k } : ({
    ...base,
    width_cm: base.width_cm * k,
    height_cm: base.height_cm * k,
    depth_cm: base.depth_cm * k,
    diameter_cm: base.diameter_cm * k,
    topWidth_cm: base.topWidth_cm * k,
    topDepth_cm: base.topDepth_cm * k,
    lip_cm: base.lip_cm * k,
  });
  const vol = (k: number) => volumeFor({ ...s, volume: scaled(k) }, d).net_l;
  if (!(target_l > 0)) return null;
  let lo = 0.02;
  let hi = 1;
  while (vol(hi) < target_l && hi < 1e4) hi *= 2;
  if (vol(hi) < target_l) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (vol(mid) < target_l) lo = mid;
    else hi = mid;
  }
  if (vol(hi) <= 0) return null;
  // Round to 0.1 cm: what someone would cut.
  const r = (x: number) => Math.round(x * 10) / 10;
  const out = capSize(fitFront(s, d, target_l, scaled(hi), proportions, fit));
  return {
    ...out,
    width_cm: r(out.width_cm),
    height_cm: r(out.height_cm),
    depth_cm: r(out.depth_cm),
    diameter_cm: r(out.diameter_cm),
    topWidth_cm: r(out.topWidth_cm),
    topDepth_cm: r(out.topDepth_cm),
    lip_cm: r(out.lip_cm),
  };
}

/**
 * A worked-out cabinet no side of which is past the size fields' 5 m (#1609, Dalius 14 Dec: as a
 * typed size is held): one that is, scaled down as a whole to that, keeping its proportions. Its
 * box then holds less than asked.
 */
function capSize(v: AppState["volume"]): AppState["volume"] {
  const most = Math.max(v.width_cm, v.height_cm, v.depth_cm, v.diameter_cm);
  if (!(most > MAX_SIZE_CM)) return v;
  const k = MAX_SIZE_CM / most;
  return { ...v, width_cm: v.width_cm * k, height_cm: v.height_cm * k, depth_cm: v.depth_cm * k, diameter_cm: v.diameter_cm * k, topWidth_cm: v.topWidth_cm * k, topDepth_cm: v.topDepth_cm * k, lip_cm: v.lip_cm * k };
}

/**
 * A box scaled for its volume whose front is too small for its drivers (frontMinimum): the front
 * grown to the least that carries them, the depth solved to keep the volume. When even the least
 * depth that leaves room for the driver behind the front holds more than the volume, that box:
 * the drivers fit and the box is bigger than asked (#1282, Dalius 13 Dec: fit the driver; a 12″
 * in 12.8 L came out 26 cm wide on a 31 cm frame). Checks says so.
 */
function fitFront(s: AppState, d: DesignState | undefined, target_l: number, v: AppState["volume"], proportions: "keep" | "golden" | "length", fit: boolean): AppState["volume"] {
  if (!fit || v.shape !== "box" || proportions === "length") return v;
  if (d?.kind === "bandpass") return fitDivider(s, d, target_l, v);
  const min = frontMinimum({ ...s, volume: v });
  if (!min || (v.width_cm >= min.width_cm && v.height_cm >= min.height_cm)) return v;
  const front = { ...v, width_cm: Math.max(v.width_cm, min.width_cm), height_cm: Math.max(v.height_cm, min.height_cm) };
  const vol = (depth: number) => volumeFor({ ...s, volume: { ...front, depth_cm: depth } }, d).net_l;
  // Deep enough for the driver's magnet behind the front, with a centimetre to spare.
  const least = (2 * v.wall_mm) / 10 + Math.max(1, v.driverDepth_mm / 10 + 1);
  // The smallest front that carries the drivers, at that depth: the nearest to the volume.
  if (vol(least) > target_l) return { ...v, width_cm: min.width_cm, height_cm: min.height_cm, depth_cm: least };
  let lo = least;
  let hi = Math.max(v.depth_cm, least);
  while (vol(hi) < target_l && hi < 1e4) hi *= 2;
  if (vol(hi) < target_l) return v;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vol(mid) < target_l) lo = mid;
    else hi = mid;
  }
  return { ...front, depth_cm: hi };
}

/**
 * A bandpass's rear chamber scaled for its volume, whose divider is too small for the drivers on it
 * (#1977, Dalius 24 Dec: wide and deep enough for the driver, the height gives the volume): the width
 * and depth grown to the least that carry them (one row across, two rows from three drivers on, as
 * `bandpassBox` lays them out), the height solved. No lower than leaves room under the magnet: then
 * the chamber holds more than asked, as fitFront's boxes do, and Checks says so.
 */
function fitDivider(s: AppState, d: DesignState, target_l: number, v: AppState["volume"]): AppState["volume"] {
  const sd = s.ts.sd_cm2 ?? 50;
  const size = Math.max(v.driverFrame_mm || wayFrameCm(undefined, v.driverCutout_mm, sd) * 10, v.driverCutout_mm);
  const n = Math.max(1, s.drivers);
  const rows = n > 2 ? 2 : 1;
  // Up to the next 0.1 cm: the size is rounded to that after.
  const least = (k: number) => Math.ceil(dividerRun(k, size) + 2 * v.wall_mm) / 10;
  const width = least(Math.ceil(n / rows)), depth = least(rows);
  if (v.width_cm >= width && v.depth_cm >= depth) return v;
  const base = { ...v, width_cm: Math.max(v.width_cm, width), depth_cm: Math.max(v.depth_cm, depth) };
  const vol = (height: number) => volumeFor({ ...s, volume: { ...base, height_cm: height } }, d).net_l;
  let lo = (2 * v.wall_mm) / 10 + Math.max(1, v.driverDepth_mm / 10 + 1);
  if (vol(lo) > target_l) return { ...base, height_cm: lo };
  let hi = Math.max(v.height_cm, lo);
  while (vol(hi) < target_l && hi < 1e4) hi *= 2;
  if (vol(hi) < target_l) return v;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vol(mid) < target_l) lo = mid;
    else hi = mid;
  }
  return { ...base, height_cm: hi };
}

/** Cutout (mm) from the cone area when the database doesn't give one: about 1.12 × the effective cone diameter. */
export { cutoutFromSd } from "./placement.ts";

/** The calculator's car wedge in millimetres (depth_cm is the bottom depth, topDepth_cm the top). */
export function wedgeDimsOf(v: AppState["volume"]): WedgeDims {
  return {
    width: v.width_cm * 10,
    height: v.height_cm * 10,
    topDepth: v.topDepth_cm * 10,
    bottomDepth: v.depth_cm * 10,
    wall: v.wall_mm,
    ...(v.slopeWall_mm !== null && v.slopeWall_mm > 0 ? { slopeWall: v.slopeWall_mm } : {}),
    ...(v.lip_cm > 0 ? { lip: v.lip_cm * 10 } : {}),
  };
}

/** Back from millimetres to the calculator's fields. */
export const wedgeToVolume = (v: AppState["volume"], d: WedgeDims): AppState["volume"] => ({
  ...v,
  width_cm: d.width / 10,
  height_cm: d.height / 10,
  topDepth_cm: d.topDepth / 10,
  depth_cm: d.bottomDepth / 10,
  lip_cm: (d.lip ?? 0) / 10,
});

/**
 * Gross inside volume that leaves this net volume after the calculator's deductions (the
 * fixed ones in litres, bracing as a share of the gross). Null when the deductions alone are more.
 */
export function grossForNet(s: AppState, d: DesignState | undefined, net_l: number): number | null {
  const r = volumeFor(s, d);
  const bracing = s.volume.bracing_pct > 0 ? s.volume.bracing_pct / 100 : 0;
  const fixed = r.deductions.filter((x) => !x.label.startsWith("Bracing")).reduce((a, x) => a + x.litres, 0);
  if (!(bracing < 1) || !(net_l > 0)) return null;
  return (net_l + fixed) / (1 - bracing);
}

/** The wedge's one dimension (the rest locked) for a net volume, rounded to 0.1 mm. */
export function solveWedgeFor(s: AppState, d: DesignState | undefined, field: WedgeField, net_l: number): WedgeSolve | null {
  const gross = grossForNet(s, d, net_l);
  if (gross === null) return null;
  const r = solveWedge(wedgeDimsOf(s.volume), field, gross);
  const round = (x: WedgeDims): WedgeDims => ({ ...x, [field]: Math.round((x[field] ?? 0) * 10) / 10 });
  return r.ok ? { ...r, dims: round(r.dims) } : { ...r, nearest: round(r.nearest) };
}

/** Transmission lines ripple above their tuning: their −3 dB point is the first one coming up from the bottom. */
export function lowEdge(freq: Float64Array, rel: ArrayLike<number>): number[] {
  for (let i = 1; i < rel.length; i++) {
    if (rel[i]! >= -3 && rel[i - 1]! < -3) {
      const t = (-3 - rel[i - 1]!) / (rel[i]! - rel[i - 1]!);
      return [freq[i - 1]! * (freq[i]! / freq[i - 1]!) ** t];
    }
  }
  return [];
}

/**
 * Where a relative response (0 dB = passband) crosses −3 dB, read off the curve as shown:
 * below its peak, and for a bandpass above it too. Interpolated in log f. A bandpass's low
 * edge is the first crossing coming up from the bottom, as the engine's F3 (a dip inside the
 * band doesn't move it).
 */
export function minus3Points(freq: Float64Array, rel: ArrayLike<number>, bandLimited: boolean): number[] {
  let peak = 0;
  for (let i = 1; i < rel.length; i++) if (rel[i]! > rel[peak]!) peak = i;
  if (!(rel[peak]! >= -3)) return [];
  const at = (i: number, j: number) => {
    const t = (-3 - rel[i]!) / (rel[j]! - rel[i]!);
    return freq[i]! * (freq[j]! / freq[i]!) ** t;
  };
  const out: number[] = [];
  if (bandLimited) {
    out.push(...lowEdge(freq, rel).filter((f) => f <= freq[peak]!));
  } else {
    for (let i = peak; i > 0; i--) {
      if (rel[i - 1]! < -3) {
        out.push(at(i - 1, i));
        break;
      }
    }
  }
  for (let i = peak; bandLimited && i + 1 < rel.length; i++) {
    if (rel[i + 1]! < -3) {
      out.push(at(i, i + 1));
      break;
    }
  }
  return out;
}
