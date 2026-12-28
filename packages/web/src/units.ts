import { createContext, useContext } from "react";

/**
 * Display units. Everything is stored in metric (L, cm, mm) so share links
 * are the same whichever units the viewer prefers; only inputs and read-outs convert.
 */
export type UnitSystem = "metric" | "imperial";
export type Quantity = "vol" | "len" | "mm" | "density" | "mass" | "disp" | "dist";

const TABLE: Record<UnitSystem, Record<Quantity, { unit: string; k: number; digits: number }>> = {
  metric: {
    vol: { unit: "L", k: 1, digits: 1 },
    len: { unit: "cm", k: 1, digits: 1 },
    mm: { unit: "mm", k: 1, digits: 0 },
    density: { unit: "g/L", k: 1, digits: 0 },
    mass: { unit: "g", k: 1, digits: 0 },
    // Displacement (Sd × Xmax): cm³ ↔ in³.
    disp: { unit: "cm³", k: 1, digits: 0 },
    // Listening distance: metres ↔ feet.
    dist: { unit: "m", k: 1, digits: 1 },
  },
  imperial: {
    vol: { unit: "ft³", k: 1 / 28.316846592, digits: 2 },
    len: { unit: "in", k: 1 / 2.54, digits: 2 },
    mm: { unit: "in", k: 1 / 25.4, digits: 3 },
    // Stuffing: g/L ↔ lb/ft³ (1 lb/ft³ = 16.02 g/L), grams ↔ pounds.
    density: { unit: "lb/ft³", k: 1 / 16.0185, digits: 2 },
    mass: { unit: "lb", k: 1 / 453.592, digits: 2 },
    disp: { unit: "in³", k: 1 / 16.387064, digits: 1 },
    dist: { unit: "ft", k: 3.28084, digits: 1 },
  },
};

export const UnitsContext = createContext<UnitSystem>("metric");

export function unitOf(system: UnitSystem, q: Quantity) {
  return TABLE[system][q];
}

/** Format a metric value in the chosen system, e.g. fmtQ(40, "vol", "imperial") → "1.41 ft³". */
export function fmtQ(value: number, q: Quantity, system: UnitSystem, digits?: number): string {
  const u = TABLE[system][q];
  return `${(value * u.k).toFixed(digits ?? u.digits)} ${u.unit}`;
}

/** A box's volume as fmtQ writes it, except a very small one: "0.04 L", not "0.0 L", and "0.0035 ft³", not "0.00 ft³" (#1799, #1809). */
export function fmtVb(vb_l: number, system: UnitSystem, digits?: number): string {
  const text = fmtQ(vb_l, "vol", system, digits);
  const { unit, k } = TABLE[system].vol;
  return vb_l > 0 && (vb_l < 0.1 || (vb_l < 0.15 && parseFloat(text) === 0)) ? `${Number((vb_l * k).toPrecision(2))} ${unit}` : text;
}

/** A length (cm) as a number box shows it in the chosen units, and back: `NumberField`'s value, its unit and what a typed number means. */
export function lengthBox(system: UnitSystem) {
  const { unit, k, digits } = TABLE[system].len;
  return {
    unit,
    of: (cm: number) => (k === 1 ? cm : Number((cm * k).toFixed(digits))),
    cm: (typed: number) => (k === 1 ? typed : Number((typed / k).toFixed(3))),
  };
}

export function useUnits() {
  const system = useContext(UnitsContext);
  return {
    system,
    unit: (q: Quantity) => TABLE[system][q],
    box: lengthBox(system),
    fmt: (value: number, q: Quantity, digits?: number) => fmtQ(value, q, system, digits),
    fmtVb: (vb_l: number, digits?: number) => fmtVb(vb_l, system, digits),
  };
}
