import {
  qesWithRg,
  keeleAlignment,
  prAddedMassForFb,
  prFb,
  prGroupsAddedMassForFb,
  prGroupsFb,
  portLengthForFb,
  qb3Alignment,
  sealedVolumeForAlignment,
  simulate,
  type Air,
  type AlignmentDriver,
  type VentedAlignment,
  moreVentedAlignments,
  type ShapedAlignment,
  ventedFb,
  winisdBb4Alignment,
  winisdC4Alignment,
  winisdQb3Alignment,
  type SimulationResult,
} from "@sbg/engine";
import { actingFactor, runDesigns, enclosureOptsOf, airLimitOf, airOf, endCorrectionOf, alignmentDriver, driverInputOf, enclosureOf, limitsOf, lossesFor, portLimitOf, portOf, portRoom_cm, prGroupsOf, ratedPowerOf, simOptionsOf, solveDriver } from "./sim.ts";
import { newDesign, type AppState, type BandpassDesign, type DesignState, type PrDesign, type VentedDesign } from "./state.ts";
import { sizeBandpass, sizedBefore, type BandpassSearch } from "./bandpassSize.ts";
import { choosePortCount, minPortLength, portCandidates, portFieldsOf, portSpeedFor, type AssistantPort } from "./ports.ts";
import { stuffFactor } from "./stuffing.ts";

/** "31.1 L", or for a stuffed box "31.1 L (stuffed, acting as 37.3 L)", or with Qa's volume gain "31.1 L (acting as 37.3 L with Qa)". */
const sizeText = (s: AppState, d: DesignState, acting: number) => {
  const f = actingFactor(s, d);
  if (f === 1) return `${roundVb_l(acting)} L`;
  return `${roundVb_l(acting / f)} L (${stuffFactor(d) !== 1 ? "stuffed, acting" : "acting"} as ${roundVb_l(acting)} L${stuffFactor(d) !== 1 ? "" : " with Qa"})`;
};

/** Preset names that older versions appended to a design's name ("Ported QB3"). */
const PRESET_SUFFIX = / (Qtc [\d.]+|QB3|B4|Keele)$/;
/** A design's name without a preset appended by older versions: "Ported QB3" → "Ported". */
export const stripPreset = (name: string) => name.replace(PRESET_SUFFIX, "");
/** A preset applied to a design: the name stays (minus any old suffix), the preset becomes its tag. */
export const withPreset = (name: string, preset: string) => ({ name: stripPreset(name), preset });

/**
 * Tuning helpers for a PR box (one or several groups). The added mass goes on one group
 * (`index`, 0 = group 1, the default); the other groups keep theirs.
 */
export function prTuning(d: PrDesign, vb_l: number, air: Air) {
  const groups = prGroupsOf(d);
  const mixed = groups.length > 1;
  const at = (index: number) => Math.min(Math.max(0, Math.round(index)), groups.length - 1);
  return {
    mixed,
    fb: mixed ? prGroupsFb(vb_l, groups, air) : prFb(vb_l, d.params, d.count, d.addedMass_g, air),
    /** Added mass per PR in group `index` for `fb` (NaN-free; may be negative or Infinity). */
    massFor: (fb: number, vb = vb_l, index = 0) =>
      mixed ? prGroupsAddedMassForFb(vb, groups, fb, at(index), air) : prAddedMassForFb(vb, d.params, fb, d.count, air),
    /** The tuning with no added mass on group `index`. */
    bare: (vb = vb_l, index = 0) =>
      mixed ? prGroupsFb(vb, groups.map((g, i) => (i === at(index) ? { ...g, addedMass_g: 0 } : g)), air) : prFb(vb, d.params, d.count, 0, air),
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * A box volume (L) as it is set: to 0.1 L, but one under 0.1 L keeps two significant digits. A
 * 1.5″ full-range driver's sealed box can be 0.04 L, and a 0 L box has no simulation (#1799, #1809).
 */
export const roundVb_l = (vb_l: number) => (vb_l > 0 && vb_l < 0.1 ? Number(vb_l.toPrecision(2)) : r1(vb_l));
/** A box's volume in a sentence, always to 0.1 L ("12.0 L"), but a very small one keeps its real size ("0.04 L", not "0.0 L"; #1849). */
export const litresText = (v: number) => (v > 0 && v < 0.1 ? `${roundVb_l(v)} L` : `${v.toFixed(1)} L`);

/** Whether these presets follow WinISD's wizard (the default) or the textbook equations. */
const asWinisd = (a: AlignmentDriver) => a.style !== "textbook";

/**
 * The flat vented alignment for this driver. As WinISD (default): WinISD's QB3, for Qts up to
 * about 0.62 (its Qts, with the amplifier's resistance: the user's Rg, 0.1 Ω by default). Textbook: QB3/B4 up to Qts ≈ 0.38,
 * Keele's above it (to Qts 0.6).
 */
export const ventedAlignmentFor = (a: AlignmentDriver, drivers: number): VentedAlignment | null =>
  asWinisd(a) ? winisdQb3Alignment(a, drivers) : (qb3Alignment(a, drivers) ?? keeleAlignment(a, drivers));

/**
 * The other vented alignment families that suit this driver, as preset chips: C4/SC4 and
 * BB4/SBB4 (as WinISD sizes them, or the textbook ones, which add SQB3 above B4).
 */
export const moreVentedFor = (a: AlignmentDriver, drivers: number): ShapedAlignment[] =>
  asWinisd(a)
    ? [winisdC4Alignment(a, drivers), winisdBb4Alignment(a, drivers)].filter((x): x is ShapedAlignment => x !== null)
    : moreVentedAlignments(a, drivers);

/** The flat preset chip's tooltip (PR boxes reach the tuning with added mass). */
export function flatPresetHelp(a: AlignmentDriver | null, pr: boolean): string {
  const how = pr ? "Box size and tuning of the flat vented alignment" : "Flat vented alignment";
  const tail = pr ? ", reached with added mass" : "";
  return a && !asWinisd(a)
    ? `${how}: QB3 (B4 at Qts ≈ 0.38) for low-Qts drivers, Keele's alignment for Qts 0.38–0.6${tail} (textbook presets, set in Settings)`
    : `${how}: QB3 as WinISD's wizard sizes it, for Qts up to about 0.62${tail} (System → Settings → Box → Box presets)`;
}

/** What a family's preset does, for its chip's tooltip. */
export function alignmentHelp(a: ShapedAlignment): string {
  const db = `${a.db.toFixed(1)} dB`;
  const size = `${a.vb_l.toFixed(1)} L tuned to ${a.fb.toFixed(1)} Hz`;
  switch (a.name) {
    case "SC4":
      return `Sub-Chebyshev: flat, about QB3's size but tuned lower, with a gentler roll-off. ${size}.`;
    case "C4":
      return `Chebyshev: trades a ${db} ripple above the roll-off for a little more extension. ${size}.`;
    case "SBB4":
      return `Sub-boom box: tuned to Fs, in a box about QB3's size or a little bigger; flat with a gentle roll-off and good transients. ${size}.`;
    case "BB4":
      return `Boom box: tuned to Fs; peaks ${db} before rolling off. ${size}.`;
    case "SQB3":
      return `Super QB3: QB3 carried past B4; peaks ${db} before rolling off. ${size}.`;
    default:
      return size;
  }
}

/** Largest sealed box offered, as a multiple of Vas: past it the box adds little bass. */
export const SEALED_MAX_VAS = 2;

/**
 * The sealed preset: Qtc 0.707, unless that needs a box bigger than twice Vas (Qts close to
 * 0.707, where the box size runs away: a Qts of 0.68 asks for 13 × Vas). Then a box of twice
 * Vas and the Qtc that gives, Qts·√1.5.
 */
export function sealedPreset(align: { qms: number; qes: number; vas_l: number; re?: number; rg?: number; style?: "winisd" | "textbook" }, drivers: number): { vb_l: number; name: string } | null {
  const vb = sealedVolumeForAlignment(align as never, 0.707, drivers);
  if (vb === null) return null;
  const cap = SEALED_MAX_VAS * align.vas_l * drivers;
  if (vb <= cap) return { vb_l: vb, name: "Qtc 0.707" };
  return { vb_l: cap, name: `Qtc ${sealedQtc(align, cap, drivers).toFixed(2)}` };
}

/**
 * A sealed box's Qtc for this driver (Qts·√(1 + Vas/Vb); no box losses). As WinISD (the default)
 * Qes takes its Rg, as the summary counts it; the textbook presets stay lossless (no Rg).
 */
export function sealedQtc(align: { qms: number; qes: number; vas_l: number; re?: number; rg?: number; style?: "winisd" | "textbook" }, vb_l: number, drivers: number): number {
  const qes = align.style === "textbook" ? align.qes : qesWithRg(align);
  const qts = (align.qms * qes) / (align.qms + qes);
  return qts * Math.sqrt(1 + (align.vas_l * drivers) / vb_l);
}

/** A box size to aim every design at: a sealed box (Vb, its preset name), a vented one (Vb, Fb, name), or why there's none. */
export interface SizeTargets {
  sealed: { vb_l: number; name: string } | string;
  vented: { vb_l: number; fb: number; name: string } | string;
}

/**
 * Every design resized for the current driver with the presets on its card: sealed →
 * Qtc 0.707, ported and passive radiator → the flat vented preset (ventedAlignmentFor),
 * bandpass → the lowest flat band within its present volume (sizeBandpassDesign). Designs
 * that can't take the preset (driver Qts too high, port or PRs that can't reach the tuning),
 * lines and the design whose volume comes from the volume calculator are left as they are,
 * with a reason. Other goals (sizeGoals.ts) give their own targets to sizeAllWith.
 */
export function sizeAllForDriver(s: AppState): { state: AppState; changed: string[]; skipped: string[] } {
  const align = alignmentDriver(solveDriver(s), s);
  if (!align) return { state: s, changed: [], skipped: ["Enter the driver's parameters first."] };
  const sealed = sealedPreset(align, s.drivers);
  const qb3 = ventedAlignmentFor(align, s.drivers);
  return sizeAllWith(s, {
    sealed: sealed ?? "the driver's Qts is already above 0.707",
    vented: qb3 ? { vb_l: qb3.vb_l, fb: qb3.fb, name: qb3.name } : "the driver's Qts is too high for a flat vented alignment (above about 0.6)",
  });
}

/** sizeAllForDriver with the sealed and vented targets given (a string: why that kind is left as it is). */
export function sizeAllWith(s: AppState, t: SizeTargets, opts: { bandpass?: boolean } = {}): { state: AppState; changed: string[]; skipped: string[] } {
  const align = alignmentDriver(solveDriver(s), s);
  const changed: string[] = [];
  const skipped: string[] = [];
  if (!align) return { state: s, changed, skipped: ["Enter the driver's parameters first."] };
  const air = airOf(s);
  const qb3 = typeof t.vented === "string" ? null : t.vented;
  const designs = s.designs.map((d): DesignState => {
    if (s.volume.link === d.id) {
      skipped.push(`${d.name}: its volume comes from the volume calculator`);
      return d;
    }
    switch (d.kind) {
      case "sealed": {
        const sealed = t.sealed;
        if (typeof sealed === "string") {
          skipped.push(`${d.name}: ${sealed}`);
          return d;
        }
        changed.push(`${d.name} → ${sizeText(s, d, sealed.vb_l)} (${sealed.name})`);
        return { ...d, vb_l: roundVb_l(sealed.vb_l / actingFactor(s, d)), ...withPreset(d.name, sealed.name) };
      }
      case "vented": {
        if (!qb3) {
          skipped.push(`${d.name}: ${t.vented as string}`);
          return d;
        }
        // The port is cut for the volume the box gets (rounded to 0.1 L), not the unrounded
        // alignment's (#1589).
        const vb = roundVb_l(qb3.vb_l / actingFactor(s, d));
        const best = bestVentedPort(s, d, vb * actingFactor(s, d), qb3.fb);
        if (!best) {
          skipped.push(`${d.name}: no port fits ${roundVb_l(qb3.vb_l)} L tuned to ${r1(qb3.fb)} Hz`);
          return d;
        }
        changed.push(`${d.name} → ${sizeText(s, d, qb3.vb_l)} at ${r1(qb3.fb)} Hz (${qb3.name}), ${best.text}`);
        return { ...d, vb_l: vb, targetFb: r1(qb3.fb), ...best.fields, ...withPreset(d.name, qb3.name) };
      }
      case "pr": {
        if (!qb3) {
          skipped.push(`${d.name}: ${t.vented as string}`);
          return d;
        }
        const add = prTuning(d, qb3.vb_l, air).massFor(qb3.fb, qb3.vb_l);
        if (!(add >= 0) || add === Infinity) {
          skipped.push(`${d.name}: these PRs can't reach ${r1(qb3.fb)} Hz in ${roundVb_l(qb3.vb_l)} L`);
          return d;
        }
        changed.push(`${d.name} → ${sizeText(s, d, qb3.vb_l)} at ${r1(qb3.fb)} Hz (${qb3.name}, ${Math.round(add)} g added)`);
        return {
          ...d,
          vb_l: roundVb_l(qb3.vb_l / actingFactor(s, d)),
          targetFb: r1(qb3.fb),
          addedMass_g: Math.round(add),
          ...withPreset(d.name, qb3.name),
        };
      }
      case "bandpass": {
        if (opts.bandpass === false) {
          skipped.push(`${d.name}: a bandpass box is sized for its band, not for this goal`);
          return d;
        }
        const sized = sizeBandpassDesign(s, d);
        if (typeof sized === "string") {
          skipped.push(`${d.name}: ${sized}`);
          return d;
        }
        changed.push(`${d.name} → ${sized.text}`);
        return sized.design;
      }
      case "line":
        skipped.push(`${d.name}: use the line's own presets (they size the line for the driver)`);
        return d;
      case "ib":
        // Nothing to size: the driver and the space behind the wall decide it.
        return d;
      case "ob":
        // Nothing to size: the board's size is the builder's choice.
        return d;
    }
  });
  return { state: changed.length > 0 ? { ...s, designs } : s, changed, skipped };
}

/**
 * A bandpass design re-sized for the current driver within its present total volume (both
 * chambers): the lowest band (−3 dB from its own peak) that reaches up to 80 Hz with under
 * 3 dB of ripple, with ports that fit and, where they can, stay under the chuffing line at
 * the current drive (see sizeBandpass). 4th and 6th order (parallel or series) with ports; a
 * reason instead for chambers opened by passive radiators. `otherDriver`: the box is from before the
 * driver changed (sizedWith.ts), so a 6th order one is sized again even where it could be this one's (#1991).
 */
export function sizeBandpassDesign(s: AppState, d: BandpassDesign, otherDriver = false): { design: BandpassDesign; text: string } | string {
  if (d.frontOpening !== "port" || (d.order !== "4" && d.rearOpening !== "port")) return "a chamber opens through passive radiators: size it with ports, then swap them in";
  const solved = solveDriver(s);
  const align = alignmentDriver(solved, s);
  const drv = driverInputOf(s, solved);
  if (!align || !drv) return "enter the driver's parameters first";
  const total = d.vb_l + d.frontVb_l;
  const opts = simOptionsOf(s, true);
  // The simulation's port speeds are peak; the chuffing line is in the displayed convention.
  const vLimit = portLimitOf(s) * (s.settings.velocity === "rms" ? Math.SQRT2 : 1);
  const losses = lossesFor(s, d);
  const search: BandpassSearch = {
    orders: [d.order],
    maxVolume_l: total,
    endCorrection: endCorrectionOf(s),
    drivers: s.drivers,
    priority: "low",
    portLimit: vLimit,
    wide: true,
    smaller: true,
  };
  // The engine's response, without room or cabin gain (the band is judged as the box makes it).
  const run = (x: BandpassDesign) => simulate(drv, enclosureOf(x, x.vb_l, losses, s.volume.wall_mm, undefined, enclosureOptsOf(s)), opts);
  const grade = (r: SimulationResult) => limitsOf(r, s.xmax_mm, s.highPass.on, vLimit, airLimitOf(s));
  // A box this gave before stays as it is: its budget now would be the smaller volume it takes (#1965).
  const kept = otherDriver && d.order !== "4" ? null : sizedBefore(d, align, airOf(s), search, run, grade);
  const found = kept ?? sizeBandpass(d, align, airOf(s), search, run, grade)[d.order];
  if (!found) return `no flat band up to 80 Hz fits in ${r1(total)} L with this driver: try a bigger box`;
  const x = found.design;
  const tune = x.order === "4" ? `front ${r1(x.front.targetFb)} Hz` : `${r1(x.rear.targetFb)} / ${r1(x.front.targetFb)} Hz`;
  const band = `band ${Math.round(found.f3)}–${Math.round(found.f3High)} Hz`;
  const limits = found.within ? "" : `; over a limit at this drive (within it at ${Math.round(found.safe * found.safe * 100)} % of the power)`;
  return {
    design: { ...x, ...withPreset(d.name, "Flat band") },
    text: `${r1(x.vb_l)} + ${r1(x.frontVb_l)} L, ${tune}, ${band}${limits}`,
  };
}

/** How a port reads in the size report: "2 × 7.5 cm ports", "a 10 cm flared port", "a 30 × 4 cm slot". */
function portText(p: AssistantPort): string {
  const n = p.count > 1 ? `${p.count} × ` : "a ";
  if (p.kind === "slot") return `${n}${p.slotWidth_cm} × ${p.slotHeight_cm} cm slot${p.count > 1 ? "s" : ""}`;
  return `${n}${p.diameter_cm} cm${p.kind === "flared" ? " flared" : ""} port${p.count > 1 ? "s" : ""}`;
}

/**
 * The port for a ported box of `vb_l` tuned to `fb`, at the driver's rated power (else the
 * current drive): of the ports that
 * fit straight inside (one tube, two tubes, a flared tube, a slot along a wall, simplest to
 * build first), the first that stays under the chuffing line; if none does, the quietest
 * (the size report and the box's warning say so). Null if none fits at all.
 */
export function bestVentedPort(s: AppState, d: DesignState & { kind: "vented" }, vb_l: number, fb: number): { fields: Partial<DesignState & { kind: "vented" }>; text: string; quiet: boolean } | null {
  const air = airOf(s);
  const ec = endCorrectionOf(s);
  const tried = portCandidates(vb_l, fb, air, null, ec);
  // Two tubes as well as one: double the area for the same diameter (when one tube fits).
  const one = tried.find((p) => p.kind === "straight" && p.count === 1);
  const two = one && choosePortCount(vb_l, fb, air, 2, ec);
  const cands = [...(one ? [one] : []), ...(two ? [two] : []), ...tried.filter((p) => p !== one)];
  if (cands.length === 0) return null;
  // Judged at the driver's power rating when it has one (the box is built for what it can take,
  // not the 1 W the charts may be showing), else at the current drive.
  const rated = ratedPowerOf(s) > 0;
  const at: AppState = rated ? { ...s, drive: "watts", power: ratedPowerOf(s) } : s;
  const solved = solveDriver(at);
  const drv = driverInputOf(at, solved);
  const opts = simOptionsOf(at, true);
  // The simulation's port speeds are peak; the chuffing line is in the displayed convention.
  const vLimit = portLimitOf(s) * (s.settings.velocity === "rms" ? Math.SQRT2 : 1);
  let best: { p: AssistantPort; v: number } | null = null;
  for (const p of cands) {
    const x = { ...d, vb_l, targetFb: fb, ...portFieldsOf(p) } as DesignState;
    const r = simulate(drv, enclosureOf(x, vb_l, lossesFor(s, x), s.volume.wall_mm, s.volume, enclosureOptsOf(s)), opts);
    const v = portSpeedFor(p, limitsOf(r, at.xmax_mm, at.highPass.on, vLimit, airLimitOf(at)).vp ?? Infinity);
    if (v <= vLimit) {
      best = { p, v };
      break;
    }
    if (!best || v < best.v) best = { p, v };
  }
  const quiet = best!.v <= vLimit;
  const p = best!.p;
  return {
    fields: { flare_cm: 0, ...portFieldsOf(p) } as Partial<DesignState & { kind: "vented" }>,
    text: quiet ? portText(p) : `${portText(p)} (still over the chuffing line at ${rated ? `its ${ratedPowerOf(s)} W rating` : "this power"})`,
    quiet,
  };
}

/** A port that fits a vented box of vb_l (acting) tuned to fb, as Size all boxes picks it (bestVentedPort). */
export type PortPicker = (d: VentedDesign, vb_l: number, fb: number) => { fields: Partial<VentedDesign>; text: string } | null;

/**
 * A vented alignment applied to a ported design: the box and tuning, and the port. The current
 * port keeps its size and gets the length for the new tuning when that fits the box straight (the
 * "Port too long to fit" rule, portRoom_cm); otherwise it's swapped for one that fits (`pick`, as
 * Size all boxes does). `vb_l` is the volume the box acts as; `fill` the stuffing factor.
 */
export function ventedPresetPatch(
  v: VentedDesign,
  a: { name: string; vb_l: number; fb: number },
  fill: number,
  air: Air,
  internalMax_cm: number | null,
  pick?: PortPicker,
  ec?: number,
): { patch: Partial<VentedDesign> | null; msg: string } {
  const box = { vb_l: roundVb_l(a.vb_l / fill), targetFb: Math.round(a.fb * 10) / 10, ...withPreset(v.name, a.name) };
  // The port is cut for the volume the box gets (its rounded Vb, acting), not the alignment's
  // unrounded one: in a small box the 0.1 L moves the tuning by ~0.5 Hz (#1589).
  const acting = box.vb_l * fill;
  const len = portLengthForFb(acting, portOf(v, 0), a.fb, v.count, ec, air);
  const clearance = v.shape === "round" ? v.diameter_cm : v.slotHeight_cm;
  // Never shorter than the port can be cut (its two flares): a shorter cut would tune lower (#1287).
  const fits = len >= minPortLength(v) && len <= portRoom_cm(acting, clearance, internalMax_cm);
  if (fits) return { patch: { ...box, length_cm: Math.round(len * 10) / 10 }, msg: "" };
  const why = len >= minPortLength(v) ? "would be too long to fit" : "is too small for that tuning";
  const best = pick?.(v, acting, a.fb);
  if (!best) return { patch: null, msg: `${a.name}: ${a.vb_l.toFixed(1)} L tuned to ${a.fb.toFixed(1)} Hz, but this port ${why} and no simple port fits. Try a bent port or a different box.` };
  return { patch: { ...box, ...best.fields }, msg: `${a.name}: this port ${why}, so it's now ${best.text}.` };
}

/**
 * The tuning a preset's box really gets, as its Fb field will show it once applied: its Vb as
 * built (rounded to 0.1 L) times `fill` (acting / built), and its port length (0.1 cm) or added
 * mass (1 g) as rounded. The alignment's own Fb can be 0.1 Hz off it.
 */
export function presetBoxFb(d: DesignState, fill: number, air: Air, ec: number): number | undefined {
  if (d.kind === "vented") return ventedFb(d.vb_l * fill, portOf(d), d.count, ec, air);
  if (d.kind === "pr") return prTuning(d, d.vb_l * fill, air).fb;
  return undefined;
}

/** A flat tuning may peak this much above the passband (dB). */
export const FLAT_PEAK_DB = 0.5;

/**
 * The flattest low tuning for a vented box of `vb_l` litres: of the tunings from `from` Hz down in
 * 0.1 Hz steps (to `floor` Hz) whose response peaks no more than FLAT_PEAK_DB over its passband
 * reference, the one with the lowest F3 (the highest of any that tie within 0.05 Hz). Tuned lower
 * than that the response sags above the tuning and F3 climbs again, so the search stops once F3 is
 * 0.5 Hz past its best. Each tuning is simulated with the simplest port that fits. Null if none
 * stays flat enough. Used by the subwoofer calculator's Deep box and the driver pages' Compact box.
 */
export function flatTuning(s: AppState, vb_l: number, from: number, floor = 5): number | null {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const solved = solveDriver(s);
  let best: { fb: number; f3: number } | null = null;
  for (let fb = r1(from); fb >= floor; fb = r1(fb - 0.1)) {
    const port = portCandidates(vb_l, fb, airOf(s), null, endCorrectionOf(s))[0];
    if (!port) break;
    const d = { ...(newDesign("vented", []) as VentedDesign), vb_l, targetFb: fb, ...portFieldsOf(port) };
    const [run] = runDesigns({ ...s, designs: [d] }, solved);
    const f3 = run?.result.summary.f3;
    if (!run || f3 === null || f3 === undefined) break;
    if (best && f3 > best.f3 + 0.5) break;
    let peak = -Infinity;
    for (const v of run.result.spl) if (Number.isFinite(v) && v - run.result.summary.f3RefSpl > peak) peak = v - run.result.summary.f3RefSpl;
    if (peak > FLAT_PEAK_DB) continue;
    if (!best || f3 < best.f3 - 0.05) best = { fb, f3 };
  }
  return best?.fb ?? null;
}
