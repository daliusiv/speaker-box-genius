import { canonical, viewOf, compactWayXo, MAX_PARTS, migrateSpeaker, partsFromPassive, speakerFrom, usedFiles, WAY_KEYS, wayFieldsOf, withWayFields, type SpeakerBlock, type SpeakerFile, type WayState } from "./speaker.ts";
import { DEFAULT_END_CORRECTION, oneLine, TS_PARAMS, type EqStage, type HighPassType, type PassiveBranch, type PassiveRadiatorInput, type SemiInductance, type TsValues } from "@sbg/engine";
import { stuffable, stuffingFrom, type Stuffing } from "./stuffing.ts";
import { DEFAULT_SIGNAL, signalFrom, type ProgramSignal } from "./programSignal.ts";

export type DesignKind = "sealed" | "vented" | "pr" | "bandpass" | "line" | "ib" | "ob";
/**
 * Volume calculator shapes. "frustum" is shown as "Tapered (all sides)" (it was "Truncated
 * pyramid"; the id stays so old links open); "wedge" is the car wedge with one sloped panel.
 */
export type ShapeKind = "box" | "wedge" | "cylinder" | "sphere" | "frustum";
/** A typed distance from the cone for a box's port or passive radiators: see VentedDesign.ventAt. */
export type VentAt = "custom";
/** The wall a box's port row or a PR group is on; "sides" = split over both, mirrored. */
export type VentWall = "front" | "back" | "left" | "right" | "sides" | "top" | "bottom";
export const VENT_WALLS: readonly VentWall[] = ["front", "back", "left", "right", "sides", "top", "bottom"];
/**
 * Where a box's port row (or a PR group) is cut (#1065). Absent = on the front, placed by Build.
 * x_cm / y_cm: the centre on that wall, from its outside edges as seen from outside the wall
 * (front, back: from left, from top; sides: from front, from top; top, bottom: from left, from
 * front); absent = placed by Build. Build edits it for the box in the speaker; other boxes pick
 * the wall only.
 */
export interface VentPlace {
  wall: VentWall;
  x_cm?: number;
  y_cm?: number;
}
export type PrParams = Required<Pick<PassiveRadiatorInput, "mms_g" | "sd_cm2" | "xmax_mm" | "qms" | "vas_l">> & {
  /** xmax_mm is the maker's mechanical limit (Xmech): no linear Xmax is published. Changes only the labels. */
  xmech?: boolean;
};

interface DesignBase {
  /** Stable id, used by the volume calculator link and as React key. */
  id: string;
  name: string;
  on: boolean;
  vb_l: number;
  /** The preset it was last sized with (a tag on the card), e.g. "QB3" or "Qtc 0.707". */
  preset?: string;
  /**
   * Sealed, ported and PR boxes: fibre fill or lining. `vb_l` stays the real net volume;
   * the simulation uses the bigger volume the stuffing makes it act as, and its Qa. Absent = none.
   */
  stuffing?: Stuffing;
  /**
   * Sealed, ported and PR boxes: this box's own leakage (Ql), in place of the one in Settings.
   * NO_LOSS_Q = no leak. Absent = Settings' Ql.
   */
  ql?: number;
}

export interface SealedDesign extends DesignBase {
  kind: "sealed";
}

/**
 * Infinite baffle: the driver in a wall, floor or ceiling, its back to a space isolated from the
 * room. "open": an attic, garage or outdoors, too big to spring the cone. "space": a closed space
 * of `vb_l` litres (kept when switching to open, so switching back restores it).
 */
export interface IbDesign extends DesignBase {
  kind: "ib";
  rear: "open" | "space";
}

/**
 * Open baffle (dipole): the driver on a free-standing board, its back open to the room. "flat": a
 * plain board; "h": an H-frame (the board mid-way in a frame open front and back); "u": a U-frame
 * (the board at the front, the frame open at the back). Sizes are the outside, in cm; the driver's
 * centre from the left and bottom edges; walls `t_cm` thick; `depth_cm` front edge to back edge
 * (kept when switching to a flat board). `vb_l` is unused.
 */
export interface ObDesign extends DesignBase {
  kind: "ob";
  frame: "flat" | "h" | "u";
  w_cm: number;
  h_cm: number;
  x_cm: number;
  y_cm: number;
  t_cm: number;
  depth_cm: number;
}

export interface VentedDesign extends DesignBase {
  kind: "vented";
  shape: "round" | "slot";
  diameter_cm: number;
  slotWidth_cm: number;
  slotHeight_cm: number;
  length_cm: number;
  count: number;
  /** Last tuning typed in Fb (or set by a preset). */
  targetFb: number;
  /** Round ports: round-over radius at both ends (cm), 0 = straight. */
  flare_cm: number;
  /** A round port bent once (#1113): two legs and a 90° elbow, Build works out the legs; absent = straight. */
  bend?: 1;
  /** Where the port row (or the first PR group) is cut (#1065); absent = on the front, placed by Build. */
  vent?: VentPlace;
  /** "custom": a typed distance from the cone (ventDistance_cm) that the simulation uses instead of the placement's. */
  ventAt?: VentAt;
  /** With ventAt "custom": how far the port or PRs is from the cone (cm). */
  ventDistance_cm?: number;
}

/** How one group of passive radiators is mounted (Build, #999): its cutout, rear mount, flush recess and flange depth. */
export interface PrMount {
  /** mm; 0 = from the cone area. */
  cutout_mm: number;
  mount?: "rear";
  flush?: true;
  /** Flange depth for the recess (mm): PRs have no shape data, so it is typed (D14). */
  flange_mm?: number;
}

/** A further group of passive radiators in the same box (a different model, or the same with other added mass). */
export interface PrGroupState {
  prName: string;
  /** The database PR (or "driver:" + driver id) its parameters were loaded from; counts while prName is still its name. */
  prId?: string;
  count: number;
  addedMass_g: number;
  params: PrParams;
  /** Where this group is cut (#1065, D4); absent = with the first group. */
  vent?: VentPlace;
}

export interface PrDesign extends DesignBase {
  kind: "pr";
  prName: string;
  /** As PrGroupState.prId. */
  prId?: string;
  count: number;
  addedMass_g: number;
  targetFb: number;
  params: PrParams;
  /** Mixed passive radiators: groups after the first. */
  extra: PrGroupState[];
  /** Where the port row (or the first PR group) is cut (#1065); absent = on the front, placed by Build. */
  vent?: VentPlace;
  /** "custom": a typed distance from the cone (ventDistance_cm) that the simulation uses instead of the placement's. */
  ventAt?: VentAt;
  /** With ventAt "custom": how far the port or PRs is from the cone (cm). */
  ventDistance_cm?: number;
}

/** A port's size and count, shared by ported and bandpass designs. */
export interface PortFields {
  shape: "round" | "slot";
  diameter_cm: number;
  slotWidth_cm: number;
  slotHeight_cm: number;
  length_cm: number;
  count: number;
  /** Last tuning typed in Fb (or set by a preset). */
  targetFb: number;
  /** Round port: round-over radius at both ends (0 = a straight tube). */
  flare_cm?: number;
}

export type BandpassOrder = "4" | "6p" | "6s";

/**
 * Bandpass box. `vb_l` is the rear chamber (the one the volume calculator feeds).
 * "4": closed rear, ported front. "6p": both ported to the outside.
 * "6s": series-tuned, the rear chamber's port opens into the front chamber.
 */
/** What a bandpass chamber opens through. */
export type ChamberOpening = "port" | "pr";

export interface BandpassDesign extends DesignBase {
  kind: "bandpass";
  order: BandpassOrder;
  frontVb_l: number;
  front: PortFields;
  rear: PortFields;
  /** Port or passive radiators, per chamber (the rear one only matters for 6th order). */
  frontOpening: ChamberOpening;
  rearOpening: ChamberOpening;
  /** Passive radiator groups used when that chamber's opening is "pr" (at least one). */
  frontPrs: PrGroupState[];
  rearPrs: PrGroupState[];
  /** Box losses for each chamber, or null to use the ones in Settings (and WinISD's 100 between the chambers). */
  losses: BandpassLosses | null;
  /** 6th order (parallel): how far the rear chamber's opening is from the front one's (cm). Absent = side by side. */
  ventDistance_cm?: number;
}

export interface ChamberLosses {
  ql: number;
  qa: number;
  qp: number;
}

export interface BandpassLosses {
  front: ChamberLosses;
  rear: ChamberLosses;
  /** Leakage between the chambers, as a Q referred to the driver (WinISD's Qiclfr, default 100). */
  qicl: number;
}

/** Per-chamber losses starting from the shared ones. */
export const bandpassLossesFrom = (l: ChamberLosses): BandpassLosses => ({ front: { ...l }, rear: { ...l }, qicl: 100 });

/** One section of a line: from where the previous one ends to its own end area. */
export interface LineSection {
  length_cm: number;
  endArea_cm2: number;
  taper: "linear" | "conical" | "exponential";
  /** Stuffing density (kg/m³), 0 = empty. */
  fill_kgm3: number;
}

/**
 * Transmission line family: sections from the closed end to the mouth, the driver
 * somewhere along it, and the end open (TL, TQWT), ported (MLTL) or a tapped horn (the
 * driver's front feeds the line further along). `vb_l` is kept equal to the line's volume.
 */
export interface LineDesign extends DesignBase {
  kind: "line";
  closedArea_cm2: number;
  sections: LineSection[];
  /** Driver centre (its rear, for a tapped horn) from the closed end. */
  driverAt_cm: number;
  /** open/port: TL family; tapped: tapped horn; horn: front-loaded horn (driver at the throat). */
  end: "open" | "port" | "tapped" | "horn";
  /** Tapped horn: where the driver's front feeds the line, from the closed end. */
  tapAt_cm: number;
  portDiameter_cm: number;
  portLength_cm: number;
  portFlare_cm: number;
  /** Where the mouth is: next to the driver, on the back (fold depth), or a set extra distance. */
  mouth: "front" | "back" | "custom";
  mouthDistance_cm: number;
  /** Folding into a box: inside width of the line and number of folds. */
  fold: { width_cm: number; folds: number };
  /** Last tuning typed in Fb (or set by a preset). */
  targetFb: number;
  /** Front-loaded horn: sealed chamber behind the driver and the chamber in front of it (litres). */
  rearChamber_l: number;
  throatChamber_l: number;
}

export type DesignState = SealedDesign | VentedDesign | PrDesign | BandpassDesign | LineDesign | IbDesign | ObDesign;

/** An EQ stage plus where it applies: every design, or one design by id. */
export type EqItem = EqStage & { id: string; on: boolean; target: string };

export const MAX_DESIGNS = 8;

/** Starting points for the room / cabin gain presets. */
export const ROOM_PRESETS = {
  car: { length_cm: 250, slope: 12, max_db: 18 },
  room: { length_cm: 500, slope: 6, max_db: 10 },
} as const;

export interface Settings {
  /** Unit system for box sizes and volumes. */
  units: "metric" | "imperial";
  /** Air constants: 20 °C standard, WinISD's or Hornresp's values, or your own conditions. */
  air: "standard" | "winisd" | "hornresp" | "custom";
  /** The air for "custom": temperature, humidity and pressure (engine airAt). */
  airConditions: { temp_C: number; humidity_pct: number; pressure_hPa: number };
  /** Port air velocity shown as peak (default) or RMS. */
  velocity: "peak" | "rms";
  /**
   * Excursion (and the cone's and PRs' velocity, acceleration and force) shown as the peak one way
   * (default, as WinISD and Hornresp), peak-to-peak or RMS. Display only: every limit check stays on the one-way peak.
   */
  excursion: "peak" | "pp" | "rms";
  /** Amplifier output + cable resistance (Ω). */
  rg: number;
  /**
   * What the driver's power rating is held against on the Max SPL chart: V²/Re ("nominal",
   * like WinISD) or the real power it takes ("real", like Hornresp).
   */
  thermalLimit: "nominal" | "real" | "coil";
  /** The amplifier's own limits on the Max SPL chart: RMS volts and amps at its output (0 = none). */
  ampVolts: number;
  ampAmps: number;
  /** The amplifier's maximum output power (W, RMS) into the speaker's impedance at each frequency (0 = none). */
  ampWatts: number;
  /**
   * The Max SPL chart's signal: off = a steady sine (as WinISD and Hornresp); on = a program with
   * this crest factor (peak ÷ RMS, dB), and headroom measured against an optional target SPL (dB, average).
   */
  signal: ProgramSignal;
  /** Include voice-coil inductance (Le, and L2/R2 when entered) in the simulation. WinISD leaves it out by default. */
  inductance: boolean;
  /** Box losses as Q values at the tuning frequency: leakage, absorption, port. WinISD's defaults are 10 / 100 / 100. */
  losses: { ql: number; qa: number; qp: number };
  /** Port compression: turbulent port loss that grows with air speed (approximate). Off = like WinISD. */
  portCompression: boolean;
  /**
   * Every box (the name is from when only lines and horns had it): SPL in front of the box ("on-axis",
   * default) or from the power each source radiates (cone, ports, PRs, mouths: "power"), as Hornresp
   * shows it. They part once a source is large next to the wavelength.
   */
  lineSpl: "on-axis" | "power";
  /** Vented boxes: ports as lumped air masses (like WinISD) or as pipes with their own resonances. */
  portModel: "lumped" | "pipe";
  /**
   * Port end correction K (× the port's equivalent diameter): how much longer than its physical
   * length a port acts. 0.732 (one end flanged, one free, like WinISD) unless you know better,
   * e.g. from measuring your own slot ports.
   */
  endCorrection: number;
  /** Box leakage: the air that leaks out is heard ("radiates", like WinISD) or lost ("absorbed", like Hornresp). */
  leakage: "radiates" | "absorbed";
  /**
   * What the watts mean: "winisd" (like WinISD) the power into the coil and the amp + cable
   * resistance, with a hot coil's Re; "circuit" (like Hornresp) the volts an amplifier gives
   * into the cold Re, with the amp + cable resistance in the circuit.
   */
  driveModel: "winisd" | "circuit";
  /** Sealed, ported and PR boxes: the cone's front air as a fixed mass (like WinISD) or a piston's radiation impedance (like Hornresp). */
  coneLoad: "mass" | "piston";
  /** Voice-coil temperature (°C): 20 = the datasheet's cold values (like WinISD); hotter raises Re. Used when coilMode is "fixed". */
  coilTemp_C: number;
  /**
   * The coil's temperature: "cold" the datasheet's 20 °C (like WinISD), "fixed" coilTemp_C, "heated"
   * where the drive heats it (pink noise in heatBand at the drive's average power, Pe or R_th).
   */
  coilMode: CoilMode;
  /** The air around the driver (°C), for the heated coil and the coil temperature limit. */
  ambient_C: number;
  /** Heated coil: the band (Hz) the pink noise that heats it covers, after the high-pass and EQ. */
  heatBand: [number, number];
  /**
   * Chuffing line for port (and line mouth) air speed, m/s in the displayed convention: 17 is
   * the usual guide for quiet hi-fi ports; car SPL builds often accept 25–30.
   */
  portLimit_ms: number;
  /**
   * Passive radiators: the share of Xmax (%) from which the PR excursion chart shades a caution
   * band, where a PR's suspension stiffens and its distortion rises (a rule of thumb, not a
   * datasheet figure). 0 = no band.
   */
  prCaution_pct: number;
  /**
   * How the vented alignment presets (QB3, BB4/SBB4, C4/SC4) size a box: as WinISD's wizard does
   * (default; its own curves, which allow for a leaky box and its 0.1 Ω amplifier resistance) or
   * the textbook lossless equations (Thiele/Small/Bullock; QB3/B4, Keele above B4, SQB3).
   */
  alignments: "winisd" | "textbook";
  /** Air distortion limit (HD2, %): the line on its chart, the ⚠ in the summary and, if airInMaxSpl, a max-SPL limit. */
  airLimit_pct: number;
  /** Count the air distortion limit in the Max SPL chart. */
  airInMaxSpl: boolean;
  /** Box fill for the air distortion: fill makes the air's compression less adiabatic (empty = worst case). */
  airFill: "empty" | "lined" | "filled" | "packed";
  /** Where box F3/F6/F10 are measured from: the passband (a plain cone's level, like WinISD) or the response's bass peak (like VituixCAD). Lines and bandpass boxes keep their own rules. */
  f3From: "passband" | "peak";
  /** Absorption (Qa) also makes the box act bigger, as VituixCAD does: × (1 + 0.9·Qa^−0.9), +1.4 % at Qa 100. Off (default, like WinISD and Hornresp): Qa is damping only. Ignored for a box with stuffing (its own gain covers it). */
  qaVolume: boolean;
  /** Where a ported box's port is heard from: "own" (default) = each box's Position setting; "portLength" (like VituixCAD) = a box left side by side has its port's sound delayed by the port's physical length, as VituixCAD does. */
  ventPlacement: "own" | "portLength";
}

/** Everything needed to reproduce a simulation. Stored in the URL hash for sharing. */
/** A measured curve overlaid on the charts: an in-box response (.frd) or impedance (.zma). */
export interface MeasuredCurve {
  id: string;
  name: string;
  kind: "spl" | "impedance";
  on: boolean;
  /** Thinned to 1/24 octave (see thinCurve): Hz and dB or ohms. */
  f: number[];
  v: number[];
  /** dB added to a response, to match the simulation's level. */
  offset_db: number;
  /** Design whose level it was matched to; in the Relative view it shares that design's 0 dB. */
  matchTo: string;
}

export const MAX_MEASURED = 4;

/** Everything that describes one driver and how it's used (count, loading, coils, wiring). */
export const DRIVER_KEYS = [
  "driverName",
  "driverBrand",
  "driverOrigin",
  "nominal_ohms",
  "ts",
  "le_mh",
  "l2_mh",
  "r2_ohm",
  "semi",
  "fdd",
  "xmax_mm",
  "pe_w",
  "rth_k_w",
  "tmax_C",
  "drivers",
  "wiring",
  "isobaric",
  "isoCoils",
  "dvc",
] as const;
export type DriverSlot = Pick<AppState, (typeof DRIVER_KEYS)[number]>;
/**
 * The fields a comparison driver has of its own; how many drivers there are and how they're
 * loaded and wired stay the main driver's, so the comparison is like for like.
 */
export const COMPARE_KEYS = ["driverName", "driverBrand", "driverOrigin", "nominal_ohms", "ts", "le_mh", "l2_mh", "r2_ohm", "semi", "fdd", "xmax_mm", "pe_w", "rth_k_w", "tmax_C", "dvc"] as const;
/**
 * The comparison driver: its own T/S, limits and coil wiring, and optionally its own number of
 * drivers and how they're wired (one 15″ against two 10″). Without `drivers` it follows the main
 * driver's count and wiring, so the comparison stays like for like as you change them.
 */
export type CompareDriver = Pick<AppState, (typeof COMPARE_KEYS)[number]> & { drivers?: number; wiring?: "parallel" | "series" };
/** Most drivers a comparison can have (the main driver's field has no upper limit, but links are kept sane). */
export const COMPARE_MAX_DRIVERS = 16;

export interface AppState {
  v: 4;
  driverName: string;
  /** Brand part of driverName (for WinISD export); empty if unknown. */
  driverBrand: string;
  /**
   * The database driver these values were loaded from ("brand/model" id), kept in links and
   * projects so the app can show its published values and offer a reset. It only counts while
   * the name is still that driver's (see driverName.ts `fromDatabase`).
   */
  driverOrigin?: string;
  nominal_ohms: number;
  /** T/S values the user entered. Derived values are never stored. */
  ts: TsValues;
  le_mh: number;
  /** L2R2 voice-coil model: Le + (L2 ∥ R2). 0 = plain Le. */
  l2_mh: number;
  r2_ohm: number;
  /**
   * Semi-inductance coil model (Hornresp's: Re + jωLeb + (jωLe ∥ Rss ∥ Ke·√(jω))). When any
   * of Leb, Le, Ke is above 0 it replaces Le and L2R2. Absent = not used.
   */
  semi?: SemiInductance;
  /**
   * Frequency-dependent damping (Hornresp's FDD): the suspension's own Rms (N·s/m) and Ams
   * (mm/N), in place of the Rms from Qms. Absent = not used.
   */
  fdd?: { rms: number; ams_mm_per_n: number };
  xmax_mm: number;
  pe_w: number;
  /** The coil's thermal resistance (K/W); 0 = from Pe and tmax_C: (tmax_C − 20) / Pe. */
  rth_k_w: number;
  /** The highest coil temperature (°C) Pe is taken to hold (and the coil temperature limit). */
  tmax_C: number;
  power: number;
  /** Drive level as power (W, V = √(P·Re) like WinISD) or as a voltage (e.g. 2.83 V, as datasheets quote). */
  drive: "watts" | "volts";
  volts: number;
  drivers: number;
  /** How several drivers (or isobaric pairs) are wired to the amplifier. */
  wiring: "parallel" | "series";
  /** Isobaric loading: each "driver" above is a pair working as one. */
  isobaric: boolean;
  /** Voice coils within an isobaric pair. */
  isoCoils: "series" | "parallel";
  /**
   * Dual voice coil drivers: what the entered Re / Qes / Le describe (one coil on its own,
   * or both coils wired in parallel or series) and how the coils are actually wired.
   */
  dvc: { on: boolean; entered: "one" | "parallel" | "series"; wired: "parallel" | "series" };
  /** Low-frequency lift of the listening space, added to the SPL curves. */
  /** "curve": a profile of your own (dB against Hz, 0 dB where the space adds nothing), imported from a .txt or .frd file. */
  roomGain: { mode: "off" | "car" | "room" | "curve"; length_cm: number; slope: 6 | 12; max_db: number; curve?: RoomCurve };
  /**
   * Baffle step: the speaker free-standing (full space) with its front baffle, instead of
   * an infinite baffle. Size from the volume calculator's box when `fromBox`.
   */
  baffle: { on: boolean; fromBox: boolean; width_cm: number; height_cm: number; x_cm: number; y_cm: number; /** Outside depth (cm) of the cabinet, for the sound behind it (Directivity); absent = the woofer box's, else 30. */ depth_cm?: number };
  highPass: { on: boolean; type: HighPassType; order: number; freq: number };
  /** A subwoofer-only speaker's input low-pass (#1111): the receiver's or plate amplifier's crossover. Ignored for other speakers. */
  lowPass: { on: boolean; type: HighPassType; order: number; freq: number };
  settings: Settings;
  eq: EqItem[];
  /** Measurements overlaid on the charts (travel with the link). */
  measured: MeasuredCurve[];
  /** A second driver shown in every box (faint, dashed) to compare with the main one; null = none. */
  compare: CompareDriver | null;
  designs: DesignState[];
  /** The speaker: its ways (one or more) and the crossover (speaker.ts). Every project has one; links from before v2 had none (read as one way). */
  speaker: SpeakerBlock;
  /** What Build makes (#1127): how many speakers (1, or 2 for a pair); the cut list, sheet layout and parts lists count for all of them. */
  build: { speakers: 1 | 2 };
  volume: {
    /** Id of the design whose Vb follows the calculator, or "none". */
    link: string;
    shape: ShapeKind;
    /** External dimensions (cm). Only the ones the shape uses matter. */
    width_cm: number;
    height_cm: number;
    depth_cm: number;
    diameter_cm: number;
    topWidth_cm: number;
    topDepth_cm: number;
    wall_mm: number;
    /** Cylinder: end-cap thickness (mm) when it differs from the tube wall; null = the same as the wall. */
    capWall_mm: number | null;
    /**
     * Car wedge: depth_cm is the bottom (long) depth and topDepth_cm the top (short) one.
     * slopeWall_mm is the sloped panel's thickness (null = the wall; a double baffle is 2×),
     * slope which panel leans (front: the driver on it; rear: an upright baffle), joinery
     * how the corners are cut (butt joints with bevels, or mitres).
     */
    slopeWall_mm: number | null;
    /** Car wedge: outside height of the upright lip under the slope (cm, 0 = sloped all the way down). */
    lip_cm: number;
    slope: "front" | "rear";
    joinery: "butt" | "miter";
    /** Driver mounting depth (mm, 0 = unknown) for the wedge's motor clearance check. */
    driverDepth_mm: number;
    /** Wedge: driver centre along the baffle's inside face from its bottom edge (mm); null = the middle. */
    driverAt_mm: number | null;
    driverDisp_l: number;
    prDisp_l: number;
    portWall_mm: number;
    bracing_pct: number;
    other_l: number;
    /** Build sheet: driver and PR cutouts (0 = unknown), stock sheet size and saw kerf (mm). */
    driverCutout_mm: number;
    /**
     * The driver's frame from its datasheet (mm, its largest side), while the project is open (#1975): filled from
     * the database (driverFrames.ts), never saved or put in a link. Absent: not known, estimated from the cutout.
     * 0: known, but estimated all the same, so a saved cabinet keeps its size (`framesOnOpen`).
     */
    driverFrame_mm?: number;
    /** Way 0: which opening of a project this is, while it is open, so an undo step is filled in as its own project (#1975). Never saved. */
    openedAs?: number;
    /** Build: the driver goes in from behind the front (its rear-mount cutout), and/or sits in a recess so its frame is flush (#837). Absent: front mounted, on the surface. */
    driverMount?: "rear";
    driverFlush?: true;
    /** Build: the driver's flange depth typed for a flush recess (mm), where its data only estimates it (#998). Absent: from the driver's data. */
    driverFlange_mm?: number;
    /** Group 1's passive radiator cutout (mm, 0 = from the cone area); kept for older links, and mirrored in `prs[0]`. */
    prCutout_mm: number;
    /**
     * Build: each passive-radiator group's mounting (#999), index = group (the design's first group,
     * then its others; a bandpass box's front chamber's, then its rear's). Absent, or an entry
     * missing: cutout from the cone area (group 1: prCutout_mm), front mounted on the surface.
     */
    prs?: PrMount[];
    sheetW_mm: number;
    sheetH_mm: number;
    kerf_mm: number;
  };
}

export const EXAMPLE_PR: PrParams = { mms_g: 122, sd_cm2: 330, xmax_mm: 18, qms: 6, vas_l: 80 };

export function newId(existing: { id: string }[]): string {
  let i = existing.length + 1;
  while (existing.some((d) => d.id === `d${i}`)) i++;
  return `d${i}`;
}

/** A fresh design of the given kind with sensible starting values. */
export function newDesign(kind: DesignKind, existing: DesignState[]): DesignState {
  const id = newId(existing);
  const n = existing.filter((d) => d.kind === kind).length + 1;
  const suffix = n > 1 ? ` ${n}` : "";
  switch (kind) {
    case "sealed":
      return { id, kind, name: `Sealed${suffix}`, on: true, vb_l: 40 };
    case "ib":
      return { id, kind, name: `Infinite baffle${suffix}`, on: true, rear: "open", vb_l: 10000 };
    case "ob":
      // A floor-standing board, the driver about a third of the way up (smoother than centred).
      return { id, kind, name: `Open baffle${suffix}`, on: true, vb_l: 0, frame: "flat", w_cm: 45, h_cm: 100, x_cm: 22.5, y_cm: 35, t_cm: 1.8, depth_cm: 30 };
    case "vented":
      return {
        id,
        kind,
        name: `Ported${suffix}`,
        on: true,
        vb_l: 60,
        // A port that fits a 60 L box and tunes it to 30 Hz (what Size all boxes picks for the
        // example driver). Older links keep the old port (LEGACY_VENTED_PORT, link v3).
        shape: "round",
        diameter_cm: 7.5,
        slotWidth_cm: 20,
        slotHeight_cm: 5,
        length_cm: 21.5,
        count: 1,
        flare_cm: 2,
        targetFb: 30,
      };
    case "line":
      return {
        id,
        kind,
        name: `Transmission line${suffix}`,
        on: true,
        vb_l: 32,
        closedArea_cm2: 200,
        sections: [
          { length_cm: 120, endArea_cm2: 152, taper: "linear", fill_kgm3: 8 },
          { length_cm: 80, endArea_cm2: 120, taper: "linear", fill_kgm3: 0 },
        ],
        driverAt_cm: 0,
        end: "open",
        tapAt_cm: 90,
        portDiameter_cm: 5,
        portLength_cm: 10,
        portFlare_cm: 0,
        mouth: "front",
        mouthDistance_cm: 0,
        fold: { width_cm: 20, folds: 2 },
        targetFb: 40,
        rearChamber_l: 20,
        throatChamber_l: 0,
      };
    case "bandpass":
      return {
        id,
        kind,
        name: `Bandpass${suffix}`,
        on: true,
        order: "4",
        vb_l: 20,
        frontVb_l: 25,
        front: { shape: "round", diameter_cm: 10, slotWidth_cm: 20, slotHeight_cm: 5, length_cm: 25, count: 1, targetFb: 50, flare_cm: 0 },
        rear: { shape: "round", diameter_cm: 7.5, slotWidth_cm: 15, slotHeight_cm: 4, length_cm: 30, count: 1, targetFb: 35, flare_cm: 0 },
        frontOpening: "port",
        rearOpening: "port",
        frontPrs: [{ prName: "Example Audio EX10-PR (fictional)", count: 1, addedMass_g: 0, params: { ...EXAMPLE_PR } }],
        rearPrs: [{ prName: "Example Audio EX10-PR (fictional)", count: 1, addedMass_g: 0, params: { ...EXAMPLE_PR } }],
        losses: null,
      };
    case "pr":
      return {
        id,
        kind,
        name: `Passive radiators${suffix}`,
        on: true,
        vb_l: 50,
        prName: "Example Audio EX10-PR (fictional)",
        count: 2,
        addedMass_g: 100,
        targetFb: 30,
        params: { ...EXAMPLE_PR },
        extra: [],
      };
  }
}

const defaultDesigns = (): DesignState[] => {
  const out: DesignState[] = [];
  for (const k of ["sealed", "vented", "pr"] as const) out.push(newDesign(k, out));
  return out;
};

/** The fictional example driver and PR from docs/examples. */

/**
 * A one-way speaker block: way 0 a woofer with nothing set, no other ways. Written out here, not
 * from speaker.ts's newWayXo, so the defaults don't depend on module load order (speaker.test.ts
 * checks they agree).
 */
export function oneWaySpeaker(): SpeakerBlock {
  return {
    ways: [
      { id: "w1", role: "woofer", inSpeaker: null, sharesBoxWith: null, chamberIn: null, chamberShape: null, network: [], level_db: 0, invert: false, source: { kind: "sim", splice_hz: null, frd: null, zma: null, measuredOn: "half", phase: "minimum" }, x_cm: null, y_cm: null, spacing_cm: null, offset_mm: null },
    ],
    others: [],
    crossover: {},
    listening: { distance_m: 2, x_cm: null, y_cm: null },
  };
}

/** How many speakers Build makes (#1127): 1, or 2 for a pair. Every quantity Build lists is for all of them. */
export function buildQty(s: Pick<AppState, "build">): 1 | 2 {
  return s.build?.speakers === 2 ? 2 : 1;
}

export const DEFAULT_STATE: AppState = {
  v: 4,
  driverName: "Example Audio EX10-4 (fictional)",
  driverBrand: "Example Audio",
  nominal_ohms: 4,
  ts: { fs: 30, qms: 5.2, qes: 0.4, vas_l: 50, re: 3.4, sd_cm2: 330 },
  le_mh: 1.2,
  l2_mh: 0,
  r2_ohm: 0,
  xmax_mm: 12,
  pe_w: 250,
  rth_k_w: 0,
  tmax_C: 200,
  // 1 W into Re, as WinISD and Hornresp (2.83 V into 8 Ω) start, so the charts read the same.
  power: 1,
  drive: "watts",
  volts: 2.83,
  drivers: 1,
  wiring: "parallel",
  isobaric: false,
  isoCoils: "parallel",
  dvc: { on: false, entered: "parallel", wired: "parallel" },
  roomGain: { mode: "off", length_cm: 250, slope: 12, max_db: 18 },
  baffle: { on: false, fromBox: true, width_cm: 25, height_cm: 40, x_cm: 12.5, y_cm: 15 },
  highPass: { on: false, type: "butterworth", order: 2, freq: 18 },
  // Linkwitz-Riley 24 dB/oct at 80 Hz when turned on (Dalius, 6 Dec: the usual receiver crossover).
  lowPass: { on: false, type: "linkwitz-riley", order: 4, freq: 80 },
  settings: {
    units: "metric",
    air: "standard",
    airConditions: { temp_C: 20, humidity_pct: 50, pressure_hPa: 1013 },
    velocity: "peak",
    excursion: "peak",
    rg: 0.1, // WinISD's default (Rg 0.1 Ω): with it, presets and responses match WinISD as it opens
    thermalLimit: "nominal",
    ampVolts: 0,
    ampAmps: 0,
    ampWatts: 0,
    signal: DEFAULT_SIGNAL,
    inductance: true,
    losses: { ql: 10, qa: 100, qp: 100 },
    portCompression: false,
    lineSpl: "on-axis",
    portModel: "lumped",
    endCorrection: DEFAULT_END_CORRECTION,
    leakage: "radiates",
    driveModel: "circuit",
    coneLoad: "mass",
    coilTemp_C: 20,
    coilMode: "cold",
    ambient_C: 20,
    heatBand: [20, 200],
    portLimit_ms: 17,
    prCaution_pct: 75,
    alignments: "winisd",
    airLimit_pct: 10,
    airInMaxSpl: false,
    airFill: "empty",
    f3From: "passband",
    qaVolume: false,
    ventPlacement: "own",
  },
  eq: [],
  measured: [],
  compare: null,
  designs: defaultDesigns(),
  volume: {
    link: "none",
    shape: "box",
    width_cm: 40,
    height_cm: 50,
    depth_cm: 45,
    diameter_cm: 40,
    topWidth_cm: 25,
    topDepth_cm: 30,
    wall_mm: 18,
    capWall_mm: null,
    slopeWall_mm: null,
    lip_cm: 0,
    slope: "front",
    joinery: "butt",
    driverDepth_mm: 0,
    driverAt_mm: null,
    driverDisp_l: 1.8,
    prDisp_l: 0.6,
    portWall_mm: 3,
    bracing_pct: 3,
    other_l: 0,
    driverCutout_mm: 0,
    prCutout_mm: 0,
    sheetW_mm: 2440,
    sheetH_mm: 1220,
    kerf_mm: 3,
  },
  speaker: oneWaySpeaker(),
  build: { speakers: 1 },
};

// ---------------------------------------------------------------------------
// URL encoding
// ---------------------------------------------------------------------------

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** A positive finite number, else the fallback. */
const posOr = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback);
const nonNeg = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** Long form: plain JSON in base64url. Kept for saved projects and as a fallback; always decodes synchronously. */
/** Measured curves from a link: well-formed ones only. */
function measuredFrom(raw: unknown): MeasuredCurve[] {
  if (!Array.isArray(raw)) return [];
  const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  return raw
    .filter(
      (m: Raw) =>
        m &&
        (m.kind === "spl" || m.kind === "impedance") &&
        Array.isArray(m.f) &&
        Array.isArray(m.v) &&
        m.f.length === m.v.length &&
        m.f.length >= 2 &&
        m.f.every((x: unknown) => num(x) && (x as number) > 0) &&
        m.v.every(num),
    )
    .slice(0, MAX_MEASURED)
    .map((m: Raw, i: number) => ({
      id: typeof m.id === "string" ? m.id : `m${i + 1}`,
      name: typeof m.name === "string" ? m.name.slice(0, 60) : "Measured",
      kind: m.kind,
      on: m.on !== false,
      f: m.f,
      v: m.v,
      offset_db: num(m.offset_db) ? m.offset_db : 0,
      matchTo: typeof m.matchTo === "string" ? m.matchTo : "",
    }));
}

/** For JSON.stringify: leaves out what is only kept while a project is open (`driverFrame_mm`, read from the database again on open, and `openedAs`). */
export const savedOnly = (key: string, value: unknown): unknown => (key === "driverFrame_mm" || key === "openedAs" ? undefined : value);

export function encodeState(s: AppState): string {
  return "s=" + toBase64Url(JSON.stringify(canonical(s), savedOnly));
}

// Short links: values equal to their defaults are left out, then the JSON is deflated.
// decodeState fills every left-out value back in from the defaults, so only keys whose
// absence decodes to the same value may be dropped:
// - top-level keys, whole (ts never partially: its keys mean "values the user typed");
// - one level into objects that decoding merges with their defaults;
// - per design, its keys against a fresh design of the same kind, one level into front/rear/params.
/** A room-gain profile of your own: its file name and points (Hz increasing, dB). */
export interface RoomCurve {
  name: string;
  f: number[];
  v: number[];
}

/** A link's air conditions, each within what the earth's surface sees (else the default's). */
/** A port end correction from a saved project or link: 0–3 (× diameter), else WinISD's 0.732. */
export const END_CORRECTION_MAX = 3;
function endCorrectionFrom(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= END_CORRECTION_MAX ? raw : DEFAULT_END_CORRECTION;
}

function airConditionsFrom(raw: Raw | undefined, d: Settings["airConditions"]): Settings["airConditions"] {
  const pick = (v: unknown, lo: number, hi: number, dv: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : dv);
  return {
    temp_C: pick(raw?.temp_C, -40, 60, d.temp_C),
    humidity_pct: pick(raw?.humidity_pct, 0, 100, d.humidity_pct),
    pressure_hPa: pick(raw?.pressure_hPa, 500, 1100, d.pressure_hPa),
  };
}

/** A link's room-gain mode and profile: a "curve" mode needs a valid profile, or it's off. */
function roomCurveFields(raw: Raw): { mode: AppState["roomGain"]["mode"]; curve?: RoomCurve } {
  const c = raw?.curve;
  const ok =
    c && Array.isArray(c.f) && Array.isArray(c.v) && c.f.length === c.v.length && c.f.length >= 2 && c.f.length <= 400 &&
    c.f.every((x: unknown, i: number) => typeof x === "number" && x > 0 && (i === 0 || x > c.f[i - 1])) &&
    c.v.every((x: unknown) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= 60);
  const curve: RoomCurve | undefined = ok ? { name: typeof c.name === "string" ? c.name.slice(0, 40) : "Room curve", f: c.f, v: c.v } : undefined;
  const mode = ["off", "car", "room", "curve"].includes(raw?.mode) ? raw.mode : "off";
  return { mode: mode === "curve" && !curve ? "off" : mode, ...(curve ? { curve } : {}) };
}

/** A link's passive network: four branches of non-negative R (Ω), L (mH), C (µF), joined in series or parallel. */
/** A link's passive parts from before v2 (the one-way System): read only to fold them into the way's network. */
function passiveFrom(raw: Raw): { on: boolean; branches: PassiveBranch[] } | null {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.branches)) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
  const branches = [0, 1, 2, 3].map((k) => {
    const b = raw.branches[k] ?? {};
    const out: PassiveBranch = {};
    const r = num(b.r), l = num(b.l_mH), c = num(b.c_uF);
    if (r !== undefined) out.r = r;
    if (l !== undefined) out.l_mH = l;
    if (c !== undefined) out.c_uF = c;
    if (b.join === "parallel") out.join = "parallel";
    return out;
  });
  return { on: raw.on === true, branches };
}

const MERGED_TOP = new Set(["settings", "volume", "highPass", "lowPass", "roomGain", "baffle", "build"]);
const MERGED_DESIGN = new Set(["front", "rear", "params", "fold"]);
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function stripKeys(v: Raw, d: Raw, mergedOneLevel: Set<string>, keep: string[]): Raw {
  const out: Raw = {};
  for (const k of Object.keys(v)) {
    if (keep.includes(k)) {
      out[k] = v[k];
    } else if (mergedOneLevel.has(k) && v[k] && typeof v[k] === "object" && d[k] && typeof d[k] === "object") {
      const inner = stripKeys(v[k], d[k], k === "settings" ? new Set(["losses"]) : new Set(), []);
      if (Object.keys(inner).length > 0) out[k] = inner;
    } else if (!sameJson(v[k], d[k])) {
      out[k] = v[k];
    }
  }
  return out;
}

/** The default drive before 8 Nov 2026, for links and saves made then (they leave the power out). */
const LEGACY_POWER_W = 100;

/** A loss Q this high is no loss at all (shown as "none"; clearing a loss field sets it). */
export const NO_LOSS_Q = 1e9;
/** A loss Q for showing: "none" from 10⁶ up (no loss for any practical purpose). */
export const qText = (q: number) => (q >= 1e6 ? "none" : String(q));
/** The props a loss-Q field takes for its "none". */
export const NO_LOSS = { text: "None", at: NO_LOSS_Q } as const;

/**
 * The ported box's port before 8 Nov 2026 (link version 3 and older): 10 cm, 30 cm, straight,
 * too long to fit its 60 L. Links leave out what equals the defaults, so a v3 link without
 * these fields meant this port.
 */
const LEGACY_VENTED_PORT = { diameter_cm: 10, length_cm: 30, flare_cm: 0 } as const;

/** Files for a link: a database curve goes as its reference only (fetched again on open, #1085). */
function linkFiles(files: Record<string, SpeakerFile>): Record<string, SpeakerFile | Omit<SpeakerFile, "packed">> {
  return Object.fromEntries(Object.entries(files).map(([id, f]) => [id, f.db ? { name: f.name, kind: f.kind, db: f.db } : f]));
}

/** The state with default values left out (see above). The power is always kept (see LEGACY_POWER_W). */
export function compactState(s0: AppState): Raw {
  const { speaker, ...s } = canonical(s0);
  const out = compactOne(s as AppState);
  {
    // Each other way: its fields compacted as a project of its own would be, way fields only.
    const others = speaker.others.map((w) => {
      const c = compactOne(withWayFields(s as AppState, w));
      return Object.fromEntries(WAY_KEYS.filter((k) => k in c).map((k) => [k, c[k]]));
    });
    const l = speaker.listening;
    const listening = l.distance_m === 2 && l.x_cm === null && l.y_cm === null ? {} : { listening: l };
    out.speaker = { ways: speaker.ways.map(compactWayXo), ...(others.length ? { others } : {}), ...(Object.keys(speaker.crossover).length ? { crossover: speaker.crossover } : {}), ...listening, ...(speaker.cabinet?.below_cm || speaker.cabinet?.solve ? { cabinet: speaker.cabinet } : {}), ...(speaker.accepted?.length ? { accepted: speaker.accepted } : {}), ...(speaker.variants ? { variants: speaker.variants } : {}), ...(Object.keys(usedFiles(speaker)).length ? { files: linkFiles(usedFiles(speaker)) } : {}) };
  }
  return out;
}

function compactOne(s: AppState): Raw {
  const out = stripKeys({ ...s, designs: [] }, { ...DEFAULT_STATE, designs: [] }, MERGED_TOP, ["v", "driverBrand", "power"]);
  // A cold coil with a hot temperature kept for later would read back as "fixed": say so.
  if (s.settings.coilMode !== coilModeFrom(undefined, s.settings.coilTemp_C)) out.settings = { ...(out.settings ?? {}), coilMode: s.settings.coilMode };
  const before: DesignState[] = [];
  out.designs = s.designs.map((d) => {
    const base = newDesign(d.kind, before);
    before.push(d);
    return stripKeys(d, base, MERGED_DESIGN, ["id", "kind", "name"]);
  });
  return out;
}

async function deflate(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Most bytes a link may expand to. Real designs are well under 1 MB; a crafted link of a few
 * hundred KB could otherwise inflate to gigabytes and freeze or crash the tab (or the MCP server).
 */
export const MAX_INFLATED_BYTES = 16 * 1024 * 1024;

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_INFLATED_BYTES) {
      await reader.cancel();
      throw new Error("Link expands past the size limit");
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.byteLength;
  }
  return new TextDecoder().decode(all);
}

const bytesToB64Url = (bytes: Uint8Array) => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64UrlToBytes = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

export const canCompress = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";

/** Text deflated to base64url (for links). */
export async function deflateToB64Url(text: string): Promise<string> {
  return bytesToB64Url(await deflate(text));
}
/** Back from deflateToB64Url; throws on bad input. */
export async function inflateFromB64Url(s: string): Promise<string> {
  return inflate(b64UrlToBytes(s) as Uint8Array<ArrayBuffer>);
}

/** Short form for links: "z=" + deflated JSON without defaults. Falls back to the long form without compression support. */
export async function encodeStateShort(s: AppState): Promise<string> {
  if (!canCompress()) return encodeState(s);
  return "z=" + bytesToB64Url(await deflate(JSON.stringify(compactState(s), savedOnly)));
}

/** Reads either link form (short "z=" or long "s="). */
export async function decodeStateAny(hash: string): Promise<AppState | null> {
  const m = /(?:^#?|&)z=([A-Za-z0-9_-]+)/.exec(hash);
  if (!m) return decodeState(hash);
  if (!canCompress()) return null;
  try {
    return decodeState("s=" + toBase64Url(await inflate(b64UrlToBytes(m[1]!))));
  } catch {
    return null;
  }
}

type Raw = Record<string, any>;

/** Bring an older saved state up to the current version. Each step upgrades by one version. */
function migrate(raw: Raw): Raw {
  if (raw.v === 1 && raw.driver) {
    const d = raw.driver;
    raw = {
      ...raw,
      v: 2,
      ts: { fs: d.fs, qms: d.qms, qes: d.qes, vas_l: d.vas_l, re: d.re, sd_cm2: d.sd_cm2 },
      le_mh: d.le_mh,
      xmax_mm: d.xmax_mm,
      pe_w: d.pe_w,
    };
  }
  if (raw.v === 2) {
    // v2 had exactly one sealed, one ported and one PR design.
    const [s, v, p] = defaultDesigns() as [SealedDesign, VentedDesign, PrDesign];
    // v2's pr.name was the passive radiator model, not the design name.
    const { name: oldPrName, params: oldParams, ...prRest } = (raw.pr ?? {}) as Raw;
    const designs: DesignState[] = [
      { ...s, ...(raw.sealed ?? {}) },
      { ...v, ...LEGACY_VENTED_PORT, ...(raw.vented ?? {}) },
      { ...p, ...prRest, prName: oldPrName ?? p.prName, params: { ...p.params, ...(oldParams ?? {}) } },
    ];
    const idOf: Record<string, string> = { sealed: s.id, vented: v.id, pr: p.id };
    const link = raw.volume?.link;
    raw = {
      ...raw,
      v: 3,
      designs,
      volume: { ...(raw.volume ?? {}), link: link && idOf[link] ? idOf[link] : "none" },
    };
  }
  if (raw.v === 3) {
    // v3 measured ported boxes against the old default port (LEGACY_VENTED_PORT).
    const designs = Array.isArray(raw.designs)
      ? raw.designs.map((x: Raw) => (x?.kind === "vented" ? { ...LEGACY_VENTED_PORT, ...x } : x))
      : raw.designs;
    raw = { ...raw, v: 4, designs };
  }
  return raw;
}

const qOr = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback);

/** Per-chamber bandpass losses from a share link or saved project; null (use Settings) if absent. */
function bandpassLossesOf(raw: unknown): BandpassLosses | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Raw;
  const ch = (c: Raw | undefined): ChamberLosses => ({ ql: qOr(c?.ql, 10), qa: qOr(c?.qa, 100), qp: qOr(c?.qp, 100) });
  return { front: ch(r.front), rear: ch(r.rear), qicl: qOr(r.qicl, 100) };
}

/** Passive radiator groups from a share link or saved project, with anything odd fixed. */
function prGroupsFrom(raw: unknown): PrGroupState[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((g: unknown) => g && typeof g === "object")
    .map((g: Raw) => ({
      prName: typeof g.prName === "string" ? oneLine(g.prName) : "Passive radiator",
      ...(isDatabaseId(g.prId) ? { prId: g.prId } : {}),
      count: Number.isFinite(g.count) && g.count >= 1 ? Math.min(MAX_VENTS, Math.round(g.count)) : 1,
      addedMass_g: Number.isFinite(g.addedMass_g) && g.addedMass_g >= 0 ? g.addedMass_g : 0,
      // As the first group's (fixDesign): a mass, area, Q or Vas of 0 or less takes the example PR's.
      params: keepTypes({ ...EXAMPLE_PR, ...(g.params && typeof g.params === "object" ? g.params : {}) }, EXAMPLE_PR, BOX_POSITIVE, BOX_NON_NEGATIVE),
      ...(ventPlaceFrom(g.vent) ? { vent: ventPlaceFrom(g.vent)! } : {}),
    }));
}

/** A port's or PR group's place from a link: a known wall and, when given, finite positive centres (cm). */
export function ventPlaceFrom(raw: unknown): VentPlace | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Raw;
  if (!VENT_WALLS.includes(r.wall)) return null;
  const pos = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.min(x, 10000) : undefined);
  const x = pos(r.x_cm), y = pos(r.y_cm);
  return { wall: r.wall, ...(x !== undefined ? { x_cm: x } : {}), ...(y !== undefined ? { y_cm: y } : {}) };
}

/** Line fields from a link, including the first (single-piece) form of 4 Nov 2026. */
function lineFrom(d: Raw, base: LineDesign): Partial<LineDesign> {
  const out: Partial<LineDesign> = {};
  if (!Array.isArray(d.sections) && typeof d.length_cm === "number") {
    // Old form: one piece with stuffing from the closed end for fillLength_cm, maybe a port.
    const L = d.length_cm;
    const s1 = d.closedArea_cm2 ?? base.closedArea_cm2;
    const s2 = d.mouthArea_cm2 ?? s1;
    const taper = ["linear", "conical", "exponential"].includes(d.taper) ? d.taper : "linear";
    const at = (t: number) =>
      taper === "conical" ? (Math.sqrt(s1) + (Math.sqrt(s2) - Math.sqrt(s1)) * t) ** 2 : taper === "exponential" ? s1 * (s2 / s1) ** t : s1 + (s2 - s1) * t;
    const fill = d.fill_kgm3 > 0 ? Math.min(L, Math.max(0, d.fillLength_cm ?? 0)) : 0;
    out.sections = [
      ...(fill > 0 ? [{ length_cm: fill, endArea_cm2: at(fill / L), taper, fill_kgm3: Math.min(d.fill_kgm3, MAX_FILL_KGM3) }] : []),
      ...(L - fill > 0 ? [{ length_cm: L - fill, endArea_cm2: s2, taper, fill_kgm3: 0 }] : []),
    ];
    out.end = d.port === true ? "port" : "open";
  } else {
    out.sections = (Array.isArray(d.sections) ? d.sections : base.sections)
      .filter((x: Raw) => x && x.length_cm > 0 && x.endArea_cm2 > 0)
      .slice(0, 4)
      .map((x: Raw) => ({
        length_cm: x.length_cm,
        endArea_cm2: x.endArea_cm2,
        taper: ["linear", "conical", "exponential"].includes(x.taper) ? x.taper : "linear",
        fill_kgm3: x.fill_kgm3 > 0 ? Math.min(x.fill_kgm3, MAX_FILL_KGM3) : 0,
      }));
    if (out.sections.length === 0) out.sections = base.sections;
    out.end = ["open", "port", "tapped", "horn"].includes(d.end) ? d.end : "open";
  }
  out.mouth = ["front", "back", "custom"].includes(d.mouth) ? d.mouth : "front";
  out.fold = { ...base.fold, ...(d.fold ?? {}) };
  return out;
}

/** An open baffle's sizes made usable: positive, the driver on the board, a frame deeper than its walls. */
export function fixOpenBaffle(d: Raw, base: ObDesign): Pick<ObDesign, "frame" | "w_cm" | "h_cm" | "x_cm" | "y_cm" | "t_cm" | "depth_cm" | "vb_l"> {
  const num = (v: unknown, dflt: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : dflt);
  const frame = d.frame === "h" || d.frame === "u" ? d.frame : "flat";
  const w = num(d.w_cm, base.w_cm, 5, 1000);
  const h = num(d.h_cm, base.h_cm, 5, 1000);
  const t = num(d.t_cm, base.t_cm, 0, Math.min(w, h) / 4);
  return {
    frame,
    w_cm: w,
    h_cm: h,
    x_cm: num(d.x_cm, w / 2, w * 0.01, w * 0.99),
    y_cm: num(d.y_cm, Math.min(base.y_cm, h / 2), h * 0.01, h * 0.99),
    t_cm: t,
    depth_cm: num(d.depth_cm, base.depth_cm, t + 1, 1000),
    vb_l: 0,
  };
}

/** The box kinds a link or file may carry. */
export const DESIGN_KINDS: readonly string[] = ["sealed", "vented", "pr", "bandpass", "line", "ib", "ob"];

const NONE: ReadonlySet<string> = new Set();
/** A box's values that are sizes, counts or a PR's T/S: 0 or less breaks its maths. */
const BOX_POSITIVE: ReadonlySet<string> = new Set(["vb_l", "frontVb_l", "count", "diameter_cm", "width_cm", "height_cm", "slotWidth_cm", "slotHeight_cm", "portDiameter_cm", "mms_g", "sd_cm2", "qms", "vas_l"]);
/** A box's lengths and masses that may be 0 but never below. */
const BOX_NON_NEGATIVE: ReadonlySet<string> = new Set(["length_cm", "flare_cm", "addedMass_g"]);

/**
 * A decoded object with each value of a type the reference doesn't have (text or null for a
 * number, a number for a switch, Infinity…) put back to the reference's. Keys the reference
 * hasn't (optional fields) and null references (fields that may be empty) are left as they are.
 * `positive`: keys whose numbers must also be above 0, `nonNegative`: 0 or above (else the reference's).
 */
export function keepTypes<T>(v: T, ref: unknown, positive: ReadonlySet<string> = NONE, nonNegative: ReadonlySet<string> = NONE): T {
  if (!ref || typeof ref !== "object" || Array.isArray(ref) || !v || typeof v !== "object" || Array.isArray(v)) return v;
  const out: Raw = { ...(v as Raw) };
  // Keys that only matter to an attack on the object's prototype: never carried along.
  for (const k of ["__proto__", "constructor", "prototype"]) if (Object.hasOwn(out, k)) delete out[k];
  for (const [k, r] of Object.entries(ref as Raw)) {
    const x = out[k];
    if (r === null || r === undefined || !(k in out)) continue;
    if (typeof r === "number") {
      if (typeof x !== "number" || !Number.isFinite(x) || (positive.has(k) && x <= 0) || (nonNegative.has(k) && x < 0)) out[k] = r;
      // How many ports or PRs: every one becomes a hole, a 3D part and a cut-list row, so a link saying a billion would use up the tab's memory.
      else if (k === "count") out[k] = Math.min(x, MAX_VENTS);
      // A damaged or hand-edited 1e308 (a Vb, Le, Rg, a port's length…) overflows the maths to NaN (#1597): held to a limit far above any real value.
      else if (Math.abs(x) > MAX_LINK_NUMBER) out[k] = Math.sign(x) * MAX_LINK_NUMBER;
    } else if (typeof r === "boolean" || typeof r === "string") {
      if (typeof x !== typeof r) out[k] = r;
      // Names end up in text exports' headers: one line, a sane length.
      else if (typeof x === "string" && (k === "name" || k === "prName")) out[k] = oneLine(x);
    } else if (Array.isArray(r)) {
      if (!Array.isArray(x)) out[k] = r;
    } else if (typeof r === "object") {
      out[k] = x && typeof x === "object" && !Array.isArray(x) ? keepTypes(x, r, positive, nonNegative) : r;
    }
  }
  return out as T;
}

function fixDesign(d: Raw, all: DesignState[]): DesignState | null {
  if (!DESIGN_KINDS.includes(d?.kind)) return null;
  const base = newDesign(d.kind, all);
  const merged = { ...base, ...d } as DesignState;
  if (merged.kind === "pr") {
    merged.params = { ...(base as PrDesign).params, ...(d.params ?? {}) };
    merged.extra = prGroupsFrom(d.extra);
    if (!isDatabaseId(d.prId)) delete merged.prId;
  }
  // A bend is for round ports only, and only one (#1113).
  if (merged.kind === "vented" && (merged.bend !== 1 || merged.shape !== "round")) delete merged.bend;
  if (merged.kind === "line") {
    Object.assign(merged, lineFrom(d, base as LineDesign));
    for (const old of ["length_cm", "mouthArea_cm2", "taper", "fill_kgm3", "fillLength_cm", "port"]) delete (merged as Raw)[old];
  }
  if (merged.kind === "bandpass") {
    const b = base as BandpassDesign;
    merged.front = { ...b.front, ...(d.front ?? {}) };
    merged.rear = { ...b.rear, ...(d.rear ?? {}) };
    if (!["4", "6p", "6s"].includes(merged.order)) merged.order = b.order;
    if (merged.frontOpening !== "pr") merged.frontOpening = "port";
    if (merged.rearOpening !== "pr") merged.rearOpening = "port";
    const fp = prGroupsFrom(d.frontPrs);
    const rp = prGroupsFrom(d.rearPrs);
    merged.frontPrs = fp.length ? fp : b.frontPrs;
    merged.rearPrs = rp.length ? rp : b.rearPrs;
    merged.losses = bandpassLossesOf(d.losses);
  }
  if (merged.kind === "ib" && merged.rear !== "space") merged.rear = "open";
  if (merged.kind === "ob") Object.assign(merged, fixOpenBaffle(merged, base as ObDesign));
  if (merged.kind === "vented" || merged.kind === "pr") {
    // Before #1065 the wall was ventAt "back" / "side": now vent.wall (back / both sides).
    const old = merged.ventAt as unknown;
    const place = ventPlaceFrom(d.vent) ?? (old === "back" ? { wall: "back" as const } : old === "side" ? { wall: "sides" as const } : null);
    // On the front and placed by Build is the default and is left out, so links without a position stay as they were.
    if (place && !(place.wall === "front" && place.x_cm === undefined && place.y_cm === undefined)) merged.vent = place;
    else delete merged.vent;
    if (merged.ventAt !== "custom") delete merged.ventAt;
  }
  if (merged.kind === "vented" || merged.kind === "pr" || merged.kind === "bandpass") {
    const dist = merged.ventDistance_cm;
    if (!(typeof dist === "number" && Number.isFinite(dist) && dist > 0)) delete merged.ventDistance_cm;
    else merged.ventDistance_cm = Math.min(dist, 1000);
  }
  if (typeof merged.id !== "string" || all.some((x) => x.id === merged.id)) merged.id = base.id;
  // Older versions put the preset in the name ("Ported QB3"): move it to the tag.
  const old = / (Qtc [\d.]+|QB3|B4|Keele)$/.exec(merged.name ?? "");
  if (old && merged.preset === undefined) {
    merged.preset = old[1];
    merged.name = merged.name.slice(0, -old[0].length);
  }
  if (typeof merged.preset !== "string" || merged.preset.length > 20) delete merged.preset;
  const st = stuffable(merged.kind) ? stuffingFrom(d.stuffing) : undefined;
  if (st) merged.stuffing = st;
  else delete merged.stuffing;
  const ql = (d as Raw).ql;
  if (stuffable(merged.kind) && typeof ql === "number" && Number.isFinite(ql) && ql >= 1) merged.ql = Math.min(ql, NO_LOSS_Q);
  else delete merged.ql;
  return keepTypes(merged, base, BOX_POSITIVE, BOX_NON_NEGATIVE);
}

/**
 * Upper limits for numbers a link or project file carries, far above any real driver or box
 * (#1229): a typed-in 1e300 would otherwise decode and give NaN or −∞ curves.
 */
export const MAX_TS_VALUE = 1e6;
/** Any other number a link or project file carries (#1597): far above every field's real values, and far below where the maths overflows (1e12 still runs). */
export const MAX_LINK_NUMBER = 1e9;
/** The drive field's own maximum (W). */
export const MAX_POWER_W = 10000;
export const MAX_DRIVERS = 64;
export const MAX_FILL_KGM3 = 1000;
/** Ports in a row, or PRs in a group: the steppers' own maximum. */
export const MAX_VENTS = 16;

/**
 * T/S values from raw (decoded) data: the known parameters with positive numbers (numeric
 * strings read as numbers); anything else is dropped. Not an object: the default driver's.
 */
function tsFrom(raw: unknown, d: TsValues): TsValues {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return d;
  const out: TsValues = {};
  for (const [k, v] of Object.entries(raw)) {
    const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
    if (Object.hasOwn(TS_PARAMS, k) && typeof n === "number" && Number.isFinite(n) && n > 0) out[k as keyof TsValues] = Math.min(n, MAX_TS_VALUE);
  }
  return out;
}

/** A database id as links carry it: "brand/model", lower-case slugs (a PR's may start "driver:"). */
export const isDatabaseId = (v: unknown): v is string => typeof v === "string" && v.length <= 120 && /^(driver:)?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/.test(v);

/** One driver's fields from raw (decoded) data, with defaults for anything missing or malformed. */
function driverSlotFrom(raw: Raw, d: DriverSlot): DriverSlot {
  return {
    driverName: typeof raw.driverName === "string" ? oneLine(raw.driverName) : d.driverName,
    driverBrand: typeof raw.driverBrand === "string" ? oneLine(raw.driverBrand) : "",
    ...(isDatabaseId(raw.driverOrigin) ? { driverOrigin: raw.driverOrigin } : {}),
    nominal_ohms: posOr(raw.nominal_ohms, d.nominal_ohms),
    ts: tsFrom(raw.ts, d.ts),
    le_mh: typeof raw.le_mh === "number" && Number.isFinite(raw.le_mh) && raw.le_mh >= 0 ? raw.le_mh : d.le_mh,
    l2_mh: nonNeg(raw.l2_mh),
    r2_ohm: nonNeg(raw.r2_ohm),
    ...(raw.fdd && typeof raw.fdd === "object" ? { fdd: { rms: nonNeg(raw.fdd.rms), ams_mm_per_n: nonNeg(raw.fdd.ams_mm_per_n) } } : {}),
    ...(raw.semi && typeof raw.semi === "object"
      ? {
          semi: {
            leb_mh: nonNeg(raw.semi.leb_mh),
            le_mh: nonNeg(raw.semi.le_mh),
            ke: nonNeg(raw.semi.ke),
            rss_ohm: nonNeg(raw.semi.rss_ohm),
            ...(nonNeg(raw.semi.re_ohm) > 0 ? { re_ohm: nonNeg(raw.semi.re_ohm) } : {}),
          },
        }
      : {}),
    // 0 = not given (the checks skip it).
    xmax_mm: typeof raw.xmax_mm === "number" && Number.isFinite(raw.xmax_mm) && raw.xmax_mm >= 0 ? raw.xmax_mm : d.xmax_mm,
    pe_w: typeof raw.pe_w === "number" && Number.isFinite(raw.pe_w) && raw.pe_w >= 0 ? raw.pe_w : d.pe_w,
    rth_k_w: rthFrom(raw.rth_k_w),
    tmax_C: tmaxFrom(raw.tmax_C),
    drivers: typeof raw.drivers === "number" && Number.isFinite(raw.drivers) && raw.drivers >= 1 ? Math.min(MAX_DRIVERS, Math.round(raw.drivers)) : d.drivers,
    wiring: raw.wiring === "series" ? "series" : "parallel",
    isobaric: raw.isobaric === true,
    isoCoils: raw.isoCoils === "series" ? "series" : "parallel",
    dvc: {
      on: raw.dvc?.on === true,
      entered: ["one", "parallel", "series"].includes(raw.dvc?.entered) ? raw.dvc.entered : "parallel",
      wired: raw.dvc?.wired === "series" ? "series" : "parallel",
    },
  };
}

function compareFrom(raw: unknown): CompareDriver | null {
  if (!raw || typeof raw !== "object") return null;
  const slot = driverSlotFrom(raw as Raw, DEFAULT_STATE);
  const out = {} as Record<string, unknown>;
  for (const k of COMPARE_KEYS) out[k] = slot[k];
  // Its own count (and wiring) only when the link has one: older links follow the main driver.
  const n = (raw as Raw).drivers;
  if (typeof n === "number" && Number.isFinite(n) && n >= 1) {
    out.drivers = Math.min(COMPARE_MAX_DRIVERS, Math.round(n));
    out.wiring = (raw as Raw).wiring === "series" ? "series" : "parallel";
  }
  return out as CompareDriver;
}

/** One PR group's mounting from a link: a cutout ≥ 0, rear / flush only when set (flush never with rear), a positive flange depth. */
function prMountFrom(raw: unknown): PrMount {
  const r = (raw && typeof raw === "object" ? raw : {}) as Raw;
  const out: PrMount = { cutout_mm: typeof r.cutout_mm === "number" && Number.isFinite(r.cutout_mm) && r.cutout_mm > 0 ? Math.min(MAX_SIZE_CM * 10, r.cutout_mm) : 0 };
  if (r.mount === "rear") out.mount = "rear";
  else if (r.flush === true) out.flush = true;
  if (typeof r.flange_mm === "number" && Number.isFinite(r.flange_mm) && r.flange_mm > 0) out.flange_mm = Math.min(200, r.flange_mm);
  return out;
}

/** The largest outside size a cabinet field takes (cm): a 5 m cabinet is already far past any speaker (Build › Box's fields stop here). */
export const MAX_SIZE_CM = 500;
/** The thickest wall any cabinet takes (mm): Build's wall fields allow up to 1 cm of inside across the smallest size, and that is largest at MAX_SIZE_CM. */
export const MAX_WALL_MM = (MAX_SIZE_CM * 10 - 10) / 2;

/**
 * A size from a link or file: inside lo–hi, the default when not a number. Unbounded sizes made the
 * cut list, the 3D view and System's baffle grow without limit (a crafted link stalled the tab, #1320).
 */
const sizeIn = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** A link's volume calculator: what it gives over the defaults (older links lack the wedge's fields), with the choices checked. */
function volumeFrom(raw: Raw, d: AppState["volume"]): AppState["volume"] {
  const v = { ...d, ...raw };
  delete v.driverFrame_mm;
  delete v.openedAs;
  // Outside sizes 1 cm – MAX_SIZE_CM, walls up to MAX_WALL_MM (the fields' own limit), the sheet 10 cm – 10 m (#1320).
  for (const k of ["width_cm", "height_cm", "depth_cm", "diameter_cm"] as const) v[k] = sizeIn(v[k], 1, MAX_SIZE_CM, d[k]);
  // A frustum's or wedge's top may be 0 (a point, like a pyramid): its fields allow it.
  for (const k of ["topWidth_cm", "topDepth_cm"] as const) v[k] = sizeIn(v[k], 0, MAX_SIZE_CM, d[k]);
  v.wall_mm = sizeIn(v.wall_mm, 0, MAX_WALL_MM, d.wall_mm);
  v.portWall_mm = sizeIn(v.portWall_mm, 0, MAX_WALL_MM, d.portWall_mm);
  v.capWall_mm = typeof v.capWall_mm === "number" && Number.isFinite(v.capWall_mm) ? Math.min(MAX_WALL_MM, Math.max(0, v.capWall_mm)) : null;
  v.sheetW_mm = sizeIn(v.sheetW_mm, 100, 10_000, d.sheetW_mm);
  v.sheetH_mm = sizeIn(v.sheetH_mm, 100, 10_000, d.sheetH_mm);
  v.kerf_mm = sizeIn(v.kerf_mm, 0, 20, d.kerf_mm);
  v.driverCutout_mm = sizeIn(v.driverCutout_mm, 0, MAX_SIZE_CM * 10, d.driverCutout_mm);
  v.prCutout_mm = sizeIn(v.prCutout_mm, 0, MAX_SIZE_CM * 10, d.prCutout_mm);
  if (!["box", "wedge", "cylinder", "sphere", "frustum"].includes(v.shape)) v.shape = d.shape;
  if (v.slope !== "rear") v.slope = "front";
  if (v.joinery !== "miter") v.joinery = "butt";
  if (!(typeof v.slopeWall_mm === "number" && Number.isFinite(v.slopeWall_mm) && v.slopeWall_mm > 0)) v.slopeWall_mm = null;
  else v.slopeWall_mm = Math.min(MAX_WALL_MM, v.slopeWall_mm);
  if (!(typeof v.lip_cm === "number" && Number.isFinite(v.lip_cm) && v.lip_cm >= 0)) v.lip_cm = 0;
  else v.lip_cm = Math.min(MAX_SIZE_CM, v.lip_cm);
  if (!(typeof v.driverAt_mm === "number" && Number.isFinite(v.driverAt_mm) && v.driverAt_mm >= 0)) v.driverAt_mm = null;
  else v.driverAt_mm = Math.min(MAX_SIZE_CM * 10, v.driverAt_mm);
  if (!(typeof v.driverDepth_mm === "number" && Number.isFinite(v.driverDepth_mm) && v.driverDepth_mm >= 0)) v.driverDepth_mm = 0;
  else v.driverDepth_mm = Math.min(MAX_SIZE_CM * 10, v.driverDepth_mm);
  // Mount and flush (#837): only the non-default values are kept, so older links read as front, surface mounted.
  if (v.driverMount !== "rear") delete v.driverMount;
  if (v.driverFlush !== true || v.driverMount === "rear") delete v.driverFlush;
  if (!(typeof v.driverFlange_mm === "number" && Number.isFinite(v.driverFlange_mm) && v.driverFlange_mm > 0)) delete v.driverFlange_mm;
  else v.driverFlange_mm = Math.min(200, v.driverFlange_mm);
  const prs = Array.isArray(v.prs) ? (v.prs as unknown[]).slice(0, 16).map(prMountFrom) : [];
  if (prs.some((p) => p.cutout_mm > 0 || p.mount || p.flush || p.flange_mm)) v.prs = prs;
  else delete v.prs;
  return v;
}

/** An amplifier power limit from a link or file: 0 (none) unless a positive number, then 0.1–10,000 W. */
export type CoilMode = "cold" | "fixed" | "heated";

const clampNum = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/**
 * A high- or low-pass from a link or file (#1878): an order the filter can't have (Butterworth 1–4,
 * Linkwitz-Riley 2 or 4) becomes the nearest one it can (an odd Linkwitz-Riley one goes up, as the
 * Filter switch does); a missing type, or a frequency that isn't a positive number, the default's.
 * What the app writes is left as it is.
 */
export function passFrom(v: unknown, d: AppState["highPass"]): AppState["highPass"] {
  const r = (v && typeof v === "object" ? v : {}) as Raw;
  // Kept as it came, even one the app never writes (a hand-edited link): the filters read any type but Butterworth as Linkwitz-Riley.
  const type = (typeof r.type === "string" ? r.type : d.type) as HighPassType;
  const o = typeof r.order === "number" && Number.isFinite(r.order) ? r.order : d.order;
  const order = type === "butterworth" ? Math.min(4, Math.max(1, Math.round(o))) : o < 3 ? 2 : 4;
  const freq = typeof r.freq === "number" && Number.isFinite(r.freq) && r.freq > 0 ? r.freq : d.freq;
  return { ...d, ...r, on: typeof r.on === "boolean" ? r.on : d.on, type, order, freq };
}
/** A coil's thermal resistance from a link or file: 0 (from Pe) unless 0.05–50 K/W. */
export const rthFrom = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(50, Math.max(0.05, v)) : 0);
/** Highest coil temperature: 100–350 °C, default 200. */
export const tmaxFrom = (v: unknown): number => clampNum(v, 100, 350, 200);

/** The coil mode a link or file meant: its own, or (from before coilMode) "fixed" when it set a hot coil. */
export function coilModeFrom(v: unknown, temp: unknown): CoilMode {
  if (v === "cold" || v === "fixed" || v === "heated") return v;
  return typeof temp === "number" && temp > 20 ? "fixed" : "cold";
}

/** The heating band: 5–2000 Hz, low below high; else 20–200 Hz. */
export function heatBandFrom(v: unknown): [number, number] {
  if (!Array.isArray(v) || v.length !== 2) return [20, 200];
  const lo = clampNum(v[0], 5, 2000, NaN), hi = clampNum(v[1], 5, 2000, NaN);
  return Number.isFinite(lo) && Number.isFinite(hi) && lo < hi ? [lo, hi] : [20, 200];
}

export function ampWattsFrom(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(10_000, Math.max(0.1, v)) : 0;
}

/** Does this URL hash carry a project (long or short form), readable or not? */
export function hasProjectLink(hash: string): boolean {
  return /(?:^#?|&)[sz]=/.test(hash);
}

/** Reads state from a URL hash, falling back to defaults for anything missing. */
export function decodeState(hash: string): AppState | null {
  const m = /(?:^#?|&)s=([A-Za-z0-9_-]+)/.exec(hash);
  if (!m) return null;
  let raw: Raw;
  try {
    raw = migrate(JSON.parse(fromBase64Url(m[1]!)) as Raw);
  } catch {
    return null;
  }
  const top = stateFromRaw(raw);
  if (!top) return null;
  // Before v2 a one-way project had no speaker block: it becomes way 0 of one.
  if (raw.speaker === undefined) return foldPassive(fromOneWay(top), raw);
  // The other ways: each through the same fixers as the top level, on the shared fields.
  const shared: Raw = { ...raw };
  for (const k of [...WAY_KEYS, "speaker"]) delete shared[k];
  const speaker = speakerFrom(raw.speaker, (w) => {
    const one = stateFromRaw({ ...shared, ...w });
    return one ? (wayFieldsOf(one) as WayState) : null;
  });
  return speaker ? foldPassive(migrateSpeaker({ ...top, speaker }), raw) : foldPassive(fromOneWay(top), raw);
}

/**
 * A project read from another program's file, checked as a link is: a value of the wrong type or
 * out of range (NaN, a negative port, no Vas) takes its default, so a damaged file never opens to
 * NaN charts. Unchanged for a valid project.
 */
export function cleanState(s: AppState): AppState {
  const back = decodeState(encodeState(s));
  if (!back) return s;
  // A view of another way (speaker.viewWay) stays that view.
  const k = s.speaker?.viewWay;
  return k ? viewOf(back, k) : back;
}

/**
 * Passive parts from before v2 (a way's System: the top level's, and each other way's in the
 * block) go to the driver end of that way's crossover network (a one-way project's filter that was off: as switched-off parts).
 */
function foldPassive(s: AppState, raw: Raw): AppState {
  const partsOf = (r: unknown) => {
    const p = passiveFrom(r as Raw);
    if (!p) return [];
    if (p.on) return partsFromPassive(p.branches);
    // A one-way project's filter that was switched off keeps its values, as parts that are switched off.
    return raw.speaker === undefined ? partsFromPassive(p.branches).map((x) => ({ ...x, off: true })) : [];
  };
  const rawOthers: unknown[] = Array.isArray((raw.speaker as Raw | undefined)?.others) ? ((raw.speaker as Raw).others as unknown[]) : [];
  const add = [partsOf(raw.passive), ...s.speaker.others.map((_, k) => partsOf((rawOthers[k] as Raw | undefined)?.passive))];
  if (add.every((a) => !a.length)) return s;
  const ways = s.speaker.ways.map((w, i) => (add[i]?.length ? { ...w, network: [...w.network, ...add[i]!].slice(0, MAX_PARTS) } : w));
  const out = { ...s, speaker: { ...s.speaker, ways } };
  if (CONVERTED.has(s)) CONVERTED.add(out);
  return out;
}

/**
 * A project from before v2 (no speaker block) as a one-way speaker: the driver's place on the baffle
 * (when its baffle step is on, or the place was changed) becomes way 0's place, the box Build was
 * linked to becomes the box in the speaker, and a box-shaped cabinet's front is the baffle (a typed
 * size only stays for other shapes). foldPassive moves the way's passive parts.
 */
/** Projects fromOneWay made (a link or file from before v2): the app names their way by the driver's type once the database is in. */
export const CONVERTED = new WeakSet<AppState>();

export function fromOneWay(top: AppState): AppState {
  const sp = oneWaySpeaker();
  const w = sp.ways[0]!;
  const b = top.baffle;
  // A place nobody set (Baffle step off, still the starting values) is left to Build's own layout.
  if (b.on || b.x_cm !== DEFAULT_STATE.baffle.x_cm || b.y_cm !== DEFAULT_STATE.baffle.y_cm) {
    w.x_cm = b.x_cm;
    w.y_cm = b.y_cm;
  }
  if (top.volume.link !== "none" && top.designs.some((d) => d.id === top.volume.link)) w.inSpeaker = top.volume.link;
  const out = { ...top, baffle: top.volume.shape === "box" && !b.fromBox ? { ...b, fromBox: true } : b, speaker: sp };
  CONVERTED.add(out);
  return out;
}

/** An EQ stage from a link or file with every number its type needs (one without would break the filter maths). */
function eqStageOk(e: Raw): boolean {
  const pos = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  switch (e?.type) {
    case "linkwitz":
      return pos(e.f0) && pos(e.q0) && pos(e.fp) && pos(e.qp);
    case "peak":
    case "lowshelf":
    case "highshelf":
      return pos(e.freq) && num(e.gain_db) && pos(e.q);
    case "lowshelf1":
      return pos(e.freq) && num(e.gain_db);
    default:
      return false;
  }
}

/** A migrated link or file body as a project (one way; the speaker block is read by decodeState). */
function stateFromRaw(raw: Raw): AppState | null {
  try {
    if (raw.v !== 4) return null;
    const d = DEFAULT_STATE;
    const designs: DesignState[] = [];
    // Projects from the short-lived drivers A–D: driver B becomes the comparison; boxes copied for
    // another driver (same kind and name as one of A's boxes) go, boxes moved to one by hand stay.
    const olds: Raw[] = Array.isArray(raw.designs) ? raw.designs.slice(0, MAX_DESIGNS) : [];
    const isCopy = (x: Raw) =>
      typeof x?.driverId === "string" && olds.some((o) => typeof o?.driverId !== "string" && o?.kind === x.kind && o?.name === x.name);
    for (const x of olds) {
      if (isCopy(x)) continue;
      const fixed = fixDesign(x, designs);
      if (fixed) {
        delete (fixed as Raw).driverId;
        designs.push(fixed);
      }
    }
    // Before 5 Nov 2026 stuffing was a volume gain in the calculator, for the design it fed:
    // it becomes that design's own stuffing (same gain, Settings' Qa) when it can take one.
    const { fill_pct: oldFill, ...rawVolume } = (raw.volume ?? {}) as Raw;
    if (typeof oldFill === "number" && oldFill > 0) {
      const fed = designs.find((x) => x.id === rawVolume.link);
      if (fed && stuffable(fed.kind) && !fed.stuffing) {
        fed.stuffing = { mode: "custom", gL: 16, gain_pct: Math.min(40, oldFill), qa: qOr(raw.settings?.losses?.qa, d.settings.losses.qa) };
      }
    }
    const compare = compareFrom(raw.compare ?? (Array.isArray(raw.extraDrivers) ? raw.extraDrivers[0] : null));
    const { designs: _dd, speaker: _ds, compare: _dc, eq: _de, measured: _dm, ...typesRef } = d;
    const top: AppState = {
      v: 4,
      speaker: oneWaySpeaker(),
      ...driverSlotFrom(raw, d),
      // Links and saves leave out values equal to the default, and the default was 100 W until
      // 8 Nov 2026: one without a power was made at 100 W. (compactState now always writes it.)
      power: raw.power === undefined ? LEGACY_POWER_W : Math.min(MAX_POWER_W, posOr(raw.power, d.power)),
      drive: raw.drive === "volts" ? "volts" : "watts",
      volts: typeof raw.volts === "number" && raw.volts > 0 && Number.isFinite(raw.volts) ? raw.volts : d.volts,
      roomGain: (({ curve: _unchecked, ...given }: Raw) => ({
        ...d.roomGain,
        ...given,
        ...roomCurveFields(raw.roomGain),
        slope: raw.roomGain?.slope === 6 ? 6 : 12,
      }))(raw.roomGain ?? {}),
      highPass: passFrom(raw.highPass, d.highPass),
      lowPass: passFrom(raw.lowPass, d.lowPass),
      baffle: (({ depth_cm, ...rest }) => ({ ...d.baffle, ...rest, ...(typeof depth_cm === "number" && Number.isFinite(depth_cm) && depth_cm >= 1 && depth_cm <= 300 ? { depth_cm } : {}) }))((raw.baffle ?? {}) as Raw),
      settings: {
        ...d.settings,
        ...raw.settings,
        rg: typeof raw.settings?.rg === "number" && Number.isFinite(raw.settings.rg) && raw.settings.rg >= 0 ? raw.settings.rg : d.settings.rg,
        losses: (({ ql, qa, qp, ...rest }: Raw) => ({ ...d.settings.losses, ...rest, ql: qOr(ql, d.settings.losses.ql), qa: qOr(qa, d.settings.losses.qa), qp: qOr(qp, d.settings.losses.qp) }))(raw.settings?.losses ?? {}),
        endCorrection: endCorrectionFrom(raw.settings?.endCorrection),
        airConditions: airConditionsFrom(raw.settings?.airConditions, d.settings.airConditions),
        alignments: raw.settings?.alignments === "textbook" ? "textbook" : "winisd",
        airLimit_pct: Number.isFinite(raw.settings?.airLimit_pct) ? Math.min(30, Math.max(1, raw.settings!.airLimit_pct!)) : d.settings.airLimit_pct,
        airInMaxSpl: raw.settings?.airInMaxSpl === true,
        airFill: (["empty", "lined", "filled", "packed"] as const).find((x) => x === raw.settings?.airFill) ?? "empty",
        f3From: raw.settings?.f3From === "peak" ? "peak" : "passband",
        qaVolume: raw.settings?.qaVolume === true,
        ventPlacement: raw.settings?.ventPlacement === "portLength" ? "portLength" : "own",
        excursion: raw.settings?.excursion === "pp" || raw.settings?.excursion === "rms" ? raw.settings.excursion : "peak",
        ampWatts: ampWattsFrom(raw.settings?.ampWatts),
        signal: signalFrom(raw.settings?.signal),
        thermalLimit: (["nominal", "real", "coil"] as const).find((x) => x === raw.settings?.thermalLimit) ?? "nominal",
        coilMode: coilModeFrom(raw.settings?.coilMode, raw.settings?.coilTemp_C),
        ambient_C: clampNum(raw.settings?.ambient_C, -20, 60, 20),
        heatBand: heatBandFrom(raw.settings?.heatBand),
      },
      eq: Array.isArray(raw.eq)
        ? raw.eq.filter(eqStageOk).slice(0, 12)
        : [],
      measured: measuredFrom(raw.measured),
      compare,
      designs,
      volume: volumeFrom(rawVolume, d.volume),
      // Links and projects from before #1127 have none: one speaker.
      build: { speakers: raw.build?.speakers === 2 ? 2 : 1 },
    };
    return keepTypes(top, typesRef);
  } catch {
    return null;
  }
}


// ---------------------------------------------------------------------------
// Comparison driver
// ---------------------------------------------------------------------------

/** The state with the comparison driver in place of the main one (same boxes, count and wiring); null without one. */
export function compareView(s: AppState): AppState | null {
  if (!s.compare) return null;
  const { drivers, wiring, ...driver } = s.compare;
  return { ...s, ...driver, ...(drivers !== undefined ? { drivers, wiring: wiring ?? s.wiring } : {}) };
}

/** Whether the comparison has its own number of drivers or wiring (not the main driver's). */
export const compareOwnCount = (s: AppState): boolean =>
  !!s.compare && s.compare.drivers !== undefined && (s.compare.drivers !== s.drivers || (s.compare.wiring ?? s.wiring) !== s.wiring);

/** The main driver's own fields, as a comparison driver. */
export function asCompare(s: AppState): CompareDriver {
  const out = {} as Record<string, unknown>;
  for (const k of COMPARE_KEYS) out[k] = s[k];
  return out as CompareDriver;
}

/** The comparison driver becomes the main one, and the main one the comparison. */
export function swapCompare(s: AppState): AppState {
  if (!s.compare) return s;
  const view = compareView(s)!;
  // With its own count, the counts swap too; otherwise both keep following the one count.
  const own = s.compare.drivers !== undefined;
  return { ...view, compare: { ...asCompare(s), ...(own ? { drivers: s.drivers, wiring: s.wiring } : {}) } };
}
