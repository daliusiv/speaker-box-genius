/**
 * Helpers shared by the importers for the mechanical fields of `physical` (frame size,
 * weight, voice-coil diameter, materials …): text → schema enums, weights in kg.
 * The cross-checks that drop a value contradicting the others live in `fixPhysical` (dayton.ts).
 */
import { CONE_MATERIALS, FRAME_MATERIALS, SURROUND_MATERIALS, type Materials } from "../../schema/src/index.ts";

type Cone = (typeof CONE_MATERIALS)[number];
type Surround = (typeof SURROUND_MATERIALS)[number];
type Frame = (typeof FRAME_MATERIALS)[number];

const CONE: [RegExp, Cone][] = [
  [/alumin/i, "aluminium"],
  [/magnesium/i, "magnesium"],
  [/ceramic/i, "ceramic"],
  [/polypropylene|\bpp\b|poly[- ]?prop/i, "polypropylene"],
  [/paper|pulp|cellulose/i, "paper"],
  [/aramid|kevlar|nomex/i, "aramid"],
  [/carbon|\bcfk\b|cfrp/i, "carbon"],
  [/glass|fib(er|re)glass|\bgfk\b/i, "glass-fibre"],
  [/titanium/i, "titanium"],
  [/beryllium/i, "beryllium"],
  [/silk/i, "silk"],
];

/** The cone or dome material as a schema value: one material it names, "composite" when it names several, "other" for the rest. */
export function coneMaterial(text: string | undefined): Cone | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  const hits = CONE.filter(([re]) => re.test(t)).map(([, m]) => m);
  if (hits.length > 1) return "composite";
  if (hits.length === 1) return hits[0];
  return /composite|sandwich|hybrid/i.test(t) ? "composite" : "other";
}

export function surroundMaterial(text: string | undefined): Surround | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  if (/rubber|nbr|santoprene|butyl|sbr|elastomer|gummi/i.test(t)) return "rubber";
  if (/foam|polyurethane|schaum/i.test(t)) return "foam";
  if (/cloth|fabric|textile|cotton|nomex|poly[- ]?cotton|stoff/i.test(t)) return "cloth";
  if (/paper|pulp|papier/i.test(t)) return "paper";
  return "other";
}

export function frameMaterial(text: string | undefined): Frame | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  if (/cast|die-?cast|druckguss|guss/i.test(t)) return "cast";
  if (/stamp|pressed|steel|stahl|sheet metal/i.test(t)) return "stamped";
  if (/plastic|polymer|\babs\b|nylon|glass[- ]filled|kunststoff/i.test(t)) return "plastic";
  return "other";
}

/** The materials that were read, or undefined when none were. */
export function materialsOf(cone: string | undefined, surround: string | undefined, frame: string | undefined): Materials | undefined {
  const m: Materials = {};
  const c = coneMaterial(cone);
  const s = surroundMaterial(surround);
  const f = frameMaterial(frame);
  if (c) m.cone = c;
  if (s) m.surround = s;
  if (f) m.frame = f;
  return Object.keys(m).length ? m : undefined;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * A weight in kg from "25 lbs.", "4.9kg / 10.8lb", "8.65Kg", "0.55 kg" or "70 g".
 * The first number and its own unit are read; a bare number is kg.
 */
export function weightKg(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = s.replace(/(\d),(\d{3})(?!\d)/g, "$1$2").replace(/(\d),(\d)/g, "$1.$2").match(/(-?\d+(?:\.\d+)?)\s*([a-zA-Z]*)/);
  if (!m) return undefined;
  const v = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  if (!(v > 0)) return undefined;
  if (/^(lb|lbs|pound|pounds)$/.test(unit)) return round(v * 0.45359237, 3);
  if (unit === "oz") return round(v * 0.0283495, 3);
  if (unit === "g") return round(v / 1000, 3);
  return round(v, 3);
}
