/**
 * Ports that fit: the plain tube, flared tube and slot the design assistant (and the app's
 * bandpass sizing) try, each the largest of its kind that fits straight inside its chamber by
 * the app's own "too long to fit" rule (portRoom_cm), and how fast is too fast for each.
 */
import { DEFAULT_END_CORRECTION, portLengthForFb, ventedFb, type Air } from "@sbg/engine";
import { portGrade, portOf, portRoom_cm } from "./sim.ts";
import { bentLegs } from "./bentPort.ts";
import type { PortFields, VentedDesign } from "./state.ts";

/** The shortest port worth building (cm): below it the tuning can't be reached by length. */
export const MIN_PORT_CM = 0.5;

/** The shortest a port can be: its two flares, or MIN_PORT_CM for a straight tube or a slot. */
export const minPortLength = (v: PortFields) => (v.shape === "round" && (v.flare_cm ?? 0) > 0 ? Math.max(MIN_PORT_CM, 2 * v.flare_cm!) : MIN_PORT_CM);

const r1 = (v: number) => Math.round(v * 10) / 10;

/** A port the assistant suggests, as a vented design's fields: a straight or flared tube, or a slot. */
export type AssistantPort =
  | { kind: "straight" | "flared"; diameter_cm: number; flare_cm: number; length_cm: number; count: number; bend?: 1; /** Bent: its hole's centre below the inside top (cm). */ holeFromTop_cm?: number }
  | { kind: "slot"; slotWidth_cm: number; slotHeight_cm: number; length_cm: number; count: number };

/** Round port sizes tried, largest first (cm, inside diameter). */
const PORT_SIZES = [20, 15, 12.5, 10, 7.5, 6, 5, 4, 3];

/** The widest straight round port that fits when there are exactly `count` of them, as a candidate. */
export function choosePortCount(vb_l: number, fb: number, air: Air, count: number, ec = DEFAULT_END_CORRECTION): AssistantPort | null {
  for (const d of PORT_SIZES) {
    const len = portLengthForFb(vb_l, { shape: "round", diameter_cm: d, length_cm: 10 }, fb, count, ec, air);
    if (len > 1 && len <= portRoom_cm(vb_l, d, null)) return { kind: "straight", diameter_cm: d, flare_cm: 0, length_cm: r1(len), count };
  }
  return null;
}

/**
 * The widest round port (fewest chuffing problems) that still fits straight, by the same rule
 * as the app's "Port too long to fit" check (portRoom_cm: a cube of this volume, less a port
 * diameter). Two ports when one won't fit.
 */
export function choosePort(vb_l: number, fb: number, air: Air, space: PortSpace | null = null, ec = DEFAULT_END_CORRECTION): { diameter_cm: number; length_cm: number; count: number } | null {
  for (const count of [1, 2]) {
    for (const d of PORT_SIZES) {
      const len = portLengthForFb(vb_l, { shape: "round", diameter_cm: d, length_cm: 10 }, fb, count, ec, air);
      if (len > 1 && len <= portRoom_cm(vb_l, d, space?.long_cm ?? null)) return { diameter_cm: d, length_cm: r1(len), count };
    }
  }
  return null;
}

const SLOT_HEIGHTS = [8, 6, 5, 4, 3, 2.5, 2, 1.5];
const r05 = (v: number) => Math.round(v * 2) / 2;

/**
 * The ports worth trying, simplest to build first, each the largest of its kind that fits
 * straight (portRoom_cm): a plain tube; a tube with round-overs at both ends (a flared port,
 * radius ¼ of the throat as the app suggests, judged at its wider mouths); a slot as wide as
 * the box (a cube's side) along a wall, which only needs its height clear of the opposite wall.
 * In a box built to a known space (`space`), its real inside: the longest inside dimension for
 * the length, the next for a slot's width.
 */
export function portCandidates(vb_l: number, fb: number, air: Air, space: PortSpace | null = null, ec = DEFAULT_END_CORRECTION, opts: { bend?: boolean } = {}): AssistantPort[] {
  const out: AssistantPort[] = [];
  const room = (clearance: number) => portRoom_cm(vb_l, clearance, space?.long_cm ?? null);
  const straight = choosePort(vb_l, fb, air, space, ec);
  if (straight) out.push({ kind: "straight", flare_cm: 0, ...straight });
  for (const d of PORT_SIZES) {
    const flare = Math.max(1, r05(d / 4));
    const len = portLengthForFb(vb_l, { shape: "round", diameter_cm: d, length_cm: 10, flare_cm: flare }, fb, 1, ec, air);
    if (len >= 2 * flare + 1 && len <= room(d)) {
      out.push({ kind: "flared", diameter_cm: d, flare_cm: flare, length_cm: r1(len), count: 1 });
      break;
    }
  }
  // Bent once (#1113, the Design assistant only): a bigger flared port than fits straight, when its two legs fit (slower air).
  const flaredD = opts.bend ? out.find((p) => p.kind === "flared") : undefined;
  const cube = Math.cbrt(vb_l * 1000);
  const inside = space ? { w: space.wide_cm, h: space.long_cm, d: space.wide_cm } : { w: cube, h: cube, d: cube };
  for (const d of opts.bend ? PORT_SIZES : []) {
    if (flaredD && flaredD.kind !== "slot" && d <= flaredD.diameter_cm) break;
    const flare = Math.max(1, r05(d / 4));
    const len = portLengthForFb(vb_l, { shape: "round", diameter_cm: d, length_cm: 10, flare_cm: flare }, fb, 1, ec, air);
    // Its hole near the top of the back (Build's place for leg 1 when leg 2 runs down): the opened design says so.
    // Its flared mouth (d + 2 × flare across) stays 1 cm below the inside top.
    const top = (d + 2 * flare) / 2 + 1;
    if (len >= 2 * flare + 1 && len > room(d) && bentLegs(inside, "back", d, len, { height: top })) {
      out.push({ kind: "flared", diameter_cm: d, flare_cm: flare, length_cm: r1(len), count: 1, bend: 1, holeFromTop_cm: top });
      break;
    }
  }
  const width = Math.floor((space?.wide_cm ?? Math.cbrt(vb_l * 1000)) * 2) / 2;
  for (const h of SLOT_HEIGHTS) {
    if (h * 3 > width) continue;
    const len = portLengthForFb(vb_l, { shape: "slot", width_cm: width, height_cm: h, length_cm: 10 }, fb, 1, ec, air);
    if (len > 1 && len <= room(h)) {
      out.push({ kind: "slot", slotWidth_cm: width, slotHeight_cm: h, length_cm: r1(len), count: 1 });
      break;
    }
  }
  return out;
}

/** A box's real inside (cm), when it's built to a known space: its longest and next-longest dimensions. */
export interface PortSpace {
  long_cm: number;
  wide_cm: number;
}

/** Whether a port only fits because of the box's real inside (longer than a cube of this volume allows). */
export function needsSpace(p: AssistantPort, vb_l: number): boolean {
  const cube = Math.cbrt(vb_l * 1000);
  if (p.kind === "slot") return p.length_cm > portRoom_cm(vb_l, p.slotHeight_cm) + 0.05 || p.slotWidth_cm > cube + 0.5;
  // Bent once (#1113): it needs the space only when its legs don't fit a cube of this volume.
  if (p.bend === 1) return !bentLegs({ w: cube, h: cube, d: cube }, "back", p.diameter_cm, p.length_cm, { height: p.holeFromTop_cm });
  return p.length_cm > portRoom_cm(vb_l, p.diameter_cm) + 0.05;
}

/** A port's fields for a vented design. */
export function portFieldsOf(p: AssistantPort, wall_mm = 18): Partial<VentedDesign> {
  if (p.kind === "slot") {
    const { kind: _k, ...rest } = p;
    return { shape: "slot", flare_cm: 0, ...rest };
  }
  const { kind: _k, holeFromTop_cm, ...rest } = p;
  // A port bent once (#1113): on the back, near the top, where its legs fit.
  return { shape: "round", ...rest, ...(rest.bend === 1 && holeFromTop_cm !== undefined ? { vent: { wall: "back" as const, y_cm: Math.round((wall_mm / 10 + holeFromTop_cm) * 10) / 10 } } : {}) };
}

/** A port's fields for a bandpass chamber (its target tuning set too). */
export function chamberPortFields(p: AssistantPort, fb: number, was: PortFields): PortFields {
  const { kind, ...rest } = p;
  return kind === "slot"
    ? { ...was, shape: "slot", flare_cm: 0, ...(rest as Partial<PortFields>), targetFb: r1(fb) }
    : { ...was, shape: "round", ...(rest as Partial<PortFields>), targetFb: r1(fb) };
}

/**
 * A port's air speed as it counts against the chuffing line (`limit`, same convention as
 * `vp`): a flared port is judged at its mouths (as the app does), but its narrow throat still
 * roars and compresses, so the throat may not pass FLARED_THROAT × the line either.
 */
export function portSpeedFor(p: AssistantPort, vp: number): number {
  if (p.kind !== "flared") return vp;
  // The same rule as Checks (portGrade, #1110): the speed that counts against a line of 1 m/s.
  return portGrade(vp, ((p.diameter_cm + 2 * p.flare_cm) / p.diameter_cm) ** 2, 1).ratio;
}

/**
 * End corrections (× equivalent diameter) for a slot built along the box walls: no formula
 * holds up, so a range. 0.9 is about JL Audio's "add half the slot's height"; 1.5 matches
 * builders' reports of slots tuning 3–4 Hz low or ending up 10–15 % shorter (the forums'
 * "shelf vent" 2.227 is the worst case on a circulated chart). 1.2 is the trim target: low
 * enough that a slot cut to it rarely ends up too short.
 */
export const SLOT_WALL_K = { low: 0.9, mid: 1.2, high: 1.5 };

/**
 * The likely tuning of a slot port built along the box walls (high: K 0.9, low: K 1.5) and the
 * length to trim towards for the tuning the app shows (K 1.2). Null for round ports, or when
 * the end correction in use already allows for the walls (K ≥ 0.9).
 */
export function slotTuningRange(v: PortFields, vb_l: number, ec: number, air: Air): { fb: number; low: number; high: number; trim_cm: number } | null {
  if (v.shape !== "slot" || ec >= SLOT_WALL_K.low || !(v.length_cm > 0)) return null;
  const port = portOf(v);
  const fb = ventedFb(vb_l, port, v.count, ec, air);
  const trim_cm = portLengthForFb(vb_l, portOf(v, 0), fb, v.count, SLOT_WALL_K.mid, air);
  if (!(fb > 0) || !(trim_cm > 0)) return null;
  return { fb, low: ventedFb(vb_l, port, v.count, SLOT_WALL_K.high, air), high: ventedFb(vb_l, port, v.count, SLOT_WALL_K.low, air), trim_cm };
}

/**
 * The fields that turn a port into the other shape without retuning the box: the same area (so
 * the same air speed in the narrow part) and the length that keeps today's tuning. A slot keeps
 * its stored height when that still gives a slot at least as wide as it is high, else it becomes
 * square. A round port keeps its flare; a slot has none, and the length allows for that.
 * Returns only the shape when the length for the tuning can't be reached (a port too short).
 */
export function switchPortShape(v: PortFields, shape: PortFields["shape"], vb_l: number, ec: number, air: Air): Partial<PortFields> {
  if (shape === v.shape) return {};
  const fb = ventedFb(vb_l, portOf(v), v.count, ec, air);
  const area = v.shape === "round" ? (Math.PI * v.diameter_cm * v.diameter_cm) / 4 : v.slotWidth_cm * v.slotHeight_cm;
  let size: Partial<PortFields>;
  if (shape === "round") size = { diameter_cm: r1(2 * Math.sqrt(area / Math.PI)) };
  else {
    const height = v.slotHeight_cm > 0 && area / v.slotHeight_cm >= v.slotHeight_cm ? v.slotHeight_cm : Math.sqrt(area);
    size = { slotHeight_cm: r1(height), slotWidth_cm: r1(area / height) };
  }
  const next: PortFields = { ...v, ...size, shape };
  const len = fb > 0 ? portLengthForFb(vb_l, portOf(next, 0), fb, v.count, ec, air) : NaN;
  return len > 0 ? { shape, ...size, length_cm: r1(len) } : { shape, ...size };
}

/**
 * A port air speed as a Mach number: the peak speed over the speed of sound `c` (m/s). `rms`:
 * the speed given is RMS, as Settings can show it (its peak is √2 × that).
 */
export function machOf(v_ms: number, c: number, rms = false): number {
  return c > 0 ? ((rms ? Math.SQRT2 : 1) * v_ms) / c : 0;
}

/** "Mach 0.25": how builders who size subwoofer ports quote the air speed (#909). */
export const machText = (v_ms: number, c: number, rms = false): string => `Mach ${machOf(v_ms, c, rms).toFixed(2)}`;

/**
 * What to say when a port's shape is switched and its air speed jumps for a reason the fields
 * don't show (#912): a flared round port is judged at its wide mouths, a slot has no flares, so
 * the same area reads faster by the mouth-to-throat area ratio. Null when nothing needs saying.
 */
export function shapeSwitchNote(v: PortFields & { flare_cm?: number }, shape: PortFields["shape"]): string | null {
  const flare = v.flare_cm ?? 0;
  if (v.shape !== "round" || shape !== "slot" || !(flare > 0) || !(v.diameter_cm > 0)) return null;
  const k = throatSpeed(1, v.diameter_cm, flare);
  return `Same area and tuning. A slot has no flares, so its air speed is the port's throat speed: ${k.toFixed(1)} × what the flared ends showed.`;
}

/** A port flared at both ends: its throat speed from the speed at its mouths (the mouth-to-throat area ratio). */
export function throatSpeed(atFlares: number, diameter_cm: number, flare_cm: number): number {
  return atFlares * ((diameter_cm + 2 * flare_cm) / diameter_cm) ** 2;
}

/**
 * What brings a port's air back under the chuffing line at this drive, in one sentence: the size
 * (or count) for the same tuning, and the flare tip. The chuffing chip and the Checks issue "Port air
 * too fast" both say it (#1345: the chip became a marker, its advice went into Checks).
 */
export function chuffingFix(
  v: PortFields & { flare_cm?: number },
  vb_l: number,
  vp: number,
  limit: number,
  ec: number,
  air: Air,
  len: (cm: number) => string,
  atEnds = false,
): string {
  if (atEnds) return "A bigger port, more ports or a larger flare radius brings it down (the flares set the noise, not the narrow middle).";
  const port = portOf(v);
  const k = vp / limit;
  const fbNow = ventedFb(vb_l, port, v.count, ec, air);
  const bigger: typeof port =
    v.shape === "round" ? { ...port, shape: "round", diameter_cm: v.diameter_cm * Math.sqrt(k) } : { ...port, shape: "slot", width_cm: v.slotWidth_cm * k, height_cm: v.slotHeight_cm };
  const newLen = portLengthForFb(vb_l, { ...bigger, length_cm: 0 }, fbNow, v.count, ec, air);
  const size = v.shape === "round" ? `${len(v.diameter_cm * Math.sqrt(k))} diameter` : `${len(v.slotWidth_cm * k)} wide`;
  const ports = Math.ceil(v.count * k);
  return (
    `To stay under ${limit} m/s at this power: about ${size} (length ≈ ${len(newLen)} for the same tuning)${ports > v.count ? `, or ${ports} ports of the current size` : ""}` +
    (v.shape === "round" && !(v.flare_cm! > 0) ? `. Flared ends also help a lot: try a flare radius of about ${len(v.diameter_cm / 4)}.` : ".")
  );
}
